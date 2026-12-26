import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';
import Confirm from '../hud/Confirm';

const when = (at: number) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const LearningHistory: React.FC<{ store: VoiceProfileStore; state: VoiceState }> = ({ store, state }) => {
  const [erasing, setErasing] = useState<'history' | 'profile' | null>(null);
  const { observations, versions, events } = state;
  return (
    <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
      <section>
        <h3 className="heading">Profile versions</h3>
        {versions.length === 0 && <p className="note">The first is saved with the first thing JARVIS learns.</p>}
        <ol className="space-y-2">
          {versions.map((version, i) => (
            <li key={version.number} className="flex items-center gap-3">
              <span className="readout w-7">{version.number}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{version.reason}</span>
                <span className="block text-xs text-ink/65">
                  {when(version.at)}, {version.observationIds.length} observed
                </span>
              </span>
              {i > 0 && (
                <button onClick={() => store.restore(version.number)} className="link-button" aria-label={`Restore version ${version.number}`}>
                  Restore
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3 className="heading">Learned from</h3>
        {observations.length === 0 && <p className="note">Nothing yet.</p>}
        <ol className="space-y-2">
          {[...observations]
            .reverse()
            .slice(0, 40)
            .map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm text-ink">{item.text || 'A recording you approved'}</span>
                  <span className="block text-xs text-ink/65">
                    {when(item.at)}, {Math.round(item.quality * 100)}% weight
                  </span>
                </span>
                <button
                  onClick={() => store.deleteObservation(item.id)}
                  aria-label={`Unlearn: ${item.text.slice(0, 40) || 'recording'}`}
                  title="Unlearn"
                  className="icon-button hover:!text-signal-alert"
                >
                  <Trash2 size={14} strokeWidth={1.6} />
                </button>
              </li>
            ))}
        </ol>
      </section>
      <section>
        <h3 className="heading">Recent decisions</h3>
        {events.length === 0 && <p className="note">Nothing yet.</p>}
        <ol className="space-y-1.5">
          {events.slice(0, 20).map((event, i) => (
            <li key={`${event.at}-${i}`} className="label flex gap-3">
              <span className="flex-1">
                <span className={event.accepted ? 'text-signal-ok' : 'text-signal-warn'}>{event.accepted ? 'Learned' : 'Ignored'}</span>{' '}
                {event.detail}
              </span>
              <span className="shrink-0 text-xs text-ink/65">{when(event.at)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3 className="heading">Erase</h3>
        {erasing ? (
          <Confirm
            question={
              erasing === 'history'
                ? 'Erase everything JARVIS has learned from listening, and every version? Your own corrections are kept. This cannot be undone.'
                : 'Reset the whole profile, including your corrections, pronunciations and how JARVIS recognises you? Recordings and your cloned voice are kept. This cannot be undone.'
            }
            action={erasing === 'history' ? 'Erase' : 'Reset'}
            onCancel={() => setErasing(null)}
            onConfirm={() => {
              if (erasing === 'history') store.clearHistory();
              else store.reset();
              setErasing(null);
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setErasing('history')} className="text-button">
              Learning history
            </button>
            <button onClick={() => setErasing('profile')} className="text-button !border-signal-alert/50 !text-signal-alert">
              Whole profile
            </button>
          </div>
        )}
      </section>
    </div>
  );
};

export default LearningHistory;
