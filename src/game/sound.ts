/**
 * The game's one sound: a thin metal tin landing on its peg, when totals
 * change. Made in the page with Web Audio, so there is no file to load. Off
 * until switched on in this window (Chrome needs a press there), so a reload
 * turns it off again. Nothing depends on it: where there is no audio, silence.
 */
import { signal } from '@preact/signals';

export const soundOn = signal(false);

let audio: AudioContext | null = null;

/** Switches the sound on or off; call it from a press. */
export function toggleSound(): void {
  if (soundOn.value) {
    soundOn.value = false;
    return;
  }
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    soundOn.value = true;
  } catch {
    // No audio on this machine.
  }
}

/** Ringing tones, uneven and quickly gone: pitch (Hz), loudness, length (s). */
const TONES = [
  [620, 0.5, 0.16],
  [1130, 0.34, 0.12],
  [1790, 0.22, 0.09],
  [2870, 0.12, 0.06],
] as const;

/** One clank, now, if the sound is on. */
export function clank(): void {
  if (!soundOn.value || !audio) return;
  const ac = audio;
  const t = ac.currentTime;
  const out = ac.createGain();
  out.gain.value = 0.22;
  out.connect(ac.destination);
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
  // The knock itself: a burst of soft noise.
  const burst = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.03), ac.sampleRate);
  const samples = burst.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 4;
  const knock = ac.createBufferSource();
  const soft = ac.createBiquadFilter();
  knock.buffer = burst;
  soft.type = 'lowpass';
  soft.frequency.value = 2600;
  knock.connect(soft).connect(out);
  knock.start(t);
}
