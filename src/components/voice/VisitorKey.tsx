import React, { useState } from 'react';
import { looksLikeVoiceKey } from '../../voiceprofile/voiceApi';

interface VisitorKeyProps {
  /** A voice was made earlier, and only the key has been forgotten. */
  returning: boolean;
  onConnect: (key: string) => void;
}

/** Lets a visitor use their own ElevenLabs account to have JARVIS sound like them. */
const VisitorKey: React.FC<VisitorKeyProps> = ({ returning, onConnect }) => {
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState('');
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const value = key.trim();
        if (!looksLikeVoiceKey(value)) return setProblem('That does not look like an ElevenLabs API key. Copy the whole key and try again.');
        try {
          onConnect(value);
        } catch {
          setProblem('This browser does not allow the key to be kept, for example in a private window.');
        }
      }}
    >
      <p className="note">
        {returning
          ? 'Your voice is saved. Enter your ElevenLabs key again to use it: it was forgotten when the tab closed.'
          : 'JARVIS can speak in your own voice, using your ElevenLabs account. You need a plan that includes instant voice cloning.'}
      </p>
      {!returning && (
        <ol className="note list-decimal space-y-1 pl-4">
          <li>
            Create a key under{' '}
            <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer" className="underline">
              API keys
            </a>{' '}
            on ElevenLabs, with access to Text to Speech and write access to Voices.
          </li>
          <li>Paste it here.</li>
          <li>Record yourself in the Recordings tab, then come back to create your voice.</li>
        </ol>
      )}
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder="Your ElevenLabs API key"
          aria-label="Your ElevenLabs API key"
          className="input"
        />
        <button className="text-button shrink-0 disabled:opacity-50" disabled={!key.trim()}>
          Connect
        </button>
      </div>
      {problem && (
        <p role="alert" className="note !text-signal-warn">
          {problem}
        </p>
      )}
      <p className="note">
        Your key stays in this tab until you close it. It passes through this site’s server to reach ElevenLabs and is not
        stored there. Cloning and speech use your own credits.
      </p>
    </form>
  );
};

export default VisitorKey;
