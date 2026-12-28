/* Scripted fallback used when the backend has no API key configured or the
   demo's rate limit is spent. The interface stays fully explorable instead of
   showing an error, which matters for a deployed portfolio demo. Responses are
   written in the same voice as the system prompt, but never claim data or
   readings that do not exist. */

interface DemoRule {
  match: RegExp;
  replies: string[] | (() => string[]);
}

const RULES: DemoRule[] = [
  {
    match: /\b(hello|hi|hey|good (morning|afternoon|evening))\b/i,
    replies: [
      'Good to see you. I should mention that I am on scripted responses until a model is connected.',
      'Online and listening. What are we working on?',
    ],
  },
  {
    match: /\b(who are you|your name|what are you)\b/i,
    replies: [
      "I'm JARVIS. I handle the systems around here so you don't have to think about them.",
    ],
  },
  {
    match: /\b(status|diagnostic|system|report)\b/i,
    replies: [
      'The interface is running normally, but no language model is connected, so I am working from a script. The Systems panel shows exactly what is available.',
    ],
  },
  {
    match: /\b(weather|temperature|forecast)\b/i,
    replies: [
      'I have no weather source connected, and I would rather say so than guess. A window remains the most reliable instrument available.',
    ],
  },
  {
    match: /\b(time|date|what day)\b/i,
    replies: () => [`It is ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} on ${new Date().toLocaleDateString('en-GB', { weekday: 'long' })}.`],
  },
  {
    match: /\b(reactor|arc|power|energy)\b/i,
    replies: [
      'The reactor is holding steady. Drag it around if you want a closer look at the housing.',
    ],
  },
  {
    match: /\b(thank|thanks|cheers)\b/i,
    replies: ['Any time.', 'Naturally.'],
  },
];

const FALLBACKS = [
  "I'm running in demo mode right now, so my responses are scripted rather than generated. Connect an API key and I'll answer that properly.",
  "That one needs the live model behind me — I'm on scripted responses at the moment.",
  "Demo mode, I'm afraid. Wire up an API key and ask me again.",
];

let fallbackIndex = 0;

export function getDemoResponse(message: string): string {
  for (const rule of RULES) {
    if (rule.match.test(message)) {
      const replies = typeof rule.replies === 'function' ? rule.replies() : rule.replies;
      return replies[Math.floor(Math.random() * replies.length)];
    }
  }
  // Cycle rather than randomise so a visitor sending several unmatched
  // messages doesn't see the same line twice in a row.
  const reply = FALLBACKS[fallbackIndex % FALLBACKS.length];
  fallbackIndex++;
  return reply;
}
