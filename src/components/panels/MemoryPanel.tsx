import React, { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { ConversationMemoryService } from '../../services/ConversationMemoryService';
import Meter from '../hud/Meter';
import DockPanel from './DockPanel';

interface MemoryPanelProps {
  memory: ConversationMemoryService;
  /** Changes whenever a new exchange may have been stored. */
  revision: number;
  onClose: () => void;
}

const formatDate = (date: Date) =>
  date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const read = (memory: ConversationMemoryService) => ({
  stats: memory.getConversationStats(),
  profile: memory.getUserProfile(),
  recent: memory.getRecentConversations(12).reverse(),
  devices: memory.getDeviceHistory(),
});

const MemoryPanel: React.FC<MemoryPanelProps> = ({ memory, revision, onClose }) => {
  const [{ stats, profile, recent, devices }, setData] = useState(() => read(memory));
  const [confirming, setConfirming] = useState(false);

  useEffect(() => setData(read(memory)), [memory, revision]);

  const handleExport = () => {
    const blob = new Blob([memory.exportConversations()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jarvis-memory-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleClear = () => {
    memory.clearHistory();
    setConfirming(false);
    setData(read(memory));
  };

  const facts = (
    [
      ['Name', profile.name],
      ['Email', profile.email],
      ['Occupation', profile.personalInfo.occupation],
      ['Location', profile.personalInfo.location],
      ['Preferred tone', profile.preferences.communicationStyle],
    ] as const
  ).filter(([, value]) => Boolean(value));
  const topCount = stats.favoriteTopics[0]?.count ?? 1;

  return (
    <DockPanel
      title="Memory"
      side="left"
      onClose={onClose}
      actions={
        <>
          <button onClick={handleExport} aria-label="Export memory" title="Export" className="icon-button">
            <Download size={16} strokeWidth={1.6} />
          </button>
          <button
            onClick={() => setConfirming(true)}
            aria-label="Erase memory"
            title="Erase"
            className="icon-button hover:!text-signal-alert"
          >
            <Trash2 size={16} strokeWidth={1.6} />
          </button>
        </>
      }
    >
      <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
        {confirming && (
          <div role="alertdialog" aria-label="Erase memory" className="panel-inset space-y-3 p-4">
            <p className="text-sm leading-relaxed text-ink">
              Erase every stored conversation and everything JARVIS knows about you? This cannot be undone.
            </p>
            <div className="flex gap-2">
              <button onClick={handleClear} className="text-button !border-signal-alert/50 !text-signal-alert">
                Erase memory
              </button>
              <button autoFocus onClick={() => setConfirming(false)} className="text-button">
                Keep it
              </button>
            </div>
          </div>
        )}

        <section>
          <h3 className="heading">What JARVIS knows about you</h3>
          {facts.length === 0 ? (
            <p className="note">Nothing yet. Details such as your name or occupation are kept when you mention them.</p>
          ) : (
            <dl className="space-y-2">
              {facts.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="label">{label}</dt>
                  <dd className="text-right text-sm text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        {stats.favoriteTopics.length > 0 && (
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
          <h3 className="heading">Recent conversations</h3>
          {recent.length === 0 ? (
            <p className="note">None stored yet.</p>
          ) : (
            <ol className="space-y-4">
              {recent.map((entry) => (
                <li key={entry.id} className="border-l border-ice/25 pl-3.5">
                  <p className="label text-ink/50">{formatDate(entry.timestamp)}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-ink">{entry.userMessage}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-ink/60">{entry.jarvisResponse}</p>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h3 className="heading">Storage</h3>
          <p className="note">
            {stats.totalConversations} {stats.totalConversations === 1 ? 'exchange' : 'exchanges'} recorded, in this
            browser only
            {devices[0] ? ` (${devices[0].deviceName})` : ''}. Relevant parts are sent with each message so the model has
            context.
          </p>
        </section>
      </div>
    </DockPanel>
  );
};

export default MemoryPanel;
