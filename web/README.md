# CeroCast Web (Cloudflare Pages)

Focused client-side IPTV web player built for **Cloudflare Pages**, matching CeroCast's dark-cinema UI (`#08090B` / `#15171B` / `#DC2626`) and domain logic.

## Features

- **100% client-side storage & parsing**: Sources, categories, channels, favourites, custom names, hidden channels, and XMLTV EPG programmes live locally in IndexedDB (Dexie).
- **M3U / M3U8 & Xtream Codes**: Streaming M3U parser (supports `#EXTGRP`, `#EXTVLCOPT` UA/Referer, local file drag-and-drop, and built-in `iptv-org` demo presets) plus Xtream `player_api.php` Live TV sync.
- **EPG Guide**: Streaming XMLTV parser (`.xml` and gzip `.xml.gz` via `DecompressionStream`) with Now & Next guide, programme search, and live progress bars.
- **Resilient Multi-Engine Player**: Persistent singleton `PlaybackSession` (audio/video continues in the mini-player while browsing), `hls.js` + lazy-loaded `mpegts.js` & `dashjs`, buffer profiles (`Auto` / `Low` / `High`), stall watchdog, exponential backoff reconnect, track selector, aspect ratio toggle, sleep timer, PiP, Media Session API, and keyboard/TV hotkeys (`↑/↓` zap, `0-9` direct channel number, `←` channel rail, `→`/`i` programme info, `r` recall, `a` aspect, `f` fullscreen, `p` PiP).
- **Cloudflare Pages Proxy (`functions/api/proxy.ts`)**: Optional hardened edge proxy so real-world `http://` or non-CORS IPTV lists play directly from the HTTPS web page, with SSRF protection, same-origin checks, and HLS manifest rewriting.

## Cloudflare Deployment

### Workers (git-connected, current setup)

`wrangler.jsonc` ships an explicit Worker config: static `dist/` assets plus
`worker/index.ts`, which serves the SPA and routes `/api/*` to the same proxy
logic as the Pages Function (`functions/api/proxy.ts`). This bypasses
wrangler's framework autoconfig, so no Vite version requirement applies.

1. Create a Cloudflare Worker connected to this repository.
2. Configure build settings:
   - **Root directory**: `web`
   - **Build command**: `npm ci && npm run build`
   - **Deploy command**: `npx wrangler deploy`
   - The Worker name in `wrangler.jsonc` (`iptv-app`) must match the project name.

### Pages (alternative)

1. Create a Cloudflare Pages project connected to this repository.
2. Configure build settings:
   - **Root directory**: `web`
   - **Build command**: `npm ci && npm run build`
   - **Build output directory**: `dist`
3. The `functions/` directory deploys automatically as Pages Functions
   (`/api/proxy`); `worker/` and `wrangler.jsonc` are ignored by Pages.

### Environment variables (either target)

- `PROXY_ENABLED`: defaults to enabled (`"true"`). Set to `"false"` to run strictly static/direct-only.
- `ALLOWED_ORIGINS`: optional comma-separated list of extra allowed origins (same-origin requests are always allowed).

## Local Development

```bash
cd web
npm ci
npm run dev
```

Verification commands:

```bash
npm run typecheck
npm run typecheck:functions
npm run test
npm run build
```
