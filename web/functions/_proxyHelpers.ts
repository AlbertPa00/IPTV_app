export const DEFAULT_IPTV_USER_AGENT = 'VLC/3.0.20 LibVLC/3.0.20';

/**
 * Checks whether a hostname or IP literal targets loopback, private, link-local,
 * CGNAT, or internal metadata endpoints (SSRF protection).
 */
export function isBlockedHost(hostname: string): boolean {
  const raw = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  if (
    raw === 'localhost' ||
    raw === '0.0.0.0' ||
    raw === '::' ||
    raw === '::1' ||
    raw.endsWith('.localhost') ||
    raw.endsWith('.local') ||
    raw.endsWith('.internal') ||
    raw.endsWith('.arpa')
  ) {
    return true;
  }

  // IPv4-mapped IPv6 like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (raw.startsWith('::ffff:')) {
    const mapped = raw.slice('::ffff:'.length);
    if (mapped.includes('.')) {
      return isBlockedHost(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedHost(ipv4);
      }
    }
  }

  // Standard dotted IPv4 check
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0 && octets[2] === 0) return true; // 192.0.0.0/24
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // Single-integer or hex IPv4 bypasses (e.g., 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/.test(raw)) {
    return true;
  }

  // IPv6 ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (raw.includes(':')) {
    const firstHextet = parseInt(raw.split(':')[0] || '0', 16);
    if (!Number.isNaN(firstHextet)) {
      if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
      if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
      if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8
    }
  }

  return false;
}

export function validateUpstreamUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isBlockedHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isSameOriginOrAllowed(
  request: Request,
  requestUrl: URL,
  allowedOriginsEnv?: string,
): boolean {
  const secFetchSite = request.headers.get('Sec-Fetch-Site');
  if (secFetchSite === 'same-origin') {
    return true;
  }

  const allowedExtras = new Set(
    (allowedOriginsEnv ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const origin = request.headers.get('Origin');
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === requestUrl.host) return true;
      if (allowedExtras.has(originUrl.origin.toLowerCase())) return true;
    } catch {
      return false;
    }
    return false;
  }

  const referer = request.headers.get('Referer');
  if (referer) {
    try {
      const refUrl = new URL(referer);
      if (refUrl.host === requestUrl.host) return true;
      if (allowedExtras.has(refUrl.origin.toLowerCase())) return true;
    } catch {
      return false;
    }
    return false;
  }

  // Direct same-site navigation or curl/probe without Origin/Referer when not cross-site
  return secFetchSite !== 'cross-site';
}

export function buildProxyTargetUrl(
  proxyOriginAndPath: string,
  targetUrl: string,
  ua?: string | null,
  ref?: string | null,
): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (ua) params.set('ua', ua);
  if (ref) params.set('ref', ref);
  return `${proxyOriginAndPath}?${params.toString()}`;
}

export function isHlsManifest(urlStr: string, contentType: string | null): boolean {
  const ct = (contentType ?? '').toLowerCase();
  if (
    ct.includes('application/vnd.apple.mpegurl') ||
    ct.includes('application/x-mpegurl') ||
    ct.includes('audio/mpegurl')
  ) {
    return true;
  }
  const cleanUrl = urlStr.split('?')[0].toLowerCase();
  return cleanUrl.endsWith('.m3u8');
}

/**
 * Rewrites all segment, variant playlist, EXT-X-KEY, EXT-X-MAP, and EXT-X-MEDIA URIs
 * inside an HLS manifest so they route through the proxy endpoint.
 */
export function rewriteHlsManifest(
  manifest: string,
  baseUrl: string,
  proxyEndpoint: string,
  ua?: string | null,
  ref?: string | null,
): string {
  const rewriteUri = (rawUri: string): string => {
    const trimmed = rawUri.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('skd:')) {
      return rawUri;
    }
    try {
      const resolved = new URL(trimmed, baseUrl).toString();
      return buildProxyTargetUrl(proxyEndpoint, resolved, ua, ref);
    } catch {
      return rawUri;
    }
  };

  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes inside tags like #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-I-FRAME-STREAM-INF
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewriteUri(uri)}"`);
      }
      return rewriteUri(trimmed);
    })
    .join('\n');
}
