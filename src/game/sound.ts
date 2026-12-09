/**
 * The game's sounds, made in the page with Web Audio, so there is no file to
 * load: a thin metal tin landing on its peg when totals change; the dry
 * clatter of flaps while a split-flap board settles; one soft wooden knock on
 * each scene change the room sees (16F1, T1). All off until switched on in
 * this window (Chrome needs a press there), so a reload turns them off again.
 * Nothing depends on them: where there is no audio, silence.
 * The browser may suspend the audio later: each sound wakes it, and
 * `soundState` says "blocked" meanwhile, for admin to show (T10, T13).
 */
import { computed, signal } from '@preact/signals';

export const soundOn = signal(false);
/** The browser's audio is running; it can suspend it later, which silences every clank (T10). */
const running = signal(false);

/** What the host needs to know (T13): on, off, or on but blocked by the browser. */
export type SoundState = 'on' | 'off' | 'blocked';
export const soundState = computed<SoundState>(() => (!soundOn.value ? 'off' : running.value ? 'on' : 'blocked'));

let audio: AudioContext | null = null;

/** Switches the sound on or off; call it from a press. */
export function toggleSound(): void {
  if (soundOn.value) {
    soundOn.value = false;
    return;
  }
  try {
    if (!audio) {
      audio = new AudioContext();
      const ac = audio;
      ac.onstatechange = () => (running.value = ac.state === 'running');
    }
    running.value = audio.state === 'running';
    wake();
    soundOn.value = true;
  } catch {
    // No audio on this machine.
  }
}

/** Asks a suspended audio to run again; its state follows by itself. */
function wake(): void {
  if (audio && audio.state !== 'running') audio.resume().catch(() => {});
}

/** Ringing tones, uneven and quickly gone: pitch (Hz), loudness, length (s). */
const TONES = [
  [620, 0.5, 0.16],
  [1130, 0.34, 0.12],
  [1790, 0.22, 0.09],
  [2870, 0.12, 0.06],
] as const;

/** Each sound's burst of noise, in seconds; the tests tell the sounds apart by it. */
export const CLANK_S = 0.03;
export const KNOCK_S = 0.06;

/** The audio, awake, if the sound is on. */
function ready(): AudioContext | null {
  if (!soundOn.value || !audio) return null;
  // Suspended by the browser since: wake it first, so the sound isn't lost (T10).
  wake();
  return audio;
}

/** A sound's own output, at this loudness. */
function output(ac: AudioContext, loud: number): GainNode {
  const out = ac.createGain();
  out.gain.value = loud;
  out.connect(ac.destination);
  return out;
}

/** A burst of noise this long, shaped by `fill`, through a filter, starting now. */
function burst(ac: AudioContext, seconds: number, fill: (samples: Float32Array, rate: number) => void, filter: BiquadFilterType, hz: number, out: AudioNode, q = 1): AudioBufferSourceNode {
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * seconds), ac.sampleRate);
  fill(buffer.getChannelData(0), ac.sampleRate);
  const source = ac.createBufferSource();
  const shape = ac.createBiquadFilter();
  source.buffer = buffer;
  shape.type = filter;
  shape.frequency.value = hz;
  shape.Q.value = q;
  source.connect(shape).connect(out);
  source.start(ac.currentTime);
  return source;
}

/** Noise that dies away quickly. */
const fading = (samples: Float32Array) => {
  for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 4;
};

/** One clank, now, if the sound is on. */
export function clank(): void {
  const ac = ready();
  if (!ac) return;
  const t = ac.currentTime;
  const out = output(ac, 0.22);
  for (const [pitch, loud, length] of TONES) {
    const tone = ac.createOscillator();
    const fade = ac.createGain();
    tone.type = 'triangle';
    tone.frequency.value = pitch * (0.97 + Math.random() * 0.06);
    fade.gain.setValueAtTime(loud, t);
    fade.gain.exponentialRampToValueAtTime(0.0005, t + length);
    tone.connect(fade).connect(out);
    tone.start(t);
    tone.stop(t + length);
  }
  // The knock of the tin on its peg.
  burst(ac, CLANK_S, fading, 'lowpass', 2600, out);
}

/** Flaps falling per second at the board's busiest: few enough to hear each one. */
const CLATTER_PEAK = 75;
/** One flap's tick. */
const TICK_S = 0.004;

/**
 * The flaps of a split-flap board, for as long as it takes to settle: they
 * start together, then fall quieter and sparser as the cells settle, the
 * last few ticking alone. Dry and short, high and thin, never a hiss.
 * Returns a stop, for a board cut short: covered, undone or moved on from.
 */
export function clatter(ms: number): () => void {
  const ac = ready();
  if (!ac) return () => {};
  const seconds = Math.max(ms, 300) / 1000;
  const flaps = burst(
    ac,
    seconds,
    (samples, rate) => {
      const tick = Math.ceil(rate * TICK_S);
      // Flaps fall at random, thinning out as the board settles.
      for (let s = 0; s < seconds; ) {
        const left = 1 - s / seconds;
        const rateNow = CLATTER_PEAK * Math.min(1, s / 0.12 + 0.2) * left ** 1.4 + 3;
        s += -Math.log(1 - Math.random()) / rateNow;
        const at = Math.floor(s * rate);
        const loud = (0.35 + Math.random() * 0.65) * (0.4 + 0.6 * left) * (Math.random() < 0.5 ? -1 : 1);
        for (let i = 0; i < tick && at + i < samples.length; i += 1) samples[at + i]! += (Math.random() * 2 - 1) * loud * (1 - i / tick) ** 3;
      }
    },
    'bandpass',
    2800,
    output(ac, 0.5),
    1.4,
  );
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      flaps.stop();
    } catch {
      // Already over.
    }
  };
}

/** One soft wooden knock, now, if the sound is on: a block struck once, hollow and short, pitched where laptop speakers and Zoom still carry it. */
export function knock(): void {
  const ac = ready();
  if (!ac) return;
  const t = ac.currentTime;
  const out = output(ac, 0.3);
  // The wood's body: a tone that drops a little and dies fast, an overtone, and a little low weight.
  for (const [from, to, loud, length] of [
    [520, 440, 0.55, 0.11],
    [1310, 1180, 0.16, 0.045],
    [210, 170, 0.25, 0.12],
  ] as const) {
    const tone = ac.createOscillator();
    const fade = ac.createGain();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(from, t);
    tone.frequency.exponentialRampToValueAtTime(to, t + length);
    fade.gain.setValueAtTime(loud, t);
    fade.gain.exponentialRampToValueAtTime(0.0005, t + length);
    tone.connect(fade).connect(out);
    tone.start(t);
    tone.stop(t + length);
  }
  // The strike itself: a soft, muffled tap.
  burst(ac, KNOCK_S, fading, 'bandpass', 1100, out);
}
