# CeroCast — IPTV para Android y Web

Reproductor IPTV sencillo, amigable y fácil de navegar. Soporta listas
**M3U/M3U8** (URL o archivo) y **Xtream Codes** (host + usuario + contraseña),
guía EPG (XMLTV) y reproducción en **Android**, **Android TV** y **web**.

> La aplicación es únicamente un reproductor. No incluye, aloja ni distribuye
> contenido: el usuario aporta sus propias listas o credenciales de su proveedor.

## Plataformas

### Android / Android TV

- Catálogo con TV en directo, películas, series, categorías, búsqueda y favoritos.
- Reproductor Media3 con zapping, recuperación automática, pistas, subtítulos,
  relación de aspecto, PiP y controles adaptados a mando/táctil.
- Guía EPG XMLTV con carga en streaming, compresión gzip y vista actual/siguiente.
- Chromecast, descargas, TV Link entre móvil y TV, y sincronización local.

### Web (Cloudflare Pages)

- App React/TypeScript en `web/` con almacenamiento 100% local en IndexedDB.
- Fuentes M3U/M3U8 y Xtream Codes, guía EPG y reproductor HLS/MPEG-TS/DASH.
- Proxy opcional de Cloudflare Pages Functions para streams HTTP o sin CORS,
  con protección SSRF y reescritura de manifiestos HLS.
- Instrucciones de despliegue y desarrollo en [web/README.md](web/README.md).

## Documentación

| Documento | Contenido |
|---|---|
| [docs/01-vision-y-arquitectura.md](docs/01-vision-y-arquitectura.md) | Visión de producto, arquitectura, stack, modelo de datos y ADRs |
| [docs/02-backlog-y-sprints.md](docs/02-backlog-y-sprints.md) | Épicas, roadmap, sprints e historias de usuario |
| [docs/03-calidad-y-riesgos.md](docs/03-calidad-y-riesgos.md) | Estrategia de pruebas, DoR/DoD, riesgos y métricas |
| [PRIVACY_POLICY.md](PRIVACY_POLICY.md) | Política de privacidad |
| [CHANGELOG.md](CHANGELOG.md) | Cambios visibles para el usuario |

## Estructura

- `app/`: composition root y app Android.
- `feature/`: slices de negocio Android (`source`, `catalog`, `series`, `epg`,
  `player`, `cast`, `tvlink`).
- `core/`: infraestructura Android compartida.
- `web/`: versión web independiente para Cloudflare Pages.

## Verificación

Android, en Windows:

```powershell
.\gradlew.bat testDebugUnitTest
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :app:lintDebug
```

Web:

```bash
cd web
npm ci
npm run typecheck
npm run typecheck:functions
npm run test
npm run build
```

La integración continua de GitHub Actions ejecuta ambas verificaciones.
