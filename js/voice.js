// Voice system: user-recorded lines (see hyper-maruo-voice-script.md).
// Manifest-driven so missing files never 404. Own bus + volume,
// BGM ducking, priority (death/clear/powerup > grunts), grunt
// throttling + pitch variation. IDs 01-50 per trigger map in README.
import { VOICE_FILES } from './voice-manifest.js';

const GRUNTS = new Set([9, 10, 14, 17, 20, 22, 40]);
const HIGH = new Set([3, 26, 27, 28, 29, 34, 35, 36, 37, 38, 42, 43, 44, 45]);

export class VoiceSystem {
  constructor(settings, audio) {
    this.settings = settings;
    this.audio = audio;
    this.buffers = new Map();
    this.loading = new Set();
    this.current = null; // {id, source, priority}
    this.lastGruntAt = 0;
    this.lastPlayed = new Map();
  }
  get enabled() {
    return this.settings.voiceOn !== false && !this.settings.muted &&
      Object.keys(VOICE_FILES).length > 0;
  }
  #ensureCtx() {
    this.audio.unlock();
    const ctx = this.audio.ctx;
    if (!ctx) return null;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.connect(this.audio.master);
    }
    this.bus.gain.value = (this.settings.voiceVol ?? 0.9);
    return ctx;
  }
  async #load(path) {
    if (this.buffers.has(path) || this.loading.has(path)) return this.buffers.get(path);
    this.loading.add(path);
    try {
      const res = await fetch(path);
      if (!res.ok) throw new Error('missing');
      const buf = await this.audio.ctx.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(path, buf);
      return buf;
    } catch {
      this.buffers.set(path, null); // silent skip, never retry-spam
      return null;
    } finally { this.loading.delete(path); }
  }
  /** Preload all manifest files (called after first user gesture). */
  preload() {
    if (!this.#ensureCtx()) return;
    for (const v of Object.values(VOICE_FILES))
      for (const path of [].concat(v)) this.#load(path);
  }
  /**
   * Play line id (1-50). opts: {force, throttleMs}
   * Grunts are dropped while any voice plays; high priority interrupts.
   */
  play(id, opts = {}) {
    if (!this.enabled) return false;
    const entry = VOICE_FILES[id] ?? VOICE_FILES[String(id).padStart(2, '0')];
    if (!entry) return false;
    const now = performance.now();
    const isGrunt = GRUNTS.has(id);
    if (isGrunt && now - this.lastGruntAt < (opts.throttleMs ?? 900)) return false;
    if (opts.throttleMs && now - (this.lastPlayed.get(id) || 0) < opts.throttleMs) return false;
    const priority = HIGH.has(id) ? 2 : isGrunt ? 0 : 1;
    if (this.current && priority <= this.current.priority && !opts.force) return false;
    const ctx = this.#ensureCtx();
    if (!ctx) return false;
    const paths = [].concat(entry);
    const path = paths[Math.floor(Math.random() * paths.length)];
    const start = buf => {
      if (!buf) return;
      if (this.current) { try { this.current.source.stop(); } catch {} }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (isGrunt) src.playbackRate.value = 1 + (Math.random() * 0.06 - 0.03);
      src.connect(this.bus);
      this.current = { id, source: src, priority };
      this.audio.setDuck?.(true);
      src.onended = () => {
        if (this.current?.source === src) {
          this.current = null;
          this.audio.setDuck?.(false);
        }
      };
      src.start();
      if (isGrunt) this.lastGruntAt = now;
      this.lastPlayed.set(id, now);
    };
    const cached = this.buffers.get(path);
    if (cached !== undefined) start(cached);
    else this.#load(path).then(start);
    return true;
  }
  stop() {
    if (this.current) { try { this.current.source.stop(); } catch {} this.current = null; }
    this.audio.setDuck?.(false);
  }
}
