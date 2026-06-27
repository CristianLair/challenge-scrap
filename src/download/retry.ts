/**
 * Retry generico con backoff exponencial, pensado especificamente
 * para el error 429 (Too Many Requests) que puede devolver el
 * servidor al descargar PDFs, segun pide el desafio:
 *
 *  - Detectar el 429.
 *  - Reintentar con backoff exponencial.
 *  - Seguir con el siguiente documento si persiste el fallo.
 *  - Registrar que documentos fallaron, para reintentar despues.
 */

import { CONFIG } from "../config";
import { sleep, jitter } from "../utils/helpers";
import { logger } from "../utils/logger";

/** Error custom para distinguir "hay que reintentar" de un error definitivo. */
export class ErrorReintentable extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    /** Valor del header Retry-After en segundos, si el servidor lo mando. */
    public readonly retryAfterSegundos?: number
  ) {
    super(message);
    this.name = "ErrorReintentable";
  }
}

/** Calcula el delay de backoff exponencial, respetando Retry-After si vino. */
function calcularDelay(intento: number, retryAfterSegundos?: number): number {
  if (retryAfterSegundos && retryAfterSegundos > 0) {
    return retryAfterSegundos * 1000;
  }
  const exponencial = CONFIG.backoffBaseMs * Math.pow(2, intento);
  return Math.min(exponencial + jitter(), CONFIG.backoffMaxMs);
}

/**
 * Ejecuta `fn` con reintentos ante ErrorReintentable.
 * Si se agotan los intentos, relanza el ultimo error (quien llama decide
 * que hacer: loguear como fallido y seguir con el siguiente documento).
 */
export async function conReintentos<T>(
  fn: () => Promise<T>,
  contexto: string,
  maxReintentos: number = CONFIG.maxReintentos
): Promise<T> {
  let ultimoError: unknown;

  for (let intento = 0; intento <= maxReintentos; intento++) {
    try {
      return await fn();
    } catch (err) {
      ultimoError = err;

      if (!(err instanceof ErrorReintentable)) {
        // Error no recuperable (ej. parsing invalido, 404 real): no reintentamos.
        throw err;
      }

      if (intento === maxReintentos) {
        logger.error(
          `${contexto}: se agotaron los ${maxReintentos} reintentos. Ultimo error: ${err.message}`
        );
        break;
      }

      const delay = calcularDelay(intento, err.retryAfterSegundos);

      logger.warn(
        `${contexto}: intento ${intento + 1}/${maxReintentos + 1} fallo (${err.message}). ` +
          `Reintentando en ${delay}ms...`
      );

      await sleep(delay);
    }
  }

  throw ultimoError;
}
