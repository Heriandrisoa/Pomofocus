import type { AlarmSound, FocusSound } from './api.ts';

// All sounds are synthesised with the Web Audio API: no audio files to ship.

let ctx: AudioContext | null = null;
const audio = () => {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
};

/** Browsers only allow audio after a user gesture: call this from a click. */
export const unlockAudio = () => void audio();

const gainNode = (c: AudioContext, volume: number, dest: AudioNode = c.destination) => {
  const g = c.createGain();
  g.gain.value = volume;
  g.connect(dest);
  return g;
};

/** One enveloped oscillator note. */
function tone(c: AudioContext, out: AudioNode, at: number, freq: number, dur: number, type: OscillatorType = 'sine', peak = 1) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
  return o;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(c: AudioContext, brown = false) {
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else data[i] = white;
  }
  return buf;
}

/** Plays one occurrence of an alarm starting at `at`; returns its length in seconds. */
function alarmOnce(kind: AlarmSound, c: AudioContext, out: AudioNode, at: number): number {
  switch (kind) {
    case 'bell': {
      for (const [f, p] of [[880, 0.6], [1760, 0.25], [2640, 0.12], [660, 0.2]] as const) tone(c, out, at, f, 1.6, 'sine', p);
      return 1.7;
    }
    case 'bird': {
      for (let i = 0; i < 4; i++) {
        const t = at + i * 0.18;
        const o = c.createOscillator();
        const g = c.createGain();
        o.frequency.setValueAtTime(2200, t);
        o.frequency.exponentialRampToValueAtTime(4200, t + 0.07);
        o.frequency.exponentialRampToValueAtTime(2600, t + 0.12);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.15);
      }
      return 1.0;
    }
    case 'digital': {
      for (let i = 0; i < 4; i++) tone(c, out, at + i * 0.15, 1046, 0.09, 'square', 0.25);
      return 1.0;
    }
    case 'kitchen': {
      for (let i = 0; i < 14; i++) tone(c, out, at + i * 0.07, i % 2 ? 1320 : 1480, 0.06, 'triangle', 0.5);
      return 1.2;
    }
    case 'wood': {
      for (const dt of [0, 0.22]) {
        tone(c, out, at + dt, 720, 0.12, 'sine', 0.9);
        tone(c, out, at + dt, 1450, 0.05, 'triangle', 0.3);
      }
      return 0.8;
    }
  }
}

export function playAlarm(kind: AlarmSound, volume: number, repeat: number) {
  const c = audio();
  const out = gainNode(c, volume / 100);
  let t = c.currentTime + 0.05;
  for (let i = 0; i < Math.max(1, repeat); i++) t += alarmOnce(kind, c, out, t) + 0.25;
}

export function playClick() {
  const c = audio();
  tone(c, gainNode(c, 0.25), c.currentTime, 520, 0.06, 'triangle', 0.6);
}

// ---------- focus sound (ticking / noise) ----------
let focus: { stop: () => void; kind: FocusSound; gain: GainNode } | null = null;

export function setFocusSound(kind: FocusSound, volume: number, playing: boolean) {
  if (!playing || kind === 'none') {
    focus?.stop();
    focus = null;
    return;
  }
  if (focus && focus.kind === kind) {
    focus.gain.gain.value = volume / 100;
    return;
  }
  focus?.stop();
  const c = audio();
  const gain = gainNode(c, volume / 100);
  if (kind === 'white' || kind === 'brown') {
    const src = c.createBufferSource();
    src.buffer = kind === 'brown' ? noise(c, true) : (noiseBuffer ??= noise(c));
    src.loop = true;
    const g = c.createGain();
    g.gain.value = kind === 'brown' ? 0.6 : 0.15;
    src.connect(g).connect(gain);
    src.start();
    focus = { kind, gain, stop: () => src.stop() };
    return;
  }
  // Ticking: schedule ticks a little ahead with a lookahead loop.
  const period = kind === 'ticking-fast' ? 0.5 : 1;
  let next = c.currentTime + 0.05;
  let n = 0;
  const pump = () => {
    while (next < c.currentTime + 0.3) {
      tone(c, gain, next, n++ % 2 ? 2200 : 1800, 0.03, 'square', 0.15);
      next += period;
    }
  };
  pump();
  const id = setInterval(pump, 100);
  focus = { kind, gain, stop: () => clearInterval(id) };
}

export function previewFocusSound(kind: FocusSound, volume: number) {
  setFocusSound(kind, volume, true);
  setTimeout(() => {
    if (focus?.kind === kind) setFocusSound(kind, volume, false);
  }, 2500);
}
