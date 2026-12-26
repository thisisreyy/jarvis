import React, { useState } from 'react';
import { ACCENTS, isAccent } from '../../voiceprofile/delivery';
import { MAX_QUIRKS } from '../../voiceprofile/personalise';
import type { VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';

/** What the user chooses about how their cloned voice talks, as opposed to what JARVIS learns. */
const Delivery: React.FC<{ store: VoiceProfileStore; state: VoiceState }> = ({ store, state }) => {
  const [quirks, setQuirks] = useState(state.quirks);
  const changed = quirks.trim() !== state.quirks;
  return (
    <div className="space-y-4">
      {state.clone?.kind === 'professional' ? (
        <p className="note">Accents work with an instant clone. A professional one keeps the accent it was trained on.</p>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-4">
            <span className="label shrink-0">Accent</span>
            <select
              value={state.accent ?? ''}
              onChange={(event) => store.update({ accent: isAccent(event.target.value) ? event.target.value : null })}
              className="select"
            >
              <option value="">My own</option>
              {ACCENTS.map((accent) => (
                <option key={accent}>{accent}</option>
              ))}
            </select>
          </label>
          <p className="note">It is still your voice, asked to put the accent on. How well it does varies, so test it below.</p>
        </div>
      )}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          store.update({ quirks: quirks.trim() });
        }}
      >
        <label className="block space-y-2">
          <span className="label">My quirks</span>
          <textarea
            value={quirks}
            maxLength={MAX_QUIRKS}
            rows={4}
            onChange={(event) => setQuirks(event.target.value)}
            placeholder="I say “bro” a lot, laugh at my own jokes, and start sentences with “okay so”."
            className="input resize-none"
          />
        </label>
        <button disabled={!changed} className="text-button disabled:opacity-50">
          {changed || !state.quirks ? 'Save quirks' : 'Saved'}
        </button>
        <p className="note">Sent to Claude with each message, to shape how JARVIS words its replies.</p>
      </form>
    </div>
  );
};

export default Delivery;
