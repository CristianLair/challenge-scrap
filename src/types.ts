/**
 * Tipos compartidos del scraper.
 *
 * Mantenemos todo en un solo archivo porque el dominio es chico
 * (una sola tabla, una sola entidad). Si el proyecto creciera,
 * conviene separar por carpeta de feature.
 */

/** Un sector del dropdown de filtros. El value="" representa "--Todos--". */
export interface Sector {
  value: string;
  label: string;
}

/** Estado de la sesión JSF que hay que ir actualizando entre requests. */
export interface JsfSession {
  /** Token opaco que el servidor usa para reconstruir el estado del formulario. */
  viewState: string;
  /** Cookie jar persiste JSESSIONID y cualquier otra cookie de sesión. */
}

/**
 * Una fila de la tabla de resultados, tal como aparece en el HTML.
 * Replica 1:1 las columnas visibles en consultaTfa.xhtml.
 */
export interface ResolucionRaw {
  nro: string;
  numeroExpediente: string;
  administrado: string;
  unidadFiscalizable: string;
  sector: string;
  nroResolucionApelacion: string;
  /**
   * Si la fila tiene PDF descargable, acá van los parametros necesarios
   * para reproducir el postback de mojarra.jsfcljs (ver parser.ts).
   * Si la columna dice "Informacion confidencial" o no hay link, es null.
   */
  descarga: DescargaParams | null;
}

/** Parametros extraidos del onclick="mojarra.jsfcljs(...)" de la columna Archivo. */
export interface DescargaParams {
  /** Nombre del campo que actua como "boton" virtual, ej: listarDetalleInfraccionRAAForm:dt:5:j_idt63 */
  campoLink: string;
  /** UUID que identifica el documento puntual en el backend. */
  paramUuid: string;
}

/** Documento ya enriquecido con metadata de control (para guardar en JSON y trackear descargas). */
export interface Documento extends ResolucionRaw {
  /** Indice global en el listado completo (0-based), util para nombrar archivos y resumir progreso. */
  indiceGlobal: number;
  /** Nombre de archivo que se va a usar (o se uso) para el PDF descargado. */
  nombreArchivoPdf: string | null;
  /** Estado de la descarga del PDF para este documento. */
  estadoDescarga: "pendiente" | "descargado" | "sin_pdf" | "fallido";
}

/** Entrada del log de descargas fallidas, para poder reintentarlas despues. */
export interface DescargaFallida {
  indiceGlobal: number;
  numeroExpediente: string;
  campoLink: string;
  paramUuid: string;
  nombreArchivoPdf: string;
  motivo: string;
  intentos: number;
  ultimoIntento: string; // ISO timestamp
}

/** Filtros de busqueda que se pueden aplicar en el formulario. */
export interface FiltrosBusqueda {
  numeroExpediente?: string;
  administrado?: string;
  unidadFiscalizable?: string;
  /** value del <option> de Sector. "" o undefined = todos los sectores. */
  sector?: string;
  nroResolucionApelacion?: string;
}

/** Resultado de parsear un fragmento <partial-response> de PrimeFaces. */
export interface PartialResponseParsed {
  /** Mapeo id de componente -> HTML interno (contenido del CDATA). */
  updates: Map<string, string>;
  /** ViewState actualizado, si vino en la respuesta. */
  viewState: string | null;
}
