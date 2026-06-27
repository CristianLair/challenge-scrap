/**
 * Orquestador principal del scraper.
 *
 * Flujo:
 *  1. Iniciar sesion JSF (GET inicial + ViewState).
 *  2. Buscar + recorrer todas las paginas de resultados (con el filtro
 *     de sector indicado, por defecto "todos").
 *  3. Enriquecer cada fila con indice global y nombre de archivo.
 *  4. Guardar metadatos en data/documentos.json.
 *  5. Descargar todos los PDFs pendientes (cola con concurrencia
 *     limitada + retry con backoff ante 429).
 *
 * Uso:
 *   npm run scrape                       -> recorre todos los sectores
 *   npm run scrape -- --sector=1         -> solo Mineria (ver SECTORES en config.ts)
 *   npm run scrape -- --max-pages=2      -> solo las primeras 2 paginas (pruebas rapidas)
 *   npm run scrape -- --skip-download    -> solo extrae metadatos, no descarga PDFs
 *   npm run retry-failed                 -> reintenta unicamente las descargas fallidas previas
 */

import { crearCliente } from "./http/client";
import { SesionConsultaTfa } from "./scraper/session";
import { recorrerTodasLasPaginas } from "./scraper/paginate";
import { procesarColaDescargas } from "./download/queue";
import { guardarDocumentos, cargarDocumentos } from "./storage/jsonStore";
import { nombreArchivoPdf } from "./utils/helpers";
import { Documento, FiltrosBusqueda, DescargaFallida } from "./types";
import { SECTORES, PATHS } from "./config";
import { logger } from "./utils/logger";
import * as fs from "fs";

interface ArgsCli {
  sector?: string;
  maxPaginas?: number;
  skipDownload: boolean;
  retryOnly: boolean;
}

function parsearArgs(argv: string[]): ArgsCli {
  const args: ArgsCli = { skipDownload: false, retryOnly: false };

  for (const arg of argv) {
    if (arg.startsWith("--sector=")) {
      args.sector = arg.split("=")[1];
    } else if (arg.startsWith("--max-pages=")) {
      args.maxPaginas = parseInt(arg.split("=")[1], 10);
    } else if (arg === "--skip-download") {
      args.skipDownload = true;
    } else if (arg === "--retry-only") {
      args.retryOnly = true;
    }
  }

  return args;
}

function validarSector(sector: string | undefined): string {
  if (sector === undefined) return "";
  const existe = SECTORES.some((s) => s.value === sector);
  if (!existe) {
    const valoresValidos = SECTORES.map((s) => `${s.value || '""'}=${s.label}`).join(", ");
    throw new Error(`Sector invalido: "${sector}". Valores validos: ${valoresValidos}`);
  }
  return sector;
}

async function ejecutarScrapingCompleto(args: ArgsCli): Promise<void> {
  const sector = validarSector(args.sector);
  const filtros: FiltrosBusqueda = { sector };

  const client = crearCliente();
  const sesion = new SesionConsultaTfa(client);

  await sesion.iniciarSesion();

  const filas = await recorrerTodasLasPaginas(sesion, filtros, {
    maxPaginas: args.maxPaginas,
  });

  logger.info(`Total de filas extraidas: ${filas.length}`);

  const documentos: Documento[] = filas.map((fila, indice) => ({
    ...fila,
    indiceGlobal: indice,
    nombreArchivoPdf: fila.descarga
      ? nombreArchivoPdf(indice, fila.numeroExpediente, fila.nroResolucionApelacion)
      : null,
    estadoDescarga: "pendiente",
  }));

  guardarDocumentos(documentos);

  if (args.skipDownload) {
    logger.info("Flag --skip-download activo: no se descargan PDFs.");
    return;
  }

  const conPdf = documentos.filter((d) => d.descarga !== null);
  logger.info(
    `${conPdf.length} de ${documentos.length} documentos tienen PDF para descargar ` +
      `(el resto son casos de "Informacion confidencial" o similares, sin archivo).`
  );

  const resultado = await procesarColaDescargas(client, sesion, filtros, documentos);

  guardarDocumentos(documentos); // re-guardamos con los estadoDescarga actualizados

  logger.info(
    `Descarga finalizada. Exitosos: ${resultado.exitosos}, ` +
      `Fallidos: ${resultado.fallidos}, Sin PDF: ${resultado.sinPdf}`
  );
}

/**
 * Reintenta exclusivamente las descargas que quedaron registradas como
 * fallidas en data/failed-downloads.json, sin volver a recorrer todo
 * el listado de paginas.
 */
async function reintentarFallidos(): Promise<void> {
  if (!fs.existsSync(PATHS.fallidosJson)) {
    logger.info("No hay archivo de descargas fallidas. Nada para reintentar.");
    return;
  }

  const fallidosPrevios: DescargaFallida[] = JSON.parse(
    fs.readFileSync(PATHS.fallidosJson, "utf-8")
  );

  if (fallidosPrevios.length === 0) {
    logger.info("El archivo de fallidos esta vacio. Nada para reintentar.");
    return;
  }

  logger.info(`Reintentando ${fallidosPrevios.length} descargas fallidas previas.`);

  const documentos = cargarDocumentos();
  if (documentos.length === 0) {
    throw new Error(
      "No se encontro data/documentos.json. Hace falta correr el scraping completo " +
        "al menos una vez antes de poder reintentar descargas fallidas."
    );
  }

  const client = crearCliente();
  const sesion = new SesionConsultaTfa(client);
  await sesion.iniciarSesion();

  const indicesAFallidos = new Set(fallidosPrevios.map((f) => f.indiceGlobal));
  const documentosAReintentar = documentos.filter((d) => indicesAFallidos.has(d.indiceGlobal));

  // Limpiamos el archivo de fallidos: se va a regenerar con los que
  // sigan fallando despues de este nuevo intento.
  fs.writeFileSync(PATHS.fallidosJson, "[]", "utf-8");

  const filtrosVacios: FiltrosBusqueda = {}; // los filtros de busqueda no importan para descargar, solo para el postback de busqueda/paginacion
  const resultado = await procesarColaDescargas(client, sesion, filtrosVacios, documentosAReintentar);

  guardarDocumentos(documentos);

  logger.info(
    `Reintento finalizado. Exitosos: ${resultado.exitosos}, ` +
      `Fallidos: ${resultado.fallidos}, Sin PDF: ${resultado.sinPdf}`
  );
}

async function main(): Promise<void> {
  const args = parsearArgs(process.argv.slice(2));

  try {
    if (args.retryOnly) {
      await reintentarFallidos();
    } else {
      await ejecutarScrapingCompleto(args);
    }
  } catch (err) {
    logger.error(`Error fatal: ${(err as Error).message}`);
    logger.error((err as Error).stack ?? "");
    process.exitCode = 1;
  }
}

main();
