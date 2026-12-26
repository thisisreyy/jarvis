import { json } from './_lib/http';
import { ownerAccess } from './_lib/owner';

export const config = { runtime: 'edge' };

/**
 * Reports which providers have credentials, never the credentials themselves.
 * "Configured" is all this can honestly claim: whether a key works is only
 * known once a request succeeds.
 */
export default function handler(req: Request): Response {
  if (req.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  return json({
    model: Boolean(process.env.ANTHROPIC_API_KEY),
    voice: Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID),
    /** The provider can be reached, so a personal voice is possible even with no default one. */
    voiceKey: Boolean(process.env.ELEVENLABS_API_KEY),
    owner: ownerAccess(),
  });
}
