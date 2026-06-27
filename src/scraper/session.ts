/**
 * Maneja el ciclo de vida de la sesion JSF contra consultaTfa.xhtml:
 *
 * 1. iniciarSesion(): GET inicial, guarda ViewState + cookies de sesion.
 * 2. buscar(filtros): POST tipo AJAX simulando el click en "Buscar".
 * 3. obtenerPagina(filtros, offset): POST tipo AJAX simulando la paginacion
 *    del datatable (cambia solo dt_first).
 *
 * Cada metodo devuelve el HTML de la tabla y actualiza el ViewState
 * interno, para que el siguiente request use el token correcto.
 */

import { AxiosInstance } from "axios";
import {
  CONSULTA_URL,
  COMPONENT_IDS,
  FORM_ID,
  ROWS_PER_PAGE,
  AJAX_HEADERS,
} from "../config";
import { FiltrosBusqueda } from "../types";
import { extraerViewStateDeHtml, parsearPartialResponse, extraerHtmlTabla } from "../http/jsf";
import { logger } from "../utils/logger";

export class SesionConsultaTfa {
  private viewState: string = "";

  constructor(private readonly client: AxiosInstance) {}

  /** Carga la pagina por primera vez y extrae el ViewState inicial. */
  async iniciarSesion(): Promise<void> {
    logger.info(`GET inicial a ${CONSULTA_URL}`);
    const res = await this.client.get<string>(CONSULTA_URL);

    if (res.status !== 200) {
      throw new Error(`No se pudo cargar la pagina inicial. Status: ${res.status}`);
    }

    this.viewState = extraerViewStateDeHtml(res.data);
    logger.debug(`ViewState inicial obtenido (len=${this.viewState.length})`);
  }

  /** Arma el body comun a todos los POST del formulario (filtros + campos vacios). */
  private armarCamposFiltros(filtros: FiltrosBusqueda): Record<string, string> {
    return {
      [COMPONENT_IDS.txtNroExp]: filtros.numeroExpediente ?? "",
      [COMPONENT_IDS.txtAdministrado]: filtros.administrado ?? "",
      [COMPONENT_IDS.txtUnidadFiscalizable]: filtros.unidadFiscalizable ?? "",
      [COMPONENT_IDS.selectSector]: filtros.sector ?? "",
      [COMPONENT_IDS.txtNroResolucionApelacion]: filtros.nroResolucionApelacion ?? "",
    };
  }

  /**
   * Simula el click en "Buscar". Replica el comportamiento de:
   *   PrimeFaces.ab({s:"...btnBuscar", u:"...pgLista ...txtNroexp"})
   * confirmado explorando el sitio (partial.execute=@all).
   */
  async buscar(filtros: FiltrosBusqueda): Promise<string> {
    const body = new URLSearchParams({
      "javax.faces.partial.ajax": "true",
      "javax.faces.source": COMPONENT_IDS.btnBuscar,
      "javax.faces.partial.execute": "@all",
      "javax.faces.partial.render": `${FORM_ID}:pgLista ${FORM_ID}:txtNroexp`,
      [COMPONENT_IDS.btnBuscar]: COMPONENT_IDS.btnBuscar,
      [FORM_ID]: FORM_ID,
      ...this.armarCamposFiltros(filtros),
      "javax.faces.ViewState": this.viewState,
    });

    logger.info(
      `POST Buscar (sector=${filtros.sector || "todos"}, expediente=${filtros.numeroExpediente || "-"})`
    );

    const res = await this.client.post<string>(CONSULTA_URL, body.toString(), {
      headers: AJAX_HEADERS,
    });

    if (res.status !== 200) {
      throw new Error(`POST Buscar fallo con status ${res.status}`);
    }

    const parsed = parsearPartialResponse(res.data);
    if (parsed.viewState) {
      this.viewState = parsed.viewState;
    }

    return extraerHtmlTabla(parsed);
  }

  /**
   * Pide una "pagina" del datatable (en realidad un offset, confirmado
   * en el payload real: dt_first=N, dt_rows=10, manteniendo los filtros
   * activos y dt_scrollState="0,0").
   */
  async obtenerPagina(filtros: FiltrosBusqueda, offset: number): Promise<string> {
    const body = new URLSearchParams({
      "javax.faces.partial.ajax": "true",
      "javax.faces.source": COMPONENT_IDS.dataTable,
      "javax.faces.partial.execute": COMPONENT_IDS.dataTable,
      "javax.faces.partial.render": COMPONENT_IDS.dataTable,
      [COMPONENT_IDS.dataTable]: COMPONENT_IDS.dataTable,
      [`${COMPONENT_IDS.dataTable}_pagination`]: "true",
      [`${COMPONENT_IDS.dataTable}_first`]: String(offset),
      [`${COMPONENT_IDS.dataTable}_rows`]: String(ROWS_PER_PAGE),
      [`${COMPONENT_IDS.dataTable}_skipChildren`]: "true",
      [`${COMPONENT_IDS.dataTable}_encodeFeature`]: "true",
      [FORM_ID]: FORM_ID,
      ...this.armarCamposFiltros(filtros),
      [`${FORM_ID}:dt_scrollState`]: "0,0",
      "javax.faces.ViewState": this.viewState,
    });

    logger.info(`POST paginacion offset=${offset}`);

    const res = await this.client.post<string>(CONSULTA_URL, body.toString(), {
      headers: AJAX_HEADERS,
    });

    if (res.status !== 200) {
      throw new Error(`POST paginacion fallo con status ${res.status}`);
    }

    const parsed = parsearPartialResponse(res.data);
    if (parsed.viewState) {
      this.viewState = parsed.viewState;
    }

    return extraerHtmlTabla(parsed);
  }

  getViewState(): string {
    return this.viewState;
  }
}
