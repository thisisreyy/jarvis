import { FrameAnalyser, type Measurement } from './acoustics';

/** A recording the user made or chose for cloning. Kept in this browser until deleted. */
export interface Recording {
  id: string;
  name: string;
  origin: 'recorded' | 'uploaded';
  createdAt: number;
  seconds: number;
  blob: Blob;
  /** What was read aloud, when it is known. Lets the clone be asked to say the same thing. */
  script?: string;
  measurement: Measurement | null;
  /** Loudness outline for drawing, 0 to 1. */
  peaks: number[];
  /** The professional clone this has already been added to. */
  sentTo?: string;
}

const RATE = 48_000;
const PEAKS = 96;
/** Analysing more than this adds time but tells nothing new. */
const ANALYSED_SECONDS = 60;
export const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
export const MAX_UPLOAD_SECONDS = 600;
export const MIN_SECONDS = 5;

export function peaksOf(samples: Float32Array, count = PEAKS): number[] {
  const size = Math.max(1, Math.floor(samples.length / count));
  const peaks = Array.from({ length: count }, (_, i) => {
    let peak = 0;
    for (let j = i * size; j < Math.min(samples.length, (i + 1) * size); j++) peak = Math.max(peak, Math.abs(samples[j]));
    return peak;
  });
  const top = Math.max(0.05, ...peaks);
  return peaks.map((peak) => Math.round((peak / top) * 100) / 100);
}

/** Measures the middle of a clip, giving the page a chance to draw between batches. */
export async function measureSamples(samples: Float32Array, rate: number): Promise<Measurement | null> {
  const span = Math.min(samples.length, ANALYSED_SECONDS * rate);
  const from = Math.floor((samples.length - span) / 2);
  const analyser = new FrameAnalyser(rate);
  const size = Math.round(rate * 0.043);
  const hop = Math.round(rate * 0.025);
  let batch = 0;
  for (let start = from; start + size <= from + span; start += hop) {
    analyser.push(samples.subarray(start, start + size), ((start - from) / rate) * 1000);
    if (++batch % 40 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return analyser.measure();
}

export async function decode(blob: Blob): Promise<Float32Array> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  if (audio.numberOfChannels === 1) return audio.getChannelData(0);
  const mixed = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    audio.getChannelData(channel).forEach((value, i) => (mixed[i] += value / audio.numberOfChannels));
  }
  return mixed;
}

/** Sixteen-bit mono WAV: accepted everywhere, unlike the formats browsers record in. */
export function toWav(samples: Float32Array, rate = RATE): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const write = (offset: number, text: string) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export interface Verdict {
  usable: boolean;
  text: string;
}

/** Whether a recording is good enough to clone from, and if not, what to change. */
export function judge({ seconds, measurement }: Pick<Recording, 'seconds' | 'measurement'>): Verdict {
  if (seconds < MIN_SECONDS) return { usable: false, text: `Too short: at least ${MIN_SECONDS} seconds are needed` };
  if (!measurement) return { usable: false, text: 'No clear speech was found' };
  if (measurement.clipping > 0.02) return { usable: false, text: 'Distorted: move back from the microphone' };
  if (measurement.clarity < 18) return { usable: false, text: 'Too much background noise' };
  return { usable: true, text: measurement.clarity >= 30 ? 'Clear' : 'Usable, with some background noise' };
}

export async function toRecording(
  details: Pick<Recording, 'name' | 'origin' | 'script'>,
  samples: Float32Array,
  original?: Blob,
): Promise<Recording> {
  return {
    ...details,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    seconds: samples.length / RATE,
    // An upload is kept as it came: converting it could only lose something.
    blob: original ?? toWav(samples),
    measurement: await measureSamples(samples, RATE),
    peaks: peaksOf(samples),
  };
}

export async function importFile(file: File): Promise<Recording> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is over 60 MB. Split it into shorter parts.`);
  const samples = await decode(file).catch(() => {
    throw new Error(`${file.name} could not be read as audio.`);
  });
  if (samples.length / RATE > MAX_UPLOAD_SECONDS) throw new Error(`${file.name} is over 10 minutes. Split it into shorter parts.`);
  return toRecording({ name: file.name, origin: 'uploaded' }, samples, file);
}

/** Hosts refuse request bodies over about 4.5 MB. */
export const HOSTED_UPLOAD_BYTES = 4_000_000;
const HOSTED_RATE = 24_000;

/** How much of each clip fits in one hosted request, taking them in order. */
export function shareOut(lengths: number[], budget: number, shortest: number): number[] {
  let left = budget;
  return lengths.map((length) => {
    const share = Math.min(length, left);
    if (share < Math.min(length, shortest)) return 0;
    left -= share;
    return share;
  });
}

/** The recordings as files small enough for a hosted site, at a lower sample rate and cut short if need be. */
export async function toHostedFiles(items: Recording[]): Promise<File[]> {
  if (items.reduce((sum, item) => sum + item.blob.size, 0) <= HOSTED_UPLOAD_BYTES) return items.map(toFile);
  const shares = shareOut(
    items.map((item) => item.seconds),
    HOSTED_UPLOAD_BYTES / (HOSTED_RATE * 2) - 1,
    MIN_SECONDS,
  );
  const files: File[] = [];
  for (const [i, item] of items.entries()) {
    if (shares[i] === 0) continue;
    const samples = await decode(item.blob);
    const context = new OfflineAudioContext(1, Math.floor(shares[i] * HOSTED_RATE), HOSTED_RATE);
    const buffer = context.createBuffer(1, samples.length, RATE);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    const smaller = await context.startRendering();
    files.push(new File([toWav(smaller.getChannelData(0), HOSTED_RATE)], `recording-${i + 1}.wav`, { type: 'audio/wav' }));
  }
  return files;
}

const EXTENSIONS: Record<string, string> = { 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a' };
export const toFile = ({ blob, name }: Pick<Recording, 'blob' | 'name'>) =>
  new File([blob], /\.\w{2,4}$/.test(name) ? name : `${name}.${EXTENSIONS[blob.type] ?? 'wav'}`, { type: blob.type });

/* Audio is far too large for localStorage. */
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('jarvis_voice', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('recordings', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function transact<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction('recordings', mode);
      const request = act(transaction.objectStore('recordings'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('The recording could not be stored.'));
    });
  } finally {
    database.close();
  }
}

export const recordings = {
  list: async (): Promise<Recording[]> =>
    ((await transact('readonly', (store) => store.getAll())) as Recording[]).sort((a, b) => b.createdAt - a.createdAt),
  save: (recording: Recording) => transact('readwrite', (store) => store.put(recording)),
  remove: (id: string) => transact('readwrite', (store) => store.delete(id)),
};
