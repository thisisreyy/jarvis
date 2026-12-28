/**
 * Acoustic measurement: pitch, pauses, loudness and a rough spectral print.
 * Everything here is computed from samples. Nothing is inferred from words.
 */

export interface Measurement {
  /** First to last speech, pauses included. */
  spanMs: number;
  voicedMs: number;
  /** Median fundamental frequency. */
  pitchHz: number;
  /** 10th to 90th percentile of pitch, in semitones. */
  pitchRange: number;
  /** Pitch at the very end relative to just before it, in semitones. Null when it cannot be read. */
  ending: number | null;
  pauses: number;
  pauseMs: number;
  /** Spread of loudness across voiced speech, in dB. */
  energyRange: number;
  /** Speech level above the background, in dB. */
  clarity: number;
  /** Share of frames that hit full scale. */
  clipping: number;
}

interface Frame {
  time: number;
  db: number;
  pitch: number;
  clipped: boolean;
  spectrum: Float64Array | null;
}

const FFT = 1024;
const TARGET_RATE = 16_000;
const BANDS = 26;
export const PRINT_SIZE = 13;
/** Shorter gaps are the closures inside words, not pauses. */
const MIN_PAUSE_MS = 220;

export const median = (values: number[]) => percentile(values, 0.5);

export function percentile(values: number[], share: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

const semitones = (hz: number, reference: number) => 12 * Math.log2(hz / reference);

export function downsample(samples: Float32Array, factor: number): Float32Array {
  const out = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += samples[i * factor + j];
    out[i] = sum / factor;
  }
  return out;
}

/** McLeod's normalised difference method. Returns 0 when the frame has no clear pitch. */
export function detectPitch(samples: Float32Array, rate: number): number {
  const from = Math.floor(rate / 400);
  const to = Math.min(Math.ceil(rate / 65), Math.floor(samples.length / 2));
  const scores = new Float64Array(to + 1);
  let best = 0;
  for (let lag = from; lag <= to; lag++) {
    let product = 0;
    let energy = 0;
    for (let i = 0; i + lag < samples.length; i++) {
      product += samples[i] * samples[i + lag];
      energy += samples[i] * samples[i] + samples[i + lag] * samples[i + lag];
    }
    scores[lag] = energy > 0 ? (2 * product) / energy : 0;
    best = Math.max(best, scores[lag]);
  }
  if (best < 0.6) return 0;
  // The first peak nearly as good as the best: later ones are octaves below.
  for (let lag = from + 1; lag < to; lag++) {
    const [a, b, c] = [scores[lag - 1], scores[lag], scores[lag + 1]];
    if (b < best * 0.9 || b < a || b < c) continue;
    const shift = a - 2 * b + c === 0 ? 0 : (a - c) / (2 * (a - 2 * b + c));
    return rate / (lag + shift);
  }
  return 0;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const x = re[b] * cos - im[b] * sin;
        const y = re[b] * sin + im[b] * cos;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const hertz = (value: number) => 700 * (10 ** (value / 2595) - 1);
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) => hertz(mel(120) + (i / (BANDS + 1)) * (mel(6000) - mel(120))));

/** Mel cepstrum without its first term, which is only loudness. */
function cepstrum(samples: Float32Array, rate: number): Float64Array {
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const length = Math.min(samples.length, FFT);
  for (let i = 1; i < length; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1));
    re[i] = (samples[i] - 0.95 * samples[i - 1]) * window;
  }
  fft(re, im);
  const bands = new Float64Array(BANDS);
  for (let band = 0; band < BANDS; band++) {
    const [low, centre, high] = [EDGES[band], EDGES[band + 1], EDGES[band + 2]];
    let sum = 0;
    for (let bin = Math.ceil((low * FFT) / rate); bin <= Math.min(FFT / 2 - 1, (high * FFT) / rate); bin++) {
      const hz = (bin * rate) / FFT;
      const weight = hz < centre ? (hz - low) / (centre - low) : (high - hz) / (high - centre);
      sum += weight * (re[bin] * re[bin] + im[bin] * im[bin]);
    }
    bands[band] = Math.log(sum + 1e-9);
  }
  const out = new Float64Array(PRINT_SIZE - 1);
  for (let k = 1; k < PRINT_SIZE; k++) {
    for (let band = 0; band < BANDS; band++) out[k - 1] += bands[band] * Math.cos((Math.PI * k * (band + 0.5)) / BANDS);
    out[k - 1] *= Math.sqrt(2 / BANDS);
  }
  return out;
}

export class FrameAnalyser {
  private readonly frames: Frame[] = [];
  private readonly factor: number;

  constructor(private readonly sampleRate: number) {
    this.factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  }

  get length(): number {
    return this.frames.length;
  }

  push(samples: Float32Array, time: number): void {
    let energy = 0;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      energy += samples[i] * samples[i];
      peak = Math.max(peak, Math.abs(samples[i]));
    }
    const db = Math.max(-90, 10 * Math.log10(energy / samples.length + 1e-12));
    let pitch = 0;
    let spectrum: Float64Array | null = null;
    if (db > -60) {
      const rate = this.sampleRate / this.factor;
      const small = downsample(samples, this.factor);
      pitch = detectPitch(small, rate);
      if (pitch > 0) spectrum = cepstrum(small, rate);
    }
    this.frames.push({ time, db, pitch, clipped: peak >= 0.985, spectrum });
  }

  private speech(): { frames: Frame[]; floor: number; peak: number; threshold: number } {
    const levels = this.frames.map((frame) => frame.db);
    // Low, because a short message may hold very little silence to judge the background by.
    const floor = percentile(levels, 0.03);
    const peak = percentile(levels, 0.95);
    const threshold = Math.max(floor + 6, peak - 30);
    const active = (frame: Frame) => frame.db >= threshold;
    const first = this.frames.findIndex(active);
    let last = this.frames.length - 1;
    while (last > first && !active(this.frames[last])) last--;
    return { frames: first < 0 ? [] : this.frames.slice(first, last + 1), floor, peak, threshold };
  }

  measure(): Measurement | null {
    const { frames, floor, peak, threshold } = this.speech();
    if (frames.length < 10) return null;
    const step = (frames[frames.length - 1].time - frames[0].time) / (frames.length - 1);

    let voiced = frames.filter((frame) => frame.pitch > 0 && frame.db >= threshold);
    if (voiced.length < 8) return null;
    // Stray octave errors would otherwise dominate the range.
    const centre = median(voiced.map((frame) => frame.pitch));
    voiced = voiced.filter((frame) => Math.abs(semitones(frame.pitch, centre)) < 10);
    const pitches = voiced.map((frame) => frame.pitch);
    const levels = voiced.map((frame) => frame.db);

    let pauses = 0;
    let pauseTotal = 0;
    let quietSince: number | null = null;
    for (const frame of frames) {
      if (frame.db < threshold) quietSince ??= frame.time;
      else if (quietSince !== null) {
        if (frame.time - quietSince >= MIN_PAUSE_MS) {
          pauses++;
          pauseTotal += frame.time - quietSince;
        }
        quietSince = null;
      }
    }

    const end = voiced[voiced.length - 1].time;
    const between = (from: number, to: number) =>
      voiced.filter((frame) => end - frame.time >= from && end - frame.time < to).map((frame) => frame.pitch);
    const tail = between(0, 180);
    const before = between(180, 600);

    return {
      spanMs: frames[frames.length - 1].time - frames[0].time,
      voicedMs: voiced.length * step,
      pitchHz: median(pitches),
      pitchRange: semitones(percentile(pitches, 0.9), percentile(pitches, 0.1)),
      ending: tail.length >= 3 && before.length >= 4 ? semitones(median(tail), median(before)) : null,
      pauses,
      pauseMs: pauses ? pauseTotal / pauses : 0,
      energyRange: percentile(levels, 0.9) - percentile(levels, 0.1),
      clarity: peak - floor,
      clipping: frames.filter((frame) => frame.clipped).length / frames.length,
    };
  }

  /** Average spectral shape and pitch of each stretch holding this much voiced speech. */
  prints(voicedMs = 1500): number[][] {
    const { frames, threshold } = this.speech();
    if (frames.length < 2) return [];
    const step = Math.max(1, (frames[frames.length - 1].time - frames[0].time) / (frames.length - 1));
    const size = Math.max(8, Math.round(voicedMs / step));
    const voiced = frames.filter((frame) => frame.spectrum && frame.db >= threshold);
    const prints: number[][] = [];
    for (let start = 0; start + size <= voiced.length; start += size) {
      const group = voiced.slice(start, start + size);
      const print = Array.from({ length: PRINT_SIZE }, () => 0);
      for (const frame of group) frame.spectrum!.forEach((value, i) => (print[i] += value / size));
      print[PRINT_SIZE - 1] = semitones(median(group.map((frame) => frame.pitch)), 100);
      prints.push(print);
    }
    return prints;
  }
}

/** Analyses a finished clip the way live audio is analysed, one frame every 25 ms. */
export function analyseClip(samples: Float32Array, sampleRate: number): FrameAnalyser {
  const analyser = new FrameAnalyser(sampleRate);
  const size = Math.round(sampleRate * 0.043);
  const hop = Math.round(sampleRate * 0.025);
  for (let start = 0; start + size <= samples.length; start += hop) {
    analyser.push(samples.subarray(start, start + size), (start / sampleRate) * 1000);
  }
  return analyser;
}
