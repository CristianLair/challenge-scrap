/** Guarda y carga los metadatos de documentos en JSON. */

import * as fs from "fs";
import * as path from "path";
import { Documento } from "../types";
import { PATHS } from "../config";
import { logger } from "../utils/logger";

function asegurarCarpeta(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function guardarDocumentos(documentos: Documento[]): void {
  asegurarCarpeta(path.dirname(PATHS.documentosJson));
  fs.writeFileSync(PATHS.documentosJson, JSON.stringify(documentos, null, 2), "utf-8");
  logger.info(`Metadatos de ${documentos.length} documentos guardados en ${PATHS.documentosJson}`);
}

export function cargarDocumentos(): Documento[] {
  if (!fs.existsSync(PATHS.documentosJson)) {
    return [];
  }
  const contenido = fs.readFileSync(PATHS.documentosJson, "utf-8");
  return JSON.parse(contenido) as Documento[];
}
