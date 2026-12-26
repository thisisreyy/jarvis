export function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export const clientIp = (req: Request): string =>
  req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? req.headers.get('x-real-ip') ?? 'unknown';

const WINDOW_MS = 60_000;
/** Above this many tracked addresses, expired ones are swept. */
const SWEEP_AT = 1000;

interface Limits {
  perMinute: number;
  perDay: number;
}

/**
 * Two in-memory limits: a per-IP sliding window and a global daily ceiling.
 * Being in-memory, they reset on cold start and aren't shared across
 * instances: deliberately chosen over a Redis dependency for a portfolio demo.
 * The daily cap is the real backstop. Move to Vercel KV / Upstash for production.
 */
export function createRateLimiter({ perMinute, perDay }: Limits) {
  const hits = new Map<string, number[]>();
  let day = '';
  let dayCount = 0;

  return (ip: string): { ok: true } | { ok: false; reason: string } => {
    const now = Date.now();
    const today = new Date(now).toDateString();
    if (today !== day) {
      day = today;
      dayCount = 0;
    }
    if (dayCount >= perDay) {
      return { ok: false, reason: 'The demo has reached its daily limit. Try again tomorrow.' };
    }

    if (hits.size > SWEEP_AT) {
      for (const [key, times] of hits) {
        if (times.every((t) => now - t >= WINDOW_MS)) hits.delete(key);
      }
    }

    const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= perMinute) {
      return { ok: false, reason: "You're sending requests a little fast. Give it a moment." };
    }
    recent.push(now);
    hits.set(ip, recent);
    dayCount++;
    return { ok: true };
  };
}
