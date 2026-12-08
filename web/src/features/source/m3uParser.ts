export interface ParsedChannel {
  name: string;
  url: string;
  tvgId?: string;
  tvgName?: string;
  tvgLogo?: string;
  groupTitle?: string;
  tvgCountry?: string;
  tvgLanguage?: string;
  contentType?: string;
  userAgent?: string;
  referrer?: string;
  containerExt?: string;
  sortOrder: number;
}

export interface M3uParseResult {
  epgUrl?: string;
  channels: ParsedChannel[];
}

const ATTR_REGEX = /([\w-]+)="([^"]*)"/g;

function extractName(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      return line.slice(i + 1).trim();
    }
  }
  return '';
}

function parseExtInf(line: string, sortOrder: number): Partial<ParsedChannel> {
  const attrs = parseAttrs(line);
  const name = extractName(line) || attrs['tvg-name']?.trim() || '';
  return {
    name,
    tvgId: attrs['tvg-id'] || undefined,
    tvgName: attrs['tvg-name'] || undefined,
    tvgLogo: attrs['tvg-logo'] || undefined,
    groupTitle: attrs['group-title'] || undefined,
    tvgCountry: attrs['tvg-country'] || undefined,
    tvgLanguage: attrs['tvg-language'] || undefined,
    contentType: attrs['tvg-type'] || attrs['media-type'] || attrs['type'] || undefined,
    sortOrder,
  };
}

function extOf(url: string): string | undefined {
  const clean = url.split('?')[0];
  const lastSlash = clean.lastIndexOf('/');
  const file = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  const dot = file.lastIndexOf('.');
  if (dot < 0) return undefined;
  const ext = file.slice(dot + 1).toLowerCase();
  if (ext.length >= 1 && ext.length <= 4 && /^[a-z0-9]+$/.test(ext)) {
    return ext;
  }
  return undefined;
}

function parseAttrs(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  ATTR_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_REGEX.exec(line)) !== null) {
    attrs[match[1].toLowerCase()] = match[2];
  }
  return attrs;
}

/**
 * Streaming/line-by-line M3U parser matching Android's M3uParser.kt.
 * Supports UTF-8 BOM, #EXTM3U url-tvg/x-tvg-url, #EXTINF attrs, #EXTGRP, #EXTVLCOPT.
 */
export function parseM3uLines(
  lines: Iterable<string>,
  onChannel: (ch: ParsedChannel) => void,
  onEpgUrl?: (url: string) => void,
): void {
  let pending: Partial<ParsedChannel> | null = null;
  let order = 0;
  let firstLine = true;

  for (const raw of lines) {
    let line = raw.trim();
    if (firstLine) {
      firstLine = false;
      if (line.startsWith('\uFEFF')) {
        line = line.slice(1).trim();
      }
    }
    if (!line) continue;

    const upper = line.toUpperCase();
    if (upper.startsWith('#EXTM3U')) {
      const attrs = parseAttrs(line);
      const rawTvg = attrs['url-tvg'] ?? attrs['x-tvg-url'];
      const firstUrl = rawTvg
        ?.split(',')
        .map((s) => s.trim())
        .find((s) => s.length > 0);
      if (firstUrl && onEpgUrl) onEpgUrl(firstUrl);
    } else if (upper.startsWith('#EXTINF')) {
      pending = parseExtInf(line, order++);
    } else if (upper.startsWith('#EXTGRP:')) {
      if (pending) {
        pending.groupTitle = line.slice('#EXTGRP:'.length).trim() || pending.groupTitle;
      }
    } else if (upper.startsWith('#EXTVLCOPT:')) {
      if (pending) {
        const opt = line.slice('#EXTVLCOPT:'.length);
        const optLower = opt.toLowerCase();
        if (optLower.startsWith('http-user-agent=')) {
          pending.userAgent = opt.slice('http-user-agent='.length).trim();
        } else if (optLower.startsWith('http-referrer=')) {
          pending.referrer = opt.slice('http-referrer='.length).trim();
        }
      }
    } else if (line.startsWith('#')) {
      // unknown directive
    } else {
      if (pending && pending.name && line.length > 0) {
        onChannel({
          name: pending.name,
          url: line,
          tvgId: pending.tvgId,
          tvgName: pending.tvgName,
          tvgLogo: pending.tvgLogo,
          groupTitle: pending.groupTitle,
          tvgCountry: pending.tvgCountry,
          tvgLanguage: pending.tvgLanguage,
          contentType: pending.contentType,
          userAgent: pending.userAgent,
          referrer: pending.referrer,
          containerExt: extOf(line),
          sortOrder: pending.sortOrder ?? order,
        });
      }
      pending = null;
    }
  }
}

export function parseM3uText(text: string): M3uParseResult {
  const channels: ParsedChannel[] = [];
  let epgUrl: string | undefined;
  parseM3uLines(
    text.split(/\r?\n/),
    (ch) => channels.push(ch),
    (url) => {
      if (!epgUrl) epgUrl = url;
    },
  );
  return { epgUrl, channels };
}

/**
 * Streams a ReadableStream<Uint8Array> line-by-line so multi-MB M3U playlists
 * don't block or double-allocate huge arrays unnecessarily.
 */
export async function parseM3uStream(
  stream: ReadableStream<Uint8Array>,
  onBatch: (batch: ParsedChannel[]) => Promise<void> | void,
  onEpgUrl?: (url: string) => void,
  batchSize = 1000,
): Promise<number> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let batch: ParsedChannel[] = [];
  let total = 0;

  let pending: Partial<ParsedChannel> | null = null;
  let order = 0;
  let firstLine = true;

  const processLine = (raw: string) => {
    let line = raw.trim();
    if (firstLine) {
      firstLine = false;
      if (line.startsWith('\uFEFF')) line = line.slice(1).trim();
    }
    if (!line) return;
    const upper = line.toUpperCase();
    if (upper.startsWith('#EXTM3U')) {
      const attrs = parseAttrs(line);
      const rawTvg = attrs['url-tvg'] ?? attrs['x-tvg-url'];
      const firstUrl = rawTvg
        ?.split(',')
        .map((s) => s.trim())
        .find((s) => s.length > 0);
      if (firstUrl && onEpgUrl) onEpgUrl(firstUrl);
    } else if (upper.startsWith('#EXTINF')) {
      pending = parseExtInf(line, order++);
    } else if (upper.startsWith('#EXTGRP:')) {
      if (pending) pending.groupTitle = line.slice('#EXTGRP:'.length).trim() || pending.groupTitle;
    } else if (upper.startsWith('#EXTVLCOPT:')) {
      if (pending) {
        const opt = line.slice('#EXTVLCOPT:'.length);
        const optLower = opt.toLowerCase();
        if (optLower.startsWith('http-user-agent=')) {
          pending.userAgent = opt.slice('http-user-agent='.length).trim();
        } else if (optLower.startsWith('http-referrer=')) {
          pending.referrer = opt.slice('http-referrer='.length).trim();
        }
      }
    } else if (!line.startsWith('#')) {
      if (pending && pending.name && line.length > 0) {
        batch.push({
          name: pending.name,
          url: line,
          tvgId: pending.tvgId,
          tvgName: pending.tvgName,
          tvgLogo: pending.tvgLogo,
          groupTitle: pending.groupTitle,
          tvgCountry: pending.tvgCountry,
          tvgLanguage: pending.tvgLanguage,
          contentType: pending.contentType,
          userAgent: pending.userAgent,
          referrer: pending.referrer,
          containerExt: extOf(line),
          sortOrder: pending.sortOrder ?? order,
        });
        total++;
      }
      pending = null;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nlIdx: number;
    while ((nlIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nlIdx);
      buffer = buffer.slice(nlIdx + 1);
      processLine(line);
      if (batch.length >= batchSize) {
        await onBatch(batch);
        batch = [];
      }
    }
  }

  buffer += decoder.decode();
  if (buffer.length > 0) {
    processLine(buffer);
  }
  if (batch.length > 0) {
    await onBatch(batch);
  }
  return total;
}
