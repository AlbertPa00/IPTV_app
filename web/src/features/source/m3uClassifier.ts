import { searchKey } from '@/core/common/textNormalizer';
import type { ContentKind } from '@/core/storage/db';
import type { ParsedChannel } from './m3uParser';

const EPISODE_PATTERN = /(?:[st]\d{1,2}\s*[ex]\d{1,3}|\b\d{1,2}x\d{1,3}\b)/i;

const LIVE_TYPES = new Set(['live', 'tv', 'channel']);
const VOD_TYPES = new Set(['movie', 'vod', 'film', 'cine', 'cinema']);
const SERIES_TYPES = new Set(['series', 'serie', 'episode', 'episodio', 'show', 'tvshow', 'tv show']);

const VOD_MARKERS = ['vod', 'movie', 'pelicula', 'peliculas', 'film', 'filmes', 'cine', 'cinema', 'estrenos', 'video club'];
// Note: "serie" alone is excluded because "Serie A/B" is live football in many playlists.
const SERIES_MARKERS = ['series', 'temporada', 'temporadas', 'tv shows', 'tvshows', 'episodios', 'miniseries', 'serien'];

/**
 * Exact port of Android's M3uContentClassifier.kt.
 */
export function classifyChannel(channel: Pick<ParsedChannel, 'contentType' | 'url' | 'name' | 'groupTitle'>): ContentKind {
  const explicitType = searchKey(channel.contentType ?? '');
  if (SERIES_TYPES.has(explicitType)) return 'SERIES';
  if (VOD_TYPES.has(explicitType)) return 'VOD';
  if (LIVE_TYPES.has(explicitType)) return 'LIVE';

  const url = channel.url.toLowerCase();
  if (url.includes('/series/')) return 'SERIES';
  if (url.includes('/movie/') || url.includes('/vod/')) return 'VOD';

  if (EPISODE_PATTERN.test(channel.name)) return 'SERIES';

  const group = searchKey(channel.groupTitle ?? '');
  if (SERIES_MARKERS.some((m) => group.includes(m))) return 'SERIES';
  if (VOD_MARKERS.some((m) => group.includes(m))) return 'VOD';

  return 'LIVE';
}
