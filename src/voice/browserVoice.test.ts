import { describe, expect, it } from 'vitest';
import { chooseVoice } from './browserVoice';

const voice = (name: string, lang = 'en-GB') => ({ name, lang }) as SpeechSynthesisVoice;

describe('choosing a built-in voice', () => {
  const basic = [voice('Samantha', 'en-US'), voice('Daniel'), voice('Google UK English Male')];

  it('prefers a lifelike British voice over the basic ones', () => {
    expect(chooseVoice([...basic, voice('Microsoft Ryan Online (Natural)')], '')?.name).toContain('Ryan');
    expect(chooseVoice([...basic, voice('Serena (Premium)')], '')?.name).toContain('Serena');
    expect(chooseVoice([...basic, voice('Aria (Natural)', 'en-US')], '')?.name).toBe('Daniel');
  });

  it('always honours the voice someone picked', () => {
    expect(chooseVoice([...basic, voice('Microsoft Ryan Online (Natural)')], 'Samantha')?.name).toBe('Samantha');
  });
});
