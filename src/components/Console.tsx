import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Square } from 'lucide-react';
import type { AssistantState } from '../types/assistant';
import Spectrum from './hud/Spectrum';

interface ConsoleProps {
  state: AssistantState;
  interim: string;
  /** The microphone stays on between messages. */
  armed: boolean;
  voiceInputSupported: boolean;
  onSend: (text: string) => void;
  onToggleListening: () => void;
  onInterrupt: () => void;
}

const PLACEHOLDER: Record<AssistantState, string> = {
  idle: 'Speak or type to JARVIS',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Type to interrupt',
};

const Console: React.FC<ConsoleProps> = ({
  state,
  interim,
  armed,
  voiceInputSupported,
  onSend,
  onToggleListening,
  onInterrupt,
}) => {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listening = state === 'listening';
  const interruptible = state === 'thinking' || state === 'speaking';
  const hasText = input.trim().length > 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
      if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!hasText) return;
    onSend(input);
    setInput('');
  };

  return (
    <form
      onSubmit={submit}
      data-state={state}
      className="console pointer-events-auto flex w-full max-w-[38rem] items-center gap-2 p-2"
    >
      <button
        type="button"
        onClick={onToggleListening}
        disabled={!voiceInputSupported}
        aria-pressed={listening || armed}
        aria-label={armed ? 'Turn the microphone off' : listening ? 'Stop listening' : 'Start listening'}
        title={voiceInputSupported ? undefined : 'Voice input is not supported in this browser'}
        className={`control h-11 w-11 shrink-0 rounded-full ${listening || armed ? 'control-lit' : ''}`}
      >
        <Mic size={18} strokeWidth={1.6} />
      </button>

      <div className="relative min-w-0 flex-1">
        <input
          ref={inputRef}
          value={listening ? interim : input}
          onChange={(event) => setInput(event.target.value)}
          readOnly={listening}
          maxLength={2000}
          placeholder={armed && state === 'idle' ? 'Just start talking, or type' : PLACEHOLDER[state]}
          aria-label="Message JARVIS"
          className="w-full bg-transparent px-2 py-2.5 text-[0.9375rem] text-ink placeholder-ink/50 outline-none"
        />
      </div>

      <Spectrum active={state !== 'idle'} className="hidden h-7 w-28 shrink-0 sm:block" />

      {interruptible && !hasText ? (
        <button
          type="button"
          onClick={onInterrupt}
          aria-label="Interrupt JARVIS"
          className="control h-11 w-11 shrink-0 rounded-full !border-signal-warn/50 !text-signal-warn"
        >
          <Square size={14} strokeWidth={2} fill="currentColor" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!hasText}
          aria-label="Send message"
          className="control h-11 w-11 shrink-0 rounded-full"
        >
          <ArrowUp size={18} strokeWidth={1.8} />
        </button>
      )}
    </form>
  );
};

export default Console;
