import { type ProxyMode, usePrefsStore } from '../common/prefs';

export type NetworkErrorKind =
  | 'MIXED_CONTENT'
  | 'CORS_OR_NETWORK'
  | 'HTTP'
  | 'CODEC'
  | 'FORMAT'
  | 'GENERIC';

export interface ProxyResolveOptions {
  userAgent?: string | null;
  referrer?: string | null;
  forceProxy?: boolean;
  modeOverride?: ProxyMode;
}

let cachedCfProbe: boolean | null = null;
let inflightProbe: Promise<boolean> | null = null;

/**
 * Probes once whether /api/proxy (Cloudflare Pages Function) is live on the current origin.
 */
export async function probeCfProxy(): Promise<boolean> {
  if (cachedCfProbe !== null) return cachedCfProbe;
  if (inflightProbe) return inflightProbe;
  if (typeof window === 'undefined') return false;

  inflightProbe = (async () => {
    try {
      const res = await fetch('/api/proxy', { method: 'GET' });
      if (!res.ok) {
        cachedCfProbe = false;
        return false;
      }
      const ct = res.headers.get('content-type') ?? '';
      if (!ct.includes('application/json')) {
        // Static SPA fallback returns index.html with 200 OK
        cachedCfProbe = false;
        return false;
      }
      const data = (await res.json()) as { ok?: boolean };
      cachedCfProbe = Boolean(data.ok);
      return cachedCfProbe;
    } catch {
      cachedCfProbe = false;
      return false;
    } finally {
      inflightProbe = null;
    }
  })();

  return inflightProbe;
}

export function isCfProxyKnownAvailable(): boolean {
  return cachedCfProbe === true;
}

export function isMixedContentUrl(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'https:' && targetUrl.trim().toLowerCase().startsWith('http://');
}

export function buildCfProxyUrl(
  targetUrl: string,
  userAgent?: string | null,
  referrer?: string | null,
): string {
  const params = new URLSearchParams();
  params.set('url', targetUrl);
  if (userAgent) params.set('ua', userAgent);
  if (referrer) params.set('ref', referrer);
  return `/api/proxy?${params.toString()}`;
}

export function buildCustomProxyUrl(template: string, targetUrl: string): string {
  const trimmed = template.trim();
  if (!trimmed) return targetUrl;
  if (trimmed.includes('{url}')) {
    return trimmed.replaceAll('{url}', encodeURIComponent(targetUrl));
  }
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}url=${encodeURIComponent(targetUrl)}`;
}

export function resolveStreamUrl(targetUrl: string, opts: ProxyResolveOptions = {}): string {
  const clean = targetUrl.trim();
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    return clean;
  }

  const prefs = usePrefsStore.getState();
  const mode = opts.modeOverride ?? prefs.proxyMode;
  const customTpl = prefs.customProxyTemplate.trim();

  if (mode === 'direct' && !opts.forceProxy) {
    return clean;
  }

  if (mode === 'custom' && customTpl) {
    return buildCustomProxyUrl(customTpl, clean);
  }

  if (mode === 'cf') {
    return buildCfProxyUrl(clean, opts.userAgent, opts.referrer);
  }

  if (opts.forceProxy) {
    if (cachedCfProbe === true) {
      return buildCfProxyUrl(clean, opts.userAgent, opts.referrer);
    }
    if (customTpl) {
      return buildCustomProxyUrl(customTpl, clean);
    }
    return buildCfProxyUrl(clean, opts.userAgent, opts.referrer);
  }

  // Auto mode: avoid mixed-content failure proactively when running on HTTPS & proxy exists
  if (isMixedContentUrl(clean)) {
    if (cachedCfProbe === true) {
      return buildCfProxyUrl(clean, opts.userAgent, opts.referrer);
    }
    if (customTpl) {
      return buildCustomProxyUrl(customTpl, clean);
    }
  }

  return clean;
}

/**
 * Fetches a remote resource respecting proxyMode. In 'auto' mode, tries direct first
 * (unless Mixed Content requires proxy immediately) and falls back to /api/proxy or custom proxy on network/CORS error.
 */
export async function smartFetch(
  targetUrl: string,
  opts: ProxyResolveOptions & { signal?: AbortSignal } = {},
): Promise<Response> {
  const prefs = usePrefsStore.getState();
  const mode = opts.modeOverride ?? prefs.proxyMode;
  const customTpl = prefs.customProxyTemplate.trim();

  if (mode === 'cf') {
    return fetch(buildCfProxyUrl(targetUrl, opts.userAgent, opts.referrer), { signal: opts.signal });
  }

  if (mode === 'custom' && customTpl) {
    return fetch(buildCustomProxyUrl(customTpl, targetUrl), { signal: opts.signal });
  }

  if (mode === 'direct' && !opts.forceProxy) {
    return fetch(targetUrl, { signal: opts.signal });
  }

  const resolveAutoProxy = async (): Promise<string | null> => {
    if (await probeCfProxy()) {
      return buildCfProxyUrl(targetUrl, opts.userAgent, opts.referrer);
    }
    return customTpl ? buildCustomProxyUrl(customTpl, targetUrl) : null;
  };

  if (opts.forceProxy) {
    const proxyUrl = (await resolveAutoProxy()) ?? buildCfProxyUrl(targetUrl, opts.userAgent, opts.referrer);
    return fetch(proxyUrl, { signal: opts.signal });
  }

  // Auto mode
  if (isMixedContentUrl(targetUrl)) {
    const proxyUrl = await resolveAutoProxy();
    if (proxyUrl) {
      return fetch(proxyUrl, { signal: opts.signal });
    }
  }

  try {
    const directRes = await fetch(targetUrl, { signal: opts.signal });
    if (directRes.ok) return directRes;
    // Some IPTV panels return 403/401 to browser User-Agent but succeed via proxy with VLC UA
    if (directRes.status === 403 || directRes.status === 401) {
      const proxyUrl = await resolveAutoProxy();
      if (proxyUrl) {
        return fetch(proxyUrl, { signal: opts.signal });
      }
    }
    return directRes;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const proxyUrl = await resolveAutoProxy();
    if (proxyUrl) {
      return fetch(proxyUrl, { signal: opts.signal });
    }
    throw err;
  }
}

export function classifyNetworkFailure(targetUrl: string, httpStatus?: number | null): NetworkErrorKind {
  if (httpStatus && httpStatus >= 400) return 'HTTP';
  if (isMixedContentUrl(targetUrl)) return 'MIXED_CONTENT';
  return 'CORS_OR_NETWORK';
}
