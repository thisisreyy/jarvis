import { describe, expect, it } from 'vitest';
import { understood } from '../voice/understood';
import { VoiceGate } from './VoiceGate';

/** Runs 50 ms frames through the gate after two seconds of quiet room. */
function opens(frames: { db: number; pitch: number }[]): boolean {
  const gate = new VoiceGate();
  for (let i = 0; i < 40; i++) gate.push(-65 + (i % 3), () => 0);
  return frames.some(({ db, pitch }) => gate.push(db, () => pitch));
}
const run = (count: number, frame: (i: number) => { db: number; pitch: number }) => Array.from({ length: count }, (_, i) => frame(i));

describe('VoiceGate', () => {
  it('opens for a voice', () => {
    expect(opens(run(12, (i) => ({ db: -30, pitch: i % 4 === 3 ? 0 : 120 + i * 2 })))).toBe(true);
  });

  it('stays shut for a clap, steady noise, a beep, and a distant murmur', () => {
    expect(opens(run(3, () => ({ db: -10, pitch: 150 })))).toBe(false);
    expect(opens(run(100, () => ({ db: -30, pitch: 0 })))).toBe(false);
    expect(opens(run(40, () => ({ db: -20, pitch: 350 })))).toBe(false);
    expect(opens(run(40, (i) => ({ db: -60, pitch: 120 + i })))).toBe(false);
  });
});

describe('understood', () => {
  it('acts on clear words and drops noise and guesses', () => {
    expect(understood('What time is it?', 0.9)).toBe(true);
    expect(understood('Yes', 0)).toBe(true);
    expect(understood('', 0.9)).toBe(false);
    expect(understood('um hmm', 0.9)).toBe(false);
    expect(understood('mister van fork', 0.3)).toBe(false);
  });
});
