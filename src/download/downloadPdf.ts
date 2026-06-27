/**
 * Descarga el PDF asociado a una resolucion.
 *
 * El link de la columna "Archivo" no es una URL directa: dispara
 *   mojarra.jsfcljs(document.getElementById(formId), {campoLink: campoLink, param_uuid: uuid}, '')
 * que internamente hace un submit normal (full postback, NO ajax) del
 * formulario completo con esos dos campos extra agregados.
 *
 * El "descubrimiento" que pide el desafio es justamente esto: el sitio
 * no expone una URL de PDF navegable, hay que reproducir el postback.
 *
 * La respuesta del servidor puede llegar de mas de una forma segun el
 * tipo de documento/configuracion del servidor, por eso el codigo
 * contempla explicitamente los casos posibles en vez de asumir uno solo:
 *
 *  a) Respuesta binaria directa con Content-Type: application/pdf
 *     y headers Content-Disposition: attachment.
 *  b) Una respuesta HTML/redirect que en su cuerpo apunta a la URL
 *     real del archivo (algunos backends JSF hacen esto para servir
 *     archivos estaticos en vez de mandarlos como respuesta del POST).
 *  c) Un partial-response de error (ej. sesion vencida) -> se trata
 *     como error reintentable, ya que reiniciar sesion y reintentar
 *     suele resolverlo.
 */

import { AxiosInstance } from "axios";
import * as cheerio from "cheerio";
import { CONSULTA_URL, FORM_ID, DEFAULT_HEADERS } from "../config";
import { DescargaParams, FiltrosBusqueda } from "../types";
import { ErrorReintentable } from "./retry";
import { logger } from "../utils/logger";
import { SesionConsultaTfa } from "../scraper/session";

export interface ResultadoDescarga {
  buffer: Buffer;
  contentType: string;
}

/** Arma el body del postback que reproduce el click en el icono de descarga. */
function armarBodyDescarga(
  params: DescargaParams,
  filtros: FiltrosBusqueda,
  viewState: string
): URLSearchParams {
  return new URLSearchParams({
    [FORM_ID]: FORM_ID,
    [params.campoLink]: params.campoLink,
    param_uuid: params.paramUuid,
    // El formulario completo se reenvia igual que en cualquier postback,
    // para que el servidor pueda reconstruir el estado de la consulta.
    [`${FORM_ID}:txtNroexp`]: filtros.numeroExpediente ?? "",
    [`${FORM_ID}:j_idt21`]: filtros.administrado ?? "",
    [`${FORM_ID}:j_idt25`]: filtros.unidadFiscalizable ?? "",
    [`${FORM_ID}:idsector`]: filtros.sector ?? "",
    [`${FORM_ID}:j_idt34`]: filtros.nroResolucionApelacion ?? "",
    "javax.faces.ViewState": viewState,
  });
}

/**
 * Intenta un solo request de descarga (sin retry; el retry lo maneja
 * el llamador via conReintentos). Lanza ErrorReintentable si detecta
 * un 429 o un error transitorio de red.
 */
export async function intentarDescargarPdf(
  client: AxiosInstance,
  sesion: SesionConsultaTfa,
  params: DescargaParams,
  filtros: FiltrosBusqueda
): Promise<ResultadoDescarga> {
  const body = armarBodyDescarga(params, filtros, sesion.getViewState());

  let res;
  try {
    res = await client.post(CONSULTA_URL, body.toString(), {
      headers: {
        ...DEFAULT_HEADERS,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      },
      responseType: "arraybuffer",
    });
  } catch (err) {
    // Error de red (timeout, conexion rechazada, etc.): siempre reintentable.
    throw new ErrorReintentable(`Error de red al descargar PDF: ${(err as Error).message}`);
  }

  // Caso 429: explicitamente pedido por el desafio.
  if (res.status === 429) {
    const retryAfterHeader = res.headers["retry-after"];
    const retryAfterSegundos = retryAfterHeader ? Number(retryAfterHeader) : undefined;
    throw new ErrorReintentable(
      `429 Too Many Requests al descargar PDF (uuid=${params.paramUuid})`,
      429,
      retryAfterSegundos
    );
  }

  // Otros errores 5xx: el servidor puede estar momentaneamente sobrecargado,
  // tratamos como reintentable tambien (no es lo mismo que un 404 real).
  if (res.status >= 500) {
    throw new ErrorReintentable(`Error ${res.status} del servidor al descargar PDF`, res.status);
  }

  if (res.status !== 200) {
    // 4xx que no sea 429 (ej. 400 Bad Request por parametros invalidos):
    // no tiene sentido reintentar exactamente el mismo request.
    throw new Error(`Status inesperado ${res.status} al descargar PDF (uuid=${params.paramUuid})`);
  }

  const contentType = String(res.headers["content-type"] ?? "");
  const buffer = Buffer.from(res.data);

  // Caso (a): el servidor devolvio el PDF directamente.
  if (contentType.includes("application/pdf")) {
    return { buffer, contentType };
  }

  // Caso (b): el servidor devolvio HTML/XML en vez del binario.
  // Puede ser: un partial-response de error, una pagina de sesion vencida,
  // o (menos probable en JSF clasico, pero lo cubrimos) un HTML que en
  // su interior referencia la URL real del archivo.
  if (contentType.includes("text/html") || contentType.includes("text/xml")) {
    const textoRespuesta = buffer.toString("utf-8");
    const urlPdfEncontrada = buscarUrlPdfEnHtml(textoRespuesta);

    if (urlPdfEncontrada) {
      logger.debug(`Se encontro una URL de PDF embebida en el HTML de respuesta: ${urlPdfEncontrada}`);
      return await descargarDesdeUrlDirecta(client, urlPdfEncontrada);
    }

    // Si el HTML menciona expiracion de sesion, es reintentable
    // (el llamador debera reiniciar sesion antes de reintentar).
    if (/sesi[oó]n/i.test(textoRespuesta) && /(expir|vencid|invalid)/i.test(textoRespuesta)) {
      throw new ErrorReintentable("La sesion parece haber expirado al intentar descargar el PDF");
    }

    throw new Error(
      `El servidor devolvio ${contentType} en vez de un PDF, y no se encontro una URL de archivo alternativa. ` +
        `Primeros 300 caracteres: ${textoRespuesta.slice(0, 300)}`
    );
  }

  // Cualquier otro content-type binario (ej. application/octet-stream) lo
  // aceptamos como PDF tambien, ya que algunos servidores JSF antiguos
  // no setean el Content-Type especifico.
  if (contentType.includes("application/octet-stream") || contentType === "") {
    return { buffer, contentType: "application/pdf" };
  }

  throw new Error(`Content-Type inesperado al descargar PDF: "${contentType}"`);
}

/** Busca, dentro de un fragmento HTML, un atributo href/src que apunte a un .pdf */
function buscarUrlPdfEnHtml(html: string): string | null {
  const $ = cheerio.load(html);
  const candidato = $('a[href$=".pdf"], iframe[src$=".pdf"]').first();
  const url = candidato.attr("href") ?? candidato.attr("src");
  return url ?? null;
}

/** Descarga un PDF desde una URL directa ya conocida (caso b). */
async function descargarDesdeUrlDirecta(
  client: AxiosInstance,
  url: string
): Promise<ResultadoDescarga> {
  const urlAbsoluta = url.startsWith("http") ? url : new URL(url, CONSULTA_URL).toString();

  const res = await client.get(urlAbsoluta, {
    responseType: "arraybuffer",
    headers: DEFAULT_HEADERS,
  });

  if (res.status === 429) {
    const retryAfterHeader = res.headers["retry-after"];
    throw new ErrorReintentable(
      `429 al descargar PDF desde URL directa: ${urlAbsoluta}`,
      429,
      retryAfterHeader ? Number(retryAfterHeader) : undefined
    );
  }

  if (res.status !== 200) {
    throw new Error(`Status ${res.status} al descargar PDF desde URL directa: ${urlAbsoluta}`);
  }

  return {
    buffer: Buffer.from(res.data),
    contentType: String(res.headers["content-type"] ?? "application/pdf"),
  };
}
