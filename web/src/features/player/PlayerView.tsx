import {
  ArrowLeft,
  Clock,
  Copy,
  ExternalLink,
  List,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Ratio,
  RefreshCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/core/common/i18n';
import { ChannelLogo } from '@/core/designsystem/ChannelLogo';
import { type ChannelRecord, db } from '@/core/storage/db';
import { loadNowNextMap, type NowNextProgramme } from '@/features/epg/epgRepository';
import { playbackController, usePlaybackStore } from './playbackSession';

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayerOverlay() {
  const tr = useT();
  const state = usePlaybackStore();
  const containerRef = useRef<HTMLDivElement>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [showTracks, setShowTracks] = useState(false);
  const [showChannelRail, setShowChannelRail] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [railChannels, setRailChannels] = useState<ChannelRecord[]>([]);
  const [numberBuffer, setNumberBuffer] = useState('');
  const [nowNext, setNowNext] = useState<NowNextProgramme | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const hideTimerRef = useRef<number | null>(null);
  const numberTimerRef = useRef<number | null>(null);

  const scheduleHide = () => {
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (!state.isPlaying || showTracks || showChannelRail || showSleepMenu || state.errorKind) return;
    hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), 3500);
  };

  const toggleControls = () => {
    if (showTracks || showChannelRail || showSleepMenu || state.errorKind) {
      scheduleHide();
      return;
    }
    if (controlsVisible) {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      setControlsVisible(false);
    } else {
      scheduleHide();
    }
  };

  useEffect(() => {
    return () => {
      if (numberTimerRef.current !== null) window.clearTimeout(numberTimerRef.current);
    };
  }, []);

  useEffect(() => {
    scheduleHide();
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isPlaying, state.channel?.id, showTracks, showChannelRail, showSleepMenu, state.errorKind]);

  // Load current programme for channel card
  useEffect(() => {
    const ch = state.channel;
    if (!ch?.id || !ch.sourceId) {
      setNowNext(null);
      return;
    }
    void loadNowNextMap(ch.sourceId, [ch]).then((m) => setNowNext(m.get(ch.id!) ?? null));
  }, [state.channel]);

  // Load channels when rail opens
  useEffect(() => {
    if (!showChannelRail || state.channelOrder.length === 0) return;
    void db.channels.bulkGet(state.channelOrder.slice(0, 500)).then((items) => {
      setRailChannels(items.filter((c): c is ChannelRecord => Boolean(c)));
    });
  }, [showChannelRail, state.channelOrder]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard & TV remote shortcuts while player is open
  useEffect(() => {
    if (!state.isPlayerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key >= '0' && e.key <= '9') {
        const nextDigits = (numberBuffer + e.key).slice(0, 4);
        setNumberBuffer(nextDigits);
        if (numberTimerRef.current !== null) window.clearTimeout(numberTimerRef.current);
        numberTimerRef.current = window.setTimeout(() => {
          const num = Number(nextDigits);
          setNumberBuffer('');
          if (num > 0) void playbackController.zapToNumber(num);
        }, 1200);
        return;
      }

      switch (e.key) {
        case 'ArrowUp':
          if (showChannelRail || showTracks) return;
          e.preventDefault();
          void playbackController.zapDelta(-1);
          break;
        case 'ArrowDown':
          if (showChannelRail || showTracks) return;
          e.preventDefault();
          void playbackController.zapDelta(1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (state.channel?.kind !== 'LIVE') playbackController.seekBy(-10);
          else setShowChannelRail((v) => !v);
          break;
        case 'ArrowRight':
        case 'i':
        case 'I':
          e.preventDefault();
          if (state.channel?.kind !== 'LIVE' && e.key === 'ArrowRight') playbackController.seekBy(10);
          else scheduleHide();
          break;
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault();
          playbackController.togglePlayPause();
          break;
        case 'm':
        case 'M':
          playbackController.toggleMute();
          break;
        case 'a':
        case 'A':
          playbackController.cycleAspectMode();
          break;
        case 'r':
        case 'R':
          void playbackController.recallPrevious();
          break;
        case 'f':
        case 'F':
          void toggleFullscreen();
          break;
        case 'p':
        case 'P':
          void playbackController.togglePictureInPicture();
          break;
        case 'Escape':
          if (showTracks) setShowTracks(false);
          else if (showChannelRail) setShowChannelRail(false);
          else if (showSleepMenu) setShowSleepMenu(false);
          else playbackController.openPlayerScreen(false);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isPlayerOpen, state.channel?.kind, numberBuffer, showTracks, showChannelRail, showSleepMenu]);

  const toggleFullscreen = async () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
    } else {
      await document.exitFullscreen?.().catch(() => {});
    }
  };

  if (!state.channel || !state.isPlayerOpen) return null;

  const ch = state.channel;
  const errorText =
    state.errorKind === 'MIXED_CONTENT'
      ? tr('errMixed')
      : state.errorKind === 'CORS_OR_NETWORK'
        ? tr('errCors')
        : state.errorKind === 'CODEC'
          ? tr('errCodec')
          : state.errorKind === 'FORMAT'
            ? tr('errFormat')
            : state.errorKind === 'HTTP'
              ? `${tr('errHttp')}${state.errorHttpStatus ? ` (${state.errorHttpStatus})` : ''}`
              : tr('errGeneric');

  const aspectLabel =
    state.aspectMode === 'contain' ? tr('aspectFit') : state.aspectMode === 'cover' ? tr('aspectFill') : tr('aspectZoom');

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHide}
      onClick={toggleControls}
      className="fixed inset-0 z-30 flex flex-col justify-between pointer-events-auto select-none"
    >
      {/* Top gradient & bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-gradient-to-b from-black/85 via-black/45 to-transparent px-4 md:px-6 py-4 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => playbackController.openPlayerScreen(false)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <ChannelLogo src={ch.logoUrl} name={ch.name} sizeClass="w-10 h-10" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-white truncate">{ch.name}</h2>
                {ch.kind === 'LIVE' && (
                  <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded bg-carmine text-white shrink-0">
                    {tr('liveBadge')}
                  </span>
                )}
              </div>
              {nowNext?.current && (
                <p className="text-xs text-muted-text truncate">{nowNext.current.title}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowChannelRail((v) => !v)}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              title={tr('channelList')}
            >
              <List className="w-4 h-4" />
            </button>
            {(state.videoLevels.length > 1 || state.audioTracks.length > 1 || state.subtitleTracks.length > 0) && (
              <button
                type="button"
                onClick={() => setShowTracks(true)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                title={tr('tracks')}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => playbackController.cycleAspectMode()}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
            >
              <Ratio className="w-4 h-4" />
              <span className="hidden sm:inline">{aspectLabel}</span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSleepMenu((v) => !v)}
                className={`inline-flex items-center gap-1 p-2 rounded-xl transition ${
                  state.sleepMinutesRemaining
                    ? 'bg-carmine text-white'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
                title={tr('sleepTimer')}
              >
                <Clock className="w-4 h-4" />
                {state.sleepMinutesRemaining && <span className="text-xs">{state.sleepMinutesRemaining}m</span>}
              </button>
              {showSleepMenu && (
                <div className="absolute right-0 top-11 z-40 w-36 rounded-xl bg-graphite border border-white/15 shadow-xl py-1 text-xs">
                  {[null, 15, 30, 60, 90].map((mins) => (
                    <button
                      key={String(mins)}
                      type="button"
                      onClick={() => {
                        playbackController.setSleepTimer(mins);
                        setShowSleepMenu(false);
                      }}
                      className="w-full px-3 py-2 text-left text-white hover:bg-white/10"
                    >
                      {mins ? `${mins} min` : tr('sleepOff')}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void playbackController.togglePictureInPicture()}
              className="hidden sm:inline-flex p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              title="Picture-in-Picture"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Center Status / Error / Channel Number OSD */}
      <div className="flex-1 flex items-center justify-center px-4 pointer-events-none">
        {numberBuffer && (
          <div className="rounded-2xl bg-black/80 border border-carmine px-6 py-3 text-3xl font-mono font-bold text-white">
            {numberBuffer}
          </div>
        )}

        {!state.errorKind && (state.isBuffering || state.isReconnecting) && (
          <div className="rounded-2xl bg-black/75 border border-white/10 px-5 py-3 flex items-center gap-3">
            <RefreshCw className="w-5 h-5 text-carmine animate-spin" />
            <span className="text-sm text-white">
              {state.isReconnecting
                ? `${tr('reconnecting')} (${state.reconnectAttempt}/5)`
                : tr('loadingStream')}
            </span>
          </div>
        )}

        {state.errorKind && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto max-w-md w-full rounded-2xl bg-graphite/95 border border-carmine/50 p-5 space-y-4 shadow-2xl"
          >
            <p className="text-sm text-white leading-relaxed">{errorText}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => playbackController.retry()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-carmine hover:bg-red-500 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {tr('retry')}
              </button>
              {state.canTryProxy && !state.usedProxy && (
                <button
                  type="button"
                  onClick={() => playbackController.retry(true)}
                  className="rounded-xl bg-graphite-light hover:bg-white/15 border border-white/15 px-3.5 py-2 text-xs font-medium text-white"
                >
                  {tr('tryViaProxy')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(ch.streamUrl);
                  setCopiedUrl(true);
                  window.setTimeout(() => setCopiedUrl(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-graphite-light hover:bg-white/15 border border-white/10 px-3.5 py-2 text-xs text-white"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedUrl ? tr('copied') : tr('copyUrl')}
              </button>
              <a
                href={`vlc://${ch.streamUrl}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-graphite-light hover:bg-white/15 border border-white/10 px-3.5 py-2 text-xs text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {tr('openInVlc')}
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 md:px-6 py-4 space-y-2.5 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {ch.kind !== 'LIVE' && state.durationSec > 0 && (
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-muted-text w-12 text-right">
              {formatClock(state.currentTimeSec)}
            </span>
            <input
              type="range"
              min={0}
              max={state.durationSec}
              value={state.currentTimeSec}
              onChange={(e) => playbackController.seekTo(Number(e.target.value))}
              className="flex-1 accent-carmine cursor-pointer"
            />
            <span className="text-xs font-mono text-muted-text w-12">{formatClock(state.durationSec)}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void playbackController.zapDelta(-1)}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => playbackController.togglePlayPause()}
              className="p-3 rounded-full bg-carmine hover:bg-red-500 text-white shadow-lg"
            >
              {state.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-white" />}
            </button>
            <button
              type="button"
              onClick={() => void playbackController.zapDelta(1)}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <p className="hidden lg:block text-[11px] text-muted-text/80">{tr('hotkeysHint')}</p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playbackController.toggleMute()}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
            >
              {state.isMuted || state.volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={state.isMuted ? 0 : state.volume}
              onChange={(e) => playbackController.setVolume(Number(e.target.value))}
              className="w-20 sm:w-24 accent-carmine cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Slide-over Channel Rail */}
      {showChannelRail && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/50"
            onClick={(e) => {
              e.stopPropagation();
              setShowChannelRail(false);
            }}
          />
          <div
            className="fixed inset-y-0 left-0 z-40 w-80 max-w-[85vw] bg-graphite/95 backdrop-blur-md border-r border-white/10 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-semibold text-white">{tr('channelList')}</h3>
              <button onClick={() => setShowChannelRail(false)} className="p-1 text-muted-text hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {railChannels.map((rc, idx) => (
                <button
                  key={rc.id}
                  type="button"
                  onClick={() => {
                    setShowChannelRail(false);
                    void playbackController.playChannel(rc);
                  }}
                  className={`w-full rounded-xl px-3 py-2 flex items-center gap-3 text-left transition ${
                    rc.id === ch.id ? 'bg-carmine/20 border border-carmine/60' : 'hover:bg-graphite-light'
                  }`}
                >
                  <span className="text-xs font-mono text-outline-subtle w-6 text-right">{idx + 1}</span>
                  <ChannelLogo src={rc.logoUrl} name={rc.name} sizeClass="w-8 h-8" />
                  <span className="text-sm text-white truncate">{rc.name}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Tracks Modal */}
      {showTracks && (
        <div
          className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowTracks(false)}
        >
          <div
            className="w-full max-w-md max-h-[80vh] rounded-2xl bg-graphite border border-white/10 p-5 space-y-4 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white">{tr('tracks')}</h3>
              <button onClick={() => setShowTracks(false)} className="p-1 text-muted-text hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {state.videoLevels.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-text uppercase">{tr('videoQuality')}</p>
                {state.videoLevels.map((lvl) => (
                  <button
                    key={lvl.index}
                    type="button"
                    onClick={() => playbackController.setVideoLevel(lvl.index)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm ${
                      state.activeVideoLevel === lvl.index
                        ? 'bg-carmine text-white'
                        : 'bg-cinema-black/60 text-white hover:bg-graphite-light'
                    }`}
                  >
                    {lvl.index === -1 ? tr('qualityAuto') : lvl.label}
                  </button>
                ))}
              </div>
            )}

            {state.audioTracks.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-text uppercase">{tr('audioTracks')}</p>
                {state.audioTracks.map((trItem) => (
                  <button
                    key={trItem.index}
                    type="button"
                    onClick={() => playbackController.setAudioTrack(trItem.index)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm ${
                      state.activeAudioTrack === trItem.index
                        ? 'bg-carmine text-white'
                        : 'bg-cinema-black/60 text-white hover:bg-graphite-light'
                    }`}
                  >
                    {trItem.label}
                  </button>
                ))}
              </div>
            )}

            {state.subtitleTracks.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-text uppercase">{tr('subtitles')}</p>
                <button
                  type="button"
                  onClick={() => playbackController.setSubtitleTrack(-1)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm ${
                    state.activeSubtitleTrack === -1
                      ? 'bg-carmine text-white'
                      : 'bg-cinema-black/60 text-white hover:bg-graphite-light'
                  }`}
                >
                  {tr('off')}
                </button>
                {state.subtitleTracks.map((sub) => (
                  <button
                    key={sub.index}
                    type="button"
                    onClick={() => playbackController.setSubtitleTrack(sub.index)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm ${
                      state.activeSubtitleTrack === sub.index
                        ? 'bg-carmine text-white'
                        : 'bg-cinema-black/60 text-white hover:bg-graphite-light'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
