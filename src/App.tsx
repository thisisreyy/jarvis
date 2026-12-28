import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { playStartupSound } from './audio/startupSound';
import BootOverlay from './components/BootOverlay';
import Clock from './components/Clock';
import Console from './components/Console';
import Dock from './components/Dock';
import { modelRow, STATE_ROW } from './components/hud/labels';
import TaskList from './components/hud/TaskList';
import StatusRow from './components/hud/StatusRow';
import CommsPanel from './components/panels/CommsPanel';
import MemoryPanel from './components/panels/MemoryPanel';
import SystemsPanel from './components/panels/SystemsPanel';
import VoicePanel from './components/panels/VoicePanel';
import ViewportFrame from './components/ViewportFrame';
import { useAssistant } from './hooks/useAssistant';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useOnline } from './hooks/useOnline';
import { isWebGLAvailable } from './lib/webgl';
import { openTasks } from './memory/records';
import { BOOT_SECONDS, type BootPhase } from './scene/drive';
import ReactorScene from './scene/ReactorScene';
import { loadPreferences, savePreferences, type Preferences } from './services/preferences';
import type { PanelId } from './types/assistant';

const CAPTION_LINGER_MS = 9000;
/** Width a docked panel or a readout column takes, margins included. */
const PANEL_SPACE = 420;
/** The memory map's panel is wider. Reserved for all its tabs, so the entity stays put between them. */
const MEMORY_SPACE = 588;
const AMBIENT_SPACE = 312;
const CLOSED: Record<PanelId, boolean> = { comms: false, memory: false, voice: false, systems: false };
/** These share the left side, so only one can be open. */
const LEFT: PanelId[] = ['memory', 'voice', 'systems'];

function App() {
  const [preferences, setPreferences] = useState(loadPreferences);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const wide = useMediaQuery('(min-width: 1024px)');
  const roomy = useMediaQuery('(min-width: 1240px)');
  const online = useOnline();
  const assistant = useAssistant(preferences);
  const { state, messages, greet, interrupt, records } = assistant;
  const memoryState = useSyncExternalStore(records.subscribe, records.getSnapshot);
  const pending = memoryState.proposals.length;
  const hasTasks = openTasks(memoryState.records).length > 0;

  const [phase, setPhase] = useState<BootPhase>(() =>
    preferences.startup && !reducedMotion && isWebGLAvailable() ? 'gate' : 'ready',
  );
  const [interfaceVisible, setInterfaceVisible] = useState(phase === 'ready');
  const [open, setOpen] = useState(CLOSED);
  const [resetToken, setResetToken] = useState(0);
  const [captionVisible, setCaptionVisible] = useState(false);
  const boot = useRef({ timers: [] as ReturnType<typeof setTimeout>[], aloud: false, stopSound: () => {} });

  const updatePreferences = useCallback((change: Partial<Preferences>) => {
    setPreferences((previous) => ({ ...previous, ...change }));
  }, []);
  useEffect(() => savePreferences(preferences), [preferences]);

  const finishBoot = useCallback(() => {
    boot.current.timers.forEach(clearTimeout);
    boot.current.timers = [];
    setInterfaceVisible(true);
    setPhase('ready');
    void greet(boot.current.aloud);
  }, [greet]);

  const startBoot = (withSound: boolean) => {
    boot.current.aloud = withSound;
    setPhase('booting');
    if (withSound && preferences.sound) {
      void playStartupSound(BOOT_SECONDS).then((stop) => {
        boot.current.stopSound = stop;
      });
    }
    boot.current.timers = [
      setTimeout(() => setInterfaceVisible(true), BOOT_SECONDS * 720),
      setTimeout(finishBoot, BOOT_SECONDS * 1000),
    ];
  };

  const skipBoot = () => {
    boot.current.stopSound();
    finishBoot();
  };

  const togglePanel = useCallback(
    (id: PanelId) =>
      setOpen((previous) => {
        // One panel at a time until there is room for one on each side of the entity.
        const base = roomy ? previous : CLOSED;
        const next = { ...base, [id]: !previous[id] };
        if (next[id] && LEFT.includes(id)) LEFT.forEach((other) => (next[other] = other === id));
        return next;
      }),
    [roomy],
  );
  const closePanel = (id: PanelId) => setOpen((previous) => ({ ...previous, [id]: false }));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') interrupt();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interrupt]);

  // Left on last time, so it comes back on once the interface has appeared.
  const resume = useRef(preferences.micOn && preferences.handsFree);
  useEffect(() => {
    if (!interfaceVisible || !resume.current) return;
    resume.current = false;
    assistant.keepListening();
  }, [assistant, interfaceVisible]);

  // Subtitles: the latest reply stays up while spoken and a little after.
  const latest = messages[messages.length - 1];
  useEffect(() => {
    if (!latest || latest.isUser) return setCaptionVisible(false);
    setCaptionVisible(true);
    if (state !== 'idle') return;
    const id = setTimeout(() => setCaptionVisible(false), CAPTION_LINGER_MS);
    return () => clearTimeout(id);
  }, [latest, state]);

  const leftOpen = LEFT.some((id) => open[id]);
  // One thing at a time: an open panel replaces the readouts instead of joining them.
  const showAmbient = roomy && !leftOpen && !open.comms;
  const beside = (panel: number) => (!wide ? 0 : panel || (showAmbient ? AMBIENT_SPACE : 40));
  const insets = {
    left: beside(open.memory ? MEMORY_SPACE : leftOpen ? PANEL_SPACE : 0),
    right: beside(open.comms ? PANEL_SPACE : 0),
    // A panel pushes the entity under the date unless the window is roomy.
    top: wide && (roomy || !(leftOpen || open.comms)) ? 24 : 96,
    bottom: wide ? 204 : 212,
  };
  const model = modelRow(assistant.modelLink, online);
  // On small screens a panel lies over the caption.
  const caption = captionVisible && !open.comms && (wide || !leftOpen) && latest && !latest.isUser ? latest.text : '';

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-hull-950">
      <ReactorScene
        state={state}
        load={assistant.load}
        phase={phase}
        reducedMotion={reducedMotion}
        insets={insets}
        resetToken={resetToken}
        activePanels={open}
        onSelectPanel={togglePanel}
      />
      <ViewportFrame />

      {/* Spans the viewport, so it must not intercept drags meant for the
          canvas; only actual controls opt back into pointer events. */}
      <motion.div
        initial={false}
        animate={{ opacity: interfaceVisible ? 1 : 0 }}
        transition={{ duration: 1.2 }}
        className={`pointer-events-none absolute inset-0 z-20 ${interfaceVisible ? '' : 'invisible'}`}
      >
        <header className="absolute inset-x-7 top-7 flex items-start justify-between lg:inset-x-10 lg:top-9">
          <div>
            <h1 className="font-display text-2xl font-medium leading-none tracking-[0.3em] text-ink">JARVIS</h1>
            <p className={`label mt-2 ${showAmbient ? 'hidden' : ''}`}>
              {STATE_ROW[state].value}, {model.value.toLowerCase()}
            </p>
          </div>
          <Clock />
        </header>

        <AnimatePresence>
          {showAmbient && (
            <motion.aside
              key="status"
              aria-label="System status"
              className="ambient left-10 [--turn:7deg]"
              initial={{ opacity: 0, x: -24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            >
              <h2 className="heading">System status</h2>
              <dl className="space-y-2.5">
                <StatusRow label="Assistant" {...STATE_ROW[state]} />
                <StatusRow label="Model" {...model} />
                <StatusRow
                  label="Voice"
                  value={!preferences.speak ? 'Muted' : assistant.voiceConfigured && preferences.preferStreamed ? (assistant.personalVoice ? 'Your voice' : 'ElevenLabs') : 'Browser'}
                  tone={preferences.speak ? 'active' : 'idle'}
                />
              </dl>
            </motion.aside>
          )}
          {showAmbient && hasTasks && (
            <motion.aside
              key="tasks"
              aria-label="Active tasks"
              className="ambient right-10 [--turn:-7deg]"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            >
              <h2 className="heading">Active tasks</h2>
              <TaskList store={records} limit={4} />
            </motion.aside>
          )}
        </AnimatePresence>

        <div className="absolute inset-x-4 bottom-5 flex flex-col items-center gap-3 lg:bottom-8">
          {/* Centred under the entity, clear of any open panel. */}
          <div
            role="status"
            className="flex min-h-[3rem] items-end justify-center self-stretch px-4 text-center"
            style={wide ? { marginLeft: insets.left, marginRight: insets.right } : undefined}
          >
            {(assistant.notice || caption) && (
              <p
                className={`caption max-w-[38rem] ${assistant.notice ? '!text-signal-warn' : ''}`}
              >
                {assistant.notice || caption}
              </p>
            )}
          </div>
          <Console
            state={state}
            interim={assistant.interim}
            voiceInputSupported={assistant.voiceInputSupported}
            onSend={(text) => void assistant.send(text)}
            armed={assistant.armed}
            onToggleListening={() => updatePreferences({ micOn: assistant.toggleListening() })}
            onInterrupt={interrupt}
          />
          <Dock
            open={open}
            onToggle={togglePanel}
            pending={pending}
            onResetView={isWebGLAvailable() ? () => setResetToken((token) => token + 1) : undefined}
          />
        </div>
      </motion.div>

      <AnimatePresence>
        {open.comms && (
          <CommsPanel key="comms" messages={messages} state={state} onClose={() => closePanel('comms')} />
        )}
        {open.memory && (
          <MemoryPanel
            key="memory"
            memory={assistant.memory}
            store={records}
            revision={messages.length}
            onClose={() => closePanel('memory')}
          />
        )}
        {open.voice && (
          <VoicePanel
            key="voice"
            store={assistant.voice}
            server={assistant.server}
            onQuiet={assistant.quiet}
            onClose={() => closePanel('voice')}
          />
        )}
        {open.systems && (
          <SystemsPanel
            key="systems"
            state={state}
            modelLink={assistant.modelLink}
            online={online}
            mic={assistant.mic}
            voiceInputSupported={assistant.voiceInputSupported}
            voiceConfigured={assistant.voiceConfigured}
            personalVoice={assistant.personalVoice}
            enrolled={assistant.voice.getSnapshot().speaker !== null}
            preferences={preferences}
            onChange={updatePreferences}
            onClose={() => closePanel('systems')}
          />
        )}
      </AnimatePresence>

      <BootOverlay
        phase={phase}
        online={interfaceVisible}
        skipInFuture={!preferences.startup}
        onSkipInFutureChange={(skip) => updatePreferences({ startup: !skip })}
        onStart={startBoot}
        onSkip={skipBoot}
      />
    </main>
  );
}

export default App;
