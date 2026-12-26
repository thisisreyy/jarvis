import React, { useEffect, useRef } from 'react';
import type { AssistantState, Message } from '../../types/assistant';
import DockPanel from './DockPanel';

interface CommsPanelProps {
  messages: Message[];
  state: AssistantState;
  onClose: () => void;
}

const formatTime = (date: Date) => date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const CommsPanel: React.FC<CommsPanelProps> = ({ messages, state, onClose }) => {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, state]);

  return (
    <DockPanel title="Communications" side="right" onClose={onClose}>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-6 pt-1" role="log" aria-label="Conversation">
        {messages.length === 0 && (
          <p className="note">Nothing said yet this session. Use the console below, or press / to start typing.</p>
        )}
        {messages.map((message) => (
          <article key={message.id} className={message.isUser ? 'ml-10 text-right' : 'mr-6'}>
            <p className="label mb-1">
              {message.isUser ? 'You' : 'JARVIS'}
              <span className="ml-2 text-ink/50">{formatTime(message.timestamp)}</span>
            </p>
            <p
              className={`whitespace-pre-wrap break-words text-[0.9rem] leading-relaxed ${
                message.isUser ? 'text-ink/75' : 'text-ink'
              }`}
            >
              {message.text}
            </p>
          </article>
        ))}
        {state === 'thinking' && <p className="label animate-pulse">JARVIS is thinking</p>}
        <div ref={endRef} />
      </div>
    </DockPanel>
  );
};

export default CommsPanel;
