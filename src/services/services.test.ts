import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityLog } from './activityLog';
import { AssistantService } from './AssistantService';
import { ConversationMemoryService } from './ConversationMemoryService';
import { getDemoResponse } from './demoResponses';
import { composeGreeting } from './greeting';
import { buildHistory } from './history';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from './preferences';

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('greeting', () => {
  const base = { hour: 20, modelConfigured: true, returning: false };

  it('fits the time of day and uses a known name', () => {
    expect(composeGreeting({ ...base, name: 'Ada' })).toMatch(/^Good evening, Ada\./);
    expect(composeGreeting({ ...base, hour: 9 })).toMatch(/^Good morning\./);
    expect(composeGreeting({ ...base, hour: 2 })).toMatch(/^Good evening\./);
  });

  it('does not claim everything is ready without a model', () => {
    const greeting = composeGreeting({ ...base, modelConfigured: false });
    expect(greeting).not.toMatch(/all systems/i);
    expect(greeting).toMatch(/scripted/);
  });
});

describe('history', () => {
  it('keeps profile facts within the server limit however long the conversation', () => {
    const memory = new ConversationMemoryService();
    memory.addConversation('My name is Ada', 'Noted.');
    for (let i = 0; i < 20; i++) memory.addConversation(`question ${i}`, `answer ${i}`);

    const history = buildHistory(memory);
    // MAX_HISTORY_TURNS in api/chat.ts; anything beyond it is cut from the front.
    expect(history.length).toBeLessThanOrEqual(14);
    expect(history[0].content).toContain('Ada');
    expect(history[history.length - 1].content).toBe('answer 19');
  });
});

describe('name extraction', () => {
  const nameFrom = (message: string) => {
    localStorage.clear();
    const memory = new ConversationMemoryService();
    memory.addConversation(message, 'ok');
    return memory.getUserProfile().name;
  };

  it('learns a stated name', () => {
    expect(nameFrom("Hello, I'm Ada.")).toBe('Ada');
    expect(nameFrom('call me Zoë')).toBe('Zoë');
  });

  it.each(["I'm a student", 'I am tired', 'call me later', "I'm Going to the shop"])(
    'does not mistake "%s" for an introduction',
    (message) => expect(nameFrom(message)).toBeUndefined(),
  );
});

describe('preferences', () => {
  it('round-trips, and repairs malformed values', () => {
    savePreferences({ ...DEFAULT_PREFERENCES, startup: false, rate: 1.1 });
    expect(loadPreferences()).toMatchObject({ startup: false, rate: 1.1 });

    localStorage.setItem('jarvis_preferences', '{"rate":99,"speak":"yes"}');
    expect(loadPreferences()).toEqual({ ...DEFAULT_PREFERENCES, rate: 1.2 });

    localStorage.setItem('jarvis_preferences', 'not json');
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });
});

describe('activity log', () => {
  it('records the first outcome only, and notifies listeners', () => {
    const log = new ActivityLog();
    const listener = vi.fn();
    log.subscribe(listener);
    const finish = log.start('Work');
    expect(log.getSnapshot()[0].status).toBe('running');
    finish('failed');
    finish('done');
    expect(log.getSnapshot()[0].status).toBe('failed');
    expect(log.getSnapshot()[0].endedAt).toBeDefined();
    expect(listener).toHaveBeenCalled();
  });
});

describe('assistant service', () => {
  const reply = (body: unknown, status = 200) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it('distinguishes real, scripted and rate-limited replies', async () => {
    const service = new AssistantService();
    reply({ reply: 'Hello.' });
    expect(await service.getChatResponse('hi')).toEqual({ text: 'Hello.', source: 'model' });
    reply({ error: 'not_configured' }, 503);
    expect((await service.getChatResponse('hi')).source).toBe('demo');
    reply({ message: 'Slow down.' }, 429);
    expect(await service.getChatResponse('hi')).toEqual({ text: 'Slow down.', source: 'limited' });
  });

  it('rejects when cancelled instead of inventing a reply', async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new DOMException('Aborted', 'AbortError'))));
    await expect(new AssistantService().getChatResponse('hi', [], controller.signal)).rejects.toThrow();
  });
});

describe('demo replies', () => {
  it('never invent readings', () => {
    for (const question of ['weather today?', 'system status', 'diagnostic report']) {
      expect(getDemoResponse(question)).not.toMatch(/\d+ degrees|gigawatt|nominal/i);
    }
  });
});
