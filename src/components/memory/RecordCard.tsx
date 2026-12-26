import React, { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { linkedIds, type MemoryStore } from '../../memory/MemoryStore';
import { formatDay, KIND_LABEL, localDay, type MemoryRecord } from '../../memory/records';
import { KIND_ICON } from './kindIcons';
import RecordEditor from './RecordEditor';

interface RecordCardProps {
  store: MemoryStore;
  records: MemoryRecord[];
  record: MemoryRecord;
  onSelect: (id: string) => void;
}

const RecordCard: React.FC<RecordCardProps> = ({ store, records, record, onSelect }) => {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const Icon = KIND_ICON[record.kind];
  const linked = linkedIds(records, record.id).flatMap((id) => records.find((other) => other.id === id) ?? []);
  const overdue = record.kind === 'task' && !record.done && record.date !== undefined && record.date < localDay();

  if (mode === 'edit') return <RecordEditor store={store} records={records} record={record} onDone={() => setMode('view')} />;

  return (
    <article className="panel-inset p-3.5">
      <div className="flex items-start gap-3">
        {record.kind === 'task' ? (
          <input
            type="checkbox"
            checked={record.done}
            onChange={(event) => store.setDone(record.id, event.target.checked)}
            aria-label={`${record.label} is done`}
            className="checkbox mt-0.5"
          />
        ) : (
          <Icon size={16} strokeWidth={1.6} className="mt-0.5 shrink-0 text-ice" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <h4 className={`break-words text-sm text-ink ${record.done ? 'line-through opacity-60' : ''}`}>{record.label}</h4>
          <p className="label mt-0.5">
            {KIND_LABEL[record.kind]}
            {record.date && (
              <span className={overdue ? 'text-signal-warn' : ''}>
                {`, ${overdue ? 'overdue since ' : record.kind === 'task' ? 'due ' : ''}${formatDay(record.date)}`}
              </span>
            )}
          </p>
          {record.detail && <p className="note mt-1.5 break-words">{record.detail}</p>}
        </div>
        <div className="-mr-1.5 -mt-1.5 flex">
          <button onClick={() => setMode('edit')} aria-label={`Edit ${record.label}`} className="icon-button">
            <Pencil size={14} strokeWidth={1.6} />
          </button>
          <button onClick={() => setMode('delete')} aria-label={`Delete ${record.label}`} className="icon-button hover:!text-signal-alert">
            <Trash2 size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>
      {linked.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Linked to">
          {linked.map((other) => (
            <li key={other.id}>
              <button onClick={() => onSelect(other.id)} className="chip hover:border-ice/50 hover:text-ink">
                {other.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === 'delete' && (
        <div className="mt-3 flex items-center gap-2" role="group" aria-label={`Delete ${record.label}?`}>
          <button autoFocus onClick={() => setMode('view')} className="text-button">
            Keep
          </button>
          <button onClick={() => store.remove(record.id)} className="text-button !border-signal-alert/50 !text-signal-alert">
            Delete for good
          </button>
        </div>
      )}
    </article>
  );
};

export default RecordCard;
