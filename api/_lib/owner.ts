/**
 * Cloning, and speaking in the owner's own voice, are for the owner alone:
 * an open endpoint would let any visitor make them say anything. Locally the dev
 * server marks itself as such; anywhere else a passcode is needed.
 */
export type OwnerAccess = 'local' | 'passcode' | 'closed';

export function ownerAccess(): OwnerAccess {
  if (process.env.JARVIS_LOCAL_DEV === '1') return 'local';
  return (process.env.JARVIS_OWNER_PASSCODE ?? '').length >= 12 ? 'passcode' : 'closed';
}

/** Compares every character, so timing says nothing about how much was right. */
function sameText(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

/** Without this, any website open in the same browser could post to a local server. */
function fromThisSite(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  return !site || site === 'same-origin';
}

/**
 * A visitor's own ElevenLabs key, sent with each request and used for that
 * request only. It reaches their account and never the owner's, so it needs no
 * passcode. Never log or store it.
 */
export function visitorKey(req: Request): string | null {
  const key = req.headers.get('x-visitor-voice-key')?.trim() ?? '';
  return fromThisSite(req) && /^[A-Za-z0-9_]{20,128}$/.test(key) ? key : null;
}

export function isOwner(req: Request): boolean {
  if (!fromThisSite(req)) return false;
  const access = ownerAccess();
  if (access === 'local') return true;
  return access === 'passcode' && sameText(req.headers.get('x-jarvis-owner') ?? '', process.env.JARVIS_OWNER_PASSCODE ?? '');
}
