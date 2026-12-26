import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import type { MemoryStore } from '../../memory/MemoryStore';
import { KIND_LABEL, KINDS } from '../../memory/records';
import { tokenise } from '../../memory/relevance';
import type { ConversationMemoryService, ProfileFact } from '../../services/ConversationMemoryService';
import Meter from '../hud/Meter';
import Switch from '../hud/Switch';
import MemoryMap from '../memory/MemoryMap';
import ProposalList from '../memory/ProposalList';
import RecordCard from '../memory/RecordCard';
import RecordEditor from '../memory/RecordEditor';
import DockPanel from './DockPanel';

interface MemoryPanelProps {
  memory: ConversationMemoryService;
  store: MemoryStore;
  /** Changes whenever a new exchange may have been stored. */
  revision: number;
  onClose: () => void;
}

const TABS = ['Map', 'Records', 'History', 'Privacy'] as const;
type Tab = (typeof TABS)[number];
type Erasing = 'history' | 'everything' | null;

const FACTS: [ProfileFact, string][] = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['occupation', 'Occupation'],
  ['location', 'Location'],
];

const formatDate = (date: Date) =>
  date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const read = (memory: ConversationMemoryService) => {
  const profile = memory.getUserProfile();
  return {
    stats: memory.getConversationStats(),
    facts: { name: profile.name, email: profile.email, ...profile.personalInfo } as Record<ProfileFact, string | undefined>,
    stored: memory.getRecentConversations(Infinity).filter((entry) => memory.isStored(entry.id)).reverse(),
  };
};

const MemoryPanel: React.FC<MemoryPanelProps> = ({ memory, store, revision, onClose }) => {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { records, settings } = state;
  const [{ stats, facts, stored }, setData] = useState(() => read(memory));
  const [tab, setTab] = useState<Tab>('Map');
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [erasing, setErasing] = useState<Erasing>(null);

  const refresh = () => setData(read(memory));
  useEffect(() => setData(read(memory)), [memory, revision]);

  const handleExport = () => {
    const contents = JSON.stringify({ ...JSON.parse(memory.exportConversations()), records, settings }, null, 2);
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-memory-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const erase = () => {
    if (erasing === 'history') memory.clearConversations();
    else {
      memory.clearHistory();
      store.clear();
      setSelected(null);
    }
    setErasing(null);
    refresh();
  };

  const terms = tokenise(query);
  const matches = (text: string) => {
    const words = tokenise(text);
    return terms.every((term) => words.some((word) => word.startsWith(term)));
  };
  const visibleRecords = records.filter((r) => matches(`${KIND_LABEL[r.kind]} ${r.label} ${r.detail}`));
  const visibleHistory = stored.filter((entry) => matches(`${entry.userMessage} ${entry.jarvisResponse}`)).slice(0, 40);
  const current = records.find((record) => record.id === selected);
  const topCount = stats.favoriteTopics[0]?.count ?? 1;

  const search = (
    <input
      type="search"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
      placeholder={tab === 'History' ? 'Search conversations' : 'Search memory'}
      aria-label={tab === 'History' ? 'Search conversations' : 'Search memory'}
      className="input"
    />
  );
  const addButton = (
    <button onClick={() => setAdding(true)} className="link-button flex shrink-0 items-center gap-1.5">
      <Plus size={14} /> Add
    </button>
  );
  const editor = (
    <RecordEditor
      store={store}
      records={records}
      onDone={(id) => {
        setAdding(false);
        if (id) setSelected(id);
      }}
    />
  );

  return (
    <DockPanel
      title="Memory"
      side="left"
      wide={tab === 'Map'}
      onClose={onClose}
      actions={
        <button onClick={handleExport} aria-label="Export memory" title="Export" className="icon-button">
          <Download size={16} strokeWidth={1.6} />
        </button>
      }
    >
      <div role="group" aria-label="Memory views" className="flex gap-1 px-4 pb-3">
        {TABS.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              setQuery('');
              setAdding(false);
              setErasing(null);
            }}
            className="tab"
          >
            {name}
          </button>
        ))}
      </div>
      <ProposalList store={store} state={state} />
      {!state.saved && (
        <p role="alert" className="note px-5 pb-3 !text-signal-warn">
          This browser refused to store the last change, so it will be lost when you close the page.
        </p>
      )}

      {tab === 'Map' && (
        <>
          {records.length === 0 && !adding ? (
            <div className="flex-1 space-y-3 px-5 pt-1">
              <p className="note">
                Nothing here yet. Tell JARVIS about a project, a deadline or a person, or say “Remember that…”, and it will
                appear as a connected map.
              </p>
              {addButton}
            </div>
          ) : (
            <MemoryMap records={records} selected={selected} onSelect={setSelected} />
          )}
          {(adding || records.length > 0) && (
            <div className="max-h-[50%] shrink-0 overflow-y-auto px-5 pb-5 pt-2">
              {adding ? (
                editor
              ) : current ? (
                <RecordCard key={current.id} store={store} records={records} record={current} onSelect={setSelected} />
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="note">Select a record to see its links, edit it or delete it.</p>
                  {addButton}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'Records' && (
        <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-1">
          <div className="flex items-center gap-2">
            {search}
            {addButton}
          </div>
          {adding && editor}
          {!query && (
            <section>
              <h3 className="heading">About you</h3>
              <dl className="space-y-1.5">
                {FACTS.map(([field, label]) => (
                  <div key={field} className="flex items-center gap-4">
                    <dt className="label w-24">{label}</dt>
                    <dd className="flex-1">
                      <input
                        key={facts[field] ?? ''}
                        defaultValue={facts[field] ?? ''}
                        placeholder="Not known"
                        aria-label={label}
                        maxLength={100}
                        className="input"
                        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                        onBlur={(event) => {
                          if (event.target.value.trim() === (facts[field] ?? '')) return;
                          memory.setFact(field, event.target.value);
                          refresh();
                        }}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {KINDS.map((kind) => {
            const group = visibleRecords
              .filter((record) => record.kind === kind)
              .sort((a, b) => Number(a.done) - Number(b.done) || b.updatedAt - a.updatedAt);
            return group.length === 0 ? null : (
              <section key={kind}>
                <h3 className="heading">{KIND_LABEL[kind]}</h3>
                <div className="space-y-2">
                  {group.map((record) => (
                    <RecordCard
                      key={record.id}
                      store={store}
                      records={records}
                      record={record}
                      onSelect={(id) => {
                        setSelected(id);
                        setTab('Map');
                      }}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {visibleRecords.length === 0 && <p className="note">{query ? 'No records match.' : 'No other records yet.'}</p>}
        </div>
      )}

      {tab === 'History' && (
        <div className="flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-1">
          {search}
          {!query && stats.favoriteTopics.length > 0 && (
            <section>
              <h3 className="heading">What you talk about</h3>
              <div className="space-y-2.5">
                {stats.favoriteTopics.map(({ topic, count }) => (
                  <div key={topic} className="flex items-center gap-4">
                    <span className="label w-28 capitalize">{topic}</span>
                    <Meter value={count / topCount} segments={14} className="flex-1" />
                    <span className="readout w-6 text-right">{count}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section>
            <h3 className="heading">Conversations</h3>
            {visibleHistory.length === 0 ? (
              <p className="note">{query ? 'No conversations match.' : 'None stored yet.'}</p>
            ) : (
              <ol className="space-y-4">
                {visibleHistory.map((entry) => (
                  <li key={entry.id} className="flex gap-2 border-l border-ice/25 pl-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="label text-ink/50">{formatDate(entry.timestamp)}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-ink">{entry.userMessage}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-ink/60">{entry.jarvisResponse}</p>
                    </div>
                    <button
                      onClick={() => {
                        memory.deleteConversation(entry.id);
                        refresh();
                      }}
                      aria-label={`Delete exchange: ${entry.userMessage.slice(0, 40)}`}
                      title="Delete"
                      className="icon-button self-start hover:!text-signal-alert"
                    >
                      <Trash2 size={14} strokeWidth={1.6} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}

      {tab === 'Privacy' && (
        <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
          <section className="space-y-3">
            <h3 className="heading">What is kept</h3>
            <Switch
              label="Learn facts, people and tasks from conversation"
              checked={settings.learn}
              onChange={(learn) => store.updateSettings({ learn })}
            />
            <Switch
              label="Keep conversations between visits"
              checked={settings.keepHistory}
              onChange={(keepHistory) => store.updateSettings({ keepHistory })}
            />
            <p className="note">
              Anything that looks personal, such as health or money, waits for your approval. Messages that look like they
              contain a password or card number are not stored.
            </p>
          </section>
          <section>
            <h3 className="heading">Where it goes</h3>
            <p className="note">
              Memory is stored in this browser only. With each message, your profile, up to ten relevant records and
              matching parts of earlier conversations are sent to the language model. What JARVIS learns about how you
              speak is kept separately, in the Voice panel.
            </p>
          </section>
          <section className="space-y-3">
            <h3 className="heading">Erase</h3>
            {erasing ? (
              <div role="alertdialog" aria-label="Confirm erasing" className="panel-inset space-y-3 p-4">
                <p className="text-sm leading-relaxed text-ink">
                  {erasing === 'history'
                    ? 'Erase every stored conversation? Records and facts about you are kept. This cannot be undone.'
                    : 'Erase every conversation, record and fact JARVIS has about you? This cannot be undone.'}
                </p>
                <div className="flex gap-2">
                  <button autoFocus onClick={() => setErasing(null)} className="text-button">
                    Keep it
                  </button>
                  <button onClick={erase} className="text-button !border-signal-alert/50 !text-signal-alert">
                    Erase
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setErasing('history')} className="text-button">
                  Conversations
                </button>
                <button onClick={() => setErasing('everything')} className="text-button !border-signal-alert/50 !text-signal-alert">
                  Everything
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </DockPanel>
  );
};

export default MemoryPanel;
