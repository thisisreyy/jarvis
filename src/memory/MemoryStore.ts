import {
  cleanDate,
  cleanText,
  isKind,
  looksSecret,
  looksSensitive,
  MAX_DETAIL,
  MAX_LABEL,
  normaliseLabel,
  type MemoryDraft,
  type MemoryRecord,
  type MemoryUpdate,
} from './records';

export interface MemorySettings {
  /** Keep facts mentioned in conversation. */
  learn: boolean;
  /** Keep the text of conversations between visits. */
  keepHistory: boolean;
}

/** Something that waits for the user's decision before it happens. */
export type Proposal =
  | { id: string; type: 'remember'; draft: MemoryDraft }
  | { id: string; type: 'forget'; recordId: string };

export interface MemoryState {
  records: MemoryRecord[];
  proposals: Proposal[];
  settings: MemorySettings;
  /** False when the browser refused the last write, so changes last only for this visit. */
  saved: boolean;
}

export interface ApplyOutcome {
  kept: number;
  waiting: number;
  refused: number;
}

export type RecordInput = Pick<MemoryRecord, 'kind' | 'label' | 'detail' | 'date' | 'done' | 'links'>;

/** Beyond this the least useful record goes: finished tasks first, then the least recently touched. */
export const MAX_RECORDS = 500;

const DEFAULT_SETTINGS: MemorySettings = { learn: true, keepHistory: true };
const createId = () => `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;

function parseRecords(value: unknown): MemoryRecord[] {
  if (!Array.isArray(value)) return [];
  const records = (value as Partial<MemoryRecord>[]).flatMap((item): MemoryRecord[] => {
    const label = cleanText(item?.label, MAX_LABEL);
    if (!label || typeof item.id !== 'string' || !isKind(item.kind)) return [];
    return [
      {
        id: item.id,
        kind: item.kind,
        label,
        detail: cleanText(item.detail, MAX_DETAIL),
        date: cleanDate(item.date),
        done: item.done === true,
        links: Array.isArray(item.links) ? item.links.filter((id) => typeof id === 'string') : [],
        createdAt: Number(item.createdAt) || 0,
        updatedAt: Number(item.updatedAt) || 0,
      },
    ];
  });
  const ids = new Set(records.map((record) => record.id));
  return records.map((record) => ({ ...record, links: record.links.filter((id) => ids.has(id) && id !== record.id) }));
}

/**
 * Structured memory: typed records with links between them, in this browser.
 * State is replaced, never mutated, so React can subscribe to it directly.
 */
export class MemoryStore {
  private readonly key: string;
  private readonly listeners = new Set<() => void>();
  private state: MemoryState;

  constructor(userId: string) {
    this.key = `jarvis_memory_records_${userId}`;
    this.state = this.load();
    // Another tab writing would otherwise be overwritten by this one's older copy.
    if (typeof window !== 'undefined' && 'addEventListener' in window) {
      window.addEventListener('storage', (event) => {
        if (event.key !== this.key && event.key !== null) return;
        this.state = this.load();
        this.notify();
      });
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = (): MemoryState => this.state;

  /** Applies what the model proposed. Sensitive facts and all deletions wait for approval. */
  apply({ remember, forget }: MemoryUpdate): ApplyOutcome {
    const outcome: ApplyOutcome = { kept: 0, waiting: 0, refused: 0 };
    let { records, proposals } = this.state;

    if (this.state.settings.learn) {
      const accepted: MemoryDraft[] = [];
      for (const draft of remember) {
        const text = `${draft.label} ${draft.detail}`;
        if (looksSecret(text)) outcome.refused++;
        else if (draft.sensitive || looksSensitive(text)) {
          const same = (proposal: Proposal) =>
            proposal.type === 'remember' && normaliseLabel(proposal.draft.label) === normaliseLabel(draft.label);
          proposals = [...proposals.filter((proposal) => !same(proposal)), { id: createId(), type: 'remember', draft }];
          outcome.waiting++;
        } else accepted.push(draft);
      }
      records = this.merge(records, accepted);
      outcome.kept = accepted.length;
    } else outcome.refused = remember.length;

    for (const label of forget) {
      for (const record of records.filter((item) => normaliseLabel(item.label) === normaliseLabel(label))) {
        if (proposals.some((proposal) => proposal.type === 'forget' && proposal.recordId === record.id)) continue;
        proposals = [...proposals, { id: createId(), type: 'forget', recordId: record.id }];
        outcome.waiting++;
      }
    }

    if (records !== this.state.records || proposals !== this.state.proposals) this.commit({ records, proposals });
    return outcome;
  }

  resolve(proposalId: string, approved: boolean): void {
    const proposal = this.state.proposals.find((item) => item.id === proposalId);
    if (!proposal) return;
    const proposals = this.state.proposals.filter((item) => item !== proposal);
    if (!approved) return this.commit({ proposals });
    this.commit({
      proposals,
      records:
        proposal.type === 'remember'
          ? this.merge(this.state.records, [proposal.draft])
          : without(this.state.records, proposal.recordId),
    });
  }

  /** Creates a record, or replaces the one with this id. Returns its id, or null when there is no label. */
  save(input: RecordInput, id?: string): string | null {
    const label = cleanText(input.label, MAX_LABEL);
    if (!label) return null;
    const existing = this.state.records.find((record) => record.id === id);
    const now = Date.now();
    const record: MemoryRecord = {
      id: existing?.id ?? createId(),
      kind: input.kind,
      label,
      detail: cleanText(input.detail, MAX_DETAIL),
      date: cleanDate(input.date),
      done: input.kind === 'task' && input.done,
      links: [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const known = new Set(this.state.records.map((item) => item.id));
    record.links = [...new Set(input.links)].filter((link) => known.has(link) && link !== record.id);
    // The form shows links from both sides, so this record now owns all of its links.
    const others = this.state.records
      .filter((item) => item.id !== record.id)
      .map((item) => (item.links.includes(record.id) ? { ...item, links: item.links.filter((l) => l !== record.id) } : item));
    this.commit({ records: trim([...others, record]) });
    return record.id;
  }

  setDone(id: string, done: boolean): void {
    this.commit({
      records: this.state.records.map((record) => (record.id === id ? { ...record, done, updatedAt: Date.now() } : record)),
    });
  }

  remove(id: string): void {
    this.commit({
      records: without(this.state.records, id),
      proposals: this.state.proposals.filter((proposal) => proposal.type !== 'forget' || proposal.recordId !== id),
    });
  }

  updateSettings(change: Partial<MemorySettings>): void {
    this.commit({ settings: { ...this.state.settings, ...change } });
  }

  /** Erases every record. The user's choices about what to keep are left alone. */
  clear(): void {
    this.commit({ records: [], proposals: [] });
  }

  private merge(records: MemoryRecord[], drafts: MemoryDraft[]): MemoryRecord[] {
    if (drafts.length === 0) return records;
    const next = [...records];
    const find = (label: string, kind?: MemoryDraft['kind']) =>
      next.findIndex((record) => (!kind || record.kind === kind) && normaliseLabel(record.label) === normaliseLabel(label));

    for (const draft of drafts) {
      const index = find(draft.label, draft.kind);
      const existing = next[index];
      const now = Date.now();
      const record: MemoryRecord = {
        id: existing?.id ?? createId(),
        kind: draft.kind,
        label: existing?.label ?? draft.label,
        detail: draft.detail || existing?.detail || '',
        date: draft.date ?? existing?.date,
        done: draft.done,
        links: existing?.links ?? [],
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      if (existing) next[index] = record;
      else next.push(record);
    }

    // Second pass, so records in the same batch can refer to each other in any order.
    for (const draft of drafts) {
      const index = find(draft.label, draft.kind);
      const record = next[index];
      const links = draft.related
        .map((label) => next[find(label)])
        .filter((other) => other && other.id !== record.id && !other.links.includes(record.id))
        .map((other) => other.id);
      next[index] = { ...record, links: [...new Set([...record.links, ...links])] };
    }
    return trim(next);
  }

  private commit(change: Partial<MemoryState>): void {
    this.state = { ...this.state, ...change, saved: true };
    try {
      const { records, proposals, settings } = this.state;
      localStorage.setItem(this.key, JSON.stringify({ version: 1, records, proposals, settings }));
    } catch {
      this.state = { ...this.state, saved: false };
    }
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  private load(): MemoryState {
    const state: MemoryState = { records: [], proposals: [], settings: DEFAULT_SETTINGS, saved: true };
    try {
      const stored = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Partial<MemoryState> | null;
      if (!stored) return state;
      state.records = parseRecords(stored.records);
      const ids = new Set(state.records.map((record) => record.id));
      state.proposals = (Array.isArray(stored.proposals) ? stored.proposals : []).filter((proposal) =>
        proposal?.type === 'forget' ? ids.has(proposal.recordId) : proposal?.type === 'remember' && isKind(proposal.draft?.kind),
      );
      state.settings = {
        learn: stored.settings?.learn !== false,
        keepHistory: stored.settings?.keepHistory !== false,
      };
    } catch (error) {
      console.error('Stored memory could not be read:', error);
    }
    return state;
  }
}

const without = (records: MemoryRecord[], id: string): MemoryRecord[] =>
  records
    .filter((record) => record.id !== id)
    .map((record) => (record.links.includes(id) ? { ...record, links: record.links.filter((link) => link !== id) } : record));

function trim(records: MemoryRecord[]): MemoryRecord[] {
  let next = records;
  while (next.length > MAX_RECORDS) {
    const [oldest] = [...next].sort((a, b) => Number(b.done) - Number(a.done) || a.updatedAt - b.updatedAt);
    next = without(next, oldest.id);
  }
  return next;
}

/** Ids connected to `id` from either side. */
export function linkedIds(records: MemoryRecord[], id: string): string[] {
  const own = records.find((record) => record.id === id)?.links ?? [];
  return [...new Set([...own, ...records.filter((record) => record.links.includes(id)).map((record) => record.id)])];
}
