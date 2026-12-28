import { clientIp, createRateLimiter, json } from './_lib/http';
import { isOwner, visitorKey } from './_lib/owner';

export const config = { runtime: 'edge' };

const API = 'https://api.elevenlabs.io/v1/voices';
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/;
const MAX_FILES = 25;
const MAX_BYTES = 200 * 1024 * 1024;

const limit = createRateLimiter({ perMinute: 30, perDay: 1000 });

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What the browser needs to know, in terms that do not depend on this provider. */
function summarise(voice: Record<string, unknown>) {
  const nested = (value: unknown) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});
  const tuning = nested(voice.fine_tuning);
  const verification = nested(voice.voice_verification);
  const samples = Array.isArray(voice.samples) ? voice.samples : [];
  return {
    name: clean(voice.name, 100),
    category: clean(voice.category, 40),
    needsVerification: verification.requires_verification === true && verification.is_verified !== true,
    verified: verification.is_verified === true,
    samples: samples.length,
    /** Training state for each speech model. */
    training: Object.fromEntries(
      Object.entries(nested(tuning.state)).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    ),
    model: process.env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
  };
}

async function audioFiles(form: FormData, field: string): Promise<File[] | null> {
  const files = form.getAll(field).filter((item): item is File => typeof item !== 'string');
  const usable =
    files.length > 0 &&
    files.length <= MAX_FILES &&
    files.every((file) => file.type.startsWith('audio/') && file.size > 0) &&
    files.reduce((sum, file) => sum + file.size, 0) <= MAX_BYTES;
  return usable ? files : null;
}

/**
 * Creates and trains a voice clone: the owner's with the server's key, or a
 * visitor's with their own. One function, because every step needs the same guard.
 */
export default async function handler(req: Request): Promise<Response> {
  const visitor = visitorKey(req);
  const apiKey = visitor ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return json({ error: 'not_configured', message: 'No ElevenLabs key is set on the server.' }, 503);
  const allowed = limit(clientIp(req));
  if (!allowed.ok) return json({ error: 'rate_limited', message: allowed.reason }, 429);
  if (!visitor && !isOwner(req)) return json({ error: 'forbidden', message: 'Only the owner can manage the personal voice.' }, 403);

  const params = new URL(req.url).searchParams;
  const id = params.get('id') ?? '';
  const step = `${req.method} ${params.get('action') ?? 'status'}`;
  const bad = (message: string) => json({ error: 'invalid', message }, 400);
  if (step !== 'POST instant' && step !== 'POST professional' && !VOICE_ID.test(id)) return bad('That is not a valid voice ID.');

  const call = (path: string, init: RequestInit = {}) =>
    fetch(`${API}${path}`, { ...init, headers: { ...init.headers, 'xi-api-key': apiKey }, signal: req.signal });
  const post = (path: string, body: unknown) =>
    call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  try {
    let upstream: Response;
    let shape: (data: Record<string, unknown>) => unknown = () => ({ ok: true });

    switch (step) {
      case 'GET status':
        upstream = await call(`/${id}`);
        shape = summarise;
        break;

      case 'POST instant': {
        const form = await req.formData();
        const files = await audioFiles(form, 'files');
        const name = clean(form.get('name'), 60);
        if (!files || !name) return bad('A name and at least one audio recording are needed.');
        if (form.get('consent') !== 'own-voice') return bad('Confirm that this is your own voice first.');
        const outgoing = new FormData();
        outgoing.append('name', name);
        files.forEach((file) => outgoing.append('files', file, file.name));
        upstream = await call('/add', { method: 'POST', body: outgoing });
        shape = (data) => ({ voiceId: data.voice_id, needsVerification: data.requires_verification === true });
        break;
      }

      case 'POST professional': {
        const body = (await req.json()) as { name?: unknown; language?: unknown; consent?: unknown } | null;
        const name = clean(body?.name, 60);
        const language = clean(body?.language, 3).toLowerCase();
        if (!name || !/^[a-z]{2,3}$/.test(language)) return bad('A name and a language code are needed.');
        if (body?.consent !== 'own-voice') return bad('Confirm that this is your own voice first.');
        upstream = await post('/pvc', { name, language });
        shape = (data) => ({ voiceId: data.voice_id });
        break;
      }

      case 'POST samples': {
        const files = await audioFiles(await req.formData(), 'files');
        if (!files) return bad('At least one audio recording is needed.');
        const outgoing = new FormData();
        files.forEach((file) => outgoing.append('files', file, file.name));
        upstream = await call(`/pvc/${id}/samples`, { method: 'POST', body: outgoing });
        break;
      }

      case 'GET captcha': {
        upstream = await call(`/pvc/${id}/captcha`);
        if (!upstream.ok) break;
        // Documented as a file, though the provider's own example reads JSON: accept both.
        const type = upstream.headers.get('content-type') ?? '';
        let bytes: BodyInit = await upstream.arrayBuffer();
        if (!type.startsWith('image/')) {
          const text = new TextDecoder().decode(bytes as ArrayBuffer);
          const encoded = text.match(/[A-Za-z0-9+/]{100,}={0,2}/)?.[0];
          if (encoded) bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
        }
        return new Response(bytes, {
          headers: { 'content-type': type.startsWith('image/') ? type : 'image/png', 'cache-control': 'no-store' },
        });
      }

      case 'POST captcha': {
        const files = await audioFiles(await req.formData(), 'recording');
        if (!files) return bad('A recording is needed.');
        const outgoing = new FormData();
        outgoing.append('recording', files[0], files[0].name);
        upstream = await call(`/pvc/${id}/captcha`, { method: 'POST', body: outgoing });
        break;
      }

      case 'POST train':
        upstream = await post(`/pvc/${id}/train`, {});
        break;

      default:
        return json({ error: 'Method not allowed' }, 405);
    }

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      console.error(`ElevenLabs ${step} failed ${upstream.status}:`, detail.slice(0, 300));
      const message =
        upstream.status === 401 || upstream.status === 403
          ? 'ElevenLabs refused. The key may be wrong or lack voice permissions, or your plan may not include this kind of clone.'
          : upstream.status === 404
            ? 'ElevenLabs has no such voice in this account.'
            : visitor
              ? 'ElevenLabs could not complete that step. Your plan may have run out of credits or voice slots.'
              : 'ElevenLabs could not complete that step. The server log has the details.';
      return json({ error: 'upstream_error', message }, 502);
    }
    return json(shape((await upstream.json()) as Record<string, unknown>));
  } catch (error) {
    if (req.signal.aborted) return json({ error: 'cancelled' }, 499);
    if (error instanceof SyntaxError || error instanceof TypeError) {
      console.error(`Bad request or connection in /api/voice (${step}):`, error);
      return json({ error: 'failed', message: 'The request could not be read, or ElevenLabs could not be reached.' }, 502);
    }
    console.error('Unexpected error in /api/voice:', error);
    return json({ error: 'internal_error', message: 'Something went wrong on the server.' }, 500);
  }
}
