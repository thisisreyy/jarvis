export const KINDS = ['preference', 'project', 'person', 'task', 'decision', 'date', 'document', 'context'] as const;
export type RecordKind = (typeof KINDS)[number];

export const KIND_LABEL: Record<RecordKind, string> = {
  preference: 'Preference',
  project: 'Project',
  person: 'Person',
  task: 'Task',
  decision: 'Decision',
  date: 'Important date',
  document: 'Document',
  context: 'Work or study',
};

export interface MemoryRecord {
  id: string;
  kind: RecordKind;
  label: string;
  detail: string;
  /** Local calendar day, YYYY-MM-DD. A deadline when the record is a task. */
  date?: string;
  /** Tasks only. */
  done: boolean;
  /** Ids of related records. Links have no direction; each is stored on one side. */
  links: string[];
  createdAt: number;
  updatedAt: number;
}

/** A record as proposed: links are by label, because ids are not known yet. */
export interface MemoryDraft {
  kind: RecordKind;
  label: string;
  detail: string;
  date?: string;
  done: boolean;
  related: string[];
  sensitive: boolean;
}

export interface MemoryUpdate {
  remember: MemoryDraft[];
  /** Labels of records to forget. */
  forget: string[];
}

export const MAX_LABEL = 60;
export const MAX_DETAIL = 300;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const cleanText = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';

/** Rejects impossible days as well as bad formats: 2026-02-31 would otherwise roll over into March. */
export function cleanDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : undefined;
}

export const normaliseLabel = (label: string) => label.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export const isKind = (value: unknown): value is RecordKind => KINDS.includes(value as RecordKind);

/** Model output is untrusted: anything malformed is dropped rather than repaired. */
export function parseMemoryUpdate(value: unknown): MemoryUpdate {
  const source = isObject(value) ? value : {};
  const strings = (list: unknown) =>
    (Array.isArray(list) ? list : []).map((item) => cleanText(item, MAX_LABEL)).filter(Boolean).slice(0, 8);
  const remember = (Array.isArray(source.remember) ? source.remember : []).slice(0, 8).flatMap((item): MemoryDraft[] => {
    if (!isObject(item) || !isKind(item.kind)) return [];
    const label = cleanText(item.label, MAX_LABEL);
    if (!label) return [];
    return [
      {
        kind: item.kind,
        label,
        detail: cleanText(item.detail, MAX_DETAIL),
        date: cleanDate(item.date),
        done: item.kind === 'task' && item.done === true,
        related: strings(item.related),
        sensitive: item.sensitive === true,
      },
    ];
  });
  return { remember, forget: strings(source.forget) };
}

/** Credentials and payment details are never worth keeping in browser storage. */
export function looksSecret(text: string): boolean {
  return (
    /\b(pass(word|code|phrase)|pin( code| number)?|secret key|api key|cvv|security code)\b\s*(is|:|=|was)/i.test(text) ||
    /\b(sk|pk|ghp|xox[bp])[-_][\w-]{12,}/.test(text) ||
    /\b(?:\d[ -]?){13,19}\b/.test(text)
  );
}

/** A second opinion on the model's own flag. Errs towards asking. */
export function looksSensitive(text: string): boolean {
  return /\b(diagnos\w*|illness|disease|cancer|hiv|depress\w*|anxiety|therap(y|ist)|medication|prescri\w*|pregnan\w*|disab(led|ility)|salary|debt|bank account|overdraft|mortgage|religio\w*|muslim|christian|jewish|hindu|atheist|gay|lesbian|bisexual|transgender|sexual\w*|immigration|visa status|asylum|convict\w*|arrest\w*|passport number|national insurance|social security)\b/i.test(
    text,
  );
}

/** The local calendar day, which is what people mean by "today". */
export function localDay(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatDay(day: string, now = new Date()): string {
  const today = localDay(now);
  if (day === today) return 'Today';
  const [year, month, date] = day.split('-').map(Number);
  if (day === localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))) return 'Tomorrow';
  return new Date(year, month - 1, date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Open tasks, soonest deadline first, undated last. */
export const openTasks = (records: MemoryRecord[]): MemoryRecord[] =>
  records
    .filter((record) => record.kind === 'task' && !record.done)
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || b.updatedAt - a.updatedAt);
