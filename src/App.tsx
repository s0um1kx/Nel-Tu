import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellOff,
  Brain,
  Camera,
  CameraOff,
  Ear,
  Eye,
  EyeOff,
  MessageCircle,
  Mic,
  MicOff,
  MousePointer2,
  PictureInPicture2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import type {
  BrainContext,
  BrainProvider,
  BrainResponse,
  ChatTurn,
  LocalStackHealth,
} from './brain/actionPlan';
import {
  buildProactiveFallbackPlan,
  type ProactiveEventPayload,
} from './brain/proactiveSpeech';
import {
  appendEpisode,
  appendShortTermEvent,
  appendSpokenLine,
  clearMemoryStorage,
  deleteMemoryById,
  episodeFromEvent,
  extractFactsFromUserText,
  getUserName,
  loadMemoryStore,
  mergeFacts,
  saveMemoryStore,
  summarizeMemory,
  type CompanionMemoryStore,
} from './brain/companionMemory';
import {
  evaluateInitiative,
  INITIAL_INITIATIVE_STATE,
  type InitiativeDecision,
  type InitiativeState,
} from './brain/initiativeBrain';
import { captureVideoSnapshot } from './perception/captureSnapshot';
import { INITIAL_SIGNALS, type PerceptionInput, type PresenceEvent } from './perception/types';
import { useCameraFeed } from './perception/useCameraFeed';
import { useFaceTracker } from './perception/useFaceTracker';
import { useFloatingWindow } from './perception/useFloatingWindow';
import { useMicrophoneVad } from './voice/useMicrophoneVad';
import { useSpeechInput } from './voice/useSpeechInput';
import { useVoicePlayer } from './voice/useVoicePlayer';
import { CompanionStage } from './rig/CompanionStage';
import {
  DEFAULT_SLIDERS,
  EXPRESSIONS,
  MOUTHS,
  clamp,
  type ExprName,
  type Mode,
  type Mouth,
  type Sliders,
} from './rig/types';
import type { ActionPlan } from './voice/types';
import { useCompanionSim } from './rig/useCompanionSim';

type InspectorTab = 'controls' | 'brain';

const MODES: { id: Mode; icon: React.ReactNode }[] = [
  { id: 'Idle', icon: <Waves size={14} /> },
  { id: 'Listening', icon: <Ear size={14} /> },
  { id: 'Talking', icon: <MessageCircle size={14} /> },
];

const SAMPLE_LINES: Record<ExprName, string> = {
  Neutral: 'Hey there. I can watch the room and listen whenever you speak.',
  Happy: 'Hey! Good to see you. I was hoping you would come back.',
  Sleepy: 'Mmm... it is getting pretty quiet around here.',
  Annoyed: 'Hey, do not ignore me like that.',
  Surprised: 'Whoa! You caught me completely off guard.',
  Shy: 'W-what? Why are you looking at me like that?',
};

export default function App() {
  const [expression, setExpression] = useState<ExprName>('Neutral');
  const [mode, setMode] = useState<Mode>('Idle');
  const [manualMouth, setManualMouth] = useState<Mouth | null>(null);
  const [follow, setFollow] = useState(true);
  const [naturalIdle, setNaturalIdle] = useState(true);
  const [autoBlink, setAutoBlink] = useState(true);
  const [simulateAway, setSimulateAway] = useState(false);
  const [sliders, setSliders] = useState<Sliders>({ ...DEFAULT_SLIDERS });
  const [studioOpen, setStudioOpen] = useState(false);
  const [tab, setTab] = useState<InspectorTab>('controls');
  const [thinking, setThinking] = useState(false);
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState<{ text: string; source: BrainProvider } | null>(null);
  const [quietMode, setQuietMode] = useState(false);
  const [hideSelfView, setHideSelfView] = useState(false);
  const [memoryStore, setMemoryStore] = useState<CompanionMemoryStore>(() => loadMemoryStore());
  const [lastDecision, setLastDecision] = useState<InitiativeDecision | null>(null);
  const [localHealth, setLocalHealth] = useState<LocalStackHealth>({
    sidecarOnline: false,
    ollamaReachable: false,
    textModel: 'qwen2.5:3b',
    visionModel: 'moondream',
    sttAvailable: false,
    ttsAvailable: false,
    ttsBackend: 'kokoro',
    voiceCloneReady: false,
  });

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const historyRef = useRef<ChatTurn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const proactiveAbortRef = useRef<AbortController | null>(null);
  const proactiveTimerRef = useRef<number | null>(null);

  const { camera, enableCamera, disableCamera } = useCameraFeed();
  const floating = useFloatingWindow();
  const cameraPerceptionRef = useRef<PerceptionInput | null>(null);
  const trackerSignalsBox = useRef<{ current: typeof INITIAL_SIGNALS } | null>(null);
  const initiativeStateRef = useRef<InitiativeState>(INITIAL_INITIATIVE_STATE);
  const lastDecisionUiAtRef = useRef<number>(0);
  const lastActivityAtRef = useRef<number>(performance.now());
  const userSpeakingRef = useRef(false);
  const quietModeRef = useRef(quietMode);
  quietModeRef.current = quietMode;
  const memoryStoreRef = useRef(memoryStore);
  memoryStoreRef.current = memoryStore;

  const commitMemory = (updater: (prev: CompanionMemoryStore) => CompanionMemoryStore) => {
    const next = updater(memoryStoreRef.current);
    memoryStoreRef.current = next;
    saveMemoryStore(next);
    setMemoryStore(next);
    return next;
  };

  const refreshLocalHealth = () => {
    void fetch('/api/local/health')
      .then((resp) => (resp.ok ? (resp.json() as Promise<LocalStackHealth>) : null))
      .then((data) => {
        if (data) setLocalHealth(data);
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshLocalHealth();
  }, []);

  const voice = useVoicePlayer(() => {
    setMode((curr) => (curr === 'Talking' ? 'Idle' : curr));
  }, localHealth.ttsAvailable);

  const {
    frame,
    snapshot,
    pushMemory,
    triggerBlink,
    triggerWave,
    applyActionPlan,
    applyNonverbalReaction,
    resetSim,
    interactCharacter,
  } = useCompanionSim(
    stageRef,
    {
      expression,
      mode,
      manualMouth,
      follow,
      naturalIdle,
      autoBlink,
      simulateAway,
      cameraActive: camera.kind === 'active',
      floating: floating.kind !== 'off',
      thinking,
      sliders,
    },
    floating.pipWindow,
    cameraPerceptionRef,
    {
      speakingRef: voice.speakingRef,
      levelRef: voice.speechLevelRef,
    },
  );

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const cancelProactive = () => {
    if (proactiveTimerRef.current !== null) {
      window.clearTimeout(proactiveTimerRef.current);
      proactiveTimerRef.current = null;
    }
    if (proactiveAbortRef.current) {
      proactiveAbortRef.current.abort();
      proactiveAbortRef.current = null;
    }
  };

  const buildBrainContext = (store: CompanionMemoryStore, query: string): BrainContext => {
    const snap = snapshotRef.current;
    const summary = summarizeMemory(store, query);
    return {
      mood: snap.mood,
      energy: snap.energy,
      affection: snap.affection,
      present: snap.present,
      cameraActive: camera.kind === 'active',
      distance: snap.distance,
      secondPerson: Boolean(cameraPerceptionRef.current?.secondPerson),
      expression,
      recentEvents: snap.memory.map((m) => m.label),
      memorySummary: summary || undefined,
      userName: getUserName(store),
    };
  };

  const deliverBrainPlan = (plan: ActionPlan, source: BrainProvider, userText?: string) => {
    historyRef.current = [
      ...historyRef.current.slice(-8),
      ...(userText ? [{ role: 'user' as const, text: userText }] : []),
      { role: 'assistant' as const, text: plan.say },
    ];
    commitMemory((prev) => appendSpokenLine(prev, plan.say));
    setThinking(false);
    setExpression(plan.emotion);
    applyActionPlan(plan);
    setReply({ text: plan.say, source });
    setMode('Talking');
    voice.speakText(plan.say, plan.emotion);
  };

  const micVad = useMicrophoneVad({
    captureUtterance: localHealth.sttAvailable,
    onSpeechStart: () => {
      lastActivityAtRef.current = performance.now();
      cancelProactive();
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setThinking(false);
      if (voice.speakingRef.current) {
        voice.stop();
        pushMemory('Interrupted speech', 1000);
      } else {
        pushMemory('User speaking', 2500);
      }
      setManualMouth(null);
      setMode('Listening');
    },
    onSpeechEnd: () => {
      setMode((curr) => (curr === 'Listening' ? 'Idle' : curr));
    },
    onUtteranceWav: (wavBuffer) => {
      void fetch('/api/local/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: wavBuffer,
      })
        .then(async (resp) => {
          if (!resp.ok) return null;
          return (await resp.json()) as { text?: string };
        })
        .then((res) => {
          const text = res?.text?.trim();
          if (text) void sendMessage(text);
        })
        .catch(() => {});
    },
  });

  userSpeakingRef.current = micVad.userSpeaking;

  const triggerProactiveSpeech = (decision: InitiativeDecision) => {
    if (quietModeRef.current || userSpeakingRef.current || abortRef.current) return;
    cancelProactive();
    const ctrl = new AbortController();
    proactiveAbortRef.current = ctrl;
    const store = memoryStoreRef.current;
    const context = buildBrainContext(store, decision.event.type);
    const hour = new Date().getHours();
    const timeOfDay = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    const proactive: ProactiveEventPayload = {
      eventType: decision.event.type,
      absenceDurationMs: Number(decision.event.context.absenceDurationMs ?? 0) || undefined,
      lastLines: store.lastLines.slice(-6),
      timeOfDay,
    };

    const startedAt = performance.now();
    setThinking(true);
    const finishAfterHumanPause = (plan: ActionPlan, source: BrainProvider) => {
      const waitMs = Math.max(0, 480 - (performance.now() - startedAt));
      proactiveTimerRef.current = window.setTimeout(() => {
        proactiveTimerRef.current = null;
        if (
          ctrl.signal.aborted ||
          quietModeRef.current ||
          userSpeakingRef.current ||
          abortRef.current
        ) {
          setThinking(false);
          return;
        }
        deliverBrainPlan(plan, source);
      }, waitMs);
    };

    void fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        text: `[Proactive] ${decision.event.type}`,
        history: historyRef.current.slice(-4),
        proactive,
        context,
      }),
    })
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return (await resp.json()) as BrainResponse;
      })
      .then((data) => {
        if (ctrl.signal.aborted) return;
        finishAfterHumanPause(data.plan, data.source);
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        finishAfterHumanPause(buildProactiveFallbackPlan(proactive, context), 'local-fallback');
      })
      .finally(() => {
        if (proactiveAbortRef.current === ctrl) proactiveAbortRef.current = null;
      });
  };

  const handlePresenceEvents = (events: PresenceEvent[]) => {
    for (const ev of events) {
      const now = ev.startedAt || performance.now();
      const { decision, nextState } = evaluateInitiative(
        {
          event: ev,
          signals: trackerSignalsBox.current?.current ?? INITIAL_SIGNALS,
          brain: snapshotRef.current,
          userSpeaking: userSpeakingRef.current,
          quietMode: quietModeRef.current,
          now,
        },
        initiativeStateRef.current,
      );
      initiativeStateRef.current = nextState;
      if (now - lastDecisionUiAtRef.current >= 250 || decision.band !== 'silent') {
        lastDecisionUiAtRef.current = now;
        setLastDecision(decision);
      }
      if (decision.band !== 'silent') {
        lastActivityAtRef.current = performance.now();
        applyNonverbalReaction(decision.reaction);
        if (decision.reaction.emotion) {
          setExpression(decision.reaction.emotion);
        }
        const episode = episodeFromEvent(ev);
        commitMemory((prev) => {
          let updated = appendShortTermEvent(prev, decision.reaction.reasonLabel);
          if (episode) updated = appendEpisode(updated, episode);
          return updated;
        });
        if (decision.band === 'speak') {
          triggerProactiveSpeech(decision);
        }
      }
    }
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    cancelProactive();
    lastActivityAtRef.current = performance.now();
    const extractedFacts = extractFactsFromUserText(text, Date.now());
    const nextMem = commitMemory((prev) => {
      let updated = appendShortTermEvent(prev, `User: ${text.slice(0, 36)}`);
      if (extractedFacts.length > 0) {
        updated = { ...updated, facts: mergeFacts(updated.facts, extractedFacts) };
      }
      return updated;
    });
    const context = buildBrainContext(nextMem, text);
    setDraft('');
    voice.stop();
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setThinking(true);
    setManualMouth(null);
    setMode('Idle');
    pushMemory(`User: ${text.slice(0, 36)}`, 500);

    try {
      const imageBase64 =
        camera.kind === 'active' ? captureVideoSnapshot(videoRef.current) : null;
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          text,
          history: historyRef.current.slice(-6),
          imageBase64: imageBase64 ?? undefined,
          context,
        }),
      });
      if (!resp.ok) throw new Error(`Chat HTTP ${resp.status}`);
      const data = (await resp.json()) as BrainResponse;
      if (ctrl.signal.aborted) return;
      deliverBrainPlan(data.plan, data.source, text);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setThinking(false);
      setReply({
        text: err instanceof Error ? err.message : 'Could not reach brain relay.',
        source: 'local-fallback',
      });
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
    }
  };

  const speechInput = useSpeechInput(
    micVad.mic.kind === 'active' && !localHealth.sttAvailable,
    voice.speaking || thinking,
    (spoken) => {
      void sendMessage(spoken);
    },
  );

  const tracker = useFaceTracker(
    videoRef,
    camera.kind === 'active',
    () => {},
    cameraPerceptionRef,
    handlePresenceEvents,
  );
  trackerSignalsBox.current = tracker.signalsRef;

  useEffect(() => {
    if (camera.kind !== 'active' || !tracker.facePresent) return;
    const id = window.setInterval(() => {
      if (userSpeakingRef.current || voice.speakingRef.current || thinking) return;
      const now = performance.now();
      if (now - lastActivityAtRef.current < 55_000) return;
      handlePresenceEvents([
        {
          type: 'long_silence',
          confidence: 0.9,
          startedAt: now,
          durationMs: now - lastActivityAtRef.current,
          intensity: 0.5,
          context: {},
        },
      ]);
    }, 5000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera.kind, tracker.facePresent, thinking]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (camera.kind === 'active') {
      video.srcObject = camera.stream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
      cancelProactive();
    }
  }, [camera]);

  useEffect(() => {
    if (quietMode) cancelProactive();
  }, [quietMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < EXPRESSIONS.length) {
        pickExpression(EXPRESSIONS[idx]);
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerBlink();
      } else if (e.key === 'r' || e.key === 'R') {
        reset();
      } else if (e.key === 's' || e.key === 'S') {
        setStudioOpen((v) => !v);
      } else if (e.key === 'w' || e.key === 'W') {
        triggerWave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickExpression = (name: ExprName) => {
    setExpression(name);
    setManualMouth(null);
    if (name === 'Happy') pushMemory('Compliment (Happy)', 1500);
    if (name === 'Annoyed') pushMemory('Teasing (Annoyed)', 1500);
  };

  const pickMode = (next: Mode) => {
    if (next === mode) return;
    if (next !== 'Talking' && voice.speakingRef.current) {
      voice.stop();
    }
    setMode(next);
    setManualMouth(null);
    if (next === 'Talking') pushMemory('Started talking');
    if (next === 'Listening') pushMemory('Listening to user');
  };

  const toggleVoiceSample = () => {
    if (voice.speaking) {
      voice.stop();
      setMode('Idle');
      return;
    }
    setManualMouth(null);
    setMode('Talking');
    pushMemory('Voice line played', 1200);
    voice.speakText(SAMPLE_LINES[expression], expression);
  };

  const pickMouth = (m: Mouth) => {
    setManualMouth(m);
    setMode('Idle');
  };

  const reset = () => {
    cancelProactive();
    if (abortRef.current) abortRef.current.abort();
    voice.stop();
    setThinking(false);
    setReply(null);
    historyRef.current = [];
    initiativeStateRef.current = INITIAL_INITIATIVE_STATE;
    setLastDecision(null);
    lastActivityAtRef.current = performance.now();
    setExpression('Neutral');
    setMode('Idle');
    setManualMouth(null);
    setFollow(true);
    setNaturalIdle(true);
    setAutoBlink(true);
    setSimulateAway(false);
    setSliders({ ...DEFAULT_SLIDERS });
    resetSim();
  };

  const status = simulateAway
    ? 'Away'
    : thinking
      ? 'Thinking'
      : micVad.userSpeaking
        ? 'Hearing you'
        : voice.speaking
        ? 'Speaking'
        : floating.kind !== 'off'
          ? 'Floating'
          : mode !== 'Idle'
            ? mode
            : frame.blink > 0.35
              ? 'Blinking'
              : camera.kind === 'active'
                ? tracker.status === 'loading'
                  ? 'Loading face tracker'
                  : tracker.status === 'error'
                    ? 'Tracker error'
                    : tracker.facePresent
                      ? 'Watching you'
                      : 'Looking for you'
                : follow
                  ? 'With you'
                  : 'Resting';

  const toggles: { label: string; icon: React.ReactNode; value: boolean; set: (v: boolean) => void }[] = [
    { label: 'Pointer gaze', icon: <MousePointer2 size={14} />, value: follow, set: setFollow },
    { label: 'Natural idle', icon: <Waves size={14} />, value: naturalIdle, set: setNaturalIdle },
    { label: 'Auto blink', icon: <Eye size={14} />, value: autoBlink, set: setAutoBlink },
    { label: 'Away mode', icon: <EyeOff size={14} />, value: simulateAway, set: setSimulateAway },
  ];

  const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  const sliderDefs: {
    key: keyof Sliders;
    label: string;
    min: number;
    max: number;
    step: number;
    fmt: (v: number) => string;
  }[] = [
    { key: 'pupilX', label: 'Pupil X', min: -14, max: 14, step: 1, fmt: signed },
    { key: 'pupilY', label: 'Pupil Y', min: -9, max: 9, step: 1, fmt: signed },
    { key: 'browY', label: 'Brow Y', min: -16, max: 10, step: 1, fmt: signed },
    { key: 'eyelid', label: 'Eyelid trim', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'sway', label: 'Hair sway', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
    { key: 'breathing', label: 'Breathing', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
    { key: 'headMotion', label: 'Head motion', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
    { key: 'emotion', label: 'Expression strength', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}x` },
  ];

  const relTime = (at: number) => {
    const sec = Math.max(0, Math.round((snapshot.now - at) / 1000));
    if (sec < 3) return 'now';
    if (sec < 60) return `${sec}s`;
    return `${Math.floor(sec / 60)}m`;
  };

  const meters: { label: string; value: number; display: string; centered?: boolean }[] = [
    { label: 'Mood', value: snapshot.mood, display: snapshot.mood.toFixed(2), centered: true },
    { label: 'Energy', value: snapshot.energy, display: `${Math.round(snapshot.energy * 100)}%` },
    { label: 'Affection', value: snapshot.affection, display: `${Math.round(snapshot.affection * 100)}%` },
    { label: 'Attention', value: snapshot.attention, display: `${Math.round(snapshot.attention * 100)}%` },
  ];

  const perceptionRows: [string, string][] = [
    ['Present', camera.kind === 'active' ? (tracker.signals.facePresent ? 'Yes' : 'No') : snapshot.present ? 'Yes' : 'No'],
    ['Distance', camera.kind === 'active' ? tracker.signals.distance : snapshot.distance],
    ['Gaze', camera.kind === 'active' ? (tracker.signals.gazeAtCamera ? 'At camera' : 'Away') : follow ? 'Pointer' : 'Idle'],
    ['Confidence', camera.kind === 'active' ? `${Math.round(tracker.signals.confidence * 100)}%` : 'Pointer'],
    ['Smile', `${Math.round(tracker.signals.smileScore * 100)}%`],
    ['Tired', `${Math.round(tracker.signals.tiredScore * 100)}%`],
    ['Hand gesture', tracker.signals.handGesture],
    ['Sudden move', snapshot.sudden ? 'Yes' : 'No'],
  ];

  const cooldownText =
    lastDecision &&
    lastDecision.cooldownUntil > snapshot.now &&
    Number.isFinite(lastDecision.cooldownUntil)
      ? `${Math.ceil((lastDecision.cooldownUntil - snapshot.now) / 1000)}s`
      : lastDecision?.blockedBy && lastDecision.blockedBy !== 'none'
        ? lastDecision.blockedBy
        : 'ready';
  const lastSpokenLine = memoryStore.lastLines[memoryStore.lastLines.length - 1] ?? 'none';

  const sectionHead = 'mono mb-2.5 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]';
  const cameraActive = camera.kind === 'active';
  const cameraBusy = camera.kind === 'requesting';
  const micActive = micVad.mic.kind === 'active';
  const micBusy = micVad.mic.kind === 'requesting';

  const floatingContent = floating.container
    ? createPortal(
        <div
          className="relative flex h-screen w-screen flex-col items-center justify-center overflow-hidden p-2"
          style={{
            background:
              'radial-gradient(ellipse 78% 68% at 50% 42%, #2d2047 0%, #171224 60%, #0d0a14 100%)',
          }}
        >
          <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3 py-1 backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-[#7de2bd]" />
            <span className="text-xs font-medium text-[#f4effc]">{expression}</span>
          </div>
          <CompanionStage
            stageRef={stageRef}
            frame={frame}
            eyelidTrim={sliders.eyelid}
            browYTrim={sliders.browY}
            onInteract={interactCharacter}
            compact
          />
        </div>,
        floating.container,
      )
    : null;

  return (
    <div
      data-safe-area-inset-root
      className="min-h-[100dvh] overflow-x-clip bg-[var(--bg)] text-[var(--ink)]"
    >
      {floatingContent}

      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 lg:h-[100dvh]">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3">
            <span className="text-base font-semibold tracking-tight text-[var(--ink)]">Nel-Tu</span>
            <span className="mono flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--panel)] px-3 py-1 text-[11px] uppercase tracking-[0.16em] text-[var(--mint)]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--mint)] shadow-[0_0_8px_var(--mint)]" />
              {expression} · {status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={cameraBusy}
              onClick={() => (cameraActive ? disableCamera() : void enableCamera())}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                cameraActive
                  ? 'border-[var(--mint)]/45 bg-[var(--mint)]/15 text-[var(--mint)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-2)]'
              }`}
            >
              {cameraActive ? <Camera size={14} /> : <CameraOff size={14} />}
              <span>{cameraBusy ? 'Starting...' : cameraActive ? 'Camera on' : 'Camera'}</span>
            </button>

            <button
              type="button"
              disabled={micBusy}
              onClick={() => (micActive ? micVad.disableMic() : void micVad.enableMic())}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                micActive
                  ? 'border-[var(--mint)]/45 bg-[var(--mint)]/15 text-[var(--mint)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-2)]'
              }`}
            >
              {micActive ? <Mic size={14} /> : <MicOff size={14} />}
              <span>{micBusy ? 'Starting...' : micActive ? 'Mic on' : 'Mic'}</span>
            </button>

            <button
              type="button"
              onClick={toggleVoiceSample}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                voice.speaking
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-2)]'
              }`}
            >
              <Volume2 size={14} />
              <span>{voice.speaking ? 'Stop' : 'Voice'}</span>
            </button>

            <button
              type="button"
              onClick={() => (floating.kind !== 'off' ? floating.closeFloat() : void floating.openFloat())}
              title="Open an always-on-top mini companion window above other tabs and apps"
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                floating.kind !== 'off'
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-2)]'
              }`}
            >
              <PictureInPicture2 size={14} />
              <span>{floating.kind !== 'off' ? 'Dock' : 'Float'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setQuietMode((v) => {
                  const next = !v;
                  pushMemory(next ? 'Quiet mode on' : 'Quiet mode off');
                  return next;
                });
              }}
              aria-pressed={quietMode}
              title="Quiet mode: nonverbal reactions only, no initiated speech"
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                quietMode
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-2)]'
              }`}
            >
              <BellOff size={14} />
              <span>{quietMode ? 'Quiet on' : 'Quiet'}</span>
            </button>

            <button
              type="button"
              onClick={() => setStudioOpen((v) => !v)}
              aria-expanded={studioOpen}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                studioOpen
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]'
              }`}
            >
              {studioOpen ? <X size={14} /> : <SlidersHorizontal size={14} />}
              <span>Studio</span>
            </button>
          </div>
        </header>

        {(camera.kind === 'error' || micVad.mic.kind === 'error' || tracker.error || floating.error) && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/30 bg-[var(--panel)] px-4 py-2 text-xs text-[var(--ink)]">
            <span>
              {camera.kind === 'error'
                ? camera.message
                : micVad.mic.kind === 'error'
                  ? micVad.mic.message
                  : (tracker.error ?? floating.error)}
            </span>
            {camera.kind === 'error' && (
              <button
                type="button"
                onClick={() => void enableCamera()}
                className="mono shrink-0 text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
              >
                Retry
              </button>
            )}
          </div>
        )}

        <main
          className={`grid min-h-0 flex-1 items-stretch gap-4 ${
            studioOpen ? 'lg:grid-cols-[minmax(0,1fr)_396px]' : 'grid-cols-1'
          }`}
        >
          <section
            aria-label="Character stage"
            className="relative flex min-h-[440px] flex-col items-center justify-center overflow-hidden rounded-[28px] border border-[var(--line)] p-3 sm:p-5"
            style={{
              background:
                'radial-gradient(ellipse 68% 58% at 50% 44%, #2d2047 0%, #1d1530 52%, var(--stage) 100%)',
            }}
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-45"
              style={{
                background:
                  'radial-gradient(circle at 50% 35%, rgba(244, 143, 177, 0.09), transparent 55%)',
              }}
            />

            {floating.kind !== 'off' ? (
              <div className="z-10 flex max-w-md flex-col items-center gap-3 rounded-3xl border border-[var(--line)] bg-black/35 p-6 text-center backdrop-blur-md">
                <PictureInPicture2 size={24} className="text-[var(--accent)]" />
                <p className="text-sm font-medium text-[var(--ink)]">
                  Nel-Tu is floating above your other tabs and apps.
                </p>
                <p className="text-xs text-[var(--muted)]">
                  Keep this tab open in the background so her animation and webcam access stay active.
                </p>
                <button
                  type="button"
                  onClick={floating.closeFloat}
                  className="mt-1 rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
                >
                  Return to main window
                </button>
              </div>
            ) : (
              <CompanionStage
                stageRef={stageRef}
                frame={frame}
                eyelidTrim={sliders.eyelid}
                browYTrim={sliders.browY}
                onInteract={interactCharacter}
              />
            )}

            <div
              className={`absolute bottom-3.5 left-3.5 z-10 overflow-hidden rounded-2xl border border-[var(--line)] bg-black/70 backdrop-blur-md transition-opacity ${
                cameraActive ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                className={
                  hideSelfView
                    ? 'pointer-events-none h-0 w-0 opacity-0'
                    : 'block h-[72px] w-[96px] -scale-x-100 object-cover'
                }
              />
              <div className="flex items-center justify-between gap-2 bg-black/65 px-2 py-0.5">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--mint)]" />
                  <span className="mono text-[9px] uppercase tracking-[0.14em] text-[var(--mint)]">
                    {hideSelfView ? 'Preview hidden · Local' : 'Local only'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setHideSelfView((v) => !v)}
                  className="mono text-[9px] uppercase tracking-[0.12em] text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  {hideSelfView ? 'Show' : 'Hide'}
                </button>
              </div>
            </div>

            {!studioOpen && floating.kind === 'off' && (
              <div className="absolute bottom-3.5 left-1/2 z-10 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col items-center gap-2">
                {(reply || speechInput.interim) && (
                  <div className="flex max-w-[560px] items-center gap-2 rounded-2xl border border-[var(--line)] bg-black/65 px-3.5 py-2 text-xs text-[var(--ink)] backdrop-blur-md">
                    {speechInput.interim ? (
                      <span className="italic text-[var(--mint)]">{speechInput.interim}</span>
                    ) : reply ? (
                      <>
                        <span className="mono shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-[var(--muted)]">
                          {reply.source === 'local-fallback' ? 'local' : reply.source}
                        </span>
                        <span>{reply.text}</span>
                      </>
                    ) : null}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendMessage(draft);
                  }}
                  className="flex w-full max-w-[520px] items-center gap-1.5 rounded-full border border-[var(--line)] bg-black/60 px-3 py-1 backdrop-blur-md"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      micActive && speechInput.supported
                        ? 'Speak or type a message...'
                        : 'Say something to Nel-Tu...'
                    }
                    className="min-w-0 flex-1 bg-transparent py-1 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || thinking}
                    aria-label="Send message"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] transition-opacity disabled:opacity-40"
                  >
                    <Send size={13} />
                  </button>
                </form>

                <div className="flex flex-wrap items-center justify-center gap-1 rounded-full border border-[var(--line)] bg-black/55 px-2.5 py-1.5 backdrop-blur-md">
                  {EXPRESSIONS.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => pickExpression(name)}
                      aria-pressed={expression === name}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        expression === name
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'text-[var(--muted)] hover:bg-white/10 hover:text-[var(--ink)]'
                      }`}
                    >
                      {name}
                    </button>
                  ))}
                  <span className="hidden h-4 w-px bg-[var(--line)] sm:inline-block" />
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => pickMode(m.id)}
                      aria-pressed={mode === m.id}
                      title={m.id}
                      className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                        mode === m.id
                          ? 'bg-[var(--mint)]/20 text-[var(--mint)]'
                          : 'text-[var(--muted)] hover:bg-white/10 hover:text-[var(--ink)]'
                      }`}
                    >
                      {m.icon}
                      <span className="hidden md:inline">{m.id}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {studioOpen && (
            <aside
              aria-label="Rig studio"
              className="slim-scroll flex min-h-0 flex-col rounded-[26px] border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5 lg:overflow-y-auto"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                  Rig Studio
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={triggerWave}
                    className="rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--panel-2)]"
                  >
                    Test wave
                  </button>
                  <button
                    type="button"
                    onClick={reset}
                    className="flex items-center gap-1 rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]"
                  >
                    <RotateCcw size={11} />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div>
                <h3 className={sectionHead}>
                  <Sparkles size={13} /> Expression
                </h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {EXPRESSIONS.map((name, i) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => pickExpression(name)}
                      aria-pressed={expression === name}
                      className={`flex h-10 items-center justify-between rounded-xl border px-3 text-sm font-medium transition-all ${
                        expression === name
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_0_20px_rgba(244,143,177,0.22)]'
                          : 'border-transparent bg-[var(--panel-2)] text-[var(--ink)] hover:border-[var(--line)] hover:bg-[#2a2141]'
                      }`}
                    >
                      <span>{name}</span>
                      <span
                        className={`mono text-[10px] ${
                          expression === name ? 'opacity-65' : 'text-[var(--muted)] opacity-50'
                        }`}
                      >
                        {i + 1}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="mt-3.5 space-y-3">
                  <div>
                    <h3 className={sectionHead}>
                      <MessageCircle size={13} /> Mode
                    </h3>
                    <div
                      className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--panel-2)] p-1"
                      role="group"
                      aria-label="Mode"
                    >
                      {MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => pickMode(m.id)}
                          aria-pressed={mode === m.id}
                          className={`flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors ${
                            mode === m.id
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {m.icon}
                          <span>{m.id}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className={sectionHead}>Mouth</h3>
                    <div className="grid grid-cols-[1.5fr_repeat(5,1fr)] gap-1 rounded-xl bg-[var(--panel-2)] p-1">
                      {MOUTHS.map((m) => {
                        const active = mode === 'Idle' && frame.mouth === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => pickMouth(m.id)}
                            aria-pressed={active}
                            className={`flex h-8 items-center justify-center rounded-lg px-1.5 text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                                : 'text-[var(--muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1">
                <button
                  type="button"
                  onClick={() => setTab('controls')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'controls'
                      ? 'bg-[var(--panel-2)] text-[var(--ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <SlidersHorizontal size={13} /> Motion & Rig
                </button>
                <button
                  type="button"
                  onClick={() => setTab('brain')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'brain'
                      ? 'bg-[var(--panel-2)] text-[var(--ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Brain size={13} /> Brain & State
                </button>
              </div>

              {tab === 'controls' ? (
                <div className="mt-4 flex flex-1 flex-col gap-3">
                  <div className="grid grid-cols-2 gap-2">
                    {toggles.map((tg) => (
                      <button
                        key={tg.label}
                        type="button"
                        role="switch"
                        aria-checked={tg.value}
                        onClick={() => tg.set(!tg.value)}
                        className="flex h-10 items-center justify-between gap-2 rounded-xl bg-[var(--panel-2)] px-3 text-left transition-colors hover:bg-[#2a2141]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs font-medium whitespace-nowrap">
                          <span className="shrink-0 text-[var(--muted)]">{tg.icon}</span>
                          <span className="truncate">{tg.label}</span>
                        </span>
                        <span
                          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                            tg.value ? 'bg-[var(--accent)]' : 'bg-[#3c3059]'
                          }`}
                        >
                          <span
                            className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all"
                            style={{ left: tg.value ? 18 : 2 }}
                          />
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    {sliderDefs.map((d) => {
                      const v = sliders[d.key];
                      const fill = ((v - d.min) / (d.max - d.min)) * 100;
                      return (
                        <label key={d.key} className="block">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--ink)]">{d.label}</span>
                            <span className="mono text-[11px] text-[var(--muted)]">{d.fmt(v)}</span>
                          </span>
                          <input
                            type="range"
                            aria-label={d.label}
                            min={d.min}
                            max={d.max}
                            step={d.step}
                            value={v}
                            style={{ ['--fill' as string]: `${fill}%` }}
                            onChange={(e) =>
                              setSliders((prev) => ({ ...prev, [d.key]: Number(e.target.value) }))
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex flex-1 flex-col gap-4">
                  <div className="grid grid-cols-2 gap-2">
                    {perceptionRows.map(([label, value]) => (
                      <div key={label} className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          {label}
                        </p>
                        <p className="mt-0.5 text-sm font-semibold">{value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    {meters.map((m) => (
                      <div key={m.label}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium">{m.label}</span>
                          <span className="mono text-[11px] text-[var(--muted)]">{m.display}</span>
                        </div>
                        <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-[#2f2547]">
                          {m.centered ? (
                            <>
                              <span className="absolute left-1/2 top-0 h-full w-px bg-[var(--muted)] opacity-50" />
                              <span
                                className="absolute top-0 h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                                style={{
                                  left: m.value >= 0 ? '50%' : `${50 + m.value * 50}%`,
                                  width: `${Math.abs(m.value) * 50}%`,
                                }}
                              />
                            </>
                          ) : (
                            <span
                              className="absolute left-0 top-0 h-full rounded-full bg-[var(--mint)] transition-all duration-300"
                              style={{ width: `${clamp(m.value, 0, 1) * 100}%` }}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2 border-t border-[var(--line)] pt-3">
                    <h3 className="mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
                      Initiative
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Last event
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {lastDecision?.event.type ?? 'none'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Score
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {lastDecision ? lastDecision.breakdown.total.toFixed(2) : '0.00'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Decision
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">{lastDecision?.band ?? 'silent'}</p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Cooldown
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">{cooldownText}</p>
                      </div>
                    </div>
                    <p className="text-xs text-[var(--muted)] [overflow-wrap:anywhere]">
                      Last line: {lastSpokenLine}
                    </p>
                  </div>

                  <div className="space-y-2 border-t border-[var(--line)] pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
                        Local stack
                      </h3>
                      <button
                        type="button"
                        onClick={refreshLocalHealth}
                        className="rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--ink)]"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Ollama
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {localHealth.ollamaReachable ? localHealth.textModel : 'Offline'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          Vision
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {localHealth.ollamaReachable ? localHealth.visionModel : 'Offline'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          STT
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {localHealth.sttAvailable ? 'Whisper' : 'Browser'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--panel-2)] px-3 py-2">
                        <p className="mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                          TTS
                        </p>
                        <p className="mt-0.5 text-xs font-semibold">
                          {localHealth.voiceCloneReady
                            ? 'Voice clone'
                            : localHealth.ttsAvailable
                              ? localHealth.ttsBackend
                              : 'Browser'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mono mb-1.5 text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
                      Recent events
                    </h3>
                    <ul className="divide-y divide-[var(--line)]">
                      {snapshot.memory.map((ev, i) => (
                        <li key={`${ev.at}-${i}`} className="flex items-baseline justify-between gap-3 py-1.5">
                          <span className="text-xs [overflow-wrap:anywhere]">{ev.label}</span>
                          <span className="mono shrink-0 text-[10px] text-[var(--muted)]">
                            {relTime(ev.at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2 border-t border-[var(--line)] pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
                        Saved memory ({memoryStore.facts.length + memoryStore.episodes.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          const cleared = clearMemoryStorage();
                          memoryStoreRef.current = cleared;
                          setMemoryStore(cleared);
                          pushMemory('Memory deleted');
                        }}
                        className="flex items-center gap-1 rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--panel-2)]"
                      >
                        <Trash2 size={10} />
                        <span>Delete memory</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--muted)]">
                      Video and audio are processed on device, never recorded or uploaded as raw streams.
                    </p>
                    {memoryStore.facts.length === 0 && memoryStore.episodes.length === 0 ? (
                      <p className="text-xs italic text-[var(--muted)]">No saved facts or episodes yet.</p>
                    ) : (
                      <ul className="divide-y divide-[var(--line)]">
                        {memoryStore.facts.map((fact) => (
                          <li key={fact.id} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-xs text-[var(--ink)]">{fact.fact}</span>
                            <button
                              type="button"
                              aria-label={`Delete ${fact.fact}`}
                              onClick={() => commitMemory((prev) => deleteMemoryById(prev, fact.id))}
                              className="text-[var(--muted)] hover:text-[var(--accent)]"
                            >
                              <X size={12} />
                            </button>
                          </li>
                        ))}
                        {memoryStore.episodes.slice(-5).reverse().map((ep) => (
                          <li key={ep.id} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="text-xs text-[var(--muted)]">{ep.summary}</span>
                            <button
                              type="button"
                              aria-label={`Delete ${ep.summary}`}
                              onClick={() => commitMemory((prev) => deleteMemoryById(prev, ep.id))}
                              className="text-[var(--muted)] hover:text-[var(--accent)]"
                            >
                              <X size={12} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              <p className="mono mt-auto pt-4 text-[10px] text-[var(--muted)] opacity-75">
                1-6 expressions · W wave · Space blink · S studio · R reset
              </p>
            </aside>
          )}
        </main>
      </div>
    </div>
  );
}
