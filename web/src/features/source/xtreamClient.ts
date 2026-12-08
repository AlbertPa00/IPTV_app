import { smartFetch } from '@/core/network/proxyUrl';

export interface XtreamCategoryDto {
  category_id: string;
  category_name: string;
}

export interface XtreamLiveStreamDto {
  num?: number;
  name?: string;
  stream_id?: number;
  stream_icon?: string;
  epg_channel_id?: string;
  category_id?: string;
}

export interface XtreamAuthResponse {
  user_info?: {
    auth?: number | string;
    status?: string;
    exp_date?: string | null;
  };
  server_info?: {
    url?: string;
    port?: string;
    https_port?: string;
    server_protocol?: string;
  };
}

export function normalizeXtreamBaseUrl(rawServer: string): {
  baseUrl: string;
  scheme: string;
  host: string;
  port: number;
} {
  let trimmed = rawServer.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    trimmed = `http://${trimmed}`;
  }
  const parsed = new URL(trimmed);
  const scheme = parsed.protocol.replace(':', '');
  const port = parsed.port ? Number(parsed.port) : scheme === 'https' ? 443 : 80;
  const basePath = parsed.pathname.replace(/\/+$/, '');
  const baseUrl = `${scheme}://${parsed.host}${basePath}`;
  return { baseUrl, scheme, host: parsed.hostname, port };
}

export function buildXtreamApiUrl(
  baseUrl: string,
  username: string,
  password: string,
  action?: string,
): string {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/player_api.php`);
  url.searchParams.set('username', username);
  url.searchParams.set('password', password);
  if (action) url.searchParams.set('action', action);
  return url.toString();
}

export function buildXtreamXmltvUrl(baseUrl: string, username: string, password: string): string {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/xmltv.php`);
  url.searchParams.set('username', username);
  url.searchParams.set('password', password);
  return url.toString();
}

export function buildXtreamLiveStreamUrl(
  baseUrl: string,
  username: string,
  password: string,
  streamId: number | string,
  ext = 'm3u8',
): string {
  return `${baseUrl.replace(/\/+$/, '')}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${streamId}.${ext}`;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await smartFetch(url, { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function authenticateXtream(
  baseUrl: string,
  username: string,
  password: string,
  signal?: AbortSignal,
): Promise<XtreamAuthResponse> {
  const data = await fetchJson<XtreamAuthResponse>(buildXtreamApiUrl(baseUrl, username, password), signal);
  const auth = data?.user_info?.auth;
  if (auth !== 1 && auth !== '1') {
    throw new Error('INVALID_CREDENTIALS');
  }
  const status = (data?.user_info?.status ?? '').toLowerCase();
  if (status && status !== 'active') {
    throw new Error(`ACCOUNT_INACTIVE:${status}`);
  }
  return data;
}

export async function fetchXtreamLiveCategories(
  baseUrl: string,
  username: string,
  password: string,
  signal?: AbortSignal,
): Promise<XtreamCategoryDto[]> {
  return fetchJson<XtreamCategoryDto[]>(
    buildXtreamApiUrl(baseUrl, username, password, 'get_live_categories'),
    signal,
  );
}

export async function fetchXtreamLiveStreams(
  baseUrl: string,
  username: string,
  password: string,
  signal?: AbortSignal,
): Promise<XtreamLiveStreamDto[]> {
  return fetchJson<XtreamLiveStreamDto[]>(
    buildXtreamApiUrl(baseUrl, username, password, 'get_live_streams'),
    signal,
  );
}
