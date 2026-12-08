# Guía del repositorio

## Arquitectura

La aplicación Android usa Vertical Slice Architecture como monolito modular.

- `:app`: composition root, navegación y ensamblado del APK.
- `:feature:source`: alta M3U/Xtream y gestión de fuentes.
- `:feature:catalog`: categorías, búsqueda, Paging y favoritos.
- `:feature:series`: ficha de serie, episodios y `player_api` de series.
- `:feature:epg`: parser XMLTV, repositorio de programas y guía.
- `:feature:player`: reproducción Media3 y UI del reproductor. Implementa el
  contrato `PlaybackSession` (`:core:common`, singleton de proceso: player,
  zapping, reconexión y zapping Cast sobreviven a las pantallas; el
  ViewModel del reproductor es sólo un adaptador de UI). Consume el
  contrato `CastController` (`:core:common`) sin conocer el Cast SDK.
- `:feature:cast`: orquestación Chromecast (prober, proxy HTTP, segmentadores
  TS→HLS, sesión FFmpeg, servicio foreground). El `CastPlayer` vive en
  `CastPlayerRuntime` (ámbito de proceso): `CastPlayer.release()` cierra la
  sesión de Chromecast (`endCurrentSession`), así que nunca debe liberarse al
  salir de la pantalla del reproductor.
- `:feature:tvlink`: vinculación móvil ↔ TV en LAN (socket NDJSON propio,
  NSD, PIN, mando, catálogo remoto, handoff, servicio foreground).
- `:core:*`: infraestructura compartida sin lógica de negocio.
- `web/`: versión web independiente en React/TypeScript para Cloudflare Pages;
  almacenamiento local en IndexedDB, parsers M3U/XMLTV propios, reproductor
  HLS/MPEG-TS/DASH y Functions en `web/functions` para el proxy opcional.

Un feature Android no debe depender de otro feature Android. Los slices nuevos se integran desde `:app`.

## Entorno

- JDK 17+ configurado en `JAVA_HOME` (un JRE 8 por defecto rompe el build).
- Android SDK API 37 y Build Tools 36.0.0 (AGP 9.5, Gradle Wrapper 9.8.2).
- AGP 9 lleva Kotlin integrado: NO se aplica el plugin
  `org.jetbrains.kotlin.android` en los módulos. La versión de Kotlin la
  fija el catálogo (plugins compose/serialization, hoy 2.4.21 + KSP 2.3.13).
- Configurar `ANDROID_HOME`/`ANDROID_SDK_ROOT` o crear `local.properties`
  (no se versiona) con la ruta local del SDK:

```properties
sdk.dir=C:\\ruta\\local\\Android\\Sdk
```

## Verificación

En Windows:

```powershell
.\gradlew.bat testDebugUnitTest
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :app:lintDebug
```

En Linux/macOS:

```bash
./gradlew testDebugUnitTest
./gradlew :app:assembleDebug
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

Los mismos comandos se ejecutan en `.github/workflows/ci.yml`.

## Commits y changelog

- Al hacer commit con cambios visibles para el usuario (features, UX,
  correcciones), actualizar `CHANGELOG.md` en el mismo commit: entrada bajo
  `Unreleased` si aún no hay versión en curso, o bajo la versión que se esté
  preparando. Las entradas describen el cambio orientado a usuario.
- Al preparar una release para Play: bump de `versionCode`/`versionName` en
  `app/build.gradle.kts`, mover las entradas de `Unreleased` a la nueva
  versión con su fecha, y generar el AAB firmado con
  `.\gradlew.bat :app:bundleRelease` (firma vía `keystore.properties`,
  fuera del repo).
