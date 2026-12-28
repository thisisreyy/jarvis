export interface Bands {
  low: number;
  mid: number;
  high: number;
  level: number;
}

/** Speech-weighted split: fundamentals, vowels and formants, then sibilance. */
export const BAND_EDGES = { low: [70, 300], mid: [300, 2400], high: [2400, 9000] } as const;

function averageBand(
  spectrum: Uint8Array,
  hzPerBin: number,
  [from, to]: readonly [number, number],
): number {
  const start = Math.max(0, Math.floor(from / hzPerBin));
  const end = Math.min(spectrum.length - 1, Math.ceil(to / hzPerBin));
  if (end < start) return 0;
  let sum = 0;
  for (let i = start; i <= end; i++) sum += spectrum[i];
  return sum / ((end - start + 1) * 255);
}

/** Root-mean-square loudness of an unsigned 8-bit waveform, where 128 is silence. */
export function rms(waveform: Uint8Array): number {
  if (waveform.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < waveform.length; i++) {
    const v = (waveform[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / waveform.length);
}

/** Writes into `out` so the per-frame path allocates nothing. */
export function analyseBands(
  spectrum: Uint8Array,
  waveform: Uint8Array,
  sampleRate: number,
  out: Bands,
): Bands {
  const hzPerBin = sampleRate / 2 / spectrum.length;
  out.low = averageBand(spectrum, hzPerBin, BAND_EDGES.low);
  out.mid = averageBand(spectrum, hzPerBin, BAND_EDGES.mid);
  out.high = averageBand(spectrum, hzPerBin, BAND_EDGES.high);
  // Conversational speech sits near 0.1 RMS; scale so it uses the full range.
  out.level = Math.min(1, rms(waveform) * 5);
  return out;
}

/** Fast attack, slow release: follows onsets without flickering between syllables. */
export function follow(current: number, target: number, delta: number): number {
  const rate = target > current ? 22 : 5;
  return current + (target - current) * (1 - Math.exp(-rate * delta));
}
