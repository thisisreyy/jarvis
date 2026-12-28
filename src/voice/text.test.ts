import { describe, expect, it } from 'vitest';
import { speakingStyle, splitIntoChunks, toSpeakable } from './text';

describe('speech text', () => {
  it('strips markup that would be read aloud', () => {
    expect(toSpeakable('## Plan\n- **Open** the [docs](https://a.b/c)\n- Run `npm test`')).toBe(
      'Plan Open the docs Run npm test',
    );
    expect(toSpeakable('See https://example.com/x now')).toBe('See the link now');
  });

  it('splits on sentences without breaking decimals or losing words', () => {
    const text = `Version 3.5 is out. ${'It is a rather long sentence about nothing much. '.repeat(6)}Done.`;
    const chunks = splitIntoChunks(text, 120);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 120)).toBe(true);
    expect(chunks.join(' ')).toBe(text);
    expect(chunks[0]).toContain('3.5');
  });

  it('gives nothing to say for empty text', () => {
    expect(splitIntoChunks('')).toEqual([]);
  });

  it('chooses a delivery that suits the reply', () => {
    expect(speakingStyle('Rather a pleasant evening.')).toBe('conversational');
    expect(speakingStyle('First open the terminal, then run the build.')).toBe('precise');
    expect(speakingStyle('Careful. That deletes the branch.')).toBe('measured');
  });
});
