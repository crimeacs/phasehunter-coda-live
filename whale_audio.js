/**
 * PhaseHunter-Coda Live — WebAudio "Whale Ear" Sound Engine & Live Ocean Radio
 * Zero external dependencies. Pure WebAudio API for static browser deployment.
 *
 * Exports on `window`:
 *   - window.WhaleAudioEngine        (class)
 *   - window.OceanRadioController    (class)
 *   - window.uploadAudioFile         (function)
 *   - window.bindDropZone            (function)
 *   - window.bindKeyboardShortcuts   (function)
 *   - window.readUrlParams           (function)
 *   - window.writeUrlParams          (function)
 *   - window.buildShareUrl           (function)
 *   - window.WhaleAudio              (namespace object with all of the above)
 */
(function (root) {
  "use strict";

  const AudioCtx =
    typeof root !== "undefined"
      ? root.AudioContext || root.webkitAudioContext || null
      : null;

  const DEFAULT_RATES = [1.0, 0.5, 0.25];
  const VALID_FILTERS = ["raw", "whale"];

  /**
   * Decode a base64 string (with or without data: URL prefix) into an ArrayBuffer.
   * @param {string} base64Str
   * @returns {ArrayBuffer}
   */
  function base64ToArrayBuffer(base64Str) {
    if (typeof base64Str !== "string" || base64Str.length === 0) {
      throw new Error("base64ToArrayBuffer: expected non-empty base64 string");
    }
    const commaIdx = base64Str.indexOf(",");
    const clean = (commaIdx !== -1 ? base64Str.slice(commaIdx + 1) : base64Str).replace(/\s+/g, "");
    const binary = root.atob(clean);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  /**
   * Cross-browser AudioContext.decodeAudioData wrapper (supports both Promise and callback forms).
   * Always copies the ArrayBuffer first so callers retain ownership if needed.
   * @param {AudioContext} ctx
   * @param {ArrayBuffer} arrayBuffer
   * @returns {Promise<AudioBuffer>}
   */
  function decodeAudioCompat(ctx, arrayBuffer) {
    const copy = arrayBuffer.slice(0);
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = ctx.decodeAudioData(
          copy,
          (decoded) => resolve(decoded),
          (err) => reject(err || new Error("Failed to decode audio buffer"))
        );
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Normalize coda start markers from Modal API (`[{t, p}]` or `[1.2, 3.4]`).
   * @param {Array} markers
   * @returns {Array<{t: number, p: number}>}
   */
  function normalizeCodaMarkers(markers) {
    if (!Array.isArray(markers)) return [];
    const out = [];
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      if (typeof m === "number" && Number.isFinite(m)) {
        out.push({ t: m, p: 1.0 });
      } else if (m && typeof m === "object" && Number.isFinite(Number(m.t))) {
        out.push({
          t: Number(m.t),
          p: Number.isFinite(Number(m.p)) ? Number(m.p) : 1.0,
        });
      }
    }
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  // ============================================================================
  // 1 & 2. WhaleAudioEngine — WebAudio Playback + "Whale Ear" Processing Chain
  // ============================================================================

  class WhaleAudioEngine {
    /**
     * @param {Object} [options]
     * @param {number} [options.playbackRate=1.0]     Initial speed (1.0, 0.5, 0.25)
     * @param {'raw'|'whale'} [options.filterMode='raw'] Initial filter mode
     * @param {boolean} [options.sonarPing=false]      Enable synthesized sonar chime on coda starts
     * @param {number} [options.volume=0.9]           Master volume (0..1.5)
     * @param {number} [options.highpassHz=1500]      Whale Ear highpass cutoff (Hz)
     * @param {number} [options.bandpassHz=4500]      Whale Ear bandpass center (Hz)
     * @param {number} [options.bandpassQ=0.85]       Whale Ear bandpass Q factor
     * @param {number} [options.whaleMakeupGain=1.45] Makeup gain for Whale Ear path
     * @param {number} [options.sonarGain=0.14]       Volume of sonar ping chime
     */
    constructor(options = {}) {
      this._opts = {
        highpassHz: Number.isFinite(options.highpassHz) ? options.highpassHz : 1500,
        bandpassHz: Number.isFinite(options.bandpassHz) ? options.bandpassHz : 4500,
        bandpassQ: Number.isFinite(options.bandpassQ) ? options.bandpassQ : 0.85,
        whaleMakeupGain: Number.isFinite(options.whaleMakeupGain) ? options.whaleMakeupGain : 1.45,
        sonarGain: Number.isFinite(options.sonarGain) ? options.sonarGain : 0.14,
      };

      this._ctx = null;
      this._nodes = null;
      this._source = null;
      this._buffer = null;
      this._metadata = null;

      // Playback state
      this._playing = false;
      this._playbackRate = Number.isFinite(options.playbackRate) ? options.playbackRate : 1.0;
      this._filterMode = VALID_FILTERS.includes(options.filterMode) ? options.filterMode : "raw";
      this._sonarPing = options.sonarPing !== undefined ? Boolean(options.sonarPing) : false;
      this._volume = Number.isFinite(options.volume) ? options.volume : 0.9;

      // Accurate playhead tracking across live playbackRate changes
      this._anchorOffset = 0;
      this._anchorCtxTime = 0;

      // Segment loop state
      this._loopActive = false;
      this._loopStart = 0;
      this._loopEnd = 0;

      // Coda markers for sonar ping
      this._codaMarkers = [];
      this._lastTickTime = -1;

      // RAF handle
      this._rafId = null;

      // Event listeners
      this._timeListeners = new Set();
      this._stateListeners = new Set();
      this._endedListeners = new Set();
      this._codaCrossListeners = new Set();
    }

    /**
     * Lazily create the AudioContext and build the dual-path Whale Ear DSP graph.
     * @returns {AudioContext}
     */
    _ensureContext() {
      if (this._ctx) return this._ctx;
      if (!AudioCtx) {
        throw new Error("WebAudio API (AudioContext) is not supported in this environment");
      }
      const ctx = new AudioCtx();
      this._ctx = ctx;

      // Graph:
      // source -> inputGain -+-> rawGain --------------------------------------------+-> masterGain -> limiter -> analyser -> destination
      //                      +-> highpass(1.5k) -> bandpass(4.5k) -> whaleMakeup -> whaleGain -+
      const inputGain = ctx.createGain();
      const rawGain = ctx.createGain();
      const whaleGain = ctx.createGain();
      const whaleMakeup = ctx.createGain();
      const masterGain = ctx.createGain();

      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = this._opts.highpassHz;
      highpass.Q.value = 0.707;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.frequency.value = this._opts.bandpassHz;
      bandpass.Q.value = this._opts.bandpassQ;

      whaleMakeup.gain.value = this._opts.whaleMakeupGain;
      masterGain.gain.value = this._volume;

      const isWhale = this._filterMode === "whale";
      rawGain.gain.value = isWhale ? 0.0 : 1.0;
      whaleGain.gain.value = isWhale ? 1.0 : 0.0;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3.0;
      limiter.knee.value = 6.0;
      limiter.ratio.value = 8.0;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.1;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;

      // Wire dry (raw) branch
      inputGain.connect(rawGain);
      rawGain.connect(masterGain);

      // Wire wet (Whale Ear) branch
      inputGain.connect(highpass);
      highpass.connect(bandpass);
      bandpass.connect(whaleMakeup);
      whaleMakeup.connect(whaleGain);
      whaleGain.connect(masterGain);

      // Output stage
      masterGain.connect(limiter);
      limiter.connect(analyser);
      analyser.connect(ctx.destination);

      this._nodes = {
        inputGain,
        rawGain,
        whaleGain,
        whaleMakeup,
        highpass,
        bandpass,
        masterGain,
        limiter,
        analyser,
      };
      return ctx;
    }

    /**
     * Resume AudioContext if suspended (e.g. browser autoplay policy).
     * @returns {Promise<void>}
     */
    async resumeContext() {
      const ctx = this._ensureContext();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
    }

    /**
     * Decode a base64 WAV string into an AudioBuffer without touching current playback.
     * Useful for OceanRadioController background pre-decoding.
     * @param {string} base64Str
     * @returns {Promise<AudioBuffer>}
     */
    async decodeBase64Wav(base64Str) {
      const ctx = this._ensureContext();
      const ab = base64ToArrayBuffer(base64Str);
      return decodeAudioCompat(ctx, ab);
    }

    /**
     * Load a base64-encoded WAV from the Modal API into the engine.
     * @param {string} base64Str
     * @param {Object} [metadata] Optional API payload (extracts decoded groups if present)
     * @returns {Promise<AudioBuffer>}
     */
    async loadBase64Wav(base64Str, metadata = null) {
      const buffer = await this.decodeBase64Wav(base64Str);
      return this.loadAudioBuffer(buffer, metadata);
    }

    /**
     * Load an ArrayBuffer containing WAV/FLAC/etc. audio into the engine.
     * @param {ArrayBuffer} arrayBuffer
     * @param {Object} [metadata]
     * @returns {Promise<AudioBuffer>}
     */
    async loadArrayBuffer(arrayBuffer, metadata = null) {
      const ctx = this._ensureContext();
      const buffer = await decodeAudioCompat(ctx, arrayBuffer);
      return this.loadAudioBuffer(buffer, metadata);
    }

    /**
     * Load an already-decoded AudioBuffer immediately (zero decode latency).
     * @param {AudioBuffer} audioBuffer
     * @param {Object} [metadata]
     * @returns {AudioBuffer}
     */
    loadAudioBuffer(audioBuffer, metadata = null) {
      this._stopSourceOnly();
      this._playing = false;
      this._stopRaf();

      this._buffer = audioBuffer;
      this._metadata = metadata || null;
      this._anchorOffset = 0;
      this._anchorCtxTime = this._ctx ? this._ctx.currentTime : 0;
      this._loopActive = false;
      this._loopStart = 0;
      this._loopEnd = audioBuffer ? audioBuffer.duration : 0;
      this._lastTickTime = -1;

      if (metadata && Array.isArray(metadata.codas)) {
        this.setCodaMarkers(metadata.codas.map(function (cd) { return cd.start_s; }));
      } else {
        this._codaMarkers = [];
      }

      this._emitTimeUpdate(0);
      this._emitStateChange();
      return audioBuffer;
    }

    /**
     * Set detected coda start times for sonar ping chimes.
     * @param {Array<{t: number, p?: number}|number>} codaStarts
     */
    setCodaMarkers(codaStarts) {
      this._codaMarkers = normalizeCodaMarkers(codaStarts);
    }

    /**
     * Start or resume playback.
     * @param {number} [offsetSec] Optional start position in seconds
     * @returns {Promise<boolean>}
     */
    async play(offsetSec) {
      if (!this._buffer) return false;
      const ctx = this._ensureContext();
      if (ctx.state === "suspended") {
        const buffer = this._buffer;
        await ctx.resume();
        if (this._buffer !== buffer) return false;
      }

      const dur = this._buffer.duration;
      let startAt = Number.isFinite(offsetSec) ? offsetSec : this._anchorOffset;
      if (this._loopActive) {
        if (startAt < this._loopStart || startAt >= this._loopEnd) {
          startAt = this._loopStart;
        }
      } else if (startAt >= dur - 0.005 || startAt < 0) {
        startAt = 0;
      }

      this._startSourceAt(startAt);
      this._playing = true;
      this._lastTickTime = startAt - 0.0001;
      this._startRaf();
      this._emitStateChange();
      return true;
    }

    /**
     * Pause playback, preserving current playhead position.
     */
    pause() {
      if (!this._playing) return;
      const pos = this.getCurrentTime();
      this._stopSourceOnly();
      this._playing = false;
      this._anchorOffset = pos;
      this._anchorCtxTime = this._ctx ? this._ctx.currentTime : 0;
      this._stopRaf();
      this._emitTimeUpdate(pos);
      this._emitStateChange();
    }

    /**
     * Stop playback and reset playhead to 0 (clears segment loop).
     */
    stop() {
      this._stopSourceOnly();
      this._playing = false;
      this._loopActive = false;
      this._anchorOffset = 0;
      this._anchorCtxTime = this._ctx ? this._ctx.currentTime : 0;
      this._lastTickTime = -1;
      this._stopRaf();
      this._emitTimeUpdate(0);
      this._emitStateChange();
    }

    /**
     * Toggle play / pause.
     * @returns {Promise<boolean>} New playing state
     */
    async toggle() {
      if (this._playing) {
        this.pause();
        return false;
      }
      return this.play();
    }

    /**
     * Seek to a specific time in seconds.
     * @param {number} sec
     */
    seek(sec) {
      if (!this._buffer) return;
      const dur = this._buffer.duration;
      const clamped = Math.max(0, Math.min(dur, Number(sec) || 0));

      if (this._loopActive && (clamped < this._loopStart || clamped >= this._loopEnd)) {
        this._loopActive = false;
      }

      this._anchorOffset = clamped;
      this._anchorCtxTime = this._ctx ? this._ctx.currentTime : 0;
      this._lastTickTime = clamped - 0.0001;

      if (this._playing) {
        this._startSourceAt(clamped);
      }
      this._emitTimeUpdate(clamped);
      this._emitStateChange();
    }

    /**
     * Loop a specific time segment [startS, endS] (e.g. a detected coda or click burst).
     * Starts playback immediately from startS.
     * @param {number} startS
     * @param {number} endS
     * @returns {Promise<boolean>}
     */
    async loopSegment(startS, endS) {
      if (!this._buffer) return false;
      const dur = this._buffer.duration;
      const s = Math.max(0, Math.min(dur - 0.02, Number(startS) || 0));
      const e = Math.max(s + 0.02, Math.min(dur, Number(endS) || dur));
      this._loopActive = true;
      this._loopStart = s;
      this._loopEnd = e;
      return this.play(s);
    }

    /**
     * Exit segment loop mode (playback continues to end of buffer if playing).
     */
    clearLoop() {
      if (!this._loopActive) return;
      const pos = this.getCurrentTime();
      this._loopActive = false;
      if (this._playing && this._source) {
        this._source.loop = false;
        this._anchorOffset = pos;
        this._anchorCtxTime = this._ctx ? this._ctx.currentTime : 0;
      }
      this._emitStateChange();
    }

    /**
     * Get current loop state.
     * @returns {{active: boolean, startS: number, endS: number}}
     */
    getLoopState() {
      return {
        active: this._loopActive,
        startS: this._loopStart,
        endS: this._loopEnd,
      };
    }

    /**
     * Get accurate current playhead time in seconds.
     * @returns {number}
     */
    getCurrentTime() {
      if (!this._buffer) return 0;
      const dur = this._buffer.duration;
      if (!this._playing || !this._ctx) {
        return Math.max(0, Math.min(dur, this._anchorOffset));
      }
      const elapsed = (this._ctx.currentTime - this._anchorCtxTime) * this._playbackRate;
      const rawPos = this._anchorOffset + elapsed;
      if (this._loopActive && this._loopEnd > this._loopStart) {
        const span = this._loopEnd - this._loopStart;
        if (rawPos >= this._loopStart) {
          return this._loopStart + ((rawPos - this._loopStart) % span);
        }
      }
      return Math.max(0, Math.min(dur, rawPos));
    }

    /**
     * Get loaded buffer duration in seconds.
     * @returns {number}
     */
    getDuration() {
      return this._buffer ? this._buffer.duration : 0;
    }

    /**
     * @returns {boolean}
     */
    isPlaying() {
      return this._playing;
    }

    /**
     * Set playback speed live (1.0 = Normal, 0.5 = Slow-Mo Whale Ear, 0.25 = Deep Inspect).
     * Glitch-free: re-anchors playhead clock before updating playbackRate.
     * @param {number} rate
     * @returns {number} Applied rate
     */
    setPlaybackRate(rate) {
      const clamped = Math.max(0.125, Math.min(4.0, Number(rate) || 1.0));
      if (clamped === this._playbackRate) return clamped;

      if (this._playing && this._ctx && this._source) {
        const nowPos = this.getCurrentTime();
        const nowCtx = this._ctx.currentTime;
        this._anchorOffset = nowPos;
        this._anchorCtxTime = nowCtx;
        this._source.playbackRate.setValueAtTime(clamped, nowCtx);
      }

      this._playbackRate = clamped;
      this._emitStateChange();
      return clamped;
    }

    /**
     * Cycle playback rate through 1.0x -> 0.5x -> 0.25x -> 1.0x.
     * @returns {number} New playback rate
     */
    cyclePlaybackRate() {
      const idx = DEFAULT_RATES.findIndex((r) => Math.abs(r - this._playbackRate) < 0.01);
      const nextRate = DEFAULT_RATES[(idx + 1) % DEFAULT_RATES.length];
      return this.setPlaybackRate(nextRate);
    }

    /**
     * @returns {number}
     */
    getPlaybackRate() {
      return this._playbackRate;
    }

    /**
     * Switch live DSP filter mode:
     *   - 'raw': bypass (full spectrum hydrophone audio)
     *   - 'whale': highpass 1.5 kHz + bandpass ~4.5 kHz (strips ship rumble & surf)
     * Uses a 15ms linear crossfade to avoid audible clicks/pops.
     * @param {'raw'|'whale'} mode
     * @returns {'raw'|'whale'}
     */
    setFilterMode(mode) {
      const normalized = mode === "whale" ? "whale" : "raw";
      this._filterMode = normalized;

      if (this._ctx && this._nodes) {
        const now = this._ctx.currentTime;
        const fade = 0.015;
        const isWhale = normalized === "whale";
        this._nodes.rawGain.gain.cancelScheduledValues(now);
        this._nodes.whaleGain.gain.cancelScheduledValues(now);
        this._nodes.rawGain.gain.setValueAtTime(this._nodes.rawGain.gain.value, now);
        this._nodes.whaleGain.gain.setValueAtTime(this._nodes.whaleGain.gain.value, now);
        this._nodes.rawGain.gain.linearRampToValueAtTime(isWhale ? 0.0 : 1.0, now + fade);
        this._nodes.whaleGain.gain.linearRampToValueAtTime(isWhale ? 1.0 : 0.0, now + fade);
      }

      this._emitStateChange();
      return normalized;
    }

    /**
     * Toggle between 'raw' and 'whale' filter modes.
     * @returns {'raw'|'whale'} New mode
     */
    toggleFilterMode() {
      return this.setFilterMode(this._filterMode === "whale" ? "raw" : "whale");
    }

    /**
     * @returns {'raw'|'whale'}
     */
    getFilterMode() {
      return this._filterMode;
    }

    /**
     * Enable or disable the synthesized WebAudio sonar chime on detected coda starts.
     * @param {boolean} enabled
     * @returns {boolean}
     */
    setSonarPing(enabled) {
      this._sonarPing = Boolean(enabled);
      this._emitStateChange();
      return this._sonarPing;
    }

    /**
     * @returns {boolean}
     */
    getSonarPing() {
      return this._sonarPing;
    }

    /**
     * Set master output volume (0.0 .. 1.5).
     * @param {number} vol
     */
    setVolume(vol) {
      const clamped = Math.max(0, Math.min(1.5, Number(vol) || 0));
      this._volume = clamped;
      if (this._ctx && this._nodes) {
        const now = this._ctx.currentTime;
        this._nodes.masterGain.gain.setTargetAtTime(clamped, now, 0.015);
      }
      this._emitStateChange();
    }

    /**
     * @returns {number}
     */
    getVolume() {
      return this._volume;
    }

    /**
     * Trigger a subtle synthesized sonar chime manually (or on coda crossing).
     * @param {number} [confidence=1.0] Coda confidence 0..1 scales chime presence slightly
     */
    triggerSonarPing(confidence = 1.0) {
      if (!this._ctx || !this._nodes || this._ctx.state !== "running") return;
      const ctx = this._ctx;
      const now = ctx.currentTime;
      const conf = Math.max(0.35, Math.min(1.0, Number(confidence) || 1.0));
      const peakGain = this._opts.sonarGain * conf;

      // Primary pure sine ping (1320 Hz -> gentle underwater Doppler drop to 1260 Hz)
      const osc1 = ctx.createOscillator();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(1320, now);
      osc1.frequency.exponentialRampToValueAtTime(1260, now + 0.22);

      // Subtle harmonic shimmer (2640 Hz, very quiet)
      const osc2 = ctx.createOscillator();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(2640, now);

      const env1 = ctx.createGain();
      env1.gain.setValueAtTime(0.0001, now);
      env1.gain.linearRampToValueAtTime(peakGain, now + 0.008);
      env1.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      const env2 = ctx.createGain();
      env2.gain.setValueAtTime(0.0001, now);
      env2.gain.linearRampToValueAtTime(peakGain * 0.25, now + 0.006);
      env2.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

      osc1.connect(env1);
      osc2.connect(env2);
      env1.connect(this._nodes.limiter);
      env2.connect(this._nodes.limiter);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.28);
      osc2.stop(now + 0.16);
    }

    /**
     * Expose AnalyserNode for optional live level meters / oscilloscope overlays.
     * @returns {AnalyserNode|null}
     */
    getAnalyserNode() {
      return this._nodes ? this._nodes.analyser : null;
    }

    /**
     * Subscribe to 60fps playhead updates.
     * @param {(currentTimeS: number, durationS: number, state: Object) => void} cb
     * @returns {() => void} Unsubscribe function
     */
    onTimeUpdate(cb) {
      if (typeof cb !== "function") return () => {};
      this._timeListeners.add(cb);
      return () => this._timeListeners.delete(cb);
    }

    /**
     * Subscribe to playback/filter/rate/loop state changes.
     * @param {(state: Object) => void} cb
     * @returns {() => void}
     */
    onStateChange(cb) {
      if (typeof cb !== "function") return () => {};
      this._stateListeners.add(cb);
      return () => this._stateListeners.delete(cb);
    }

    /**
     * Subscribe to natural end-of-buffer events (not fired on manual pause/stop/seek).
     * @param {(info: {duration: number, metadata: Object|null}) => void} cb
     * @returns {() => void}
     */
    onEnded(cb) {
      if (typeof cb !== "function") return () => {};
      this._endedListeners.add(cb);
      return () => this._endedListeners.delete(cb);
    }

    /**
     * Subscribe to playhead crossing a detected coda start marker.
     * @param {(marker: {t: number, p: number}) => void} cb
     * @returns {() => void}
     */
    onCodaCross(cb) {
      if (typeof cb !== "function") return () => {};
      this._codaCrossListeners.add(cb);
      return () => this._codaCrossListeners.delete(cb);
    }

    /**
     * Get a snapshot of current engine state.
     */
    getState() {
      return {
        playing: this._playing,
        currentTime: this.getCurrentTime(),
        duration: this.getDuration(),
        playbackRate: this._playbackRate,
        filterMode: this._filterMode,
        sonarPing: this._sonarPing,
        volume: this._volume,
        loop: this.getLoopState(),
        hasAudio: Boolean(this._buffer),
      };
    }

    /**
     * Cleanly release all audio resources.
     */
    destroy() {
      this.stop();
      this._timeListeners.clear();
      this._stateListeners.clear();
      this._endedListeners.clear();
      this._codaCrossListeners.clear();
      if (this._ctx && typeof this._ctx.close === "function") {
        this._ctx.close().catch(() => {});
      }
      this._ctx = null;
      this._nodes = null;
      this._buffer = null;
    }

    // ---- Internal helpers ----

    _startSourceAt(offsetSec) {
      this._stopSourceOnly();
      const ctx = this._ensureContext();
      const src = ctx.createBufferSource();
      src.buffer = this._buffer;
      src.playbackRate.value = this._playbackRate;

      if (this._loopActive && this._loopEnd > this._loopStart) {
        src.loop = true;
        src.loopStart = this._loopStart;
        src.loopEnd = this._loopEnd;
      }

      src.connect(this._nodes.inputGain);
      const now = ctx.currentTime;
      this._anchorOffset = offsetSec;
      this._anchorCtxTime = now;
      this._source = src;

      src.onended = () => {
        // Ignore if this source was already superseded by pause/seek/load
        if (this._source !== src) return;
        this._source = null;
        this._playing = false;
        this._stopRaf();
        const dur = this._buffer ? this._buffer.duration : 0;
        this._anchorOffset = dur;
        this._emitTimeUpdate(dur);
        this._emitStateChange();
        for (const cb of this._endedListeners) {
          try {
            cb({ duration: dur, metadata: this._metadata });
          } catch (_) {
            // Isolate listener errors
          }
        }
      };

      src.start(now, offsetSec);
    }

    _stopSourceOnly() {
      if (!this._source) return;
      const src = this._source;
      this._source = null;
      src.onended = null;
      try {
        src.stop();
      } catch (_) {
        // Ignore InvalidStateError if already stopped
      }
      try {
        src.disconnect();
      } catch (_) {}
    }

    _startRaf() {
      this._stopRaf();
      const raf =
        typeof root.requestAnimationFrame === "function"
          ? root.requestAnimationFrame.bind(root)
          : (fn) => setTimeout(fn, 16);

      const tick = () => {
        if (!this._playing) return;
        const curr = this.getCurrentTime();
        this._checkCodaCrossings(this._lastTickTime, curr);
        this._lastTickTime = curr;
        this._emitTimeUpdate(curr);
        this._rafId = raf(tick);
      };
      this._rafId = raf(tick);
    }

    _stopRaf() {
      if (this._rafId === null) return;
      if (typeof root.cancelAnimationFrame === "function") {
        root.cancelAnimationFrame(this._rafId);
      } else {
        clearTimeout(this._rafId);
      }
      this._rafId = null;
    }

    _checkCodaCrossings(prevT, currT) {
      if (this._codaMarkers.length === 0) return;
      // Handle segment loop wraparound
      const wrapped = currT < prevT;
      for (let i = 0; i < this._codaMarkers.length; i++) {
        const m = this._codaMarkers[i];
        const crossed = wrapped
          ? (m.t > prevT && m.t <= this._loopEnd) || (m.t >= this._loopStart && m.t <= currT)
          : m.t > prevT && m.t <= currT;
        if (crossed) {
          if (this._sonarPing) {
            this.triggerSonarPing(m.p);
          }
          for (const cb of this._codaCrossListeners) {
            try {
              cb(m);
            } catch (_) {}
          }
        }
      }
    }

    _emitTimeUpdate(t) {
      const dur = this.getDuration();
      const state = this.getState();
      for (const cb of this._timeListeners) {
        try {
          cb(t, dur, state);
        } catch (_) {}
      }
    }

    _emitStateChange() {
      const state = this.getState();
      for (const cb of this._stateListeners) {
        try {
          cb(state);
        } catch (_) {}
      }
    }
  }

  // ============================================================================
  // 3. OceanRadioController — Continuous Lookahead Deep-Ocean Listening
  // ============================================================================

  class OceanRadioController {
    /**
     * @param {WhaleAudioEngine} engine
     * @param {Object} options
     * @param {(offsetS: number, signal?: AbortSignal) => Promise<Object>} options.fetchFn
     *   Async function returning Modal API JSON (`{ audio_wav_b64, duration_s, coda_starts, ... }`).
     * @param {number} [options.windowSec=6]             Window advance step in seconds
     * @param {number|null} [options.maxOffsetS=580]     Optional wrap limit (null = unbounded)
     * @param {number} [options.prefetchAtProgress=0.35] Trigger prefetch at 35% of window
     * @param {(payload: Object, meta: {offsetS: number, prefetched: boolean}) => void} [options.onWindowChange]
     * @param {(status: 'idle'|'fetching'|'ready'|'error', info: Object) => void} [options.onPrefetchState]
     * @param {(active: boolean, info: Object) => void} [options.onStateChange]
     * @param {(err: Error) => void} [options.onError]
     */
    constructor(engine, options = {}) {
      if (!engine || !(engine instanceof WhaleAudioEngine)) {
        throw new Error("OceanRadioController requires a WhaleAudioEngine instance");
      }
      if (typeof options.fetchFn !== "function") {
        throw new Error("OceanRadioController requires options.fetchFn(offsetS, signal)");
      }

      this._engine = engine;
      this._fetchFn = options.fetchFn;
      this._windowSec = Number.isFinite(options.windowSec) ? options.windowSec : 6;
      this._maxOffsetS = options.maxOffsetS === undefined ? 580 : options.maxOffsetS;
      this._prefetchAtProgress = Number.isFinite(options.prefetchAtProgress)
        ? options.prefetchAtProgress
        : 0.35;

      this._onWindowChange = options.onWindowChange || null;
      this._onPrefetchState = options.onPrefetchState || null;
      this._onStateChange = options.onStateChange || null;
      this._onError = options.onError || null;

      this._active = false;
      this._currentOffsetS = 0;
      this._generation = 0;

      // Prefetch slot: { offsetS, promise, payload, audioBuffer, abortCtrl }
      this._prefetch = null;

      this._unsubTime = this._engine.onTimeUpdate((t, dur) => {
        if (!this._active || dur <= 0) return;
        if (!this._prefetch && t / dur >= this._prefetchAtProgress) {
          this._startPrefetch(this._nextOffset(this._currentOffsetS));
        }
      });

      this._unsubEnded = this._engine.onEnded(() => {
        if (!this._active) return;
        this._advanceToNext();
      });
    }

    /**
     * Start continuous Ocean Radio mode.
     * @param {number} [startOffsetS] Starting offset in seconds (defaults to currentOffsetS)
     * @param {Object} [opts]
     * @param {boolean} [opts.useLoaded=false] If true and engine already has audio, play it immediately and prefetch next
     */
    async start(startOffsetS, opts = {}) {
      const gen = ++this._generation;
      this._cancelPrefetch();
      this._active = true;
      if (Number.isFinite(startOffsetS)) {
        this._currentOffsetS = startOffsetS;
      }
      this._emitState();

      try {
        if (opts.useLoaded && this._engine.getDuration() > 0) {
          this._engine.clearLoop();
          await this._engine.play();
          if (gen !== this._generation || !this._active) return;
          this._startPrefetch(this._nextOffset(this._currentOffsetS));
          return;
        }

        const slot = await this._fetchAndDecode(this._currentOffsetS, gen);
        if (gen !== this._generation || !this._active || !slot) return;

        this._engine.loadAudioBuffer(slot.audioBuffer, slot.payload);
        if (this._onWindowChange) {
          this._onWindowChange(slot.payload, { offsetS: slot.offsetS, prefetched: false });
        }
        await this._engine.play(0);
        if (gen !== this._generation || !this._active) return;

        // Immediately start prefetching the next 6s window in background
        this._startPrefetch(this._nextOffset(this._currentOffsetS));
      } catch (err) {
        if (gen !== this._generation) return;
        this._active = false;
        this._emitState();
        if (this._onError) this._onError(err);
      }
    }

    /**
     * Stop Ocean Radio mode and cancel any background prefetch.
     * @param {Object} [opts]
     * @param {boolean} [opts.pauseAudio=false] If true, also pauses current audio playback
     */
    stop(opts = {}) {
      if (!this._active && !this._prefetch) return;
      this._generation++;
      this._active = false;
      this._cancelPrefetch();
      if (opts.pauseAudio) {
        this._engine.pause();
      }
      this._emitPrefetch("idle", {});
      this._emitState();
    }

    /**
     * Toggle Ocean Radio on/off.
     * @param {number} [startOffsetS]
     * @param {Object} [opts]
     * @returns {Promise<boolean>} New active state
     */
    async toggle(startOffsetS, opts = {}) {
      if (this._active) {
        this.stop(opts);
        return false;
      }
      await this.start(startOffsetS, opts);
      return this._active;
    }

    /**
     * Update the tracked offset (e.g. after user manually seeks/steps) and clear stale prefetch.
     * @param {number} offsetS
     */
    setOffset(offsetS) {
      this._currentOffsetS = Number(offsetS) || 0;
      this._cancelPrefetch();
      if (this._active) {
        this._startPrefetch(this._nextOffset(this._currentOffsetS));
      }
    }

    /**
     * Immediately advance to the next 6s window (uses prefetched buffer if ready!).
     */
    async next() {
      await this._advanceToNext();
    }

    /**
     * @returns {boolean}
     */
    isActive() {
      return this._active;
    }

    /**
     * @returns {number}
     */
    getCurrentOffset() {
      return this._currentOffsetS;
    }

    /**
     * Disconnect from engine listeners and cancel prefetches.
     */
    destroy() {
      this.stop();
      if (this._unsubTime) this._unsubTime();
      if (this._unsubEnded) this._unsubEnded();
    }

    // ---- Internal helpers ----

    _nextOffset(offsetS) {
      const next = offsetS + this._windowSec;
      if (this._maxOffsetS !== null && next > this._maxOffsetS) {
        return 0;
      }
      return next;
    }

    _startPrefetch(nextOffsetS) {
      if (this._prefetch && this._prefetch.offsetS === nextOffsetS) return;
      this._cancelPrefetch();

      const gen = this._generation;
      const abortCtrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      this._emitPrefetch("fetching", { nextOffsetS });

      const slot = {
        offsetS: nextOffsetS,
        abortCtrl,
        payload: null,
        audioBuffer: null,
        ready: false,
        error: null,
        promise: null,
      };

      slot.promise = this._fetchAndDecode(nextOffsetS, gen, abortCtrl ? abortCtrl.signal : undefined)
        .then((res) => {
          if (gen !== this._generation || !res) return null;
          slot.payload = res.payload;
          slot.audioBuffer = res.audioBuffer;
          slot.ready = true;
          this._emitPrefetch("ready", { nextOffsetS });
          return slot;
        })
        .catch((err) => {
          if (gen !== this._generation || (err && err.name === "AbortError")) return null;
          slot.error = err;
          this._emitPrefetch("error", { nextOffsetS, error: err });
          return null;
        });

      this._prefetch = slot;
    }

    async _fetchAndDecode(offsetS, gen, signal) {
      const payload = await this._fetchFn(offsetS, signal);
      if (gen !== this._generation) return null;
      if (!payload || !payload.audio_wav_b64) {
        throw new Error("OceanRadioController: fetchFn response missing audio_wav_b64");
      }
      const audioBuffer = await this._engine.decodeBase64Wav(payload.audio_wav_b64);
      if (gen !== this._generation) return null;
      return { offsetS, payload, audioBuffer };
    }

    async _advanceToNext() {
      const gen = this._generation;
      const targetOffset = this._nextOffset(this._currentOffsetS);

      try {
        let readySlot = null;
        let wasPrefetched = false;

        if (this._prefetch && this._prefetch.offsetS === targetOffset) {
          wasPrefetched = this._prefetch.ready;
          const pending = this._prefetch;
          this._prefetch = null;
          readySlot = pending.ready ? pending : await pending.promise;
        }

        if (!readySlot && gen === this._generation) {
          readySlot = await this._fetchAndDecode(targetOffset, gen);
        }

        if (gen !== this._generation || !readySlot) return;

        this._currentOffsetS = readySlot.offsetS;
        this._engine.loadAudioBuffer(readySlot.audioBuffer, readySlot.payload);
        if (this._onWindowChange) {
          this._onWindowChange(readySlot.payload, {
            offsetS: readySlot.offsetS,
            prefetched: wasPrefetched,
          });
        }

        if (this._active) {
          await this._engine.play(0);
          if (gen === this._generation && this._active) {
            this._startPrefetch(this._nextOffset(this._currentOffsetS));
          }
        }
      } catch (err) {
        if (gen !== this._generation) return;
        this._active = false;
        this._emitState();
        if (this._onError) this._onError(err);
      }
    }

    _cancelPrefetch() {
      if (this._prefetch && this._prefetch.abortCtrl) {
        try {
          this._prefetch.abortCtrl.abort();
        } catch (_) {}
      }
      this._prefetch = null;
    }

    _emitPrefetch(status, info) {
      if (this._onPrefetchState) {
        try {
          this._onPrefetchState(status, info);
        } catch (_) {}
      }
    }

    _emitState() {
      if (this._onStateChange) {
        try {
          this._onStateChange(this._active, { currentOffsetS: this._currentOffsetS });
        } catch (_) {}
      }
    }
  }

  // ============================================================================
  // 4A. Drag-and-Drop WAV / FLAC Upload Helper (POST /detect_upload)
  // ============================================================================

  const DEFAULT_UPLOAD_EXTS = [".wav", ".flac", ".ogg", ".mp3", ".m4a"];

  /**
   * Upload a local WAV/FLAC audio file to the Modal `POST /detect_upload` endpoint.
   *
   * @param {File|Blob} file            Browser File/Blob object
   * @param {string} uploadUrl          Full Modal endpoint URL (e.g. `.../detect_upload`)
   * @param {Object} [opts]
   * @param {string} [opts.fieldName='file']        Multipart form field name
   * @param {number} [opts.maxBytes=52428800]       Max allowed file size (default 50 MB)
   * @param {string[]} [opts.allowedExtensions]     Allowed extensions (default wav/flac/ogg/mp3/m4a)
   * @param {Object} [opts.params]                  Extra form fields (e.g. `{ click_thr: 0.45, coda_thr: 0.5 }`)
   * @param {(percent: number) => void} [opts.onProgress] Upload progress callback (0..100)
   * @param {AbortSignal} [opts.signal]             Optional AbortSignal
   * @returns {Promise<Object>} Parsed Modal JSON detection payload
   */
  async function uploadAudioFile(file, uploadUrl, opts = {}) {
    if (!file) throw new Error("uploadAudioFile: no file provided");
    if (!uploadUrl) throw new Error("uploadAudioFile: uploadUrl is required");

    const maxBytes = Number.isFinite(opts.maxBytes) ? opts.maxBytes : 50 * 1024 * 1024;
    const allowed = Array.isArray(opts.allowedExtensions)
      ? opts.allowedExtensions
      : DEFAULT_UPLOAD_EXTS;

    if (file.size > maxBytes) {
      throw new Error(
        `File too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max ${(
          maxBytes /
          (1024 * 1024)
        ).toFixed(0)} MB.`
      );
    }

    const name = (file.name || "").toLowerCase();
    if (name && allowed.length > 0 && !allowed.some((ext) => name.endsWith(ext))) {
      throw new Error(`Unsupported audio format "${file.name}". Expected ${allowed.join(", ")}.`);
    }

    const form = new FormData();
    form.append(opts.fieldName || "file", file, file.name || "upload.wav");
    if (opts.params && typeof opts.params === "object") {
      for (const [k, v] of Object.entries(opts.params)) {
        if (v !== undefined && v !== null) form.append(k, String(v));
      }
    }

    // Use XMLHttpRequest when progress reporting is requested
    if (typeof opts.onProgress === "function" && typeof XMLHttpRequest !== "undefined") {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", uploadUrl, true);
        xhr.responseType = "text";

        if (opts.signal) {
          if (opts.signal.aborted) {
            reject(new DOMException("Upload aborted", "AbortError"));
            return;
          }
          opts.signal.addEventListener("abort", () => xhr.abort(), { once: true });
        }

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            opts.onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
          }
        };

        xhr.onload = () => {
          let data = null;
          try {
            data = JSON.parse(xhr.responseText);
          } catch (_) {
            reject(new Error(`Invalid JSON response (HTTP ${xhr.status})`));
            return;
          }
          if (xhr.status >= 200 && xhr.status < 300 && data && data.ok !== false) {
            opts.onProgress(100);
            resolve(data);
          } else {
            reject(new Error((data && data.error) || `Upload failed (HTTP ${xhr.status})`));
          }
        };

        xhr.onerror = () => reject(new Error("Network error during audio upload"));
        xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
        xhr.send(form);
      });
    }

    const res = await fetch(uploadUrl, {
      method: "POST",
      body: form,
      signal: opts.signal,
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
    }
    return data;
  }

  /**
   * Bind drag-and-drop (and optional <input type="file">) onto a DOM element.
   * Adds/removes CSS class `drag-over` during drag hover.
   *
   * @param {HTMLElement} dropEl
   * @param {string} uploadUrl
   * @param {Object} [opts]
   * @param {HTMLInputElement} [opts.fileInput]
   * @param {string} [opts.dragClass='drag-over']
   * @param {(file: File) => void} [opts.onStart]
   * @param {(pct: number) => void} [opts.onProgress]
   * @param {(data: Object, file: File) => void} [opts.onSuccess]
   * @param {(err: Error, file: File) => void} [opts.onError]
   * @param {Object} [opts.uploadOpts] Passed through to uploadAudioFile
   * @returns {() => void} Cleanup function
   */
  function bindDropZone(dropEl, uploadUrl, opts = {}) {
    if (!dropEl) return () => {};
    const dragClass = opts.dragClass || "drag-over";
    let dragDepth = 0;

    async function handleFile(file) {
      if (!file) return;
      if (opts.onStart) opts.onStart(file);
      try {
        const data = await uploadAudioFile(file, uploadUrl, {
          ...(opts.uploadOpts || {}),
          onProgress: opts.onProgress,
        });
        if (opts.onSuccess) opts.onSuccess(data, file);
      } catch (err) {
        if (opts.onError) opts.onError(err, file);
      }
    }

    const onDragEnter = (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth++;
      dropEl.classList.add(dragClass);
    };
    const onDragOver = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropEl.classList.remove(dragClass);
    };
    const onDrop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      dropEl.classList.remove(dragClass);
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    };
    const onInputChange = (e) => {
      const file = e.target && e.target.files && e.target.files[0];
      if (file) handleFile(file);
      e.target.value = "";
    };

    dropEl.addEventListener("dragenter", onDragEnter);
    dropEl.addEventListener("dragover", onDragOver);
    dropEl.addEventListener("dragleave", onDragLeave);
    dropEl.addEventListener("drop", onDrop);
    if (opts.fileInput) {
      opts.fileInput.addEventListener("change", onInputChange);
    }

    return () => {
      dropEl.removeEventListener("dragenter", onDragEnter);
      dropEl.removeEventListener("dragover", onDragOver);
      dropEl.removeEventListener("dragleave", onDragLeave);
      dropEl.removeEventListener("drop", onDrop);
      if (opts.fileInput) {
        opts.fileInput.removeEventListener("change", onInputChange);
      }
    };
  }

  // ============================================================================
  // 4B. Keyboard Shortcut Binder
  // ============================================================================

  /**
   * Bind global observatory keyboard shortcuts:
   *   - Space       -> Play / Pause (`onTogglePlay`)
   *   - ArrowRight  -> Next +6s window (`onNextWindow`)
   *   - ArrowLeft   -> Prev -6s window (`onPrevWindow`, optional)
   *   - S           -> Cycle slow-mo 1.0x / 0.5x / 0.25x (`onCycleSlowMo`)
   *   - F           -> Toggle Whale Ear filter raw / whale (`onToggleFilter`)
   *   - R           -> Toggle Ocean Radio (`onToggleRadio`)
   *   - P           -> Toggle Sonar Ping (`onToggleSonarPing`, optional)
   *
   * Automatically ignores keystrokes while typing in inputs, selects, or textareas,
   * and ignores modified combos (Ctrl/Cmd/Alt) so browser shortcuts stay intact.
   *
   * @param {Object} handlers
   * @param {Object} [opts]
   * @param {EventTarget} [opts.target=window]
   * @returns {() => void} Unbind function
   */
  function bindKeyboardShortcuts(handlers = {}, opts = {}) {
    const target = opts.target || root;
    if (!target || typeof target.addEventListener !== "function") return () => {};

    const onKeyDown = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;

      const el = e.target;
      if (el && el.tagName) {
        const tag = el.tagName.toUpperCase();
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) {
          return;
        }
      }

      const code = e.code;
      const key = (e.key || "").toLowerCase();

      if (code === "Space" || key === " ") {
        if (handlers.onTogglePlay) {
          e.preventDefault();
          handlers.onTogglePlay(e);
        }
      } else if (code === "ArrowRight" || key === "arrowright") {
        if (handlers.onNextWindow) {
          e.preventDefault();
          handlers.onNextWindow(e);
        }
      } else if (code === "ArrowLeft" || key === "arrowleft") {
        if (handlers.onPrevWindow) {
          e.preventDefault();
          handlers.onPrevWindow(e);
        }
      } else if (code === "KeyS" || key === "s") {
        if (handlers.onCycleSlowMo) {
          e.preventDefault();
          handlers.onCycleSlowMo(e);
        }
      } else if (code === "KeyF" || key === "f") {
        if (handlers.onToggleFilter) {
          e.preventDefault();
          handlers.onToggleFilter(e);
        }
      } else if (code === "KeyR" || key === "r") {
        if (handlers.onToggleRadio) {
          e.preventDefault();
          handlers.onToggleRadio(e);
        }
      } else if (code === "KeyP" || key === "p") {
        if (handlers.onToggleSonarPing) {
          e.preventDefault();
          handlers.onToggleSonarPing(e);
        }
      }
    };

    target.addEventListener("keydown", onKeyDown);
    return () => target.removeEventListener("keydown", onKeyDown);
  }

  // ============================================================================
  // 4C. URL Query Param Reader / Writer (?preset=...&offset=...)
  // ============================================================================

  /**
   * Read observatory state from URL query string (`?preset=...&offset=...&rate=...&filter=...&radio=...`).
   * @param {string} [searchStr] Defaults to `window.location.search`
   * @returns {{preset: string|null, offset: number|null, rate: number|null, filter: 'raw'|'whale'|null, radio: boolean|null}}
   */
  function readUrlParams(searchStr) {
    const raw =
      typeof searchStr === "string"
        ? searchStr
        : root.location && typeof root.location.search === "string"
        ? root.location.search
        : "";
    const sp = new URLSearchParams(raw);

    const preset = sp.get("preset") || null;
    const rawOff = sp.get("offset") ?? sp.get("offset_s");
    const offset = rawOff !== null && rawOff !== "" && Number.isFinite(Number(rawOff))
      ? Number(rawOff)
      : null;

    const rawRate = sp.get("rate");
    const rate = rawRate !== null && rawRate !== "" && Number.isFinite(Number(rawRate))
      ? Number(rawRate)
      : null;

    const rawFilter = sp.get("filter");
    const filter = VALID_FILTERS.includes(rawFilter) ? rawFilter : null;

    const rawRadio = sp.get("radio");
    const radio =
      rawRadio === "1" || rawRadio === "true"
        ? true
        : rawRadio === "0" || rawRadio === "false"
        ? false
        : null;

    return { preset, offset, rate, filter, radio };
  }

  /**
   * Build a shareable URL string with updated query params (preserves unrelated params).
   * @param {Object} params `{ preset?, offset?, rate?, filter?, radio? }`
   * @param {string} [baseHref] Defaults to `window.location.href`
   * @returns {string}
   */
  function buildShareUrl(params = {}, baseHref) {
    const href = baseHref || (root.location ? root.location.href : "http://localhost/");
    const url = new URL(href);
    const sp = url.searchParams;

    if (params.preset !== undefined) {
      sp.delete("sample");
      if (params.preset) sp.set("preset", String(params.preset));
      else sp.delete("preset");
    }
    if (params.sample) sp.set("sample", params.sample);
    if (params.offset !== undefined) {
      sp.delete("offset_s");
      if (params.offset !== null && Number.isFinite(Number(params.offset))) {
        sp.set("offset", String(Math.round(Number(params.offset) * 100) / 100));
      } else {
        sp.delete("offset");
      }
    }
    if (params.rate !== undefined) {
      if (params.rate && Number(params.rate) !== 1.0) sp.set("rate", String(params.rate));
      else sp.delete("rate");
    }
    if (params.filter !== undefined) {
      if (params.filter === "whale") sp.set("filter", "whale");
      else sp.delete("filter");
    }
    if (params.radio !== undefined) {
      if (params.radio) sp.set("radio", "1");
      else sp.delete("radio");
    }

    return url.toString();
  }

  /**
   * Update browser URL query params cleanly without reloading the page.
   * @param {Object} params `{ preset?, offset?, rate?, filter?, radio? }`
   * @param {Object} [opts]
   * @param {boolean} [opts.push=false] Use history.pushState instead of replaceState
   * @returns {string} Updated URL
   */
  function writeUrlParams(params = {}, opts = {}) {
    const nextUrl = buildShareUrl(params);
    if (root.history) {
      const fn = opts.push ? root.history.pushState : root.history.replaceState;
      if (typeof fn === "function") {
        try {
          fn.call(root.history, null, "", nextUrl);
        } catch (_) {
          // Ignore SecurityError in sandboxed iframes (e.g. HF Spaces embeds)
        }
      }
    }
    return nextUrl;
  }

  // ============================================================================
  // Exports
  // ============================================================================

  // Attach utility helpers as static properties on WhaleAudioEngine too for convenience
  WhaleAudioEngine.OceanRadioController = OceanRadioController;
  WhaleAudioEngine.uploadAudioFile = uploadAudioFile;
  WhaleAudioEngine.bindDropZone = bindDropZone;
  WhaleAudioEngine.bindKeyboardShortcuts = bindKeyboardShortcuts;
  WhaleAudioEngine.readUrlParams = readUrlParams;
  WhaleAudioEngine.writeUrlParams = writeUrlParams;
  WhaleAudioEngine.buildShareUrl = buildShareUrl;
  WhaleAudioEngine.base64ToArrayBuffer = base64ToArrayBuffer;

  const exported = {
    WhaleAudioEngine,
    OceanRadioController,
    uploadAudioFile,
    bindDropZone,
    bindKeyboardShortcuts,
    readUrlParams,
    writeUrlParams,
    buildShareUrl,
    base64ToArrayBuffer,
  };

  if (typeof root !== "undefined") {
    root.WhaleAudioEngine = WhaleAudioEngine;
    root.OceanRadioController = OceanRadioController;
    root.uploadAudioFile = uploadAudioFile;
    root.bindDropZone = bindDropZone;
    root.bindKeyboardShortcuts = bindKeyboardShortcuts;
    root.readUrlParams = readUrlParams;
    root.writeUrlParams = writeUrlParams;
    root.buildShareUrl = buildShareUrl;
    root.WhaleAudio = exported;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
