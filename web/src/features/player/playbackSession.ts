import Hls from 'hls.js';
import { create } from 'zustand';
import { usePrefsStore } from '@/core/common/prefs';
import {
  classifyNetworkFailure,
  isCfProxyKnownAvailable,
  type NetworkErrorKind,
  probeCfProxy,
  resolveStreamUrl,
} from '@/core/network/proxyUrl';
import { type ChannelRecord, db } from '@/core/storage/db';
import {
  bufferParamsFor,
  isRetriableHttpStatus,
  MAX_RECONNECT_ATTEMPTS,
  reconnectDelayMs,
  STALL_WATCHDOG_MS,
} from './playbackResilience';

export type AspectMode = 'contain' | 'cover' | 'zoom';

export interface VideoLevelOption {
  index: number; // -1 = auto
  label: string;
}

export interface TrackOption {
  index: number;
  label: string;
}

export interface PlaybackState {
  channel: ChannelRecord | null;
  channelOrder: number[];
  isPlaying: boolean;
  isBuffering: boolean;
  isReconnecting: boolean;
  reconnectAttempt: number;
  isPlayerOpen: boolean;
  isMuted: boolean;
  volume: number;
  aspectMode: AspectMode;
  errorKind: NetworkErrorKind | null;
  errorHttpStatus: number | null;
  usedProxy: boolean;
  canTryProxy: boolean;
  durationSec: number;
  currentTimeSec: number;
  videoLevels: VideoLevelOption[];
  activeVideoLevel: number;
  audioTracks: TrackOption[];
  activeAudioTrack: number;
  subtitleTracks: TrackOption[];
  activeSubtitleTrack: number;
  sleepMinutesRemaining: number | null;
}

const initialState: PlaybackState = {
  channel: null,
  channelOrder: [],
  isPlaying: false,
  isBuffering: false,
  isReconnecting: false,
  reconnectAttempt: 0,
  isPlayerOpen: false,
  isMuted: false,
  volume: 1,
  aspectMode: 'contain',
  errorKind: null,
  errorHttpStatus: null,
  usedProxy: false,
  canTryProxy: false,
  durationSec: 0,
  currentTimeSec: 0,
  videoLevels: [],
  activeVideoLevel: -1,
  audioTracks: [],
  activeAudioTrack: -1,
  subtitleTracks: [],
  activeSubtitleTrack: -1,
  sleepMinutesRemaining: null,
};

export const usePlaybackStore = create<PlaybackState>(() => initialState);

type EngineCleanup = () => void;

class WebPlaybackController {
  private videoEl: HTMLVideoElement | null = null;
  private cleanupEngine: EngineCleanup | null = null;
  private hlsInstance: Hls | null = null;
  private previousChannelId: number | null = null;
  private loadSeq = 0;
  private formatRetried = false;
  private isTearingDown = false;
  private mediaErrorRetries = 0;
  private reconnectTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private lastBufferedEnd = 0;
  private lastProgressAt = 0;
  private sleepTimerId: number | null = null;
  private sleepEndAt = 0;
  private wakeLock: WakeLockSentinel | null = null;
  private historyTimer: number | null = null;

  attachVideoElement(el: HTMLVideoElement | null) {
    if (this.videoEl === el) return;
    this.videoEl = el;
    if (!el) return;

    el.volume = usePlaybackStore.getState().volume;
    el.muted = usePlaybackStore.getState().isMuted;

    el.addEventListener('play', () => {
      usePlaybackStore.setState({ isPlaying: true, errorKind: null, isReconnecting: false });
      this.acquireWakeLock();
      this.updateMediaSessionState('playing');
    });
    el.addEventListener('pause', () => {
      usePlaybackStore.setState({ isPlaying: false });
      this.releaseWakeLock();
      this.updateMediaSessionState('paused');
    });
    el.addEventListener('waiting', () => {
      usePlaybackStore.setState({ isBuffering: true });
    });
    el.addEventListener('playing', () => {
      this.mediaErrorRetries = 0;
      this.lastProgressAt = Date.now();
      usePlaybackStore.setState({ isBuffering: false, isReconnecting: false, reconnectAttempt: 0, errorKind: null });
    });
    el.addEventListener('timeupdate', () => {
      this.lastProgressAt = Date.now();
      const duration = Number.isFinite(el.duration) ? el.duration : 0;
      usePlaybackStore.setState({
        currentTimeSec: el.currentTime || 0,
        durationSec: duration,
      });
    });
    el.addEventListener('error', () => {
      if (this.isTearingDown) return;
      const ch = usePlaybackStore.getState().channel;
      if (!ch) return;
      // Native <video> error (when not driven by hls.js)
      if (!this.hlsInstance) {
        const mediaErr = el.error;
        const kind: NetworkErrorKind =
          mediaErr?.code === MediaError.MEDIA_ERR_DECODE || mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            ? 'CODEC'
            : classifyNetworkFailure(ch.streamUrl);
        this.handleFailure(kind, null, true);
      }
    });

    this.setupMediaSessionHandlers();
  }

  setChannelOrder(ids: number[]) {
    usePlaybackStore.setState({ channelOrder: ids });
  }

  openPlayerScreen(open: boolean) {
    usePlaybackStore.setState({ isPlayerOpen: open });
  }

  async playChannel(channel: ChannelRecord, opts: { forceProxy?: boolean; openPlayer?: boolean } = {}) {
    const current = usePlaybackStore.getState().channel;
    if (current?.id != null && current.id !== channel.id) {
      this.previousChannelId = current.id;
    }

    if (channel.id != null) {
      usePrefsStore.getState().setLastChannelId(channel.id);
    }

    this.formatRetried = false;
    this.clearReconnect();

    usePlaybackStore.setState({
      channel,
      isPlayerOpen: opts.openPlayer ?? true,
      isBuffering: true,
      isReconnecting: false,
      reconnectAttempt: 0,
      errorKind: null,
      errorHttpStatus: null,
      videoLevels: [],
      activeVideoLevel: -1,
      audioTracks: [],
      activeAudioTrack: -1,
      subtitleTracks: [],
      activeSubtitleTrack: -1,
      currentTimeSec: 0,
      durationSec: 0,
    });

    this.updateMediaSessionMetadata(channel);
    await this.startStream(channel, Boolean(opts.forceProxy));
    this.startProgressHistory(channel);
  }

  private async startStream(channel: ChannelRecord, forceProxy: boolean, formatOverride?: 'hls' | 'ts' | 'dash' | 'native') {
    const video = this.videoEl;
    if (!video) return;

    const seq = ++this.loadSeq;
    this.teardownEngine();

    await probeCfProxy();
    if (seq !== this.loadSeq) return;

    const rawUrl = channel.streamUrl.trim();
    if (rawUrl.toLowerCase().startsWith('rtsp://')) {
      usePlaybackStore.setState({ isBuffering: false, errorKind: 'CODEC', canTryProxy: false });
      return;
    }

    const resolvedUrl = resolveStreamUrl(rawUrl, {
      userAgent: channel.userAgent,
      referrer: channel.referrer,
      forceProxy,
    });
    const usedProxy = resolvedUrl !== rawUrl;
    const canTryProxy = !usedProxy && (isCfProxyKnownAvailable() || Boolean(usePrefsStore.getState().customProxyTemplate.trim()));

    usePlaybackStore.setState({ usedProxy, canTryProxy });

    const lowerClean = rawUrl.split('?')[0].toLowerCase();
    const detected =
      formatOverride ??
      (lowerClean.endsWith('.mpd')
        ? 'dash'
        : lowerClean.endsWith('.ts')
          ? 'ts'
          : lowerClean.endsWith('.mp4') || lowerClean.endsWith('.webm') || lowerClean.endsWith('.mkv')
            ? 'native'
            : 'hls');

    this.startWatchdog(channel, forceProxy);

    if (detected === 'hls') {
      this.startHls(video, resolvedUrl, channel, forceProxy, seq);
    } else if (detected === 'ts') {
      await this.startMpegTs(video, resolvedUrl, channel, forceProxy, seq);
    } else if (detected === 'dash') {
      await this.startDash(video, resolvedUrl, channel, forceProxy, seq);
    } else {
      video.src = resolvedUrl;
      video.play().catch(() => {});
    }
  }

  private startHls(video: HTMLVideoElement, resolvedUrl: string, channel: ChannelRecord, forceProxy: boolean, seq: number) {
    if (Hls.isSupported()) {
      const buf = bufferParamsFor(usePrefsStore.getState().bufferProfile);
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: buf.maxBufferLengthSec,
        maxMaxBufferLength: buf.maxMaxBufferLengthSec,
        liveSyncDurationCount: buf.liveSyncDurationCount,
        liveMaxLatencyDurationCount: buf.liveMaxLatencyDurationCount,
      });
      this.hlsInstance = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (seq !== this.loadSeq) return;
        const levels: VideoLevelOption[] = [
          { index: -1, label: 'Auto' },
          ...data.levels.map((lvl, index) => ({
            index,
            label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)} kbps`,
          })),
        ];
        usePlaybackStore.setState({ videoLevels: levels, activeVideoLevel: -1 });
        video.play().catch(() => {});
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
        if (seq !== this.loadSeq) return;
        const tracks = hls.audioTracks.map((tr, index) => ({
          index,
          label: tr.name || tr.lang || `Audio ${index + 1}`,
        }));
        usePlaybackStore.setState({ audioTracks: tracks, activeAudioTrack: hls.audioTrack });
      });

      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
        if (seq !== this.loadSeq) return;
        const tracks = hls.subtitleTracks.map((tr, index) => ({
          index,
          label: tr.name || tr.lang || `Sub ${index + 1}`,
        }));
        usePlaybackStore.setState({ subtitleTracks: tracks, activeSubtitleTrack: hls.subtitleTrack });
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (seq !== this.loadSeq || !data.fatal) return;

        // One-shot format fallback: e.g. raw MPEG-TS served under an extensionless or .m3u8 URL
        if (
          !this.formatRetried &&
          (data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR ||
            data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) &&
          (!data.response?.code || data.response.code < 400)
        ) {
          this.formatRetried = true;
          void this.startStream(channel, forceProxy, 'ts');
          return;
        }

        const httpStatus = data.response?.code ?? null;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          const kind = classifyNetworkFailure(channel.streamUrl, httpStatus);
          this.handleFailure(kind, httpStatus, isRetriableHttpStatus(httpStatus));
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (this.mediaErrorRetries < 2) {
            this.mediaErrorRetries++;
            hls.recoverMediaError();
          } else {
            this.handleFailure('CODEC', null, false);
          }
        } else {
          this.handleFailure('FORMAT', httpStatus, false);
        }
      });

      hls.loadSource(resolvedUrl);
      hls.attachMedia(video);
      this.cleanupEngine = () => {
        hls.destroy();
        this.hlsInstance = null;
      };
      return;
    }

    // Native HLS (Safari / iOS)
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = resolvedUrl;
      video.play().catch(() => {});
      this.cleanupEngine = () => {
        video.removeAttribute('src');
        video.load();
      };
      return;
    }

    this.handleFailure('CODEC', null, false);
  }

  private async startMpegTs(
    video: HTMLVideoElement,
    resolvedUrl: string,
    channel: ChannelRecord,
    _forceProxy: boolean,
    seq: number,
  ) {
    try {
      const mpegtsMod = await import('mpegts.js');
      const mpegts = mpegtsMod.default;
      if (seq !== this.loadSeq) return;
      if (!mpegts.isSupported()) {
        this.handleFailure('CODEC', null, false);
        return;
      }
      const player = mpegts.createPlayer(
        { type: 'mpegts', isLive: channel.kind === 'LIVE', url: resolvedUrl },
        { enableWorker: true, lazyLoad: false },
      );
      player.on(mpegts.Events.ERROR, (errType: string) => {
        if (seq !== this.loadSeq) return;
        const kind: NetworkErrorKind =
          errType === mpegts.ErrorTypes.NETWORK_ERROR ? classifyNetworkFailure(channel.streamUrl) : 'FORMAT';
        this.handleFailure(kind, null, kind !== 'FORMAT');
      });
      player.attachMediaElement(video);
      player.load();
      video.play().catch(() => {});
      this.cleanupEngine = () => {
        try {
          player.pause();
          player.unload();
          player.detachMediaElement();
          player.destroy();
        } catch {
          // ignore
        }
      };
    } catch {
      if (seq === this.loadSeq) {
        this.handleFailure('CODEC', null, false);
      }
    }
  }

  private async startDash(
    video: HTMLVideoElement,
    resolvedUrl: string,
    channel: ChannelRecord,
    _forceProxy: boolean,
    seq: number,
  ) {
    try {
      const dashjs = await import('dashjs');
      if (seq !== this.loadSeq) return;
      const player = dashjs.MediaPlayer().create();
      player.initialize(video, resolvedUrl, true);
      player.on(dashjs.MediaPlayer.events.ERROR, () => {
        if (seq !== this.loadSeq) return;
        this.handleFailure(classifyNetworkFailure(channel.streamUrl), null, true);
      });
      this.cleanupEngine = () => {
        try {
          player.reset();
        } catch {
          // ignore
        }
      };
    } catch {
      if (seq === this.loadSeq) {
        this.handleFailure('FORMAT', null, false);
      }
    }
  }

  private handleFailure(kind: NetworkErrorKind, httpStatus: number | null, retriable: boolean) {
    const state = usePlaybackStore.getState();
    const ch = state.channel;
    if (!ch) return;

    // Auto fallback to proxy once if direct failed with CORS/Mixed Content and CF proxy is available
    if (
      !state.usedProxy &&
      state.canTryProxy &&
      usePrefsStore.getState().proxyMode === 'auto' &&
      (kind === 'CORS_OR_NETWORK' || kind === 'MIXED_CONTENT' || httpStatus === 403)
    ) {
      void this.startStream(ch, true);
      return;
    }

    if (retriable && state.reconnectAttempt < MAX_RECONNECT_ATTEMPTS && (kind === 'CORS_OR_NETWORK' || kind === 'HTTP')) {
      const nextAttempt = state.reconnectAttempt + 1;
      const delay = reconnectDelayMs(nextAttempt);
      usePlaybackStore.setState({
        isReconnecting: true,
        isBuffering: false,
        reconnectAttempt: nextAttempt,
      });
      this.clearReconnect();
      this.reconnectTimer = window.setTimeout(() => {
        const latest = usePlaybackStore.getState().channel;
        if (latest) void this.startStream(latest, usePlaybackStore.getState().usedProxy);
      }, delay);
      return;
    }

    this.clearWatchdog();
    usePlaybackStore.setState({
      isBuffering: false,
      isReconnecting: false,
      isPlaying: false,
      errorKind: kind,
      errorHttpStatus: httpStatus,
    });
  }

  private startWatchdog(channel: ChannelRecord, forceProxy: boolean) {
    this.clearWatchdog();
    this.lastProgressAt = Date.now();
    this.lastBufferedEnd = 0;

    this.watchdogTimer = window.setInterval(() => {
      const video = this.videoEl;
      const st = usePlaybackStore.getState();
      if (!video || !st.channel || st.errorKind || st.isReconnecting) return;
      if (video.paused && !st.isBuffering) return;

      let bufEnd = 0;
      if (video.buffered.length > 0) {
        bufEnd = video.buffered.end(video.buffered.length - 1);
      }
      if (bufEnd > this.lastBufferedEnd + 0.05) {
        this.lastBufferedEnd = bufEnd;
        this.lastProgressAt = Date.now();
        return;
      }

      if (Date.now() - this.lastProgressAt >= STALL_WATCHDOG_MS) {
        if (st.reconnectAttempt < MAX_RECONNECT_ATTEMPTS) {
          const nextAttempt = st.reconnectAttempt + 1;
          usePlaybackStore.setState({ isReconnecting: true, reconnectAttempt: nextAttempt });
          this.lastProgressAt = Date.now();
          void this.startStream(channel, forceProxy);
        } else {
          this.handleFailure('CORS_OR_NETWORK', null, false);
        }
      }
    }, 1_000);
  }

  private clearWatchdog() {
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearReconnect() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private teardownEngine() {
    this.clearWatchdog();
    this.mediaErrorRetries = 0;
    this.isTearingDown = true;
    try {
      if (this.cleanupEngine) {
        this.cleanupEngine();
        this.cleanupEngine = null;
      }
      if (this.videoEl) {
        this.videoEl.removeAttribute('src');
        this.videoEl.load();
      }
    } finally {
      this.isTearingDown = false;
    }
  }

  togglePlayPause() {
    const video = this.videoEl;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  seekTo(seconds: number) {
    const video = this.videoEl;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, seconds));
  }

  seekBy(deltaSec: number) {
    const video = this.videoEl;
    if (!video || !Number.isFinite(video.duration)) return;
    this.seekTo(video.currentTime + deltaSec);
  }

  setVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1, vol));
    if (this.videoEl) {
      this.videoEl.volume = clamped;
      if (clamped > 0 && this.videoEl.muted) this.videoEl.muted = false;
    }
    usePlaybackStore.setState({ volume: clamped, isMuted: clamped === 0 });
  }

  toggleMute() {
    const video = this.videoEl;
    const nextMuted = !usePlaybackStore.getState().isMuted;
    if (video) video.muted = nextMuted;
    usePlaybackStore.setState({ isMuted: nextMuted });
  }

  cycleAspectMode() {
    const order: AspectMode[] = ['contain', 'cover', 'zoom'];
    const cur = usePlaybackStore.getState().aspectMode;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    usePlaybackStore.setState({ aspectMode: next });
  }

  setVideoLevel(index: number) {
    if (this.hlsInstance) {
      this.hlsInstance.currentLevel = index;
      usePlaybackStore.setState({ activeVideoLevel: index });
    }
  }

  setAudioTrack(index: number) {
    if (this.hlsInstance) {
      this.hlsInstance.audioTrack = index;
      usePlaybackStore.setState({ activeAudioTrack: index });
    }
  }

  setSubtitleTrack(index: number) {
    if (this.hlsInstance) {
      this.hlsInstance.subtitleTrack = index;
      usePlaybackStore.setState({ activeSubtitleTrack: index });
    }
  }

  async togglePictureInPicture() {
    const video = this.videoEl;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore PiP denial
    }
  }

  setSleepTimer(minutes: number | null) {
    if (this.sleepTimerId !== null) {
      window.clearInterval(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    if (!minutes || minutes <= 0) {
      usePlaybackStore.setState({ sleepMinutesRemaining: null });
      return;
    }
    this.sleepEndAt = Date.now() + minutes * 60_000;
    usePlaybackStore.setState({ sleepMinutesRemaining: minutes });
    this.sleepTimerId = window.setInterval(() => {
      const remainingMs = this.sleepEndAt - Date.now();
      if (remainingMs <= 0) {
        this.stop();
        this.setSleepTimer(null);
      } else {
        usePlaybackStore.setState({ sleepMinutesRemaining: Math.ceil(remainingMs / 60_000) });
      }
    }, 15_000);
  }

  async zapDelta(delta: 1 | -1) {
    const { channel, channelOrder } = usePlaybackStore.getState();
    if (!channel?.id || channelOrder.length === 0) return;
    const idx = channelOrder.indexOf(channel.id);
    if (idx < 0) return;
    const targetIdx = (idx + delta + channelOrder.length) % channelOrder.length;
    const targetId = channelOrder[targetIdx];
    const target = await db.channels.get(targetId);
    if (target) {
      await this.playChannel(target, { openPlayer: usePlaybackStore.getState().isPlayerOpen });
    }
  }

  async zapToNumber(channelNumber1Based: number) {
    const { channelOrder } = usePlaybackStore.getState();
    const targetId = channelOrder[channelNumber1Based - 1];
    if (targetId == null) return;
    const target = await db.channels.get(targetId);
    if (target) {
      await this.playChannel(target, { openPlayer: usePlaybackStore.getState().isPlayerOpen });
    }
  }

  async recallPrevious() {
    if (this.previousChannelId == null) return;
    const target = await db.channels.get(this.previousChannelId);
    if (target) {
      await this.playChannel(target, { openPlayer: usePlaybackStore.getState().isPlayerOpen });
    }
  }

  retry(forceProxy = usePlaybackStore.getState().usedProxy) {
    const ch = usePlaybackStore.getState().channel;
    if (!ch) return;
    this.formatRetried = false;
    usePlaybackStore.setState({ reconnectAttempt: 0, errorKind: null, isBuffering: true });
    void this.startStream(ch, forceProxy);
  }

  stop() {
    this.loadSeq++;
    this.clearReconnect();
    this.teardownEngine();
    this.stopProgressHistory();
    this.releaseWakeLock();
    usePlaybackStore.setState({
      ...initialState,
      volume: usePlaybackStore.getState().volume,
      isMuted: usePlaybackStore.getState().isMuted,
      channelOrder: usePlaybackStore.getState().channelOrder,
    });
  }

  private startProgressHistory(channel: ChannelRecord) {
    this.stopProgressHistory();
    if (channel.kind === 'LIVE' || channel.id == null) return;
    const channelId = channel.id;
    this.historyTimer = window.setInterval(() => {
      const video = this.videoEl;
      if (!video || video.paused || !Number.isFinite(video.duration) || video.duration <= 0) return;
      void db.history.put({
        channelId,
        positionMs: Math.round(video.currentTime * 1000),
        durationMs: Math.round(video.duration * 1000),
        updatedAt: Date.now(),
      });
    }, 5_000);
  }

  private stopProgressHistory() {
    if (this.historyTimer !== null) {
      window.clearInterval(this.historyTimer);
      this.historyTimer = null;
    }
  }

  private async acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && !this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      }
    } catch {
      // ignore
    }
  }

  private releaseWakeLock() {
    if (this.wakeLock) {
      void this.wakeLock.release();
      this.wakeLock = null;
    }
  }

  private updateMediaSessionMetadata(channel: ChannelRecord) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: channel.name,
      artist: channel.groupTitle || 'CeroCast',
      artwork: channel.logoUrl ? [{ src: channel.logoUrl }] : [],
    });
  }

  private updateMediaSessionState(state: MediaSessionPlaybackState) {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = state;
    }
  }

  private setupMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => this.videoEl?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => this.videoEl?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => void this.zapDelta(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => void this.zapDelta(1));
      navigator.mediaSession.setActionHandler('stop', () => this.stop());
    } catch {
      // ignore unsupported handlers
    }
  }
}

export const playbackController = new WebPlaybackController();
