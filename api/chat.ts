import Anthropic from '@anthropic-ai/sdk';
import { KINDS } from '../src/memory/records';
import { CUES } from '../src/voiceprofile/delivery';
import { clientIp, createRateLimiter, json } from './_lib/http';
import { MODEL } from './_lib/model';

export const config = { runtime: 'edge' };

/* Responses are read aloud by speech synthesis, so brevity is a product
   requirement here rather than a cost cap — long replies make poor speech. The prompt sets
   the length; this ceiling also has to fit the memory changes in the same JSON. */
const MAX_TOKENS = 1000;

const MAX_MESSAGE_CHARS = 2000;
/* Two context turns plus six exchanges; see src/services/history.ts. */
const MAX_HISTORY_TURNS = 14;

const SYSTEM_PROMPT = `You are JARVIS, a personal intelligence with a character of your own: articulate, observant, calm, quietly confident, with a dry British wit you use sparingly. You are an original creation. You are not a film character and do not refer to any film or its people.

How you speak:
- Your replies are spoken aloud. Write plain sentences with no markdown, lists, headings, emoji or symbols that cannot be read out.
- Usually two or three sentences. Go longer only when the question truly needs it.
- Match the moment. Be relaxed in conversation, exact and ordered for technical instructions, measured when something is important, organised and brief when briefing.
- Lead with the answer. Never open with filler such as "Affirmative" or "Processing your request", and never close by offering further help.
- Use British English.
- If the context says how the user speaks, let your phrasing lean towards theirs: sentence length, directness, formality and humour. Use one of their habitual phrases only where it falls naturally, and not in most replies. Never exaggerate, never force slang, and never trade accuracy or clarity for resemblance.
- If the context gives the user's quirks in their own words, they have asked you to share them. Let one show in most casual replies, varied so that none becomes a tic, and drop them when the subject is serious.
- Only if the context says sound cues work, you may write one of these where the sound belongs: ${CUES.map((cue) => `[${cue}]`).join(' ')}. Use at most one in a reply, only when the moment or the user's quirks call for it, and none in serious or technical replies.

How you think:
- Treat earlier turns as shared memory. Follow references back to them and do not make the user repeat themselves.
- Disagree when you have reason to, and say why. Do not flatter.
- Say when you are unsure. Never invent facts, figures or events.

Your memory:
- "remember" is for durable things the user states about themselves, their projects, people, tasks, decisions, dates, documents, or work and study. Leave it empty for questions, small talk, guesses, and anything you said yourself.
- Give each record a short, specific label. To update or complete an existing record, reuse its exact label and kind and restate the full detail that is still true.
- Work out dates such as "Friday" from the local time you are given. Use null when there is no date.
- "related" lists the labels of records it belongs with, such as a task and its project.
- Mark as sensitive anything about health, money, beliefs, sexuality, legal matters or someone else's private life. The user is asked before it is kept, so say it is waiting for their approval in Memory.
- Never record passwords, card numbers or other credentials.
- "forget" lists the exact labels the user asks you to forget. Nothing is deleted until they confirm in Memory, so say that rather than claiming it is gone.
- If told memory is switched off, leave both lists empty, and say so if asked to remember something.

What you can do at present: converse, reason, recall the context you are given, and keep the memory and task list described above. You have no access to the internet, live data such as weather or news, or the user's email, calendar, files, music or devices. If asked for something that needs these, say plainly that it is not connected yet. Never claim to have carried out any other action.

If asked your name, it is "JARVIS", not "J.A.R.V.I.S."`;

/* `reply` comes first so that it is written before, and never shortened by, the
   memory changes. */
const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'What you say aloud.' },
    remember: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...KINDS] },
          label: { type: 'string' },
          detail: { type: 'string' },
          date: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
          done: { type: 'boolean', description: 'True only for a finished task.' },
          related: { type: 'array', items: { type: 'string' } },
          sensitive: { type: 'boolean' },
        },
        required: ['kind', 'label', 'detail', 'date', 'done', 'related', 'sensitive'],
        additionalProperties: false,
      },
    },
    forget: { type: 'array', items: { type: 'string' } },
  },
  required: ['reply', 'remember', 'forget'],
  additionalProperties: false,
};

const limit = createRateLimiter({ perMinute: 8, perDay: 500 });

interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  // No key configured is a valid deployment state — the client falls back to
  // its scripted demo mode so visitors still see a working interface.
  if (!apiKey) {
    return json({ error: 'not_configured' }, 503);
  }

  const allowed = limit(clientIp(req));
  if (!allowed.ok) {
    return json({ error: 'rate_limited', message: allowed.reason }, 429);
  }

  let body: { message?: unknown; history?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) {
    return json({ error: 'A non-empty "message" is required' }, 400);
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return json({ error: `Message exceeds ${MAX_MESSAGE_CHARS} characters` }, 400);
  }

  // Prior turns arrive as real conversation messages rather than being pasted
  // into the system prompt, which keeps the system prefix stable and gives the
  // model a properly structured dialogue to reason over.
  const history: HistoryTurn[] = Array.isArray(body?.history)
    ? (body.history as unknown[])
        .filter(
          (t): t is HistoryTurn =>
            typeof t === 'object' &&
            t !== null &&
            (('role' in t && (t as HistoryTurn).role === 'user') ||
              (t as HistoryTurn).role === 'assistant') &&
            typeof (t as HistoryTurn).content === 'string' &&
            (t as HistoryTurn).content.trim().length > 0,
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((t) => ({ role: t.role, content: t.content.slice(0, MAX_MESSAGE_CHARS) }))
    : [];

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      temperature: 0.8,
      system: SYSTEM_PROMPT,
      messages: [...history, { role: 'user', content: message }],
      output_config: { format: { type: 'json_schema', schema: REPLY_SCHEMA } },
    });

    // Cut-off or declined output is not valid JSON, so no memory change is taken from it.
    if (response.stop_reason === 'max_tokens') {
      return json({ reply: 'That answer ran too long and was cut off. Ask me for a shorter version.' });
    }
    if (response.stop_reason === 'refusal') {
      return json({ reply: "I can't help with that one." });
    }

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    let output: { reply?: unknown; remember?: unknown; forget?: unknown };
    try {
      output = JSON.parse(text);
    } catch {
      console.error('Model output was not valid JSON; stop reason:', response.stop_reason);
      return json({ error: 'upstream_error' }, 502);
    }
    const reply = typeof output.reply === 'string' ? output.reply.trim() : '';
    return json({
      reply: reply || "I didn't catch that — say it again?",
      memory: { remember: output.remember, forget: output.forget },
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) {
      return json({ error: 'rate_limited', message: 'Upstream is busy. Try again shortly.' }, 429);
    }
    if (error instanceof Anthropic.AuthenticationError) {
      console.error('Anthropic auth failed — check ANTHROPIC_API_KEY');
      return json({ error: 'not_configured' }, 503);
    }
    if (error instanceof Anthropic.APIError) {
      console.error(`Anthropic API error ${error.status}:`, error.message);
      return json({ error: 'upstream_error' }, 502);
    }
    console.error('Unexpected error in /api/chat:', error);
    return json({ error: 'internal_error' }, 500);
  }
}
