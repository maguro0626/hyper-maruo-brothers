// BGM file-slot system mirroring the voice system. Manifest-driven:
// missing slots fall back to the procedural BGM in audio.js, so the
// game runs with zero files and no 404 noise. Scene switching with
// crossfade, whole-file loop (optional loopStart/loopEnd), hurry-up
// playbackRate, ducking under voice, settings volume.
import { BGM_TRACKS } from './bgm-manifest.js';

export const BGM_SLOTS = ['title', 'overworld', 'underground', 'water', 'castle',
  'boss', 'map', 'athletic', 'snow', 'night', 'ending', 'beach', 'boss_climax', 'clear', 'gameover', 'powerup'];

/** Map a level archetype/world to a BGM slot. */
export function slotForLevel(level) {
  if (!level) return 'title';
  if (level.isBoss) return 'boss';
  switch (level.kind) {
    case 'cave': case 'ghost': return 'underground';
    case 'water': return 'water';
    case 'castle': return 'castle';
    case 'athletic': case 'autoscroll': case 'vertical': return 'athletic';
    default:
      if (level.world === 3) return 'snow';
      if (level.world === 4) return 'beach';
      if (level.world === 6) return 'night';
      return 'overworld';
  }
}

export class BgmSystem {
  constructor(settings, audio) {
    this.settings = settings;
    this.audio = audio; // procedural fallback + shared ctx/buses
    this.buffers = new Map();
    this.current = null; // {slot, source, gain}
    this.currentSlot = null;
    this.hurry = false;
  }
  has(slot) { return !!BGM_TRACKS[slot]?.file; }
  credits() {
    return Object.entries(BGM_TRACKS)
      .filter(([, t]) => t?.file)
      .map(([slot, t]) => ({ slot, ...t }));
  }
  #ensure() {
    this.audio.unlock();
    const ctx = this.audio.ctx;
    if (!ctx) return null;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.connect(this.audio.master);
    }
    this.bus.gain.value = this.settings.musicVol * 0.9 *
      (this.audio.ducked ? 0.35 : 1);
    return ctx;
  }
  async #load(slot) {
    if (this.buffers.has(slot)) return this.buffers.get(slot);
    try {
      const res = await fetch(BGM_TRACKS[slot].file);
      if (!res.ok) throw new Error('missing');
      const buf = await this.audio.ctx.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(slot, buf);
      return buf;
    } catch {
      this.buffers.set(slot, null);
      return null;
    }
  }
  /**
   * Play a slot (looping scene music). Falls back to procedural:
   * caller passes fallback() which starts audio.js music.
   */
  play(slot, fallback) {
    if (this.currentSlot === slot && this.current) return;
    if (!this.has(slot)) {
      this.stop(0.4);
      this.currentSlot = slot;
      fallback?.();
      return;
    }
    const ctx = this.#ensure();
    if (!ctx) { fallback?.(); return; }
    this.audio.stopMusic(); // procedural off while file plays
    this.currentSlot = slot;
    this.#load(slot).then(buf => {
      if (!buf || this.currentSlot !== slot) {
        if (this.currentSlot === slot) fallback?.();
        return;
      }
      const track = BGM_TRACKS[slot];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      if (track.loopStart !== undefined) src.loopStart = track.loopStart;
      if (track.loopEnd !== undefined) src.loopEnd = track.loopEnd;
      src.playbackRate.value = this.hurry ? 1.28 : 1;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.7);
      src.connect(gain).connect(this.bus);
      src.start();
      this.#fadeOutCurrent(0.7);
      this.current = { slot, source: src, gain };
    });
  }
  /** One-shot jingle slot (clear/gameover/powerup); silent if missing. */
  jingle(slot) {
    if (!this.has(slot)) return false;
    const ctx = this.#ensure();
    if (!ctx) return false;
    this.#load(slot).then(buf => {
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.bus);
      src.start();
    });
    return true;
  }
  #fadeOutCurrent(sec) {
    if (!this.current) return;
    const { source, gain } = this.current;
    const ctx = this.audio.ctx;
    try {
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + sec);
      source.stop(ctx.currentTime + sec + 0.05);
    } catch {}
    this.current = null;
  }
  stop(sec = 0.5) {
    this.#fadeOutCurrent(sec);
    this.currentSlot = null;
  }
  setHurry(on) {
    this.hurry = on;
    this.audio.hurry = on;
    if (this.current)
      this.current.source.playbackRate.setTargetAtTime(
        on ? 1.28 : 1, this.audio.ctx.currentTime, 0.2);
  }
  applySettings() {
    if (this.bus)
      this.bus.gain.setTargetAtTime(
        this.settings.musicVol * 0.9 * (this.audio.ducked ? 0.35 : 1),
        this.audio.ctx.currentTime, 0.05);
  }
}
