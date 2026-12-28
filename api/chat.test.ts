import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import chat from './chat';

let address = 0;
const ask = (message = 'hi') =>
  chat(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'x-forwarded-for': `10.0.0.${++address}` },
      body: JSON.stringify({ message, history: [] }),
    }),
  );

/** Stands in for the Anthropic API at the network boundary, so the real SDK runs. */
const upstream = (text: string, stop_reason = 'end_turn') => {
  const mock = vi.fn<(url: unknown, init: RequestInit) => Promise<Response>>(
    async () =>
      new Response(
        JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text }], stop_reason, usage: {} }),
        { headers: { 'content-type': 'application/json' } },
      ),
  );
  vi.stubGlobal('fetch', mock);
  return mock;
};

beforeEach(() => vi.stubEnv('ANTHROPIC_API_KEY', 'test-key'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/api/chat', () => {
  it('asks for structured output and returns the reply with its memory changes', async () => {
    const remember = [{ kind: 'task', label: 'Send CV', detail: '', date: null, done: false, related: [], sensitive: false }];
    const mock = upstream(JSON.stringify({ reply: ' Done. ', remember, forget: ['Old'] }));
    expect(await (await ask()).json()).toEqual({ reply: 'Done.', memory: { remember, forget: ['Old'] } });

    const sent = JSON.parse(mock.mock.calls[0][1].body as string);
    expect(sent.output_config.format.type).toBe('json_schema');
    expect(sent.output_config.format.schema.required).toEqual(['reply', 'remember', 'forget']);
  });

  it('takes no memory changes from cut-off or declined output', async () => {
    upstream('{"reply":"half', 'max_tokens');
    const cut = await (await ask()).json();
    expect(cut.reply).toMatch(/cut off/);
    expect(cut.memory).toBeUndefined();
    upstream('', 'refusal');
    expect((await (await ask()).json()).memory).toBeUndefined();
  });

  it('reports malformed output as an upstream failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    upstream('plain words');
    expect((await ask()).status).toBe(502);
  });

  it('says when no key is configured', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect((await ask()).status).toBe(503);
  });
});
