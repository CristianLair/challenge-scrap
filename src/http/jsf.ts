/**
 * Este modulo encapsula todo lo "raro" de JSF/PrimeFaces para que el
 * resto del codigo no tenga que pensar en ViewState ni en XML parcial.
 *
 * Dos formatos de respuesta posibles del servidor:
 *
 * 1) HTML completo (la primera carga de consultaTfa.xhtml): el ViewState
 *    viene como <input type="hidden" name="javax.faces.ViewState" value="...">
 *
 * 2) <partial-response> (respuestas a los POST de PrimeFaces AJAX, ej.
 *    buscar y paginar): es un XML con <update id="...">CDATA con HTML</update>
 *    y el ViewState viene en un <update id="...javax.faces.ViewState...">
 */

import * as cheerio from "cheerio";
import { PartialResponseParsed } from "../types";

/** Extrae el ViewState de un HTML completo (primera carga de la pagina). */
export function extraerViewStateDeHtml(html: string): string {
  const $ = cheerio.load(html);
  const viewState = $('input[name="javax.faces.ViewState"]').attr("value");
  if (!viewState) {
    throw new Error(
      "No se encontro javax.faces.ViewState en el HTML. " +
        "Es posible que la estructura del sitio haya cambiado."
    );
  }
  return viewState;
}

/**
 * Parsea un <partial-response> de PrimeFaces.
 *
 * El formato real (confirmado explorando el sitio) es:
 *   <?xml version='1.0' encoding='UTF-8'?>
 *   <partial-response id="j_id1"><changes>
 *     <update id="compId"><![CDATA[ ...html... ]]></update>
 *     <update id="j_id1:javax.faces.ViewState:0"><![CDATA[ ...token... ]]></update>
 *   </changes></partial-response>
 *
 * No usamos un parser XML completo (xml2js, etc.) para no agregar una
 * dependencia mas: con regex simples sobre <update id="..."> es suficiente
 * porque el formato es muy regular y conocido de antemano.
 */
export function parsearPartialResponse(xml: string): PartialResponseParsed {
  const updates = new Map<string, string>();
  let viewState: string | null = null;

  // Cada <update id="X"><![CDATA[ ...contenido... ]]></update>
  const regexUpdate = /<update id="([^"]+)"><!\[CDATA\[([\s\S]*?)\]\]><\/update>/g;

  let match: RegExpExecArray | null;
  while ((match = regexUpdate.exec(xml)) !== null) {
    const [, id, contenido] = match;
    updates.set(id, contenido);

    if (id.includes("javax.faces.ViewState")) {
      viewState = contenido.trim();
    }
  }

  if (updates.size === 0) {
    throw new Error(
      "No se pudo parsear ningun <update> del partial-response. " +
        "Revisar si el formato de respuesta del servidor cambio."
    );
  }

  return { updates, viewState };
}

/**
 * Busca, dentro de los updates de un partial-response, el fragmento que
 * corresponde a la tabla de resultados (o al span que la envuelve).
 *
 * El id exacto varia segun el tipo de request:
 * - Tras "Buscar": viene como "...:pgLista" (el span que envuelve toda la tabla)
 * - Tras paginar: viene como "...:dt" (el contenido interno de la tabla, ya
 *   son directamente las filas <tr>, sin el wrapper de la tabla completa)
 *
 * Por eso devolvemos el primer update que matchee cualquiera de los dos,
 * priorizando ":pgLista" si esta presente porque incluye el HTML completo
 * de la tabla (headers, paginador, etc.), no solo las filas.
 */
export function extraerHtmlTabla(parsed: PartialResponseParsed): string {
  for (const [id, html] of parsed.updates) {
    if (id.endsWith(":pgLista")) {
      return html;
    }
  }
  for (const [id, html] of parsed.updates) {
    if (id.endsWith(":dt")) {
      return html;
    }
  }
  throw new Error(
    "El partial-response no contiene ni ':pgLista' ni ':dt'. " +
      `Ids disponibles: ${Array.from(parsed.updates.keys()).join(", ")}`
  );
}
