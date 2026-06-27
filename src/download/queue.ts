/**
 * Orquesta la descarga de todos los PDFs pendientes:
 *  - Concurrencia limitada (no abrir cientos de conexiones a la vez).
 *  - Delay entre descargas, para no sobrecargar el servidor.
 *  - Retry con backoff exponencial ante 429 (via retry.ts).
 *  - Si se agotan los reintentos: registra el fallo y sigue con el
 *    siguiente documento (nunca aborta todo el batch).
 */

import pLimit from "p-limit";
import { AxiosInstance } from "axios";
import * as fs from "fs";
import * as path from "path";
import { Documento, DescargaFallida, FiltrosBusqueda } from "../types";
import { CONFIG, PATHS } from "../config";
import { intentarDescargarPdf } from "./downloadPdf";
import { conReintentos } from "./retry";
import { sleep, jitter } from "../utils/helpers";
import { logger } from "../utils/logger";
import { SesionConsultaTfa } from "../scraper/session";

export interface ResultadoColaDescargas {
  exitosos: number;
  fallidos: number;
  sinPdf: number;
}

function asegurarCarpeta(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/** Descarga un documento puntual (con retry) y lo guarda a disco si tiene exito. */
async function procesarDocumento(
  client: AxiosInstance,
  sesion: SesionConsultaTfa,
  filtros: FiltrosBusqueda,
  doc: Documento,
  fallidos: DescargaFallida[]
): Promise<"ok" | "fallo"> {
  if (!doc.descarga) {
    doc.estadoDescarga = "sin_pdf";
    return "ok";
  }

  const contexto = `Documento #${doc.indiceGlobal + 1} (${doc.numeroExpediente})`;

  try {
    const resultado = await conReintentos(
      () => intentarDescargarPdf(client, sesion, doc.descarga!, filtros),
      contexto
    );

    const rutaArchivo = path.join(PATHS.pdfsDir, doc.nombreArchivoPdf!);
    fs.writeFileSync(rutaArchivo, resultado.buffer);

    doc.estadoDescarga = "descargado";
    logger.info(`${contexto}: PDF guardado en ${rutaArchivo}`);
    return "ok";
  } catch (err) {
    doc.estadoDescarga = "fallido";
    const motivo = (err as Error).message;

    logger.error(`${contexto}: descarga fallida definitivamente. Motivo: ${motivo}`);

    fallidos.push({
      indiceGlobal: doc.indiceGlobal,
      numeroExpediente: doc.numeroExpediente,
      campoLink: doc.descarga.campoLink,
      paramUuid: doc.descarga.paramUuid,
      nombreArchivoPdf: doc.nombreArchivoPdf!,
      motivo,
      intentos: CONFIG.maxReintentos + 1,
      ultimoIntento: new Date().toISOString(),
    });

    return "fallo";
  }
}

/**
 * Procesa la cola completa de documentos pendientes de descarga.
 * Usa p-limit para no superar la concurrencia configurada, y agrega
 * un delay con jitter antes de cada descarga individual.
 */
export async function procesarColaDescargas(
  client: AxiosInstance,
  sesion: SesionConsultaTfa,
  filtros: FiltrosBusqueda,
  documentos: Documento[]
): Promise<ResultadoColaDescargas> {
  asegurarCarpeta(PATHS.pdfsDir);
  asegurarCarpeta(path.dirname(PATHS.fallidosJson));

  const limit = pLimit(CONFIG.concurrenciaDescargas);
  const fallidos: DescargaFallida[] = [];

  let exitosos = 0;
  let sinPdf = 0;
  let fallidosCount = 0;

  const tareas = documentos.map((doc) =>
    limit(async () => {
      // Delay antes de cada descarga (con jitter) para no generar
      // un patron de requests perfectamente regular.
      await sleep(CONFIG.delayEntreDescargasMs + jitter());

      const resultado = await procesarDocumento(client, sesion, filtros, doc, fallidos);

      if (!doc.descarga) {
        sinPdf++;
      } else if (resultado === "ok") {
        exitosos++;
      } else {
        fallidosCount++;
      }
    })
  );

  await Promise.all(tareas);

  if (fallidos.length > 0) {
    fs.writeFileSync(PATHS.fallidosJson, JSON.stringify(fallidos, null, 2), "utf-8");
    logger.warn(
      `Se registraron ${fallidos.length} descargas fallidas en ${PATHS.fallidosJson}. ` +
        `Correr con --retry-only para reintentarlas.`
    );
  }

  return { exitosos, fallidos: fallidosCount, sinPdf };
}
