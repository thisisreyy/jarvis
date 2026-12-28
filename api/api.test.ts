import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter } from './_lib/http';
import speech from './speech';
import status from './status';
import style from './style';
import voice from './voice';

const post = (body: unknown, ip = '1.1.1.1') =>
  new Request('http://localhost/api/speech', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.stubEnv('ELEVENLABS_API_KEY', 'secret-key');
  vi.stubEnv('ELEVENLABS_VOICE_ID', 'voiceABC12345');
  vi.stubEnv('ELEVENLABS_MODEL_ID', '');
  vi.stubEnv('JARVIS_LOCAL_DEV', '');
  vi.stubEnv('JARVIS_OWNER_PASSCODE', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('/api/speech', () => {
  it('reports missing configuration without calling the provider', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ELEVENLABS_VOICE_ID', '');
    expect((await speech(post({ text: 'hi' }))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('streams audio through, clamping rate and keeping the key out of the response', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('mp3-bytes'));
    vi.stubGlobal('fetch', fetchMock);
    const response = await speech(post({ text: ' Hello ', style: 'precise', rate: 9 }, '2.2.2.2'));
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    expect(await response.text()).toBe('mp3-bytes');
    expect(JSON.stringify(Array.from(response.headers.entries()))).not.toContain('secret-key');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/v1/text-to-speech/voiceABC12345/stream');
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ text: 'Hello', model_id: 'eleven_flash_v2_5' });
    expect(sent.voice_settings).toMatchObject({ speed: 1.2, stability: 0.68 });
  });

  it.each([['not json'], [{ text: '' }], [{ text: 'x'.repeat(2001) }], ['null']])(
    'rejects bad input',
    async (body) => expect((await speech(post(body, '3.3.3.3'))).status).toBe(400),
  );

  it('hides provider error details from the client', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('account detail', { status: 401 })));
    const response = await speech(post({ text: 'hi' }, '4.4.4.4'));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('account detail');
  });
});

describe('/api/status', () => {
  it('reveals only whether providers are configured', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const body = await status(new Request('http://localhost/api/status')).json();
    expect(body).toEqual({ model: false, voice: true, voiceKey: true, owner: 'closed' });
    vi.stubEnv('JARVIS_OWNER_PASSCODE', 'too-short');
    expect((await (await status(new Request('http://localhost/api/status'))).json()).owner).toBe('closed');
  });
});

describe('the personal voice belongs to its owner', () => {
  const PASSCODE = 'correct-horse-battery';
  const say = (headers: Record<string, string>, extra = {}) =>
    speech(
      new Request('http://localhost/api/speech', {
        method: 'POST',
        headers: { 'x-forwarded-for': '9.9.9.9', ...headers },
        body: JSON.stringify({ text: 'hi', voiceId: 'myOwnVoice123', ...extra }),
      }),
    );

  it('refuses it when locked, with a wrong passcode, or from another site', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await say({ 'x-jarvis-owner': '' })).status).toBe(403);
    vi.stubEnv('JARVIS_OWNER_PASSCODE', PASSCODE);
    expect((await say({ 'x-jarvis-owner': `${PASSCODE}x` })).status).toBe(403);
    vi.stubEnv('JARVIS_LOCAL_DEV', '1');
    expect((await say({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('speaks with it for the owner, livelier for an expressive speaker', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('mp3'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('JARVIS_OWNER_PASSCODE', PASSCODE);
    expect((await say({ 'x-jarvis-owner': PASSCODE }, { expressiveness: 1 })).status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/myOwnVoice123/');
    expect(JSON.parse(init.body as string).voice_settings.stability).toBeCloseTo(0.27);
    expect((await say({ 'x-jarvis-owner': PASSCODE }, { voiceId: '../../v1/voices' })).status).toBe(400);
  });

  it('puts on a listed accent with the expressive model, and ignores anything else', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('mp3'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('JARVIS_OWNER_PASSCODE', PASSCODE);
    await say({ 'x-jarvis-owner': PASSCODE }, { expressive: true, accent: 'Irish' });
    await say({ 'x-jarvis-owner': PASSCODE }, { expressive: true, accent: 'x] [gunshot' });
    const [first, second] = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string));
    expect(first).toMatchObject({ text: '[strong Irish accent] hi', model_id: 'eleven_v4_turbo' });
    expect(first.voice_settings).not.toHaveProperty('speed');
    expect(second.text).toBe('hi');
  });
});

describe('a visitor with their own ElevenLabs key', () => {
  const KEY = 'sk_visitorvisitorvisitor1234';
  const request = (path: string, headers: Record<string, string>, body: BodyInit) =>
    new Request(`http://localhost/api/${path}`, { method: 'POST', headers: { 'x-forwarded-for': '7.7.7.7', ...headers }, body });
  const speak = (headers: Record<string, string>) => speech(request('speech', headers, JSON.stringify({ text: 'hi', voiceId: 'visitorVoice1' })));
  const usedKey = (init: RequestInit) => new Headers(init.headers).get('xi-api-key');

  it('speaks and clones in their account, even where the owner has set no key', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ voice_id: 'newVoice1234' }));
    vi.stubGlobal('fetch', fetchMock);
    expect((await speak({ 'x-visitor-voice-key': KEY })).status).toBe(200);
    const form = new FormData();
    form.append('name', 'Me');
    form.append('consent', 'own-voice');
    form.append('files', new File(['sound'], 'a.wav', { type: 'audio/wav' }));
    expect(await (await voice(request('voice?action=instant', { 'x-visitor-voice-key': KEY }, form))).json()).toMatchObject({ voiceId: 'newVoice1234' });
    expect(fetchMock.mock.calls.map(([, init]) => usedKey(init))).toEqual([KEY, KEY]);
  });

  it('never falls back to the owner’s key', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('mp3'));
    vi.stubGlobal('fetch', fetchMock);
    expect((await speak({ 'x-visitor-voice-key': 'short' })).status).toBe(403);
    expect((await speak({ 'x-visitor-voice-key': KEY, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    await speak({ 'x-visitor-voice-key': KEY });
    expect(usedKey(fetchMock.mock.calls[0][1])).toBe(KEY);
  });

  it('never repeats or logs the key when ElevenLabs refuses', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad key', { status: 401 })));
    const response = await speak({ 'x-visitor-voice-key': KEY });
    expect(response.status).toBe(502);
    expect((await response.text()) + JSON.stringify(log.mock.calls)).not.toContain(KEY);
  });
});

describe('/api/voice', () => {
  const call = (query: string, init: RequestInit = {}) =>
    voice(new Request(`http://localhost/api/voice?${query}`, { ...init, headers: { 'x-forwarded-for': '8.8.8.8', ...init.headers } }));
  const form = (consent?: string) => {
    const body = new FormData();
    body.append('name', 'Me');
    if (consent) body.append('consent', consent);
    body.append('files', new File(['sound'], 'a.wav', { type: 'audio/wav' }));
    return { method: 'POST', body };
  };

  it('does nothing for anyone but the owner', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const [query, init] of [
      ['action=status&id=voiceABC123', {}],
      ['action=instant', form('own-voice')],
      ['action=train&id=voiceABC123', { method: 'POST' }],
    ] as const) {
      expect((await call(query, init)).status).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clones only with consent, and passes on only what the page needs', async () => {
    vi.stubEnv('JARVIS_LOCAL_DEV', '1');
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ voice_id: 'newVoice1234', requires_verification: false, internal: 'x' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect((await call('action=instant', form())).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await (await call('action=instant', form('own-voice'))).json()).toEqual({ voiceId: 'newVoice1234', needsVerification: false });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.elevenlabs.io/v1/voices/add');
    expect((init.body as FormData).getAll('files')).toHaveLength(1);
    expect((init.body as FormData).has('consent')).toBe(false);
  });

  it('reports training and verification', async () => {
    vi.stubEnv('JARVIS_LOCAL_DEV', '1');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          name: 'Me',
          category: 'professional',
          samples: [{}, {}],
          voice_verification: { requires_verification: true, is_verified: false },
          fine_tuning: { state: { eleven_flash_v2_5: 'fine_tuning' } },
        }),
      ),
    );
    expect(await (await call('action=status&id=voiceABC123')).json()).toEqual({
      name: 'Me',
      category: 'professional',
      samples: 2,
      needsVerification: true,
      verified: false,
      training: { eleven_flash_v2_5: 'fine_tuning' },
      model: 'eleven_flash_v2_5',
    });
  });

  it('decodes a verification image sent as JSON, and rejects malformed IDs', async () => {
    vi.stubEnv('JARVIS_LOCAL_DEV', '1');
    const image = 'A'.repeat(120);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(image)));
    const response = await call('action=captcha&id=voiceABC123');
    expect(response.headers.get('content-type')).toBe('image/png');
    expect((await response.arrayBuffer()).byteLength).toBe(90);
    expect((await call('action=captcha&id=../secret')).status).toBe(400);
  });
});

describe('/api/style', () => {
  it('needs a model and enough to go on', async () => {
    const ask = (samples: unknown) =>
      style(new Request('http://localhost/api/style', { method: 'POST', body: JSON.stringify({ samples }) }));
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect((await ask(['a'])).status).toBe(503);
    vi.stubEnv('ANTHROPIC_API_KEY', 'key');
    expect((await ask(['a', 'b'])).status).toBe(400);
  });
});

describe('rate limiter', () => {
  it('limits each address per minute and recovers', () => {
    vi.useFakeTimers();
    const limit = createRateLimiter({ perMinute: 2, perDay: 100 });
    expect([limit('a').ok, limit('a').ok, limit('a').ok, limit('b').ok]).toEqual([true, true, false, true]);
    vi.advanceTimersByTime(60_001);
    expect(limit('a').ok).toBe(true);
  });

  it('enforces the daily ceiling across addresses', () => {
    const limit = createRateLimiter({ perMinute: 10, perDay: 2 });
    expect([limit('a').ok, limit('b').ok, limit('c').ok]).toEqual([true, true, false]);
  });
});
