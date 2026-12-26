import React, { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import type { SpeechContext } from '../../voiceprofile/language';
import { ESTABLISHED } from '../../voiceprofile/personalise';
import { MANNERS, TRAIT_IDS, TRAITS, type Manner, type TraitId } from '../../voiceprofile/profile';
import type { VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';
import Meter from '../hud/Meter';

type Props = { store: VoiceProfileStore; state: VoiceState };

const CONTEXTS: Record<SpeechContext, string> = { casual: 'Casual', technical: 'Technical', formal: 'Formal' };

const describe = (id: TraitId, value: number) =>
  id === 'ending' ? (value > 1 ? 'Rising' : value < -1 ? 'Falling' : 'Level') : `${value.toFixed(TRAITS[id].digits)} ${TRAITS[id].unit}`;

const TraitRow: React.FC<Props & { id: TraitId }> = ({ store, state, id }) => {
  const [editing, setEditing] = useState(false);
  const { label, unit, digits, min, max } = TRAITS[id];
  const trait = state.profile.traits[id];
  const contexts = Object.entries(trait?.byContext ?? {}) as [SpeechContext, number][];
  const differs = new Set(contexts.map(([, value]) => describe(id, value))).size > 1;
  return (
    <li className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="label flex-1">{label}</span>
        <span className="readout">{trait ? describe(id, trait.value) : 'Not heard yet'}</span>
        <button onClick={() => setEditing(!editing)} aria-expanded={editing} aria-label={`Correct ${label.toLowerCase()}`} className="icon-button !p-1">
          <Pencil size={12} />
        </button>
      </div>
      {trait && (
        <div className="flex items-center gap-3">
          <Meter value={trait.confidence} tone={trait.confidence >= ESTABLISHED ? 'ok' : 'ice'} segments={16} className="flex-1" />
          <span className="w-36 text-right text-xs text-ink/65">
            {trait.corrected ? 'Set by you' : `${Math.round(trait.confidence * 100)}% sure, ${trait.confidence >= ESTABLISHED ? 'established' : `${trait.count} heard`}`}
          </span>
        </div>
      )}
      {!trait?.corrected && differs && (
        <p className="text-xs text-ink/65">{contexts.map(([context, value]) => `${CONTEXTS[context]} ${describe(id, value)}`).join(', ')}</p>
      )}
      {editing && (
        <form
          className="flex items-center gap-2 pt-1"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(new FormData(event.currentTarget).get('value'));
            store.correctTrait(id, value);
            setEditing(false);
          }}
        >
          <input
            name="value"
            type="number"
            required
            min={min}
            max={max}
            step={digits ? 0.1 : 1}
            defaultValue={trait?.value.toFixed(digits)}
            aria-label={`${label} in ${unit}`}
            className="input !w-24"
          />
          <span className="label flex-1">{unit}</span>
          <button className="link-button">Save</button>
          {trait?.corrected && (
            <button
              type="button"
              onClick={() => {
                store.correctTrait(id, null);
                setEditing(false);
              }}
              className="link-button"
            >
              Undo
            </button>
          )}
        </form>
      )}
    </li>
  );
};

const Pronunciations: React.FC<Props> = ({ store, state }) => (
  <div className="space-y-2">
    {state.pronunciations.map((item) => (
      <div key={item.word} className="label flex items-center gap-2">
        <span className="flex-1">
          <span className="text-ink">{item.word}</span> said as <span className="text-ink">{item.sayAs}</span>
        </span>
        <button
          onClick={() => store.update({ pronunciations: state.pronunciations.filter((other) => other !== item) })}
          aria-label={`Remove ${item.word}`}
          className="icon-button !p-1"
        >
          <X size={12} />
        </button>
      </div>
    ))}
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const word = String(data.get('word')).trim();
        const sayAs = String(data.get('sayAs')).trim();
        if (!word || !sayAs) return;
        const others = state.pronunciations.filter((item) => item.word.toLowerCase() !== word.toLowerCase());
        store.update({ pronunciations: [...others, { word, sayAs }].slice(-50) });
        event.currentTarget.reset();
      }}
    >
      <input name="word" maxLength={40} placeholder="Word" aria-label="Word" className="input" />
      <input name="sayAs" maxLength={60} placeholder="Say it like" aria-label="Say it like" className="input" />
      <button className="link-button shrink-0">Add</button>
    </form>
  </div>
);

const ProfileView: React.FC<Props> = ({ store, state }) => {
  const { profile, corrections, observations } = state;
  const group = (name: 'vocal' | 'language') => (
    <ul className="space-y-3.5">
      {TRAIT_IDS.filter((id) => TRAITS[id].group === name).map((id) => (
        <TraitRow key={id} store={store} state={state} id={id} />
      ))}
    </ul>
  );
  const spoken = observations.filter((item) => item.text);
  const phrases = profile.expressions.filter(({ text }) => text.includes(' '));
  const words = profile.expressions.filter(({ text }) => !text.includes(' '));
  const chips = (list: typeof phrases) => (
    <ul className="flex flex-wrap gap-1.5">
      {list.map(({ text, count }) => (
        <li key={text} className="chip">
          {text} <span className="readout !text-ink/65">{count}</span>
          <button onClick={() => store.hideExpression(text)} aria-label={`Remove ${text}`} className="text-ink/60 hover:text-ink">
            <X size={11} />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
      <p className="note">
        Repetition makes a trait established. Once established, your pace, pitch movement, sentence length, contractions and
        hedging shape how JARVIS talks; the rest are shown for you to check.
      </p>
      <section>
        <h3 className="heading">Vocal profile, measured</h3>
        {group('vocal')}
      </section>
      <section className="space-y-3">
        <h3 className="heading">Pronunciation and accent</h3>
        <p className="note">
          JARVIS does not measure these. Your cloned voice carries them, from your recordings. If a word comes out wrong, add
          it here.
        </p>
        <Pronunciations store={store} state={state} />
      </section>
      <section>
        <h3 className="heading">Sentences, measured</h3>
        {group('language')}
      </section>
      <section className="space-y-3">
        <h3 className="heading">Expressions and vocabulary, measured</h3>
        {profile.expressions.length === 0 && <p className="note">Shown once you have used something in three separate messages.</p>}
        {phrases.length > 0 && chips(phrases)}
        {words.length > 0 && chips(words)}
      </section>
      <section className="space-y-3">
        <h3 className="heading">Manner, inferred by Claude</h3>
        <p className="note">
          An interpretation of your words, not a measurement.{' '}
          {profile.manner ? 'Move a slider to correct it.' : 'Made after eight learned messages, once a language model is connected.'}
        </p>
        {(Object.keys(MANNERS) as (keyof Manner)[]).map((key) => (
          <label key={key} className="flex items-center gap-3">
            <span className="label w-20">{MANNERS[key]}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={profile.manner?.[key] ?? 0.5}
              disabled={!profile.manner}
              onChange={(event) => store.correctManner(key, Number(event.target.value))}
              className="slider disabled:opacity-40"
            />
            <span className="readout w-8 text-right">{profile.manner ? Math.round(profile.manner[key] * 100) : ''}</span>
            {corrections.manner[key] !== undefined && (
              <button onClick={() => store.correctManner(key, null)} className="link-button">
                Undo
              </button>
            )}
          </label>
        ))}
        {profile.manner && profile.manner.tendencies.length > 0 && (
          <ul className="space-y-1.5">
            {profile.manner.tendencies.map((item) => (
              <li key={item} className="label border-l border-iris/50 pl-3">
                {item}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="heading">Where you have been heard</h3>
        {spoken.length === 0 ? (
          <p className="note">Nothing heard yet.</p>
        ) : (
          <dl className="space-y-2">
            {(Object.keys(CONTEXTS) as SpeechContext[]).map((context) => {
              const count = spoken.filter((item) => item.context === context).length;
              return (
                <div key={context} className="flex items-center gap-4">
                  <dt className="label w-20">{CONTEXTS[context]}</dt>
                  <dd className="flex flex-1 items-center gap-3">
                    <Meter value={count / spoken.length} segments={16} className="flex-1" />
                    <span className="readout w-6 text-right">{count}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
    </div>
  );
};

export default ProfileView;
