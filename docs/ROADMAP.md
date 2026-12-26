# Architecture assessment and roadmap

## Assessment

| Area | Verdict | Notes |
|---|---|---|
| `ArcReactor` geometry | Retain, extend | Housing, windings, shroud, grille and finished rear are kept. Repeated parts become instanced meshes. |
| `ReactorScene` | Redesign | Gains camera rig, post-processing, adaptive quality. Orbit limits and context-loss fallback kept. |
| HUD (`StatusBar`, `TelemetryRail`, `ControlBar`) | Replace | Several readouts were invented (output, thermal, latency, position). |
| `MinimalChat`, `MemoryPanel` | Redesign | Same features, docked beside the entity instead of over it. |
| `VoiceInterface` | Redesign | Recognition logic kept; audio level was `Math.random()`. |
| `AssistantService` | Split | Chat transport and speech output are separate concerns. |
| `ConversationMemoryService` | Retain | Tested and working. Extended in Sprint 3. |
| `/api/chat` | Retain | Validation and limits kept; limiter shared with new endpoints. |
| `ErrorBoundary`, `ReactorFallback`, `lib/webgl` | Retain | |

## Constraints that shape the design

- **Browser speech synthesis exposes no audio stream.** It cannot be spectrum-analysed. With it, the
  entity is driven by the engine's word-boundary events; with a streamed provider voice, by the real spectrum.
  The interface states which one is in use.
- **Browsers block audio before a gesture**, so the startup sound follows a click.
- **Mobile browsers rarely allow recognition and mic capture together.** Recognition wins there.
- **In-memory rate limits are per instance.** Fine for a demo; needs a shared store before real use.
- **There are no user accounts.** OAuth integrations need server-side sessions and token storage first.

## Regression risks

| Risk | Guard |
|---|---|
| Post-processing cost on weak GPUs | Measured frame rate steps resolution down, then disables effects |
| HUD intercepting orbit drags | Overlay is `pointer-events: none`; only controls opt in |
| Animation causing React renders | Per-frame values live in a mutable object read by `useFrame`, never in state |
| A stale reply overwriting a newer one | Every exchange carries a run token |

## Stages

- [x] **Sprint 1 — Visual.** Entity, rings, shaders, particles, camera, HUD, panels, startup.
- [x] **Sprint 2 — Voice.** Modular voice services, mic analysis, ElevenLabs, interruption, personality.
      The ElevenLabs path is tested against stand-ins, not yet against a real account.
- [x] **Sprint 3 — Memory.** Categorised records, relevance retrieval, edit and delete, visual map, tasks,
      approval for sensitive facts and deletions. Tested against stand-in model replies, not yet a real account.
- [x] **Voice evolution.** Personal voice cloning, gradual learning with speaker check and versions, Voice panel.
      Tested with synthetic speech and stand-in providers, not yet a real voice or account.
- [ ] **Sprint 4 — Applications.** Accounts, encrypted token storage, adapter contract, tool loop with
      confirmation and audit trail. GitHub (read-only) first, then Calendar and Gmail.
- [ ] **Sprint 5 — Workflows.** Multi-step tasks built on Sprint 4 tools.
