/**
 * Cliente HTTP base. Usa un cookie jar para persistir JSESSIONID entre
 * requests, igual que haria un navegador real.
 *
 * No usamos browser automation (Puppeteer/Playwright/Selenium) por
 * requisito del desafio: esto es axios + cheerio puro.
 */

import axios, { AxiosInstance } from "axios";
import { wrapper } from "axios-cookiejar-support";
import { CookieJar } from "tough-cookie";
import { DEFAULT_HEADERS, CONFIG } from "../config";

export function crearCliente(): AxiosInstance {
  const jar = new CookieJar();

  const client = wrapper(
    axios.create({
      jar,
      withCredentials: true,
      timeout: CONFIG.timeoutMs,
      headers: DEFAULT_HEADERS,
      // No seguimos redirects automaticamente para el caso de descarga de PDF:
      // queremos poder inspeccionar el Content-Type de la respuesta intermedia
      // si el servidor decide redirigir en vez de devolver el binario directo.
      maxRedirects: 5,
      validateStatus: () => true, // manejamos nosotros los codigos de estado (incluido 429)
    })
  );

  return client;
}
