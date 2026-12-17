import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Ear,
  Eye,
  EyeOff,
  MessageCircle,
  MousePointer2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Waves,
} from 'lucide-react';
import { Blush, Eyelids, MouthStack, stageLayerStyle } from './rig/FaceOverlays';
import { WarpedBase } from './rig/WarpedBase';
import {
  DEFAULT_SLIDERS,
  EXPRESSIONS,
  MOUTHS,
  RIG_ASSETS,
  clamp,
  type ExprName,
  type Mode,
  type Mouth,
  type Sliders,
} from './rig/types';
import { useCompanionSim } from './rig/useCompanionSim';

type InspectorTab = 'controls' | 'brain';

const MODES: { id: Mode; icon: React.ReactNode }[] = [
  { id: 'Idle', icon: <Waves size={14} /> },
  { id: 'Listening', icon: <Ear size={14} /> },
  { id: 'Talking', icon: <MessageCircle size={14} /> },
];

export default function App() {
  const [expression, setExpression] = useState<ExprName>('Neutral');
  const [mode, setMode] = useState<Mode>('Idle');
  const [manualMouth, setManualMouth] = useState<Mouth | null>(null);
  const [follow, setFollow] = useState(true);
  const [naturalIdle, setNaturalIdle] = useState(true);
  const [autoBlink, setAutoBlink] = useState(true);
  const [simulateAway, setSimulateAway] = useState(false);
  const [sliders, setSliders] = useState<Sliders>({ ...DEFAULT_SLIDERS });
  const [tab, setTab] = useState<InspectorTab>('controls');
  const [stageW, setStageW] = useState(640);

  const stageRef = useRef<HTMLDivElement>(null);

  const { frame, snapshot, pushMemory, triggerBlink, resetSim, interactCharacter } = useCompanionSim(
    stageRef,
    {
      expression,
      mode,
      manualMouth,
      follow,
      naturalIdle,
      autoBlink,
      simulateAway,
      sliders,
    },
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth || 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scale = stageW / 1616;
  const px = (v: number) => v * scale;

  const gazeLid = frame.gazeY > 0 ? frame.gazeY * 0.006 : frame.gazeY * 0.004;
  const eyelidBase = clamp(frame.eyelid + sliders.eyelid + gazeLid, 0, 1);
  const eyelidL = Math.max(clamp(eyelidBase + 0.015, 0, 1), frame.blink);
  const eyelidR = Math.max(clamp(eyelidBase - 0.015, 0, 1), frame.blink);
  const browY = frame.browY + sliders.browY + frame.browExtra;

  const status = simulateAway
    ? 'Away'
    : mode !== 'Idle'
      ? mode
      : frame.blink > 0.35
        ? 'Blinking'
        : follow
          ? 'Tracking pointer'
          : naturalIdle
            ? 'Idle'
            : 'Manual';

  const pickExpression = (name: ExprName) => {
    setExpression(name);
    setManualMouth(null);
    if (name === 'Happy') pushMemory('Compliment (Happy)', 1500);
    if (name === 'Annoyed') pushMemory('Teasing (Annoyed)', 1500);
  };

  const pickMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setManualMouth(null);
    if (next === 'Talking') pushMemory('Started talking');
    if (next === 'Listening') pushMemory('Listening to user');
  };

  const pickMouth = (m: Mouth) => {
    setManualMouth(m);
    setMode('Idle');
  };

  const reset = () => {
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

  const toggles: { label: string; icon: React.ReactNode; value: boolean; set: (v: boolean) => void }[] = [
    { label: 'Pointer gaze', icon: <MousePointer2 size={14} />, value: follow, set: setFollow },
    { label: 'Natural idle', icon: <Waves size={14} />, value: naturalIdle, set: setNaturalIdle },
    { label: 'Auto blink', icon: <Eye size={14} />, value: autoBlink, set: setAutoBlink },
    { label: 'Simulate away', icon: <EyeOff size={14} />, value: simulateAway, set: setSimulateAway },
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
    ['Present', snapshot.present ? 'Yes' : 'No'],
    ['Distance', snapshot.distance],
    ['Pointer', snapshot.pointerState],
    ['Sudden move', snapshot.sudden ? 'Yes' : 'No'],
  ];

  const sectionHead = 'mono mb-2.5 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]';

  return (
    <div
      data-safe-area-inset-root
      className="min-h-[100dvh] overflow-x-clip bg-[var(--bg)] text-[var(--ink)]"
    >
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:px-6 lg:h-[100dvh]">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold tracking-tight text-[var(--ink)]">Nel-Tu</span>
            <span className="mono hidden text-[11px] uppercase tracking-[0.2em] text-[var(--muted)] sm:inline">
              Companion Rig Studio
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="mono rounded-full border border-[var(--line)] bg-[var(--panel)] px-3 py-1 text-[11px] uppercase tracking-[0.15em] text-[var(--muted)]">
              mouth {frame.mouth} · lid {Math.round(eyelidBase * 100)}%
            </span>
            <button
              type="button"
              onClick={triggerBlink}
              className="mono rounded-full border border-[var(--line)] bg-[var(--panel)] px-3 py-1 text-[11px] uppercase tracking-[0.15em] text-[var(--ink)] transition-colors hover:bg-[var(--panel-2)]"
            >
              Blink
            </button>
            <button
              type="button"
              onClick={reset}
              aria-label="Reset rig"
              className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--panel)] px-3 py-1 text-[11px] font-medium uppercase tracking-[0.15em] text-[var(--muted)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--ink)]"
            >
              <RotateCcw size={12} />
              <span className="mono">Reset</span>
            </button>
          </div>
        </header>

        <main className="grid min-h-0 flex-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_396px]">
          <section
            aria-label="Character stage"
            className="relative flex min-h-[420px] items-center justify-center overflow-hidden rounded-[26px] border border-[var(--line)] p-3 sm:p-5"
            style={{
              background:
                'radial-gradient(ellipse 68% 58% at 50% 44%, #2d2047 0%, #1d1530 52%, var(--stage) 100%)',
            }}
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-40"
              style={{
                background:
                  'radial-gradient(circle at 50% 35%, rgba(244, 143, 177, 0.08), transparent 55%)',
              }}
            />

            <div className="absolute left-3.5 top-3.5 z-10 flex items-center gap-2.5 rounded-full border border-[var(--line)] bg-black/50 px-3.5 py-1.5 backdrop-blur-md">
              <h1 className="text-xs font-semibold leading-none sm:text-sm">{expression}</h1>
              <span className="h-3 w-px bg-[var(--line)]" />
              <span className="mono flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--mint)] sm:text-[11px]">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--mint)] shadow-[0_0_8px_var(--mint)]" />
                {status}
              </span>
            </div>

            <div
              ref={stageRef}
              onPointerDown={interactCharacter}
              className="relative mx-auto cursor-pointer touch-none select-none"
              style={{
                aspectRatio: '1616 / 1584',
                width: 'min(100%, calc((100dvh - 120px) * 1.02))',
                maxHeight: 'calc(100dvh - 120px)',
              }}
            >
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                <WarpedBase
                  motion={{
                    hairAmp: frame.hairAmp,
                    hairPhase: frame.hairPhase,
                    breath: frame.breath,
                    headAngle: frame.headAngle,
                    headNod: frame.headNod,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    transformOrigin: '50% 80%',
                    transform: `rotate(${(frame.headAngle * 180) / Math.PI}deg) translateY(${px(frame.headNod * 5)}px)`,
                  }}
                >
                  <Blush amount={frame.blush} />
                  <img
                    src={RIG_ASSETS.irisLeft}
                    alt=""
                    draggable={false}
                    decoding="sync"
                    style={{
                      ...stageLayerStyle,
                      transformOrigin: '37.25% 60.73%',
                      transform: `translate(${px(frame.gazeX)}px, ${px(frame.gazeY)}px) scale(${frame.irisScale})`,
                    }}
                  />
                  <img
                    src={RIG_ASSETS.irisRight}
                    alt=""
                    draggable={false}
                    decoding="sync"
                    style={{
                      ...stageLayerStyle,
                      transformOrigin: '57.55% 58.08%',
                      transform: `translate(${px(frame.gazeX)}px, ${px(frame.gazeY)}px) scale(${frame.irisScale})`,
                    }}
                  />
                  <Eyelids amountL={eyelidL} amountR={eyelidR} />
                  <img
                    src={RIG_ASSETS.browImg}
                    alt=""
                    draggable={false}
                    decoding="sync"
                    style={{
                      ...stageLayerStyle,
                      transformOrigin: '54.77% 53.91%',
                      transform: `translateY(${px(browY)}px) rotate(${frame.browRotate}deg)`,
                    }}
                  />
                  <MouthStack active={frame.mouth} scaleX={frame.mouthSX} scaleY={frame.mouthSY} />
                </div>
              </div>
            </div>
          </section>

          <aside
            aria-label="Rig controls"
            className="slim-scroll flex min-h-0 flex-col rounded-[26px] border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5 lg:overflow-y-auto"
          >
            <div>
              <h2 className={sectionHead}>
                <Sparkles size={13} /> Expression
              </h2>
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

            <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] p-1">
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
              </div>
            )}

            <p className="mono mt-auto pt-4 text-[10px] text-[var(--muted)] opacity-75">
              Keys 1-6 expressions · Space blink · R reset
            </p>
          </aside>
        </main>
      </div>
    </div>
  );
}
