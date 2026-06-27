/**
 * Configuracion centralizada. Todo lo que podria necesitar ajuste
 * (delays, concurrencia, limites de reintento) vive aca para no
 * tener "numeros magicos" repartidos por el codigo.
 */

import { Sector } from "./types";

export const BASE_URL = "https://publico.oefa.gob.pe/repdig";
export const CONSULTA_PATH = "/consulta/consultaTfa.xhtml";
export const CONSULTA_URL = `${BASE_URL}${CONSULTA_PATH}`;

/** Nombre del formulario JSF, tal como aparece en el id de cada input. */
export const FORM_ID = "listarDetalleInfraccionRAAForm";

/** Ids de componentes especificos dentro del formulario (confirmados explorando el sitio). */
export const COMPONENT_IDS = {
  btnBuscar: `${FORM_ID}:btnBuscar`,
  dataTable: `${FORM_ID}:dt`,
  txtNroExp: `${FORM_ID}:txtNroexp`,
  txtAdministrado: `${FORM_ID}:j_idt21`,
  txtUnidadFiscalizable: `${FORM_ID}:j_idt25`,
  selectSector: `${FORM_ID}:idsector`,
  txtNroResolucionApelacion: `${FORM_ID}:j_idt34`,
};

/** Opciones del <select> de Sector, tal como aparecen en el HTML. */
export const SECTORES: Sector[] = [
  { value: "", label: "--Todos--" },
  { value: "2", label: "ELECTRICIDAD" },
  { value: "3", label: "HIDROCARBUROS" },
  { value: "9", label: "INDUSTRIA" },
  { value: "1", label: "MINERIA" },
  { value: "8", label: "PESQUERIA" },
];

/** Filas por pagina que usa el datatable (confirmado en el payload real: dt_rows=10). */
export const ROWS_PER_PAGE = 10;

/** Headers comunes para simular un navegador real y evitar bloqueos triviales. */
export const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "es-PE,es;q=0.9,en;q=0.8",
};

/** Headers que ademas hay que mandar en los POST de PrimeFaces AJAX. */
export const AJAX_HEADERS = {
  "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
  Faces_Request: "partial/ajax",
  "X-Requested-With": "XMLHttpRequest",
};

export const CONFIG = {
  /** Delay base entre requests de listado (ms), para no sobrecargar el servidor. */
  delayEntrePaginasMs: 1200,
  /** Delay base entre descargas de PDF (ms). */
  delayEntreDescargasMs: 800,
  /** Cuantas descargas de PDF se permiten en simultaneo. */
  concurrenciaDescargas: 3,
  /** Reintentos maximos ante 429 (o errores de red transitorios) por documento. */
  maxReintentos: 5,
  /** Backoff base en ms; el delay real es base * 2^intento + jitter. */
  backoffBaseMs: 1000,
  /** Tope superior del backoff, para no esperar horas en un solo reintento. */
  backoffMaxMs: 60_000,
  /** Timeout por request HTTP, en ms. */
  timeoutMs: 30_000,
};

export const PATHS = {
  documentosJson: "data/documentos.json",
  fallidosJson: "data/failed-downloads.json",
  pdfsDir: "pdfs",
  logFile: "logs/scraper.log",
};
