import { detectPitch, downsample, percentile } from '../voiceprofile/acoustics';
import { audioEngine } from './AudioEngine';

const POLL_MS = 50;
/** Enough background to judge a voice against. */
const FLOOR_FRAMES = 100;
const WINDOW = 10;
/** Voice-like frames needed within the window: about a third of a second. */
const NEEDED = 6;
const ABOVE_FLOOR_DB = 10;
const QUIETEST_DB = -55;
/** Long enough for JARVIS's own last word to leave the room and the delayed microphone. */
const ECHO_TAIL_MS = 1200;

/**
 * Decides whether sound is worth transcribing. Voices have a steady pitch and
 * stand out from the room; claps, typing, wind and fans do not. Television and
 * other people do pass, and are dealt with later by what was understood.
 */
export class VoiceGate {
  private levels: number[] = [];
  private recent: number[] = [];

  /** Takes one frame, and reports whether someone has started talking. */
  push(db: number, pitchOf: () => number): boolean {
    const floor = this.levels.length >= 10 ? percentile(this.levels, 0.1) : -70;
    this.levels.push(db);
    if (this.levels.length > FLOOR_FRAMES) this.levels.shift();
    const loud = db > Math.max(QUIETEST_DB, floor + ABOVE_FLOOR_DB);
    this.recent.push(loud ? pitchOf() : 0);
    if (this.recent.length > WINDOW) this.recent.shift();
    const pitched = this.recent.filter((pitch) => pitch >= 75);
    if (pitched.length < NEEDED) return false;
    // A pure tone, such as an alarm or a beep, holds its pitch far more exactly than a voice.
    return Math.max(...pitched) / Math.min(...pitched) > 1.012;
  }
}

/** Watches the running microphone, on this computer only. Returns a function that stops it. */
export function watchForVoice(onVoice: () => void): () => void {
  const tap = audioEngine.tapMicrophone();
  if (!tap) return () => {};
  const { node, disconnect } = tap;
  const frame = new Float32Array(node.fftSize);
  const factor = Math.max(1, Math.round(node.context.sampleRate / 16_000));
  const gate = new VoiceGate();
  const timer = setInterval(() => {
    if (audioEngine.outputWithin(ECHO_TAIL_MS)) return;
    node.getFloatTimeDomainData(frame);
    const energy = frame.reduce((sum, value) => sum + value * value, 0) / frame.length;
    const db = Math.max(-90, 10 * Math.log10(energy + 1e-12));
    if (gate.push(db, () => detectPitch(downsample(frame, factor), node.context.sampleRate / factor))) {
      stop();
      onVoice();
    }
  }, POLL_MS);
  const stop = () => {
    clearInterval(timer);
    disconnect();
  };
  return stop;
}
