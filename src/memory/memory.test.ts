import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationMemoryService } from '../services/ConversationMemoryService';
import { buildHistory } from '../services/history';
import { fitLayout, layoutGraph, YOU } from './graphLayout';
import { linkedIds, MAX_RECORDS, MemoryStore } from './MemoryStore';
import {
  cleanDate,
  formatDay,
  looksSecret,
  openTasks,
  parseMemoryUpdate,
  type MemoryDraft,
  type MemoryRecord,
  type RecordKind,
} from './records';
import { selectExchanges, selectRecords } from './relevance';
import { parseRememberCommand } from './rememberCommand';

beforeEach(() => localStorage.clear());

const draft = (kind: RecordKind, label: string, extra: Partial<MemoryDraft> = {}): MemoryDraft => ({
  kind,
  label,
  detail: '',
  done: false,
  related: [],
  sensitive: false,
  ...extra,
});
const record = (id: string, kind: RecordKind, label: string, extra: Partial<MemoryRecord> = {}): MemoryRecord => ({
  id,
  kind,
  label,
  detail: '',
  done: false,
  links: [],
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});
const labels = (records: MemoryRecord[]) => records.map((item) => item.label);

describe('untrusted input', () => {
  it('drops malformed proposals and keeps valid ones', () => {
    const update = parseMemoryUpdate({
      remember: [
        null,
        { kind: 'nonsense', label: 'x' },
        { kind: 'task', label: '  ' },
        { kind: 'project', label: 'Thesis', done: true, date: '2026-02-31', related: ['A', 3], extra: 1 },
      ],
      forget: ['Old', 5],
    });
    expect(update).toEqual({
      remember: [draft('project', 'Thesis', { related: ['A'], date: undefined })],
      forget: ['Old'],
    });
    expect(parseMemoryUpdate('no')).toEqual({ remember: [], forget: [] });
  });

  it('accepts only real calendar days', () => {
    expect([cleanDate('2028-02-29'), cleanDate('2027-02-29'), cleanDate('soon')]).toEqual(['2028-02-29', undefined, undefined]);
  });

  it('recognises credentials without flagging ordinary talk', () => {
    expect(['my password is hunter2', 'card 4111 1111 1111 1111', 'PIN: 1234'].map(looksSecret)).toEqual([true, true, true]);
    expect(['reset my password tomorrow', 'pin the poster up', 'call 07700 900123'].map(looksSecret)).toEqual([false, false, false]);
  });
});

describe('MemoryStore', () => {
  it('links records from one batch in any order, and survives a reload', () => {
    const store = new MemoryStore('u');
    store.apply({
      remember: [draft('task', 'Write chapter', { related: ['thesis'], date: '2027-01-10' }), draft('project', 'Thesis')],
      forget: [],
    });
    const { records } = new MemoryStore('u').getSnapshot();
    expect(labels(records)).toEqual(['Write chapter', 'Thesis']);
    expect(linkedIds(records, records[1].id)).toEqual([records[0].id]);
    expect(new MemoryStore('someone-else').getSnapshot().records).toEqual([]);
  });

  it('updates a known record instead of duplicating it', () => {
    const store = new MemoryStore('u');
    store.apply({ remember: [draft('task', 'Send CV', { detail: 'To Acme', date: '2027-01-10' })], forget: [] });
    store.apply({ remember: [draft('task', 'send cv', { done: true })], forget: [] });
    const { records } = store.getSnapshot();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ label: 'Send CV', detail: 'To Acme', date: '2027-01-10', done: true });
  });

  it('keeps nothing sensitive, and deletes nothing, without approval', () => {
    const store = new MemoryStore('u');
    store.apply({ remember: [draft('project', 'Garden')], forget: [] });
    const outcome = store.apply({
      remember: [draft('context', 'Sees a therapist'), draft('person', 'Sam', { sensitive: true }), draft('context', 'x', { detail: 'password is y' })],
      forget: ['garden', 'unknown'],
    });
    expect(outcome).toEqual({ kept: 0, waiting: 3, refused: 1 });
    expect(labels(store.getSnapshot().records)).toEqual(['Garden']);

    const [therapist, sam, garden] = new MemoryStore('u').getSnapshot().proposals;
    store.resolve(therapist.id, false);
    store.resolve(sam.id, true);
    store.resolve(garden.id, true);
    expect(labels(store.getSnapshot().records)).toEqual(['Sam']);
    expect(store.getSnapshot().proposals).toEqual([]);
  });

  it('learns nothing when learning is off, but still takes manual records', () => {
    const store = new MemoryStore('u');
    store.updateSettings({ learn: false });
    expect(store.apply({ remember: [draft('project', 'Garden')], forget: [] }).refused).toBe(1);
    store.save({ kind: 'project', label: 'Garden', detail: '', done: false, links: [] });
    expect(new MemoryStore('u').getSnapshot()).toMatchObject({ settings: { learn: false }, records: [{ label: 'Garden' }] });
  });

  it('edits links from either side and leaves none dangling on delete', () => {
    const store = new MemoryStore('u');
    const base = { kind: 'project' as const, detail: '', done: false };
    const a = store.save({ ...base, label: 'A', links: [] })!;
    const b = store.save({ ...base, label: 'B', links: [a] })!;
    expect(linkedIds(store.getSnapshot().records, a)).toEqual([b]);
    store.save({ ...base, label: 'A', links: [] }, a);
    expect(linkedIds(store.getSnapshot().records, b)).toEqual([]);
    store.save({ ...base, label: 'A', links: [b] }, a);
    store.remove(b);
    expect(store.getSnapshot().records).toMatchObject([{ label: 'A', links: [] }]);
  });

  it('says so when the browser will not store', () => {
    const store = new MemoryStore('u');
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    store.save({ kind: 'task', label: 'A', detail: '', done: false, links: [] });
    spy.mockRestore();
    expect(store.getSnapshot()).toMatchObject({ saved: false, records: [{ label: 'A' }] });
  });

  it('stays bounded, letting go of finished tasks first', () => {
    const store = new MemoryStore('u');
    store.apply({ remember: [draft('task', 'finished', { done: true })], forget: [] });
    store.apply({ remember: Array.from({ length: MAX_RECORDS }, (_, i) => draft('project', `p${i}`)), forget: [] });
    const { records } = store.getSnapshot();
    expect(records).toHaveLength(MAX_RECORDS);
    expect(labels(records)).not.toContain('finished');
  });
});

describe('relevance', () => {
  const now = new Date(2027, 0, 5, 10);
  const filler = Array.from({ length: 30 }, (_, i) => record(`f${i}`, 'context', `Filler topic ${i}`));

  it('finds matches, what they link to, and urgent deadlines among many records', () => {
    const records = [
      ...filler,
      record('t', 'project', 'Thesis', { detail: 'On coral reefs', links: ['s'] }),
      record('s', 'person', 'Dr Okafor'),
      record('d', 'task', 'Renew passport', { date: '2027-01-07' }),
      record('x', 'task', 'Paint fence', { date: '2027-06-01' }),
    ];
    const found = labels(selectRecords(records, 'How are my reefs going?', '', now, 3));
    expect(found.sort()).toEqual(['Dr Okafor', 'Renew passport', 'Thesis']);
  });

  it('carries the subject over from the previous message', () => {
    const records = [...filler, record('g', 'project', 'Greenhouse')];
    expect(labels(selectRecords(records, 'When is it due?', 'Tell me about the greenhouse', now, 1))).toEqual(['Greenhouse']);
  });

  it('recalls an older exchange only on a real match', () => {
    const memory = new ConversationMemoryService();
    memory.addConversation('We chose oak shelves for the study', 'Good choice.');
    memory.addConversation('Hello there', 'Hello.');
    const entries = memory.getRecentConversations();
    expect(selectExchanges(entries, 'Which shelves did we choose, oak?').map((e) => e.jarvisResponse)).toEqual(['Good choice.']);
    expect(selectExchanges(entries, 'What is the capital of Peru?')).toEqual([]);
    expect(selectExchanges(entries, 'and then?')).toEqual([]);
  });
});

describe('history', () => {
  const settings = { learn: true, keepHistory: true };

  it('stays within the server limits however much is remembered', () => {
    const memory = new ConversationMemoryService();
    memory.addConversation('My name is Ada', 'Noted.');
    for (let i = 0; i < 20; i++) memory.addConversation(`question about boats ${i}`, 'answer '.repeat(100));
    const records = Array.from({ length: 50 }, (_, i) => record(`${i}`, 'project', `Boat ${i}`, { detail: 'boats '.repeat(45) }));
    const { turns, recalled } = buildHistory(memory, { records, settings }, 'question about boats');
    // MAX_HISTORY_TURNS and MAX_MESSAGE_CHARS in api/chat.ts.
    expect(turns.length).toBeLessThanOrEqual(14);
    expect(turns[0].content.length).toBeLessThanOrEqual(2000);
    expect(turns[0].content).toContain('Ada');
    expect(recalled).toBeGreaterThan(0);
  });

  it('describes records with dates, status and links, and says when memory is off', () => {
    const records = [record('a', 'task', 'Send CV', { date: '2027-01-10', links: ['b'] }), record('b', 'project', 'Job hunt')];
    const context = buildHistory(new ConversationMemoryService(), { records, settings: { ...settings, learn: false } }, 'cv').turns[0].content;
    expect(context).toContain('- [task] Send CV; due 2027-01-10; open; linked to Job hunt');
    expect(context).toContain('Memory is switched off');
  });
});

describe('remember command', () => {
  it('understands explicit instructions only', () => {
    expect(parseRememberCommand('Remember that the spare key is with Sam.')).toMatchObject({ kind: 'context', label: 'The spare key is with Sam' });
    expect(parseRememberCommand('Jarvis, remind me to call Priya')).toMatchObject({ kind: 'task', label: 'Call Priya' });
    for (const text of ['Remember when we met?', 'I remember that day', 'Do you remember me?', 'remember me'])
      expect(parseRememberCommand(text)).toBeNull();
  });
});

describe('tasks and days', () => {
  it('orders open tasks by deadline', () => {
    const tasks = [
      record('1', 'task', 'undated'),
      record('2', 'task', 'later', { date: '2027-02-01' }),
      record('3', 'task', 'sooner', { date: '2027-01-01' }),
      record('4', 'task', 'finished', { done: true }),
      record('5', 'project', 'project'),
    ];
    expect(labels(openTasks(tasks))).toEqual(['sooner', 'later', 'undated']);
  });

  it('names nearby days', () => {
    const now = new Date(2026, 11, 31, 23, 30);
    expect([formatDay('2026-12-31', now), formatDay('2027-01-01', now), formatDay('2027-01-02', now)]).toEqual(['Today', 'Tomorrow', '2 Jan 2027']);
  });
});

describe('graph layout', () => {
  it('is repeatable, bounded, and connects every record without crowding', () => {
    const records = Array.from({ length: 60 }, (_, i) => record(`${i}`, 'project', `${i}`, { links: i % 3 ? [`${i - 1}`] : [] }));
    const first = layoutGraph(records);
    expect(layoutGraph(records)).toEqual(first);
    const points = [...first.nodes.values()];
    for (const { x, y } of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
    let closest = 1;
    points.forEach((a, i) => points.slice(i + 1).forEach((b) => (closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y)))));
    expect(closest).toBeGreaterThan(0.03);
    // 20 groups of three: two links each, plus one to the centre.
    expect(first.edges).toHaveLength(60);
    expect(first.edges.filter((edge) => edge.includes(YOU))).toHaveLength(20);
  });

  it('keeps labels apart when there is room for them', () => {
    const records = Array.from({ length: 13 }, (_, i) => record(`${i}`, 'project', `${i}`, { links: i % 4 ? ['0'] : [] }));
    const cell = { width: 104, height: 44 };
    const points = [...fitLayout(layoutGraph(records).nodes, { width: 420, height: 260, cell }).values()];
    points.forEach((a, i) =>
      points.slice(i + 1).forEach((b) => {
        const clear = Math.abs(a.x - b.x) > cell.width * 0.8 || Math.abs(a.y - b.y) > cell.height * 0.8;
        expect(clear).toBe(true);
      }),
    );
    expect(points.every(({ x, y }) => x >= 0 && x <= 420 && y >= 0 && y <= 260)).toBe(true);
  });

  it('copes with one record', () => {
    expect(layoutGraph([record('a', 'task', 'A')]).edges).toEqual([[YOU, 'a']]);
  });
});
