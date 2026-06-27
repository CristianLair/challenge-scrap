/**
 * Logger minimo: escribe a consola (con nivel) y opcionalmente a un archivo.
 * No usamos una libreria externa porque las necesidades son simples y
 * agregar una dependencia mas no se justifica para esto.
 */

import * as fs from "fs";
import * as path from "path";
import { PATHS } from "../config";

type Nivel = "INFO" | "WARN" | "ERROR" | "DEBUG";

function asegurarCarpetaLog(): void {
  const dir = path.dirname(PATHS.logFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function escribirArchivo(linea: string): void {
  try {
    asegurarCarpetaLog();
    fs.appendFileSync(PATHS.logFile, linea + "\n", "utf-8");
  } catch {
    // Si falla escribir el log a disco, no queremos tirar abajo el scraper por eso.
    // Simplemente seguimos: la consola ya tiene la info.
  }
}

function log(nivel: Nivel, mensaje: string): void {
  const timestamp = new Date().toISOString();
  const linea = `[${timestamp}] [${nivel}] ${mensaje}`;

  switch (nivel) {
    case "ERROR":
      console.error(linea);
      break;
    case "WARN":
      console.warn(linea);
      break;
    default:
      console.log(linea);
  }

  escribirArchivo(linea);
}

export const logger = {
  info: (msg: string) => log("INFO", msg),
  warn: (msg: string) => log("WARN", msg),
  error: (msg: string) => log("ERROR", msg),
  debug: (msg: string) => {
    if (process.env.DEBUG) log("DEBUG", msg);
  },
};
