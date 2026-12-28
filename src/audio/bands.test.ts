import { describe, expect, it } from 'vitest';
import { analyseBands, follow, rms } from './bands';

const SAMPLE_RATE = 48_000;
const silence = new Uint8Array(1024).fill(128);

/** A spectrum with energy only around one frequency. */
function toneAt(hz: number): Uint8Array {
  const spectrum = new Uint8Array(512);
  const bin = Math.round(hz / (SAMPLE_RATE / 2 / spectrum.length));
  for (let i = bin - 1; i <= bin + 1; i++) spectrum[i] = 255;
  return spectrum;
}

const bandsOf = (spectrum: Uint8Array) =>
  analyseBands(spectrum, silence, SAMPLE_RATE, { low: 0, mid: 0, high: 0, level: 0 });

describe('audio bands', () => {
  it.each([
    [160, 'low'],
    [1000, 'mid'],
    [5000, 'high'],
  ] as const)('routes %i Hz to the %s band', (hz, expected) => {
    const bands = bandsOf(toneAt(hz));
    for (const band of ['low', 'mid', 'high'] as const) {
      if (band === expected) expect(bands[band]).toBeGreaterThan(0);
      else expect(bands[band]).toBe(0);
    }
  });

  it('reads silence as zero and a full square wave as one', () => {
    expect(rms(silence)).toBe(0);
    expect(rms(new Uint8Array([0, 0, 0, 0]))).toBe(1);
  });

  it('rises faster than it falls', () => {
    const rise = follow(0, 1, 1 / 60);
    const fall = 1 - follow(1, 0, 1 / 60);
    expect(rise).toBeGreaterThan(fall * 2);
  });

  it('settles on its target without overshoot, even after a long frame', () => {
    expect(follow(0, 1, 5)).toBeLessThanOrEqual(1);
  });
});
