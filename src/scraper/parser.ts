/**
 * Parsea las filas <tr> de la tabla de resultados con cheerio.
 *
 * Estructura confirmada explorando el sitio (7 columnas):
 *   Nro. | Numero de expediente | Administrado | Unidad fiscalizable |
 *   Sector | Nro. Resolucion de Apelacion | Archivo
 *
 * La columna "Archivo" tiene dos variantes:
 *  - Un <a onclick="mojarra.jsfcljs(...)"> con un <img> de pdf_descarga.png
 *  - El texto plano "Informacion confidencial" (sin link, sin PDF)
 */

import * as cheerio from "cheerio";
import { ResolucionRaw, DescargaParams } from "../types";
import { logger } from "../utils/logger";

/**
 * Extrae los parametros del onclick de mojarra.jsfcljs:
 *   mojarra.jsfcljs(document.getElementById('formId'),
 *     {'formId:dt:N:j_idt63':'formId:dt:N:j_idt63','param_uuid':'uuid-...'},
 *     '');return false
 *
 * Devolvemos el nombre del campo "boton virtual" y el param_uuid,
 * que son los dos datos que hay que reenviar en el POST de descarga.
 */
function parsearOnclickDescarga(onclick: string): DescargaParams | null {
  // Busca el primer par 'clave':'clave' que no sea param_uuid (ese es el campo-boton)
  const regexCampo = /'([^']+:j_idt\d+)':'[^']+'/;
  const regexUuid = /'param_uuid':\s*'([^']+)'/;

  const matchCampo = regexCampo.exec(onclick);
  const matchUuid = regexUuid.exec(onclick);

  if (!matchCampo || !matchUuid) {
    return null;
  }

  return {
    campoLink: matchCampo[1],
    paramUuid: matchUuid[1],
  };
}

/** Parsea el contenido de la columna "Archivo" para una fila dada. */
function parsearColumnaArchivo(celda: cheerio.Cheerio<any>): DescargaParams | null {
  const link = celda.find("a[onclick*='mojarra.jsfcljs']").first();

  if (link.length === 0) {
    // No hay link de descarga: puede ser "Informacion confidencial" u otro caso sin PDF.
    return null;
  }

  const onclick = link.attr("onclick") ?? "";
  const params = parsearOnclickDescarga(onclick);

  if (!params) {
    logger.warn(
      `Se encontro un link de descarga pero no se pudo parsear el onclick: ${onclick.slice(0, 120)}...`
    );
    return null;
  }

  return params;
}

/**
 * Parsea todas las filas <tr> de un fragmento HTML de la tabla.
 *
 * Aceptamos tanto el fragmento completo (con <table>/<thead>/<tbody>,
 * como viene en el update ":pgLista") como un fragmento "suelto" de
 * solo <tr>...</tr><tr>...</tr> (como viene el update ":dt" al paginar).
 * cheerio.load tolera ambos casos sin que tengamos que distinguirlos.
 */
export function parsearFilas(html: string): ResolucionRaw[] {
  // Las reglas de parsing de HTML5 descartan un <tr> que no esta dentro
  // de una <table><tbody>: si el fragmento viene "suelto" (como pasa con
  // el update ":dt" al paginar), cheerio.load() lo trata como texto plano
  // y el <tr> se pierde. Por eso envolvemos siempre en table/tbody antes
  // de parsear, sea o no necesario (si ya viene con <table>, el navegador
  // igual lo procesa bien porque cheerio no es estricto con tablas anidadas
  // en este caso puntual de parsing).
  const $ = cheerio.load(`<table><tbody>${html}</tbody></table>`);
  const filas: ResolucionRaw[] = [];

  $("tr[data-ri]").each((_, el) => {
    const fila = $(el);
    const celdas = fila.find("td");

    if (celdas.length < 7) {
      logger.warn(`Fila con menos de 7 celdas (${celdas.length}), se omite. HTML: ${fila.html()?.slice(0, 200)}`);
      return;
    }

    const textoCelda = (i: number) => $(celdas[i]).text().trim();

    const resolucion: ResolucionRaw = {
      nro: textoCelda(0),
      numeroExpediente: textoCelda(1),
      administrado: textoCelda(2),
      unidadFiscalizable: textoCelda(3),
      sector: textoCelda(4),
      nroResolucionApelacion: textoCelda(5),
      descarga: parsearColumnaArchivo($(celdas[6])),
    };

    filas.push(resolucion);
  });

  return filas;
}

/**
 * Extrae el total de registros desde el texto del paginador, ej:
 * "Pagina 1 de 84 (840 registros)" -> 840
 *
 * Devuelve null si no se encuentra (ej. "0 registros" o formato inesperado).
 */
export function extraerTotalRegistros(html: string): number | null {
  const match = /\((\d+)\s+registros?\)/i.exec(html);
  if (!match) return null;
  return parseInt(match[1], 10);
}
