/** Utilidades chicas y sin dependencias, usadas en varios modulos. */

/** Duerme N milisegundos. Base de cualquier delay/retry del proyecto. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Jitter aleatorio en ms, para que los reintentos de distintos workers no se sincronicen. */
export function jitter(maxMs: number = 300): number {
  return Math.floor(Math.random() * maxMs);
}

/**
 * Convierte un string arbitrario en un nombre de archivo seguro:
 * sin barras, espacios raros, ni caracteres invalidos en filesystems comunes.
 */
export function sanitizarNombreArchivo(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // quita tildes
    .replace(/[/\\?%*:|"<>]/g, "-") // caracteres invalidos en nombres de archivo
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^-+|-+$/g, "")
    .trim();
}

/** Arma un nombre de archivo descriptivo para el PDF de una resolucion. */
export function nombreArchivoPdf(
  indiceGlobal: number,
  numeroExpediente: string,
  nroResolucionApelacion: string
): string {
  const indice = String(indiceGlobal + 1).padStart(4, "0");
  const expediente = sanitizarNombreArchivo(numeroExpediente || "sin-expediente");
  const resolucion = sanitizarNombreArchivo(nroResolucionApelacion || "sin-resolucion");
  return `${indice}_${expediente}_${resolucion}.pdf`;
}
