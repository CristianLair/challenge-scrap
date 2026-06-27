/**
 * Recorre todas las paginas de resultados para un filtro dado,
 * usando la SesionConsultaTfa, y devuelve la lista completa de filas.
 */

import { SesionConsultaTfa } from "./session";
import { parsearFilas, extraerTotalRegistros } from "./parser";
import { ResolucionRaw, FiltrosBusqueda } from "../types";
import { ROWS_PER_PAGE, CONFIG } from "../config";
import { sleep, jitter } from "../utils/helpers";
import { logger } from "../utils/logger";

export interface OpcionesPaginacion {
  /** Limite opcional de paginas a recorrer (util para pruebas rapidas). */
  maxPaginas?: number;
}

/**
 * Ejecuta la busqueda inicial con los filtros dados y luego recorre
 * todas las paginas subsiguientes via offset (dt_first).
 */
export async function recorrerTodasLasPaginas(
  sesion: SesionConsultaTfa,
  filtros: FiltrosBusqueda,
  opciones: OpcionesPaginacion = {}
): Promise<ResolucionRaw[]> {
  const resultados: ResolucionRaw[] = [];

  // Paso 1: disparar la busqueda (equivalente a click en "Buscar").
  const htmlPrimeraPagina = await sesion.buscar(filtros);
  const totalRegistros = extraerTotalRegistros(htmlPrimeraPagina);

  if (totalRegistros === null || totalRegistros === 0) {
    logger.info(`Busqueda sin resultados para filtros: ${JSON.stringify(filtros)}`);
    return [];
  }

  const totalPaginas = Math.ceil(totalRegistros / ROWS_PER_PAGE);
  const paginasAProcesar = opciones.maxPaginas
    ? Math.min(opciones.maxPaginas, totalPaginas)
    : totalPaginas;

  logger.info(
    `Total: ${totalRegistros} registros en ${totalPaginas} paginas. ` +
      `Se procesaran ${paginasAProcesar} pagina(s).`
  );

  resultados.push(...parsearFilas(htmlPrimeraPagina));

  // Paso 2: recorrer el resto de las paginas via offset.
  for (let pagina = 1; pagina < paginasAProcesar; pagina++) {
    const offset = pagina * ROWS_PER_PAGE;

    await sleep(CONFIG.delayEntrePaginasMs + jitter());

    try {
      const html = await sesion.obtenerPagina(filtros, offset);
      const filas = parsearFilas(html);
      resultados.push(...filas);
      logger.info(`Pagina ${pagina + 1}/${paginasAProcesar} OK (${filas.length} filas)`);
    } catch (err) {
      logger.error(
        `Fallo al obtener la pagina con offset=${offset}: ${(err as Error).message}. ` +
          `Se continua con la siguiente pagina.`
      );
      // No abortamos todo el recorrido por una pagina fallida: seguimos
      // con la siguiente y dejamos constancia en el log.
    }
  }

  return resultados;
}
