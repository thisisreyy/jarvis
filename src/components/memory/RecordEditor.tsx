import React, { useState } from 'react';
import { X } from 'lucide-react';
import { linkedIds, type MemoryStore } from '../../memory/MemoryStore';
import { KIND_LABEL, KINDS, MAX_DETAIL, MAX_LABEL, type MemoryRecord, type RecordKind } from '../../memory/records';

interface RecordEditorProps {
  store: MemoryStore;
  records: MemoryRecord[];
  /** Absent when adding a new record. */
  record?: MemoryRecord;
  onDone: (id: string | null) => void;
}

const RecordEditor: React.FC<RecordEditorProps> = ({ store, records, record, onDone }) => {
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? 'task');
  const [label, setLabel] = useState(record?.label ?? '');
  const [detail, setDetail] = useState(record?.detail ?? '');
  const [date, setDate] = useState(record?.date ?? '');
  const [links, setLinks] = useState(() => (record ? linkedIds(records, record.id) : []));
  const linkable = records.filter((other) => other.id !== record?.id && !links.includes(other.id));

  return (
    <form
      className="panel-inset space-y-3 p-4"
      aria-label={record ? `Edit ${record.label}` : 'Add a memory'}
      onSubmit={(event) => {
        event.preventDefault();
        const id = store.save({ kind, label, detail, date, links, done: record?.done ?? false }, record?.id);
        if (id) onDone(id);
      }}
    >
      <label className="field">
        <span className="label">Name</span>
        <input autoFocus required maxLength={MAX_LABEL} value={label} onChange={(e) => setLabel(e.target.value)} className="input" />
      </label>
      <div className="flex gap-3">
        <label className="field flex-1">
          <span className="label">Kind</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as RecordKind)} className="input">
            {KINDS.map((option) => (
              <option key={option} value={option}>
                {KIND_LABEL[option]}
              </option>
            ))}
          </select>
        </label>
        <label className="field flex-1">
          <span className="label">{kind === 'task' ? 'Due' : 'Date'}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
        </label>
      </div>
      <label className="field">
        <span className="label">Detail</span>
        <textarea rows={2} maxLength={MAX_DETAIL} value={detail} onChange={(e) => setDetail(e.target.value)} className="input resize-none" />
      </label>
      {(links.length > 0 || linkable.length > 0) && (
        <div className="space-y-2">
          {links.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Linked to">
              {links.map((id) => {
                const name = records.find((other) => other.id === id)?.label;
                return name ? (
                  <li key={id} className="chip">
                    {name}
                    <button type="button" aria-label={`Unlink ${name}`} onClick={() => setLinks(links.filter((l) => l !== id))}>
                      <X size={12} />
                    </button>
                  </li>
                ) : null;
              })}
            </ul>
          )}
          {linkable.length > 0 && (
            <select aria-label="Link to another memory" value="" onChange={(e) => setLinks([...links, e.target.value])} className="input">
              <option value="">Link to…</option>
              {linkable.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <button type="submit" className="text-button">
          Save
        </button>
        <button type="button" onClick={() => onDone(record?.id ?? null)} className="link-button">
          Cancel
        </button>
      </div>
    </form>
  );
};

export default RecordEditor;
