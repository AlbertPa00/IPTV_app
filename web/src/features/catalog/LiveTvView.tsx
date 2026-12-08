import { useVirtualizer } from '@tanstack/react-virtual';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronDown,
  Copy,
  EyeOff,
  MoreVertical,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/core/common/i18n';
import { searchKey } from '@/core/common/textNormalizer';
import { ChannelLogo } from '@/core/designsystem/ChannelLogo';
import { ProgramProgressBar } from '@/core/designsystem/ProgramProgressBar';
import { type CategoryRecord, type ChannelRecord, type ContentKind, db } from '@/core/storage/db';
import { loadNowNextMap, type NowNextProgramme } from '@/features/epg/epgRepository';
import { playbackController, usePlaybackStore } from '@/features/player/playbackSession';
import { resyncSource } from '@/features/source/sourceRepository';

interface LiveTvViewProps {
  onOpenAddSource: () => void;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export function LiveTvView({ onOpenAddSource }: LiveTvViewProps) {
  const tr = useT();
  const activeChannel = usePlaybackStore((s) => s.channel);

  const [kindFilter, setKindFilter] = useState<'ALL' | ContentKind>('LIVE');
  const [selectedScope, setSelectedScope] = useState<'ALL' | 'FAV' | number>('ALL');

  const activeSource = useLiveQuery(() => db.sources.where('isActive').equals(1).first(), []);
  const categories = useLiveQuery(
    async () => {
      if (!activeSource?.id) return [] as CategoryRecord[];
      if (kindFilter === 'ALL') {
        return db.categories
          .where('sourceId')
          .equals(activeSource.id)
          .sortBy('sortOrder');
      }
      return db.categories
        .where('[sourceId+kind+sortOrder]')
        .between([activeSource.id, kindFilter, -Infinity], [activeSource.id, kindFilter, Infinity])
        .toArray();
    },
    [activeSource?.id, kindFilter],
    [] as CategoryRecord[],
  );

  const allChannels = useLiveQuery(
    async () => {
      if (!activeSource?.id) return [] as ChannelRecord[];
      return db.channels
        .where('sourceId')
        .equals(activeSource.id)
        .filter((c) => c.hidden !== 1)
        .toArray();
    },
    [activeSource?.id],
    [] as ChannelRecord[],
  );
  const [query, setQuery] = useState('');
  const [nowNext, setNowNext] = useState<Map<number, NowNextProgramme>>(new Map());
  const [syncing, setSyncing] = useState(false);
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [catPickerQuery, setCatPickerQuery] = useState('');
  const [openMenu, setOpenMenu] = useState<{ channel: ChannelRecord; top: number; right: number } | null>(null);
  const [renameTarget, setRenameTarget] = useState<ChannelRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [undoHide, setUndoHide] = useState<ChannelRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const hasVodOrSeries = useMemo(
    () => allChannels.some((c) => c.kind === 'VOD' || c.kind === 'SERIES'),
    [allChannels],
  );

  useEffect(() => {
    setSelectedScope('ALL');
    setQuery('');
    setKindFilter('LIVE');
  }, [activeSource?.id]);

  useEffect(() => {
    setSelectedScope('ALL');
  }, [kindFilter]);

  useEffect(() => {
    if (!undoHide) return;
    const id = window.setTimeout(() => setUndoHide(null), 5000);
    return () => window.clearTimeout(id);
  }, [undoHide]);

  useEffect(() => {
    if (!activeSource?.id || allChannels.length === 0) {
      setNowNext(new Map());
      return;
    }
    let cancelled = false;
    void loadNowNextMap(activeSource.id, allChannels).then((map) => {
      if (!cancelled) setNowNext(map);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSource?.id, allChannels]);

  const filteredChannels = useMemo(() => {
    const qNorm = searchKey(query);
    return allChannels
      .filter((ch) => {
        if (kindFilter !== 'ALL' && ch.kind !== kindFilter) return false;
        if (selectedScope === 'FAV' && ch.isFavorite !== 1) return false;
        if (typeof selectedScope === 'number' && ch.categoryId !== selectedScope) return false;
        if (qNorm && !ch.nameNorm.includes(qNorm)) return false;
        return true;
      })
      .sort((a, b) => {
        const ao = a.customOrder ?? a.sortOrder;
        const bo = b.customOrder ?? b.sortOrder;
        return ao - bo || a.name.localeCompare(b.name);
      });
  }, [allChannels, kindFilter, selectedScope, query]);

  // Keep player zapping order synchronized with current visible channel list
  useEffect(() => {
    const ids = filteredChannels.map((c) => c.id).filter((id): id is number => id != null);
    playbackController.setChannelOrder(ids);
  }, [filteredChannels]);

  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: filteredChannels.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 78,
    overscan: 8,
  });

  const handleToggleFavorite = async (ch: ChannelRecord) => {
    if (!ch.id) return;
    await db.channels.update(ch.id, { isFavorite: ch.isFavorite === 1 ? 0 : 1 });
  };

  const handleHideChannel = async (ch: ChannelRecord) => {
    if (!ch.id) return;
    await db.channels.update(ch.id, { hidden: 1 });
    setOpenMenu(null);
    setUndoHide(ch);
  };

  const handleUndoHide = async () => {
    if (!undoHide?.id) return;
    await db.channels.update(undoHide.id, { hidden: 0 });
    setUndoHide(null);
  };

  const handleSaveRename = async () => {
    if (!renameTarget?.id || !renameValue.trim()) return;
    const nextName = renameValue.trim();
    await db.channels.update(renameTarget.id, {
      name: nextName,
      nameNorm: searchKey(nextName),
    });
    setRenameTarget(null);
  };

  const handleResync = async () => {
    if (!activeSource || syncing) return;
    setSyncing(true);
    try {
      await resyncSource(activeSource);
    } finally {
      setSyncing(false);
    }
  };

  const activeCategoryName =
    typeof selectedScope === 'number'
      ? categories.find((c) => c.id === selectedScope)?.name
      : selectedScope === 'FAV'
        ? tr('favorites')
        : null;

  const searchPlaceholder = activeCategoryName
    ? `${tr('searchInScope')} ${activeCategoryName}…`
    : tr('searchChannels');

  if (!activeSource) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-graphite border border-white/10 flex items-center justify-center">
          <Tv className="w-8 h-8 text-carmine" />
        </div>
        <div className="space-y-1 max-w-sm">
          <h2 className="text-xl font-semibold text-white">{tr('noSourcesTitle')}</h2>
          <p className="text-sm text-muted-text">{tr('noSourcesBody')}</p>
        </div>
        <button
          onClick={onOpenAddSource}
          className="rounded-xl bg-carmine hover:bg-red-500 text-white font-semibold px-5 py-2.5 text-sm transition"
        >
          {tr('addSource')}
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="px-4 md:px-6 pt-4 pb-3 border-b border-white/10 space-y-3 bg-cinema-black">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-white truncate">{tr('navLive')}</h1>
              <span className="text-xs px-2 py-0.5 rounded-full bg-graphite-light text-muted-text truncate max-w-[180px]">
                {activeSource.name}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasVodOrSeries && (
              <div className="flex rounded-lg bg-graphite p-0.5 border border-white/10 text-xs">
                {(['LIVE', 'VOD', 'SERIES', 'ALL'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`px-2.5 py-1 rounded-md transition ${
                      kindFilter === k ? 'bg-carmine text-white font-medium' : 'text-muted-text hover:text-white'
                    }`}
                  >
                    {k === 'LIVE' ? tr('kindLive') : k === 'VOD' ? tr('kindVod') : k === 'SERIES' ? tr('kindSeries') : tr('kindAll')}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleResync()}
              disabled={syncing}
              className="p-2 rounded-xl bg-graphite hover:bg-graphite-light border border-white/10 text-muted-text hover:text-white transition"
              title={tr('syncNow')}
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-carmine' : ''}`} />
            </button>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-4 h-4 text-muted-text absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-xl bg-graphite border border-white/10 pl-10 pr-9 py-2 text-sm text-white placeholder:text-outline-subtle focus:outline-none focus:border-carmine"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-text hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Rail */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {categories.length > 10 && (
            <button
              type="button"
              onClick={() => {
                setCatPickerQuery('');
                setShowCatPicker(true);
              }}
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-graphite-light border border-white/15 px-3 py-1.5 text-xs font-medium text-white hover:border-carmine transition"
            >
              {tr('allCategoriesPicker')}
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSelectedScope('ALL')}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              selectedScope === 'ALL'
                ? 'bg-carmine text-white'
                : 'bg-graphite text-muted-text hover:text-white border border-white/10'
            }`}
          >
            {tr('allCategories')}
          </button>
          <button
            type="button"
            onClick={() => setSelectedScope('FAV')}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              selectedScope === 'FAV'
                ? 'bg-carmine text-white'
                : 'bg-graphite text-muted-text hover:text-white border border-white/10'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            {tr('favorites')}
          </button>
          {categories.slice(0, 40).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => cat.id && setSelectedScope(cat.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                selectedScope === cat.id
                  ? 'bg-carmine text-white'
                  : 'bg-graphite text-muted-text hover:text-white border border-white/10'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {/* Virtualized Channel List */}
      {filteredChannels.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <p className="text-base font-medium text-white">{tr('noResultsTitle')}</p>
          <p className="text-sm text-muted-text">{tr('noResultsBody')}</p>
          {(selectedScope !== 'ALL' || query) && (
            <button
              type="button"
              onClick={() => {
                setSelectedScope('ALL');
                setQuery('');
              }}
              className="rounded-xl bg-graphite-light hover:bg-white/10 border border-white/10 px-4 py-2 text-xs font-medium text-white"
            >
              {tr('clearFilters')}
            </button>
          )}
        </div>
      ) : (
        <div
          ref={parentRef}
          onScroll={() => {
            if (openMenu) setOpenMenu(null);
          }}
          className="flex-1 overflow-y-auto px-3 md:px-6 py-2 pb-28 md:pb-6"
        >
          <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const ch = filteredChannels[vRow.index];
              const isActive = activeChannel?.id === ch.id;
              const slot = ch.id ? nowNext.get(ch.id) : undefined;
              const isMenuOpen = openMenu?.channel.id === ch.id;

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
                  <div
                    className={`h-full rounded-xl border px-3 flex items-center gap-3 transition ${
                      isActive
                        ? 'bg-carmine-container/35 border-carmine/70'
                        : 'bg-graphite/80 hover:bg-graphite-light/80 border-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void playbackController.playChannel(ch)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left h-full"
                    >
                      <span className="w-8 text-right text-xs font-mono text-outline-subtle shrink-0">
                        {vRow.index + 1}
                      </span>
                      <ChannelLogo src={ch.logoUrl} name={ch.name} />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm text-white truncate">{ch.name}</span>
                          {isActive && <Play className="w-3.5 h-3.5 text-carmine fill-carmine shrink-0" />}
                        </div>
                        {slot?.current ? (
                          <div className="space-y-1">
                            <p className="text-xs text-muted-text truncate">
                              {timeFmt.format(slot.current.startUtc)} · {slot.current.title}
                            </p>
                            <ProgramProgressBar startUtc={slot.current.startUtc} endUtc={slot.current.endUtc} />
                          </div>
                        ) : (
                          <p className="text-xs text-outline-subtle truncate">{ch.groupTitle || tr('navLive')}</p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(ch)}
                      className="p-2 rounded-lg text-muted-text hover:text-white hover:bg-white/5 shrink-0"
                      aria-label={tr('favorites')}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          ch.isFavorite === 1 ? 'text-carmine fill-carmine' : 'text-outline-subtle'
                        }`}
                      />
                    </button>

                    <div className="shrink-0">
                      <button
                        type="button"
                        aria-label={`${ch.name} actions`}
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        onClick={(e) => {
                          if (isMenuOpen) {
                            setOpenMenu(null);
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          const menuHeight = 132;
                          const top =
                            rect.bottom + menuHeight > window.innerHeight
                              ? Math.max(8, rect.top - menuHeight - 6)
                              : rect.bottom + 6;
                          const right = Math.max(8, window.innerWidth - rect.right);
                          setOpenMenu({ channel: ch, top, right });
                        }}
                        className="p-2 rounded-lg text-muted-text hover:text-white hover:bg-white/5"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Channel Row Context Menu (rendered outside virtualized transform stacking context) */}
      {openMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} />
          <div
            style={{ top: `${openMenu.top}px`, right: `${openMenu.right}px` }}
            className="fixed z-50 w-44 rounded-xl bg-graphite-light border border-white/15 shadow-2xl py-1 text-sm"
          >
            <button
              type="button"
              onClick={() => {
                const target = openMenu.channel;
                setOpenMenu(null);
                setRenameTarget(target);
                setRenameValue(target.name);
              }}
              className="w-full px-3 py-2 text-left text-white hover:bg-white/10 flex items-center gap-2"
            >
              <Pencil className="w-3.5 h-3.5" />
              {tr('rename')}
            </button>
            <button
              type="button"
              onClick={() => {
                const url = openMenu.channel.streamUrl;
                setOpenMenu(null);
                void navigator.clipboard?.writeText(url);
                setToastMsg(tr('copied'));
                window.setTimeout(() => setToastMsg(null), 2000);
              }}
              className="w-full px-3 py-2 text-left text-white hover:bg-white/10 flex items-center gap-2"
            >
              <Copy className="w-3.5 h-3.5" />
              {tr('copyUrl')}
            </button>
            <button
              type="button"
              onClick={() => void handleHideChannel(openMenu.channel)}
              className="w-full px-3 py-2 text-left text-error-dark hover:bg-white/10 flex items-center gap-2"
            >
              <EyeOff className="w-3.5 h-3.5" />
              {tr('hideChannel')}
            </button>
          </div>
        </>
      )}

      {/* Undo / Copy Toast */}
      {(undoHide || toastMsg) && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-graphite-light border border-white/15 px-4 py-2.5 shadow-xl flex items-center gap-4 text-sm">
          <span className="text-white">{undoHide ? tr('channelHiddenToast') : toastMsg}</span>
          {undoHide && (
            <button
              type="button"
              onClick={() => void handleUndoHide()}
              className="font-semibold text-carmine hover:underline"
            >
              {tr('undo')}
            </button>
          )}
        </div>
      )}

      {/* Category Picker Modal */}
      {showCatPicker && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[80vh] rounded-2xl bg-graphite border border-white/10 flex flex-col overflow-hidden">
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
              <h2 className="font-semibold text-white">{tr('allCategoriesPicker')}</h2>
              <button onClick={() => setShowCatPicker(false)} className="p-1 text-muted-text hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 border-b border-white/10">
              <input
                type="search"
                autoFocus
                value={catPickerQuery}
                onChange={(e) => setCatPickerQuery(e.target.value)}
                placeholder={tr('searchChannels')}
                className="w-full rounded-xl bg-cinema-black border border-white/10 px-3 py-2 text-sm text-white focus:outline-none focus:border-carmine"
              />
            </div>
            <div className="overflow-y-auto p-2 space-y-1">
              {categories
                .filter((c) => searchKey(c.name).includes(searchKey(catPickerQuery)))
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (c.id) setSelectedScope(c.id);
                      setShowCatPicker(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm transition ${
                      selectedScope === c.id ? 'bg-carmine text-white' : 'text-white hover:bg-graphite-light'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-graphite border border-white/10 p-5 space-y-4">
            <h2 className="font-semibold text-white">{tr('rename')}</h2>
            <input
              type="text"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveRename();
              }}
              className="w-full rounded-xl bg-cinema-black border border-white/10 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-carmine"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-3 py-2 text-sm text-muted-text hover:text-white"
              >
                {tr('cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveRename()}
                className="rounded-xl bg-carmine hover:bg-red-500 px-4 py-2 text-sm font-semibold text-white"
              >
                {tr('save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
