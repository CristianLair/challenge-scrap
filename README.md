# Scraper - Repositorio Digital OEFA (Resoluciones del TFA)

Scraper en TypeScript para extraer las resoluciones del Tribunal de
Fiscalización Ambiental publicadas en el [Repositorio Digital de OEFA](https://publico.oefa.gob.pe/repdig/consulta/consultaTfa.xhtml),
y descargar los PDFs asociados a cada una. Sin Puppeteer, Playwright ni
nada que controle un navegador: todo es axios + cheerio.

## Por qué esto no es un scraper "normal"

El sitio está hecho en JSF con PrimeFaces 6.0, una combinación que es
bastante más vieja que lo que se ve hoy en día y que tiene varias
particularidades que no son obvias hasta que las ves en el Network tab:

- No hay URLs con query params. Buscar, cambiar de página, todo se hace
  con un POST que imita el click de un botón real de la página.
- Cada respuesta trae un token (`javax.faces.ViewState`) que cambia
  constantemente y hay que reenviar en el siguiente request, si no el
  servidor no tiene idea de en qué estado estás.
- Las respuestas a esos POST no son HTML común, son un XML raro de
  PrimeFaces (`<partial-response>`) con el HTML metido adentro de un
  CDATA.
- El ícono para descargar el PDF de cada resolución no es un link a un
  archivo. Es un `onclick="mojarra.jsfcljs(...)"` que dispara otro POST
  con un par de parámetros (un campo que actúa de "botón virtual" y un
  `param_uuid` que identifica el documento).

Todo esto lo fui descubriendo explorando el sitio a mano con DevTools
abierto antes de tocar el código: hice una búsqueda, miré el payload y
la respuesta, paginé, volví a mirar, y así. El resultado de esa
exploración quedó reflejado en `src/http/jsf.ts`, `src/scraper/session.ts`
y `src/download/downloadPdf.ts`.

## Instalación

Node 18+.

```bash
git clone <url-de-este-repo>
cd scraper-oefa-tfa
npm install
```

## Cómo correrlo

```bash
# Todo: todos los sectores, todas las páginas, descarga todos los PDFs
npm run scrape

# Para probar rápido antes de tirar la corrida completa
npm run scrape -- --max-pages=1

# Filtrar por sector (los valores están en src/config.ts -> SECTORES)
npm run scrape -- --sector=1      # 1 = Minería

# Solo bajar los metadatos, sin descargar PDFs
npm run scrape -- --skip-download

# Reintentar solo lo que quedó marcado como fallido la última vez
npm run retry-failed
```

Se pueden combinar flags:

```bash
npm run scrape -- --sector=8 --max-pages=3
```

### Qué genera
Cada PDF se nombra con un índice + el número de expediente + el número
de resolución, para poder cruzarlo fácil con `documentos.json` si hace
falta encontrar uno puntual.

## Algunas decisiones que tomé y por qué

**El filtro por defecto es "todos los sectores".** El desafío pide
recorrer todo el sitio y extraer toda la info disponible, así que el
default no filtra nada (son ~840 registros en total). Dejé `--sector`
y `--max-pages` como flags aparte para no tener que esperar el
recorrido completo cada vez que quiero probar algo en desarrollo.

**La paginación es por offset, no por número de página.** Mirando el
payload real que manda el datatable de PrimeFaces, vi que alcanza con
mandar `dt_first=N` (y `dt_rows=10` fijo) para pedir cualquier bloque
de 10 filas, sin necesidad de simular el click en cada número del
paginador. Así que el loop es simplemente `offset = 0, 10, 20...` hasta
llegar al total que dice el paginador ("Página 1 de 84 (840 registros)").

**La descarga de PDF no asume un solo formato de respuesta.** Como el
link de descarga es un postback raro y no una URL navegable, el código
en `downloadPdf.ts` contempla más de un escenario posible (PDF directo,
HTML con una URL de archivo adentro, sesión vencida) en vez de asumir
que siempre va a venir de la misma forma. Ya lo corrí completo contra
el sitio real con `--max-pages=1` y bajó los 10 PDFs sin problema —
abren bien, son resoluciones reales en PDF. Quedó esa lógica un poco
más defensiva igual, por si en algún momento aparece un caso raro entre
los 840 documentos (años distintos, configuraciones distintas del
backend, ese tipo de cosas).

**Las filas con "Información confidencial" no rompen nada.** Algunas
resoluciones no tienen PDF público — la columna de archivo directamente
dice ese texto en vez de tener un link. El parser las detecta y las
marca con `descarga: null`, sin tratarlas como un error de parsing.

**Sobre el 429.** `retry.ts` hace backoff exponencial (base × 2^intento
+ un poco de jitter, con un tope) y respeta el header `Retry-After` si
el servidor lo manda. Si un documento agota los reintentos, queda
anotado en `failed-downloads.json` con el motivo, y el scraper sigue
con el siguiente sin frenarse. `npm run retry-failed` después reintenta
solo esos, sin tener que volver a recorrer todo el listado.

**Concurrencia y delays.** Las descargas usan `p-limit` para no abrir
más de 3 conexiones a la vez, y hay un delay con jitter antes de cada
descarga y entre páginas, para no mandar requests todos pegados. Los
números están en `src/config.ts` si hace falta ajustarlos.

## Sectores

| value | Sector |
|-------|--------|
| (vacío) | Todos |
| 1 | Minería |
| 2 | Electricidad |
| 3 | Hidrocarburos |
| 8 | Pesquería |
| 9 | Industria |