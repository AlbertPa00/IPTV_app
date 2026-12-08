import {
  DEFAULT_IPTV_USER_AGENT,
  isHlsManifest,
  isSameOriginOrAllowed,
  rewriteHlsManifest,
  validateUpstreamUrl,
} from '../_proxyHelpers';

export interface ProxyEnv {
  PROXY_ENABLED?: string;
  ALLOWED_ORIGINS?: string;
}

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function corsHeaders(request: Request, allowOrigin: boolean): Record<string, string> {
  const base: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type, Accept-Ranges',
    Vary: 'Origin',
  };
  const origin = request.headers.get('Origin');
  if (allowOrigin && origin) {
    base['Access-Control-Allow-Origin'] = origin;
  }
  return base;
}

async function readBoundedText(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!body) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

export async function handleProxyRequest(request: Request, env: ProxyEnv): Promise<Response> {
  const reqUrl = new URL(request.url);
  const originAllowed = isSameOriginOrAllowed(request, reqUrl, env.ALLOWED_ORIGINS);
  const cors = corsHeaders(request, originAllowed);

  if (!originAllowed) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  if (env.PROXY_ENABLED === 'false') {
    return new Response(JSON.stringify({ error: 'Proxy disabled' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  const rawTarget = reqUrl.searchParams.get('url');
  if (!rawTarget) {
    return new Response(JSON.stringify({ ok: true, proxy: 'cerocast-pages' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  const targetUrl = validateUpstreamUrl(rawTarget);
  if (!targetUrl) {
    return new Response(JSON.stringify({ error: 'Invalid or blocked target URL' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }

  const ua = reqUrl.searchParams.get('ua')?.trim() || DEFAULT_IPTV_USER_AGENT;
  const ref = reqUrl.searchParams.get('ref')?.trim() || null;

  const headers = new Headers();
  headers.set('User-Agent', ua);
  if (ref) headers.set('Referer', ref);
  const range = request.headers.get('Range');
  if (range) headers.set('Range', range);
  const accept = request.headers.get('Accept');
  if (accept) headers.set('Accept', accept);

  try {
    let currentUrl = targetUrl.toString();
    let upstream: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(currentUrl, {
        method: request.method,
        headers,
        redirect: 'manual',
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('Location');
        if (!location) {
          upstream = res;
          break;
        }
        if (hop === MAX_REDIRECTS) {
          return new Response(JSON.stringify({ error: 'Too many redirects' }), {
            status: 502,
            headers: { 'Content-Type': 'application/json', ...cors },
          });
        }
        let nextParsed: URL | null = null;
        try {
          nextParsed = validateUpstreamUrl(new URL(location, currentUrl).toString());
        } catch {
          nextParsed = null;
        }
        if (!nextParsed) {
          return new Response(JSON.stringify({ error: 'Redirect target blocked' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json', ...cors },
          });
        }
        currentUrl = nextParsed.toString();
        continue;
      }

      upstream = res;
      break;
    }

    if (!upstream) {
      return new Response(JSON.stringify({ error: 'Upstream fetch failed' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...cors },
      });
    }

    const finalUrl = currentUrl;
    const contentType = upstream.headers.get('Content-Type');
    if (request.method === 'GET' && upstream.ok && isHlsManifest(finalUrl, contentType)) {
      const contentLength = Number(upstream.headers.get('Content-Length') ?? '0');
      if (contentLength > MAX_MANIFEST_BYTES) {
        await upstream.body?.cancel();
        return new Response(JSON.stringify({ error: 'Manifest too large' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json', ...cors },
        });
      }
      const text = await readBoundedText(upstream.body, MAX_MANIFEST_BYTES);
      if (text === null) {
        return new Response(JSON.stringify({ error: 'Manifest too large' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json', ...cors },
        });
      }
      const proxyEndpoint = `${reqUrl.origin}${reqUrl.pathname}`;
      const rewritten = rewriteHlsManifest(text, finalUrl, proxyEndpoint, ua === DEFAULT_IPTV_USER_AGENT ? null : ua, ref);
      return new Response(rewritten, {
        status: upstream.status,
        headers: {
          'Content-Type': contentType || 'application/vnd.apple.mpegurl',
          'Cache-Control': 'no-store',
          ...cors,
        },
      });
    }

    const outHeaders = new Headers(cors);
    const forwardKeys = upstream.headers.has('Content-Encoding')
      ? ['Content-Type', 'Content-Range', 'Accept-Ranges']
      : ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'];
    for (const key of forwardKeys) {
      const val = upstream.headers.get(key);
      if (val) outHeaders.set(key, val);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream fetch failed';
    return new Response(JSON.stringify({ error: message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...cors },
    });
  }
}

export const onRequest: PagesFunction<ProxyEnv> = (context) =>
  handleProxyRequest(context.request, context.env);
