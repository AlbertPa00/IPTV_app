import { useVirtualizer } from '@tanstack/react-virtual';
import { useLiveQuery } from 'dexie-react-hooks';
import { Calendar, Play, RefreshCw, Search, Star, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/core/common/i18n';
import { searchKey } from '@/core/common/textNormalizer';
import { ChannelLogo } from '@/core/designsystem/ChannelLogo';
import { ProgramProgressBar } from '@/core/designsystem/ProgramProgressBar';
import { type ChannelRecord, db } from '@/core/storage/db';
import { playbackController } from '@/features/player/playbackSession';
import {
  loadNowNextMap,
  type NowNextProgramme,
  syncActiveSourceEpg,
  syncEpgFromFile,
} from './epgRepository';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export function GuideView() {
  const tr = useT();
  const activeSource = useLiveQuery(() => db.sources.where('isActive').equals(1).first(), []);
  const liveChannels = useLiveQuery(
    async () => {
      if (!activeSource?.id) return [] as ChannelRecord[];
      return db.channels
        .where('sourceId')
        .equals(activeSource.id)
        .filter((c) => c.kind === 'LIVE' && c.hidden !== 1)
        .toArray();
    },
    [activeSource?.id],
    [] as ChannelRecord[],
  );

  const [nowNext, setNowNext] = useState<Map<number, NowNextProgramme>>(new Map());
  const [favOnly, setFavOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [customEpgUrl, setCustomEpgUrl] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshGuideMap = async () => {
    if (!activeSource?.id) {
      setNowNext(new Map());
      return;
    }
    const map = await loadNowNextMap(activeSource.id, liveChannels);
    setNowNext(map);
  };

  useEffect(() => {
    if (!activeSource?.id || liveChannels.length === 0) {
      setNowNext(new Map());
      return;
    }
    let cancelled = false;
    void loadNowNextMap(activeSource.id, liveChannels).then((map) => {
      if (!cancelled) setNowNext(map);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSource?.id, liveChannels]);

  useEffect(() => {
    setCustomEpgUrl(activeSource?.epgUrl ?? '');
  }, [activeSource?.id, activeSource?.epgUrl]);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setErrorMsg(null);
    setImportedCount(0);
    try {
      const total = await syncActiveSourceEpg(customEpgUrl, (n) => setImportedCount(n));
      setImportedCount(total);
      await refreshGuideMap();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(msg === 'NO_EPG_URL' ? tr('noGuideBody') : tr('errNetworkFetch'));
    } finally {
      setSyncing(false);
    }
  };

  const handleUploadFile = async (file: File) => {
    if (syncing) return;
    setSyncing(true);
    setErrorMsg(null);
    setImportedCount(0);
    try {
      const total = await syncEpgFromFile(file, (n) => setImportedCount(n));
      setImportedCount(total);
      await refreshGuideMap();
    } catch {
      setErrorMsg(tr('errGeneric'));
    } finally {
      setSyncing(false);
    }
  };

  const rows = useMemo(() => {
    const qNorm = searchKey(query);
    return liveChannels
      .filter((ch) => {
        if (favOnly && ch.isFavorite !== 1) return false;
        if (!qNorm) return true;
        if (ch.nameNorm.includes(qNorm)) return true;
        const slot = ch.id ? nowNext.get(ch.id) : undefined;
        const curMatch = slot?.current && searchKey(slot.current.title).includes(qNorm);
        const nextMatch = slot?.next && searchKey(slot.next.title).includes(qNorm);
        return Boolean(curMatch || nextMatch);
      })
      .sort((a, b) => (a.customOrder ?? a.sortOrder) - (b.customOrder ?? b.sortOrder));
  }, [liveChannels, favOnly, query, nowNext]);

  const listRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 96,
    overscan: 6,
  });

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 md:px-6 pt-4 pb-3 border-b border-white/10 space-y-3 bg-cinema-black">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-white">{tr('navGuide')}</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFavOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                favOnly ? 'bg-carmine text-white' : 'bg-graphite text-muted-text border border-white/10'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              {tr('favorites')}
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={syncing || !activeSource}
              className="inline-flex items-center gap-1.5 rounded-xl bg-graphite hover:bg-graphite-light border border-white/10 px-3 py-1.5 text-xs text-white transition disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {tr('uploadEpgFile')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xml,.gz"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUploadFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing || !activeSource}
              className="inline-flex items-center gap-1.5 rounded-xl bg-carmine hover:bg-red-500 px-3.5 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {tr('syncEpg')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-muted-text absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr('searchGuide')}
              className="w-full rounded-xl bg-graphite border border-white/10 pl-10 pr-8 py-2 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-text hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <input
            type="url"
            value={customEpgUrl}
            onChange={(e) => setCustomEpgUrl(e.target.value)}
            placeholder={tr('epgUrlPlaceholder')}
            className="w-full rounded-xl bg-graphite border border-white/10 px-3.5 py-2 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
          />
        </div>

        {syncing && importedCount !== null && (
          <p className="text-xs text-muted-text">
            {tr('syncEpg')}: {importedCount}
          </p>
        )}
        {errorMsg && (
          <div className="rounded-xl bg-carmine-container/60 border border-carmine/50 px-3 py-2 text-xs text-error-dark">
            {errorMsg}
          </div>
        )}
      </div>

      {nowNext.size === 0 && !syncing ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <Calendar className="w-10 h-10 text-muted-text" />
          <h2 className="text-base font-semibold text-white">{tr('noGuideData')}</h2>
          <p className="text-sm text-muted-text max-w-md">{tr('noGuideBody')}</p>
        </div>
      ) : (
        <div ref={listRef} className="flex-1 overflow-y-auto px-3 md:px-6 py-2 pb-28 md:pb-6">
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const ch = rows[vRow.index];
              const slot = ch.id ? nowNext.get(ch.id) : undefined;
              return (
                <div
                  key={ch.id ?? vRow.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className="py-1"
                >
                  <button
                    type="button"
                    onClick={() => void playbackController.playChannel(ch)}
                    className="w-full h-full rounded-xl bg-graphite/80 hover:bg-graphite-light border border-white/5 px-3.5 flex items-center gap-3.5 text-left transition"
                  >
                    <ChannelLogo src={ch.logoUrl} name={ch.name} />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm text-white truncate">{ch.name}</span>
                        <Play className="w-3.5 h-3.5 text-muted-text shrink-0" />
                      </div>
                      {slot?.current ? (
                        <div className="space-y-1">
                          <div className="text-xs text-white/90 truncate">
                            <span className="text-carmine font-medium">{tr('nowLabel')}:</span>{' '}
                            {timeFmt.format(slot.current.startUtc)}–{timeFmt.format(slot.current.endUtc)} ·{' '}
                            {slot.current.title}
                          </div>
                          <ProgramProgressBar startUtc={slot.current.startUtc} endUtc={slot.current.endUtc} />
                        </div>
                      ) : (
                        <p className="text-xs text-outline-subtle truncate">—</p>
                      )}
                      {slot?.next && (
                        <p className="text-xs text-muted-text truncate">
                          <span className="text-outline-subtle">{tr('nextLabel')}:</span>{' '}
                          {timeFmt.format(slot.next.startUtc)} · {slot.next.title}
                        </p>
                      )}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
