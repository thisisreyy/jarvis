import React from 'react';
import type { MemoryState, MemoryStore } from '../../memory/MemoryStore';
import { KIND_LABEL } from '../../memory/records';

/** What JARVIS may not do without being told to: keep something sensitive, or delete anything. */
const ProposalList: React.FC<{ store: MemoryStore; state: MemoryState }> = ({ store, state }) => {
  if (state.proposals.length === 0) return null;
  return (
    <section aria-label="Waiting for your decision" className="max-h-56 shrink-0 space-y-2 overflow-y-auto px-5 pb-4">
      {state.proposals.map((proposal) => {
        const forgetting = proposal.type === 'forget';
        const subject = forgetting ? state.records.find((record) => record.id === proposal.recordId) : proposal.draft;
        if (!subject) return null;
        return (
          <div key={proposal.id} className="panel-inset flex items-center gap-3 !border-signal-warn/40 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="label">{forgetting ? 'Forget this?' : 'This looks personal. Keep it?'}</p>
              <p className="break-words text-sm text-ink">{subject.label}</p>
              <p className="note break-words">
                {KIND_LABEL[subject.kind]}
                {subject.detail && `. ${subject.detail}`}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-center gap-1">
              <button
                onClick={() => store.resolve(proposal.id, true)}
                className={`text-button ${forgetting ? '!border-signal-alert/50 !text-signal-alert' : ''}`}
              >
                {forgetting ? 'Forget it' : 'Keep it'}
              </button>
              <button onClick={() => store.resolve(proposal.id, false)} className="link-button">
                {forgetting ? 'Leave it' : 'Discard'}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
};

export default ProposalList;
