// Procedural WebAudio: no audio files. Buses music/sfx/ui -> master ->
// compressor (limiter). Lookahead-scheduled original BGM loop on the
// audio clock, per-world tempo/scale. Voice caps + cooldowns, stereo
// pan by world-x position. Unlocks on first user gesture.
export class GameAudio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.combo = 0; this.comboAt = 0;
    this.lastPlay = new Map();
    this.musicTimer = null; this.step = 0; this.nextStepTime = 0;
    this.world = null; this.musicOn = false; this.hurry = false; this.kind = 'plains';
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 12; comp.attack.value = 0.003;
    this.master.connect(comp).connect(ctx.destination);
    this.buses = {};
    for (const name of ['music', 'sfx', 'ui']) {
      const g = ctx.createGain(); g.connect(this.master); this.buses[name] = g;
    }
    this.applySettings();
    if (this.musicOn) this.#startScheduler();
  }

  applySettings() {
    if (!this.ctx) return;
    const s = this.settings, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : 0.9, t, 0.03);
    this.buses.music.gain.setTargetAtTime(s.musicVol * 0.5 * (this.ducked ? 0.32 : 1), t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(s.sfxVol, t, 0.03);
    this.buses.ui.gain.setTargetAtTime(s.sfxVol * 0.8, t, 0.03);
  }

  #tone({ freq, freqEnd, type = 'sine', dur = 0.15, vol = 0.25, bus = 'sfx', pan = 0, when = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = osc.connect(g);
    if (ctx.createStereoPanner && pan) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      node = g.connect(p);
    }
    node.connect(this.buses[bus]);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  #noise({ dur = 0.12, vol = 0.2, freq = 1200, bus = 'sfx', when = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(this.buses[bus]);
    src.start(t0);
  }

  #cooldown(name, ms) {
    const now = performance.now();
    if (now - (this.lastPlay.get(name) || 0) < ms) return true;
    this.lastPlay.set(name, now); return false;
  }

  setDuck(on) { this.ducked = on; this.applySettings(); this.onDuck?.(); }
  // --- SFX (pan: -1..1 relative screen position) ---
  jump(pan = 0) { if (!this.#cooldown('jump', 60)) this.#tone({ freq: 380, freqEnd: 820, type: 'square', dur: 0.16, vol: 0.10, pan }); }
  coin(pan = 0) {
    if (this.#cooldown('coin', 40)) return;
    const now = performance.now();
    this.combo = now - this.comboAt < 1400 ? Math.min(this.combo + 1, 12) : 0;
    this.comboAt = now;
    const base = 988 * Math.pow(2, this.combo / 12); // pitch ladder per combo
    this.#tone({ freq: base, type: 'sine', dur: 0.09, vol: 0.16, pan });
    this.#tone({ freq: base * 1.5, type: 'sine', dur: 0.22, vol: 0.14, pan, when: 0.055 });
  }
  gem(pan = 0) { [1318, 1760, 2637].forEach((f, i) =>
    this.#tone({ freq: f, dur: 0.28, vol: 0.15, pan, when: i * 0.07 })); }
  stomp(pan = 0) { this.#tone({ freq: 320, freqEnd: 70, type: 'triangle', dur: 0.18, vol: 0.3, pan }); this.#noise({ dur: 0.08, vol: 0.12, freq: 700 }); }
  hurt() { this.#tone({ freq: 520, freqEnd: 140, type: 'sawtooth', dur: 0.28, vol: 0.16 }); }
  spring() { this.#tone({ freq: 300, freqEnd: 1400, type: 'square', dur: 0.22, vol: 0.10 }); }
  dash() { this.#noise({ dur: 0.16, vol: 0.14, freq: 2400 }); }
  powerup() { [659, 880, 1108, 1318].forEach((f, i) =>
    this.#tone({ freq: f, type: 'triangle', dur: 0.2, vol: 0.16, when: i * 0.06 })); }
  checkpoint() { [784, 1046].forEach((f, i) =>
    this.#tone({ freq: f, type: 'triangle', dur: 0.3, vol: 0.16, when: i * 0.1 })); }
  goal() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) =>
    this.#tone({ freq: f, type: 'triangle', dur: 0.34, vol: 0.18, when: i * 0.13 })); }
  ui() { if (!this.#cooldown('ui', 50)) this.#tone({ freq: 740, dur: 0.07, vol: 0.10, bus: 'ui' }); }
  land() { if (!this.#cooldown('land', 90)) this.#noise({ dur: 0.06, vol: 0.06, freq: 500 }); }
  crumble() { this.#noise({ dur: 0.25, vol: 0.12, freq: 400 }); }


  bump() { this.#tone({ freq: 140, freqEnd: 70, type: 'square', dur: 0.09, vol: 0.16 }); }
  breakBlock() { this.#noise({ dur: 0.22, vol: 0.22, freq: 900 }); this.#tone({freq:220,freqEnd:60,type:'triangle',dur:0.2,vol:0.2}); }
  sprout() { [392,523,659,784].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.16,vol:0.12,when:i*0.05})); }
  shrink() { [784,659,523,392].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.16,vol:0.13,when:i*0.05})); }
  kick() { this.#tone({ freq: 500, freqEnd: 1200, type: 'square', dur: 0.12, vol: 0.13 }); }
  fireball() { this.#tone({ freq: 1100, freqEnd: 300, type: 'square', dur: 0.14, vol: 0.10 }); }
  swim() { this.#noise({ dur: 0.14, vol: 0.10, freq: 800 }); }
  pound() { this.#tone({ freq: 110, freqEnd: 45, type: 'sine', dur: 0.3, vol: 0.34 }); this.#noise({dur:0.18,vol:0.18,freq:300}); }
  spin() { this.#noise({ dur: 0.18, vol: 0.10, freq: 3000 }); }
  wallJump() { this.#tone({ freq: 500, freqEnd: 950, type: 'square', dur: 0.12, vol: 0.09 }); }
  oneup() { [659,784,1318,1046,1174,1318].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.22,vol:0.16,when:i*0.09})); }
  starJingle() { [1046,1318,1568,2093].forEach((f,i)=>this.#tone({freq:f,dur:0.18,vol:0.13,when:i*0.06})); }
  warp() { this.#tone({ freq: 900, freqEnd: 180, type: 'square', dur: 0.32, vol: 0.11 }); }
  key() { [880,1174,1760].forEach((f,i)=>this.#tone({freq:f,dur:0.2,vol:0.14,when:i*0.07})); }
  stamp() { [784,1046,1318,1568].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.24,vol:0.15,when:i*0.08})); }
  hurryWarn() { [880,880,1174].forEach((f,i)=>this.#tone({freq:f,type:'square',dur:0.14,vol:0.13,when:i*0.13})); }
  death() { this.stopMusic(); [660,620,580,520,440,330,262].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.24,vol:0.16,when:i*0.14})); }
  gameOver() { [392,370,349,330,262].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.4,vol:0.15,when:i*0.28})); }
  fanfare() { [523,523,523,659,784,1046,784,1046].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.32,vol:0.17,when:i*0.14})); }
  sting() { [392,523,659,784].forEach((f,i)=>this.#tone({freq:f,type:'triangle',dur:0.5,vol:0.15,when:i*0.16})); }
  skid() { if(!this.#cooldown('skid',160)) this.#noise({dur:0.1,vol:0.05,freq:1800}); }

  // --- BGM: original pentatonic loop, lookahead scheduler ---
  startMusic(world, kind = 'plains') {
    this.world = world; this.kind = kind; this.musicOn = true;
    if (this.ctx && !this.musicTimer) this.#startScheduler();
  }
  stopMusic() {
    this.musicOn = false;
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
  #startScheduler() {
    this.step = 0;
    this.nextStepTime = this.ctx.currentTime + 0.06;
    this.musicTimer = setInterval(() => this.#schedule(), 40);
  }
  #schedule() {
    if (!this.world) return;
    const kindTempo = { castle: 0.86, ghost: 0.8, water: 0.9, autoscroll: 1.12, athletic: 1.08 }[this.kind] || 1;
    const spb = 60 / (this.world.tempo * kindTempo * (this.hurry ? 1.3 : 1)) / 2; // eighth notes
    while (this.nextStepTime < this.ctx.currentTime + 0.16) {
      this.#playStep(this.step, this.nextStepTime - this.ctx.currentTime);
      this.nextStepTime += spb;
      this.step = (this.step + 1) % 64; // 4 bars of 16 eighths
    }
  }
  #playStep(step, when) {
    const W = this.world, bar = Math.floor(step / 16), s = step % 16;
    const chords = [0, -4, 5, -2]; // I–vi–IV–V-ish roots (semitone offsets)
    const root = W.root * Math.pow(2, chords[bar] / 12);
    const note = (deg, oct = 1) => root * oct *
      Math.pow(2, (W.scale[deg % W.scale.length] + 12 * Math.floor(deg / W.scale.length)) / 12);
    if (s % 4 === 0) this.#tone({ freq: root / 2, type: 'triangle', dur: 0.32, vol: 0.30, bus: 'music', when });
    if (s === 8) this.#tone({ freq: root * 0.75, type: 'triangle', dur: 0.3, vol: 0.2, bus: 'music', when });
    // deterministic cheerful melody pattern (original)
    const melody = [4, -1, 3, 4, -1, 5, 4, 3, 2, -1, 3, 2, 1, 2, -1, -1];
    const m = melody[(s + bar * 3) % 16];
    if (m >= 0 && s % 2 === 0 && !(this.kind==='ghost' && s%8===6))
      this.#tone({ freq: note(m + (bar === 3 ? 1 : 0), 2), type: 'square', dur: 0.16, vol: 0.045, bus: 'music', when });
    if (s % 4 === 2) this.#noise({ dur: 0.03, vol: 0.025, freq: 6000, bus: 'music', when });
    if (s === 0) this.#tone({ freq: note(0), type: 'sine', dur: 0.9, vol: 0.06, bus: 'music', when });
  }
}
