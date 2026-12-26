# JARVIS

A spatial, voice-driven assistant built around a real-time 3D entity. React, Three.js and Claude, with every provider key held server-side.

![The JARVIS interface](docs/screenshot-main.png)

## What it does

- **A 3D entity, not a logo.** A machined reactor with copper windings and a finished back, a plasma core in a rotating cage, three orbital rings, a particle field and a containment shell. Drag to orbit, scroll to zoom. It turns toward your cursor.
- **The rings are controls.** Hover one to stop it and see its name; click to open Communications, Memory or Systems. The same panels are on the dock for keyboard and touch.
- **It reacts to real sound.** The microphone and streamed speech go through a Web Audio analyser: lows drive the core, mids the rings, highs the particles.
- **Its state is visible.** Rings turn to face you when it listens, and matter falls inward when it thinks.
- **Voice in, voice out.** Browser speech recognition for input; ElevenLabs or the browser's voice for output. Interrupt at any time by speaking, typing or pressing Escape.
- **Memory you can see and edit.** Projects, people, tasks, decisions and dates become linked records on a map you can explore. Edit, link or delete any of them, or turn learning off.
- **It asks first.** Anything that looks personal waits for your approval, and so does every deletion JARVIS suggests.
- **Tasks.** Ask it to keep a task and it appears beside the entity with its deadline. The greeting mentions what is due.
- **Honest readouts.** Nothing on screen is invented. With no keys configured it says so and answers from a script.

| Orbit the entity | Panels open |
|---|---|
| ![The entity seen from the side](docs/screenshot-orbit.png) | ![Communications and Systems panels](docs/screenshot-chat.png) |

![The Memory panel, with linked records on a map](docs/screenshot-memory.png)

## Architecture

The browser never holds a provider credential. It talks only to this app's own functions:

```
browser ──▶ /api/chat    ──▶ Claude (Haiku 4.5)      no key: scripted replies
        ──▶ /api/speech  ──▶ ElevenLabs (streamed)   no key: browser voice
        ──▶ /api/status      which of the two are configured
```

```
src/scene/       the entity: shaders, geometry, rings, camera rig, post-processing
src/audio/       audio graph, spectrum analysis, startup sound
src/voice/       speech providers and fallback
src/memory/      typed records, relevance ranking, map layout
src/services/    chat transport, conversation history, preferences, activity log
src/hooks/       useAssistant ties conversation, voice and state together
src/components/  interface and panels
api/             server functions
```

Design notes worth calling out:

- **No key in the bundle.** The env var is deliberately *not* `VITE_`-prefixed; anything with that prefix is inlined into client JS and readable by any visitor.
- **History as messages, not prose.** Prior turns are sent in the `messages` array rather than pasted into the system prompt. That keeps the system prefix byte-stable — a prerequisite for prompt caching — and gives the model structured dialogue instead of a summary of one.
- **Reply and memory in one call.** The model returns structured output holding both what to say and what to remember. The browser validates it, and applies only what needs no approval.
- **Relevance, not everything.** Up to ten records are chosen by word overlap (rarer words count for more), links, and approaching deadlines, plus up to two matching older exchanges. No embeddings: at a few hundred records they would add a service without a clear gain.
- **Animation never touches React.** Per-frame values live in one mutable object that the scene reads directly, so sixty updates a second cause no renders.
- **Quality adapts.** Sustained low frame rates lower the resolution, then switch effects off.
- **Word timing versus spectrum.** Browsers give no access to the audio of their built-in voice, so with that voice the entity follows word-boundary events. Only a streamed voice can be followed by its actual spectrum. The Systems panel shows which is in use.
- **Rate limiting is in-memory**, which resets on cold start and isn't shared across instances. That's a deliberate trade for a portfolio demo; the global daily cap is the real backstop. Production would use Vercel KV or Upstash.
- **Storage is local only.** Memory lives, unencrypted, in `localStorage` in one browser. There is no account system and no sync.

## Running it

Requires Node 18+.

```bash
git clone https://github.com/thisisreyy/jarvis.git
cd jarvis
npm install
npm run dev
```

Open http://localhost:5173. It runs in demo mode out of the box.

To connect a live model or voice, add keys (server-side, never `VITE_`-prefixed):

```bash
cp .env.example .env
# then fill in what you have, and restart the dev server
```

| Variable | Enables |
|---|---|
| `ANTHROPIC_API_KEY` | Live replies. From the [Anthropic Console](https://console.anthropic.com/settings/keys) |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Streamed voice. Pick a British voice from the Voice Library, not a "Default" one: those expire on 31 December 2026 |
| `ELEVENLABS_MODEL_ID` | Optional. Defaults to `eleven_flash_v2_5` |

The dev server runs the `api/` functions locally via a Vite middleware, so local development exercises the same code path as production.

### Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server, including the API function |
| `npm run build` | Production build |
| `npm test` | Run the test suite |
| `npm run typecheck` | Type-check app and API |
| `npm run lint` | Lint |

## Deploying

Configured for Vercel. Import the repo, then set the variables above in the project settings. `vercel.json` handles the SPA rewrites and leaves `/api/*` to the functions runtime.

Deploying without the key is safe — the site runs in demo mode.

## Tech

React 18 · TypeScript · Three.js via React Three Fiber · postprocessing · Tailwind · Framer Motion · Vite · Vitest · Anthropic SDK

## Browser support

Chrome and Edge are best supported. Speech **recognition** is unavailable in Firefox and the UI disables the mic accordingly — text chat and the 3D scene work everywhere. Voice input requires HTTPS in production.

## Known limitations

- Memory is per-browser; clearing site data clears it.
- Without a model, only explicit instructions such as "Remember that…" or "Remind me to…" create records. There are no timed notifications.
- Spotting personal details and passwords relies on the model's judgement and simple English patterns, so it can miss some.
- No external applications are connected yet. See the [roadmap](docs/ROADMAP.md).
- On phones the microphone goes to speech recognition only, so the entity does not follow your voice there.
- Rate limiting is per-instance in memory (see Architecture).

## License

MIT — see [LICENSE](LICENSE).
