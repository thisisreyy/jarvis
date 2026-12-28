# JARVIS

A spatial, voice-driven assistant built around a real-time 3D entity. React, Three.js and Claude, with every provider key held server-side.

![The JARVIS interface](docs/screenshot-main.png)

## What it does

- **A 3D entity, not a logo.** A machined reactor with copper windings and a finished back, a plasma core in a rotating cage, three orbital rings, a particle field and a containment shell. Drag to orbit, scroll to zoom. It turns toward your cursor.
- **The rings are controls.** Hover one to stop it and see its name; click to open Communications, Memory or Systems. The dock opens those and Voice, by keyboard and touch too.
- **It reacts to real sound.** The microphone and streamed speech go through a Web Audio analyser: lows drive the core, mids the rings, highs the particles.
- **Its state is visible.** Rings turn to face you when it listens, and matter falls inward when it thinks.
- **Voice in, voice out.** Browser speech recognition for input; ElevenLabs or the browser's voice for output. Interrupt at any time by speaking, typing or pressing Escape.
- **Memory you can see and edit.** Projects, people, tasks, decisions and dates become linked records on a map you can explore. Edit, link or delete any of them, or turn learning off.
- **It asks first.** Anything that looks personal waits for your approval, and so does every deletion JARVIS suggests.
- **It can listen hands-free.** Press the microphone once and it stays on. Sound is watched in the browser and only transcribed once it seems to be a voice; anything unclear is dropped.
- **It can learn to sound like you.** Clone your own voice through ElevenLabs, and let JARVIS gradually learn your pace, phrasing and manner from what you say. Describe your quirks, or have your voice put on another accent. Learning is off until you switch it on; every observation can be inspected, corrected or deleted.
- **Tasks.** Ask it to keep a task and it appears beside the entity with its deadline. The greeting mentions what is due.
- **Honest readouts.** Nothing on screen is invented. With no keys configured it says so and answers from a script.

| Orbit the entity | Panels open |
|---|---|
| ![The entity seen from the side](docs/screenshot-orbit.png) | ![Communications and Systems panels](docs/screenshot-chat.png) |

![The Memory panel, with linked records on a map](docs/screenshot-memory.png)

![The Voice panel, showing a measured profile](docs/screenshot-voice.png)

*The records and voice measurements pictured are sample data.*

## Architecture

The browser never holds a provider credential. It talks only to this app's own functions:

```
browser ──▶ /api/chat    ──▶ Claude (Haiku 4.5)      no key: scripted replies
        ──▶ /api/speech  ──▶ ElevenLabs (streamed)   no key: browser voice
        ──▶ /api/voice   ──▶ ElevenLabs cloning      owner, or a visitor's own key
        ──▶ /api/style   ──▶ Claude, describing manner from transcripts
        ──▶ /api/status      what is configured
```

```
src/scene/       the entity: shaders, geometry, rings, camera rig, post-processing
src/audio/       audio graph, spectrum analysis, startup sound
src/voice/       speech providers and fallback
src/voiceprofile/  measurement, speaker check, learned profile, recordings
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
- **It never learns from itself.** Learning accepts only a capture object that the microphone code alone can create. It is refused if JARVIS made a sound during it, repeats what JARVIS just said, contains something private, is noisy, or does not match your enrolled voice.
- **Measured is not inferred.** Pitch, pace, pauses and word counts are computed in the browser. Claude sees only transcripts and judges only manner, and the interface labels which is which. Accent and pronunciation are not measured; the clone carries them.
- **The profile is derived, not stored.** It is recomputed from its observations, so deleting one removes its influence, and any earlier version can be restored.
- **Your voice is yours.** The owner's cloned voice answers only on their own machine, or to a passcode once deployed.
- **Visitors bring their own.** On a deployed site anyone can clone their voice with their own ElevenLabs key. It is held in session storage until the tab closes, passes through the server with each request, and is never stored or logged there.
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
| `JARVIS_OWNER_PASSCODE` | Your cloned voice on a deployed site, 12 characters or more. Not needed locally |
| `ELEVENLABS_MODEL_ID` | Optional. Defaults to `eleven_flash_v2_5`. Instant clones always use `eleven_v4_turbo` |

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

Configured for Netlify and Vercel. Import the repo, then set the variables above in the project settings if you want live replies or voice. On Netlify, `netlify.toml` sets the build and `netlify/functions/` serves the handlers in `api/`. On Vercel, `vercel.json` handles the rewrites and `api/` runs as it is.

Deploying without the key is safe — the site runs in demo mode.

## Tech

React 18 · TypeScript · Three.js via React Three Fiber · postprocessing · Tailwind · Framer Motion · Vite · Vitest · Anthropic SDK

## Browser support

Chrome and Edge are best supported. Speech **recognition** is unavailable in Firefox and the UI disables the mic accordingly — text chat and the 3D scene work everywhere. Voice input requires HTTPS in production.

## Known limitations

- Memory is per-browser; clearing site data clears it.
- Without a model, only explicit instructions such as "Remember that…" or "Remind me to…" create records. There are no timed notifications.
- Spotting personal details and passwords relies on the model's judgement and simple English patterns, so it can miss some.
- Speaker recognition is approximate. With eight synthetic voices it accepted the right one in 39 of 39 clips and a wrong one in 10 of 273, always a similar voice. It keeps the profile clean; it is not a security check.
- Voice learning needs a computer: phones do not share the microphone with speech recognition. Reading manner needs a Claude key.
- Recordings and the voice profile, including the transcripts it learned from, stay unencrypted in this browser.
- Hosts limit uploads to about 4.5 MB, so on a deployed site an instant clone uses about 80 seconds of audio at 24 kHz, and professional clones need a local copy.
- No external applications are connected yet. See the [roadmap](docs/ROADMAP.md).
- On phones the microphone goes to speech recognition only, so the entity does not follow your voice there.
- Rate limiting is per-instance in memory (see Architecture).

## License

MIT — see [LICENSE](LICENSE).
