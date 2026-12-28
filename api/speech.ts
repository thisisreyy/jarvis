import { isAccent } from '../src/voiceprofile/delivery';
import { clientIp, createRateLimiter, json } from './_lib/http';
import { isOwner, visitorKey } from './_lib/owner';

export const config = { runtime: 'edge' };

const MAX_CHARS = 2000;
const DEFAULT_MODEL = 'eleven_flash_v2_5';
/** Follows a clone more closely and performs cues such as [laughs]. Has no style or speed setting. */
const EXPRESSIVE_MODEL = 'eleven_v4_turbo';
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/;

/* Delivery per context: lower stability allows more inflection, higher keeps
   instructions level and exact. */
const STYLES = {
  conversational: { stability: 0.42, similarity_boost: 0.8, style: 0.18 },
  precise: { stability: 0.68, similarity_boost: 0.8, style: 0 },
  measured: { stability: 0.6, similarity_boost: 0.82, style: 0.06 },
} as const;

const limit = createRateLimiter({ perMinute: 12, perDay: 300 });
/** Visitors with their own key spend their own credits, so they do not use up the site's allowance. */
const visitorLimit = createRateLimiter({ perMinute: 20, perDay: 5000 });

/** Streams synthesised speech from ElevenLabs, keeping the key on the server. */
export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const visitor = visitorKey(req);
  const apiKey = visitor ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return json({ error: 'not_configured' }, 503);

  const allowed = (visitor ? visitorLimit : limit)(clientIp(req));
  if (!allowed.ok) return json({ error: 'rate_limited', message: allowed.reason }, 429);

  let body: Partial<Record<'text' | 'style' | 'rate' | 'voiceId' | 'expressiveness' | 'expressive' | 'accent', unknown>> | null;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  // Any voice but the default one may be the owner's own, so only the owner may ask for it.
  // A visitor's key cannot reach the owner's private voices.
  const personal = body?.voiceId !== undefined;
  if (personal && !visitor && !isOwner(req)) return json({ error: 'forbidden' }, 403);
  const voiceId = personal ? body?.voiceId : process.env.ELEVENLABS_VOICE_ID;
  if (!voiceId) return json({ error: 'not_configured' }, 503);
  if (typeof voiceId !== 'string' || !VOICE_ID.test(voiceId)) {
    if (personal) return json({ error: 'Invalid voice ID' }, 400);
    console.error('ELEVENLABS_VOICE_ID is malformed');
    return json({ error: 'not_configured' }, 503);
  }

  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ error: 'A non-empty "text" is required' }, 400);
  if (text.length > MAX_CHARS) return json({ error: `Text exceeds ${MAX_CHARS} characters` }, 400);

  const style =
    typeof body?.style === 'string' && Object.hasOwn(STYLES, body.style)
      ? STYLES[body.style as keyof typeof STYLES]
      : STYLES.conversational;
  // A livelier speaker gets a less stable delivery, which is what allows more inflection.
  const lively =
    typeof body?.expressiveness === 'number' && Number.isFinite(body.expressiveness)
      ? Math.min(1, Math.max(0, body.expressiveness))
      : 0.5;
  const stability = Math.min(0.85, Math.max(0.25, style.stability + (0.5 - lively) * 0.3));
  const rate = typeof body?.rate === 'number' && Number.isFinite(body.rate) ? body.rate : 1;
  const expressive = personal && body?.expressive === true;
  const accent = expressive && isAccent(body?.accent) ? `[strong ${body.accent} accent] ` : '';

  try {
    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          text: accent + text,
          model_id: expressive ? EXPRESSIVE_MODEL : process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL,
          voice_settings: expressive
            ? { stability, similarity_boost: style.similarity_boost }
            : { ...style, stability, use_speaker_boost: true, speed: Math.min(1.2, Math.max(0.7, rate)) },
        }),
        // Interrupting playback in the browser stops the generation too.
        signal: req.signal,
      },
    );

    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => '');
      console.error(`ElevenLabs error ${upstream.status}:`, detail.slice(0, 300));
      return json({ error: 'upstream_error' }, 502);
    }
    return new Response(upstream.body, {
      headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' },
    });
  } catch (error) {
    if (req.signal.aborted) return json({ error: 'cancelled' }, 499);
    console.error('Unexpected error in /api/speech:', error);
    return json({ error: 'upstream_error' }, 502);
  }
}
