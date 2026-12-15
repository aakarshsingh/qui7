/**
 * The game's sounds. The board's own are made in the page with Web Audio: a
 * thin metal tin landing on its peg when totals change; the dry clatter of
 * flaps while a split-flap board settles; one soft wooden knock on each scene
 * change the room sees (16F1, T1); a tap for a lock, a flip for a row nobody
 * called, the 77's last ticks, and a sting for a DRS call (`review`). The crowd
 * is six CC0 recordings the host picked by ear (src/public/sounds/CREDITS.md),
 * served by this server: the murmur while the 77 runs (`bed`, src/game/soundscape.ts),
 * and one for each moment (`crowd`). A
 * recording not loaded yet, or not at all, is simply silent. Admin switches them: the page
 * follows the game view's `sound`, after a reload too (T23, T24). Chrome lets
 * no audio out until a click or key in this window, so `wakeSound` runs on
 * each one; until then, and whenever the browser suspends the audio later,
 * `soundState` says "blocked", for admin to show (T10, T13). Each sound also
 * tries to wake it, and is dropped if that takes longer than LATE_MS: kept
 * waiting, they would all play at once later. Only the show window is given the
 * sound (src/server/windows.ts). Nothing depends on them: where there is no
 * audio, silence.
 */
import { computed, signal } from '@preact/signals';
import { VOLUME_DEFAULT } from '../shared/vocab';

export const soundOn = signal(false);
/** The browser's audio is running; it can suspend it later, which silences every clank (T10). */
const running = signal(false);

/** What the host needs to know (T13): on, off, or on but blocked by the browser. */
export type SoundState = 'on' | 'off' | 'blocked';
export const soundState = computed<SoundState>(() => (!soundOn.value ? 'off' : running.value ? 'on' : 'blocked'));

let audio: AudioContext | null = null;
/** Every sound goes through this, at admin's volume. */
let master: GainNode | null = null;
let volume: number = VOLUME_DEFAULT;
/** The covers are up: nothing is heard until they come off. */
let hushed = false;

/** A sound was let out, for admin's light. */
export const heard = signal(0);

/** A sound that had to wake the audio still plays if it ran again within this; later it is dropped. */
export const LATE_MS = 400;

/** Admin's volume, 0 to 100; VOLUME_DEFAULT is each sound as designed. */
export function setVolume(to: number): void {
  volume = to;
  level();
}

/** Under the covers everything goes quiet at once, the crowd too. */
export function hush(on: boolean): void {
  hushed = on;
  level();
}

function level(): void {
  if (master) master.gain.value = hushed || !soundOn.peek() ? 0 : volume / VOLUME_DEFAULT;
}

/** Turns the sound on or off, as admin wants it (T24). */
export function wantSound(on: boolean): void {
  if (!on || soundOn.value) {
    soundOn.value = on;
    level();
    if (!on) murmur();
    return;
  }
  try {
    if (!audio) {
      audio = new AudioContext();
      const ac = audio;
      master = ac.createGain();
      master.connect(ac.destination);
      ac.onstatechange = () => {
        running.value = ac.state === 'running';
        murmur();
      };
      void loadCrowd(ac);
    }
    running.value = audio.state === 'running';
    wake();
    soundOn.value = true;
    level();
    murmur();
  } catch {
    // No audio on this machine.
  }
}

/** A click or key in this window: Chrome lets the audio out from the first one (T24). */
export function wakeSound(): void {
  if (soundOn.value) wake();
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
export const LOCK_S = 0.045;
export const FLIP_S = 0.02;
export const TICK_S = 0.015;

/** The crowd's recordings, and how loud each plays. */
const CROWD = { murmur: 1, applause: 0.9, roar: 1.2, groan: 1, ooh: 1, drum: 0.65 } as const;
export type Crowd = Exclude<keyof typeof CROWD, 'murmur'>;
const recordings: Partial<Record<keyof typeof CROWD, AudioBuffer>> = {};

/** Fetches the recordings from this server, each on its own: one that fails leaves only itself silent. */
async function loadCrowd(ac: AudioContext): Promise<void> {
  await Promise.all(
    (Object.keys(CROWD) as (keyof typeof CROWD)[]).map(async (name) => {
      try {
        const file = await fetch(`/sounds/${name}.ogg`);
        if (file.ok) recordings[name] = await ac.decodeAudioData(await file.arrayBuffer());
      } catch {
        // Silent.
      }
    }),
  );
  murmur();
}

/** Plays a recording through its own gain, starting now. */
function recording(ac: AudioContext, name: keyof typeof CROWD, loop = false): { source: AudioBufferSourceNode; gain: GainNode } {
  const source = ac.createBufferSource();
  source.buffer = recordings[name]!;
  source.loop = loop;
  const gain = output(ac, CROWD[name]);
  source.connect(gain);
  return { source, gain };
}

/** The crowd at a moment, now. Returns a stop: the drum roll ends as its row turns. */
export function crowd(name: Crowd): () => void {
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  if (recordings[name]) {
    play((ac) => {
      if (stopped) return;
      source = recording(ac, name).source;
      source.start(ac.currentTime);
    });
  }
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      source?.stop();
    } catch {
      // Already over.
    }
  };
}

/** The murmur's level as wanted, and the loop playing it, if it can be heard. */
let wanted = 0;
let loop: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
/** The murmur glides from one level to the next over this, in seconds. */
const GLIDE_S = 1.5;

/** The crowd's murmur at this level, 0 to about 1; it glides there. */
export function bed(to: number, seconds = GLIDE_S): void {
  wanted = to;
  murmur(seconds);
}

/** Starts, glides or stops the loop, whatever changed: the level, the switch, the browser or the file arriving. */
function murmur(seconds = GLIDE_S): void {
  const ac = audio;
  if (!ac || !recordings.murmur || !soundOn.peek() || ac.state !== 'running') {
    if (loop && !soundOn.peek()) {
      loop.source.stop();
      loop = null;
    }
    return;
  }
  if (!loop) {
    if (wanted === 0) return;
    loop = recording(ac, 'murmur', true);
    loop.gain.gain.value = 0;
    loop.source.start(ac.currentTime);
  }
  const { gain } = loop.gain;
  gain.cancelScheduledValues(ac.currentTime);
  gain.setValueAtTime(gain.value, ac.currentTime);
  gain.linearRampToValueAtTime(wanted, ac.currentTime + seconds);
}

/** Plays a sound now, if the sound is on and the audio runs, or wakes in time. */
function play(sound: (ac: AudioContext) => void): void {
  const ac = audio;
  if (!soundOn.peek() || !ac) return;
  const letOut = () => {
    sound(ac);
    if (volume > 0 && !hushed) heard.value = heard.peek() + 1;
  };
  if (ac.state === 'running') return letOut();
  // Suspended by the browser since: wake it first, so the sound isn't lost (T10).
  const asked = performance.now();
  ac.resume().then(
    () => {
      if (soundOn.peek() && ac.state === 'running' && performance.now() - asked <= LATE_MS) letOut();
    },
    () => {},
  );
}

/** A sound's own output, at this loudness. */
function output(ac: AudioContext, loud: number): GainNode {
  const out = ac.createGain();
  out.gain.value = loud;
  out.connect(master ?? ac.destination);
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
export const clank = (): void => play(ring);

function ring(ac: AudioContext): void {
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

/** Flaps falling per second at the board's busiest: few enough that each is a click, not a hiss. */
const CLATTER_PEAK = 38;
/** One flap: a sharp tap, then a short ring of the thin card it is made of. */
const TAP_S = 0.0008;
const RING_S = 0.012;

/**
 * The flaps of a split-flap board, for as long as it takes to settle: they
 * start together, then fall sparser as the cells settle, the last few
 * ticking alone. Each flap is a crisp click: a sharp tap and a short ring at
 * its own pitch, so the board clatters rather than hisses (the architect:
 * the first version was "quite hazy"). Returns a stop, for a board cut short:
 * covered, undone or moved on from.
 */
export function clatter(ms: number): () => void {
  let flaps: AudioBufferSourceNode | null = null;
  let stopped = false;
  play((ac) => {
    if (!stopped) flaps = fall(ac, Math.max(ms, 300) / 1000);
  });
  return () => {
    if (stopped) return;
    stopped = true;
    try {
      flaps?.stop();
    } catch {
      // Already over.
    }
  };
}

function fall(ac: AudioContext, seconds: number): AudioBufferSourceNode {
  return burst(
    ac,
    seconds,
    (samples, rate) => {
      const tap = Math.ceil(rate * TAP_S);
      const ring = Math.ceil(rate * RING_S);
      for (let s = 0; s < seconds; ) {
        const left = 1 - s / seconds;
        const rateNow = CLATTER_PEAK * Math.min(1, s / 0.1 + 0.3) * left ** 1.2 + 2;
        s += -Math.log(1 - Math.random()) / rateNow;
        const at = Math.floor(s * rate);
        const loud = (0.5 + Math.random() * 0.5) * (0.45 + 0.55 * left);
        const pitch = 1_700 + Math.random() * 1_500;
        for (let i = 0; i < ring && at + i < samples.length; i += 1) {
          const t = i / rate;
          const click = i < tap ? (Math.random() * 2 - 1) * (1 - i / tap) : 0;
          const tone = Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t / 0.0022) * 0.7;
          samples[at + i]! += (click + tone) * loud;
        }
      }
    },
    'highpass',
    600,
    output(ac, 0.24),
    0.7,
  );
}

/** One soft wooden knock, now, if the sound is on: a block struck once, hollow and short, pitched where laptop speakers and Zoom still carry it. */
export const knock = (): void => play(strike);

function strike(ac: AudioContext): void {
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

/** A short dry sound: a burst of noise this long, with a tone in it. */
function short(ac: AudioContext, seconds: number, loud: number, hz: number, length: number, type: OscillatorType = 'triangle'): void {
  const t = ac.currentTime;
  const out = output(ac, loud);
  const tone = ac.createOscillator();
  const fade = ac.createGain();
  tone.type = type;
  tone.frequency.value = hz;
  fade.gain.setValueAtTime(0.6, t);
  fade.gain.exponentialRampToValueAtTime(0.0005, t + length);
  tone.connect(fade).connect(out);
  tone.start(t);
  tone.stop(t + length);
  burst(ac, seconds, fading, 'bandpass', hz * 1.6, out);
}

/** An answer locked in: a tap on the board, quieter than the knock. */
export const tap = (): void => play((ac) => short(ac, LOCK_S, 0.22, 300, 0.07, 'sine'));
/** A row nobody called turns: one flap. */
export const flip = (): void => play((ac) => short(ac, FLIP_S, 0.14, 1_900, 0.03));
/** One of the 77's last seconds; the very last is higher. */
export const tick = (last: boolean): void => play((ac) => short(ac, TICK_S, 0.42, last ? 2_300 : 1_700, 0.06));

/** The DRS sting's whoosh, in seconds; the tests know it by this. */
export const DRS_S = 0.35;
/** The chime's two notes, a fifth apart, rising: pitch (Hz) and when it sounds after the whoosh starts (s). */
const CHIME = [
  [880, 0.3],
  [1_318.5, 0.45],
] as const;

/**
 * A DRS call: the review going up to the third umpire. Air rising through a
 * filter, then a soft two-note chime as the DRS screen lands. Our own sound,
 * not any broadcaster's; it replaces the crowd's gasp, which read as a moan.
 */
export const review = (): void => play(sting);

function sting(ac: AudioContext): void {
  const t = ac.currentTime;
  const out = output(ac, 0.35);
  // The whoosh: noise that swells late and drops away, its band sweeping up.
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * DRS_S), ac.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) {
    const x = i / samples.length;
    samples[i] = (Math.random() * 2 - 1) * 3.5 * x ** 1.5 * (1 - x) ** 0.6;
  }
  const air = ac.createBufferSource();
  const band = ac.createBiquadFilter();
  air.buffer = buffer;
  band.type = 'bandpass';
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(400, t);
  band.frequency.exponentialRampToValueAtTime(2_600, t + DRS_S);
  air.connect(band).connect(out);
  air.start(t);
  // The chime: each note with a soft octave above it, ringing out.
  for (const [pitch, at] of CHIME) {
    for (const [mult, loud] of [
      [1, 0.5],
      [2, 0.12],
    ] as const) {
      const tone = ac.createOscillator();
      const fade = ac.createGain();
      tone.type = 'sine';
      tone.frequency.value = pitch * mult;
      fade.gain.setValueAtTime(0, t);
      fade.gain.setValueAtTime(0, t + at);
      fade.gain.linearRampToValueAtTime(loud, t + at + 0.012);
      fade.gain.exponentialRampToValueAtTime(0.0005, t + at + 0.6);
      tone.connect(fade).connect(out);
      tone.start(t + at);
      tone.stop(t + at + 0.62);
    }
  }
}

/** Admin's Test sound: a knock, then two clanks, so it can't be taken for the show. */
export function testSound(): void {
  knock();
  setTimeout(clank, 350);
  setTimeout(clank, 700);
}
