import { searchKey } from '@/core/common/textNormalizer';

export interface XmlTvProgramme {
  channelKey: string;
  channelNameNorm: string;
  title: string;
  description?: string;
  startUtc: number;
  endUtc: number;
  iconUrl?: string;
}

/**
 * Parses XMLTV timestamp "yyyyMMddHHmmss ±HHMM" into UTC milliseconds.
 * Ported from Android's XmlTvDateParser.kt (fast digit parsing without per-call Regex).
 */
export function parseXmlTvUtcMillis(raw: string): number | null {
  const value = raw.trim();
  if (value.length < 14) return null;

  const d2 = (str: string, idx: number): number => {
    const a = str.charCodeAt(idx) - 48;
    const b = str.charCodeAt(idx + 1) - 48;
    if (a < 0 || a > 9 || b < 0 || b > 9) return -1;
    return a * 10 + b;
  };

  const c0 = d2(value, 0);
  const c1 = d2(value, 2);
  const month = d2(value, 4);
  const day = d2(value, 6);
  const hour = d2(value, 8);
  const min = d2(value, 10);
  const sec = d2(value, 12);
  if (c0 < 0 || c1 < 0 || month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) {
    return null;
  }

  const year = c0 * 100 + c1;
  let offsetMinutes = 0;

  const rest = value.slice(14).trim();
  if (rest.length >= 5 && (rest[0] === '+' || rest[0] === '-')) {
    const sign = rest[0] === '-' ? -1 : 1;
    const oh = d2(rest, 1);
    const om = d2(rest, 3);
    if (oh >= 0 && om >= 0) {
      offsetMinutes = sign * (oh * 60 + om);
    }
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, min, sec) - offsetMinutes * 60_000;
  return Number.isNaN(utcMs) ? null : utcMs;
}

function safeCodePoint(cp: number): string {
  return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => safeCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function findOpenTag(buf: string, tag: string): number {
  const needle = `<${tag}`;
  let from = 0;
  while (true) {
    const idx = buf.indexOf(needle, from);
    if (idx === -1) return -1;
    const nextIdx = idx + needle.length;
    if (nextIdx >= buf.length) return -1;
    const ch = buf[nextIdx];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '>' || ch === '/') {
      return idx;
    }
    from = nextIdx;
  }
}

function getAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(attrs);
  if (!m) return undefined;
  return decodeEntities((m[1] ?? m[2] ?? '').trim());
}

function extractFirstTagText(body: string, tagName: string): string | undefined {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(body);
  if (!m) return undefined;
  const cleaned = decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim();
  return cleaned || undefined;
}

/**
 * Chunked streaming XMLTV parser: extracts <channel> display-name mappings and
 * <programme> blocks incrementally without loading a DOM tree in memory.
 */
export async function parseXmlTvStream(
  stream: ReadableStream<Uint8Array>,
  onBatch: (programmes: XmlTvProgramme[]) => Promise<void> | void,
  batchSize = 500,
): Promise<number> {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const names = new Map<string, string>();
  let batch: XmlTvProgramme[] = [];
  let total = 0;

  const flushIfFull = async () => {
    if (batch.length >= batchSize) {
      await onBatch(batch);
      batch = [];
    }
  };

  const processBuffer = async () => {
    // Keep scanning complete <channel ...>...</channel> (or self-closing <channel .../>) and <programme ...>...</programme> blocks
    while (true) {
      const chStart = findOpenTag(buffer, 'channel');
      const prStart = findOpenTag(buffer, 'programme');

      if (chStart === -1 && prStart === -1) {
        // Discard processed prefix safely leaving partial tag at tail
        const lastLt = buffer.lastIndexOf('<');
        buffer = lastLt >= 0 ? buffer.slice(lastLt) : '';
        break;
      }

      if (chStart !== -1 && (prStart === -1 || chStart < prStart)) {
        const gt = buffer.indexOf('>', chStart);
        if (gt === -1) {
          buffer = buffer.slice(chStart);
          break;
        }
        if (buffer[gt - 1] === '/') {
          const id = getAttr(buffer.slice(chStart, gt - 1), 'id');
          if (id) {
            names.set(id, searchKey(id));
          }
          buffer = buffer.slice(gt + 1);
          continue;
        }
        const chEnd = buffer.indexOf('</channel>', gt + 1);
        if (chEnd === -1) {
          buffer = buffer.slice(chStart);
          break;
        }
        const block = buffer.slice(chStart, chEnd + '</channel>'.length);
        buffer = buffer.slice(chEnd + '</channel>'.length);

        const openClose = block.indexOf('>');
        if (openClose > 0) {
          const id = getAttr(block.slice(0, openClose), 'id');
          const display = extractFirstTagText(block, 'display-name');
          if (id) {
            names.set(id, searchKey(display ?? id));
          }
        }
      } else {
        const prEnd = buffer.indexOf('</programme>', prStart);
        if (prEnd === -1) {
          buffer = buffer.slice(prStart);
          break;
        }
        const block = buffer.slice(prStart, prEnd + '</programme>'.length);
        buffer = buffer.slice(prEnd + '</programme>'.length);

        const openClose = block.indexOf('>');
        if (openClose > 0) {
          const header = block.slice(0, openClose);
          const channel = getAttr(header, 'channel');
          const startRaw = getAttr(header, 'start');
          const stopRaw = getAttr(header, 'stop');
          const startUtc = startRaw ? parseXmlTvUtcMillis(startRaw) : null;
          const endUtc = stopRaw ? parseXmlTvUtcMillis(stopRaw) : null;
          const title = extractFirstTagText(block, 'title');

          if (channel && startUtc != null && endUtc != null && endUtc > startUtc && title) {
            const description = extractFirstTagText(block, 'desc');
            const iconMatch = /<icon\b([^>]*)\/?>/i.exec(block);
            const iconUrl = iconMatch ? getAttr(iconMatch[1], 'src') : undefined;
            batch.push({
              channelKey: channel,
              channelNameNorm: names.get(channel) ?? searchKey(channel),
              title,
              description,
              startUtc,
              endUtc,
              iconUrl,
            });
            total++;
            await flushIfFull();
          }
        }
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    await processBuffer();
  }

  buffer += decoder.decode();
  await processBuffer();

  if (batch.length > 0) {
    await onBatch(batch);
  }
  return total;
}
