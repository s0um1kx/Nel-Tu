import { useEffect, useRef, useState } from 'react';
import type { NonverbalReaction } from '../brain/initiativeBrain';
import type { PerceptionEvent, PerceptionInput } from '../perception/types';
import { mapVolumeToMouth } from '../voice/audioMapper';
import type { ActionPlan } from '../voice/types';
import {
  BRAIN_DEFAULT,
  DEFAULT_SLIDERS,
  FRAME0,
  PRESETS,
  VALENCE,
  clamp,
  lerp,
  rand,
  smooth,
  type ExprName,
  type Frame,
  type MemoryEvent,
  type Mode,
  type Mouth,
  type Sliders,
  type Snapshot,
} from './types';

const TALK_SEQ: Mouth[] = ['A', 'E', 'O', 'I', 'A', 'U', 'closed', 'E', 'A'];
const WANDER = [
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: -10, y: 1 },
  { x: 10, y: 1 },
  { x: -7, y: 5 },
  { x: 7, y: 5 },
  { x: 0, y: -3 },
  { x: -4, y: 3 },
  { x: 4, y: 3 },
];

const noise = (t: number) =>
  (Math.sin(t * 0.3713) + Math.sin(t * 0.9137 + 1.7) * 0.6 + Math.sin(t * 1.7311 + 4.1) * 0.35) / 1.95;

export interface CompanionControls {
  expression: ExprName;
  mode: Mode;
  manualMouth: Mouth | null;
  follow: boolean;
  naturalIdle: boolean;
  autoBlink: boolean;
  simulateAway: boolean;
  cameraActive: boolean;
  floating: boolean;
  thinking: boolean;
  sliders: Sliders;
}

export interface VoiceFeedRefs {
  speakingRef: React.MutableRefObject<boolean>;
  levelRef: React.MutableRefObject<number>;
}

export function useCompanionSim(
  stageRef: React.MutableRefObject<HTMLDivElement | null>,
  controls: CompanionControls,
  animWindow: Window | null = null,
  cameraPerceptionRef?: React.MutableRefObject<PerceptionInput | null>,
  voiceRefs?: VoiceFeedRefs,
) {
  const [frame, setFrame] = useState<Frame>(FRAME0);
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    present: true,
    distance: 'Medium',
    pointerState: 'Still',
    sudden: false,
    ...BRAIN_DEFAULT,
    memory: [{ label: 'Session started', at: performance.now() }],
    now: performance.now(),
  }));

  const blinkStartRef = useRef(-Infinity);
  const brainRef = useRef({ ...BRAIN_DEFAULT });
  const memoryRef = useRef<MemoryEvent[]>([{ label: 'Session started', at: performance.now() }]);
  const lastEventRef = useRef<Record<string, number>>({});
  const pointerRef = useRef({
    present: true,
    hasBeen: true,
    gazeX: 0,
    gazeY: 0,
    dist: 0.75,
    speed: 0,
    lastMoveAt: 0,
    lastX: 0,
    lastY: 0,
    lastAt: 0,
    absentSince: 0,
    longSilenceFlagged: false,
  });

  const simRef = useRef({
    irisScale: 1,
    browY: 0,
    browLeftRotate: 0,
    browRightRotate: 0,
    eyelid: 0,
    blush: 0,
    mouthSX: 1,
    mouthSY: 1,
    idleAmp: 1,
    lastExpr: 'Neutral' as ExprName,
    lastMode: 'Idle' as Mode,
    gazeX: 0,
    gazeY: 0,
    fromX: 0,
    fromY: 0,
    toX: 0,
    toY: 0,
    saccadeStart: 0,
    saccadeDur: 75,
    holdUntil: 0,
    microAt: Infinity,
    lastBaseX: 0,
    lastBaseY: 0,
    lookAwayUntil: 0,
    forceGazeAt: 0,
    searchSide: 1,
    headAngle: 0,
    headVel: 0,
    burstTarget: 0,
    burstUntil: 0,
    nextBurstAt: 5000,
    hairPhase: 0,
    hairAmpSmooth: 0,
    breathStart: 0,
    breathPeriod: 4100,
    talkPhase: 'inhale' as 'inhale' | 'phrase' | 'pause',
    talkPhaseStart: 0,
    talkMouth: 'closed' as Mouth,
    talkIdx: 0,
    nextMouthAt: 0,
    phraseEndsAt: 0,
    talkBreath: 0,
    talkPauseDur: 700,
    nextNodAt: 0,
    nodStart: -Infinity,
    nextBackchannelAt: 0,
    backchannelUntil: 0,
    // perception reactions
    suddenUntil: 0,
    browRaiseUntil: 0,
    microHappyUntil: 0,
    waveSmileUntil: 0,
    waveNodStart: -Infinity,
    actionGazeUntil: 0,
    actionGazeX: 0,
    actionGazeY: 0,
    lastThinking: false,
    blushPulse: 0,
    lastSnapshotAt: 0,
  });

  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  const pushMemory = (label: string, throttleMs = 0) => {
    const now = performance.now();
    if (throttleMs && now - (lastEventRef.current[label] ?? -Infinity) < throttleMs) return;
    lastEventRef.current[label] = now;
    memoryRef.current = [...memoryRef.current.slice(-11), { label, at: now }];
  };

  const triggerBlink = () => {
    blinkStartRef.current = performance.now();
  };

  const handlePerceptionEvents = (events: PerceptionEvent[]) => {
    const now = performance.now();
    const brain = brainRef.current;
    const sim = simRef.current;
    for (const ev of events) {
      if (ev.event === 'user_present') {
        pushMemory('Camera spotted you', 5000);
        sim.forceGazeAt = now;
      } else if (ev.event === 'user_returned') {
        pushMemory('User returned', 2000);
        brain.energy = clamp(brain.energy + 0.08, 0, 1);
        brain.attention = clamp(brain.attention + 0.15, 0, 1);
        sim.microHappyUntil = now + 1500;
        sim.forceGazeAt = now;
      } else if (ev.event === 'user_left') {
        pushMemory('User left view', 3000);
      } else if (ev.event === 'second_person') {
        pushMemory('Second person entered', 6000);
        sim.browRaiseUntil = now + 1100;
        sim.forceGazeAt = now;
        sim.lookAwayUntil = 0;
        brain.attention = clamp(brain.attention + 0.25, 0, 1);
      } else if (ev.event === 'hand_wave') {
        // Bust rig has no arms, so wave back with a bounded head tilt, nod bounce, smile, and brow lift.
        const motionScale = controlsRef.current.sliders.headMotion;
        const tiltSign = sim.headAngle >= 0 ? -1 : 1;
        sim.burstTarget = 0.036 * tiltSign;
        sim.burstUntil = now + 1100;
        sim.headVel += 0.12 * tiltSign * motionScale;
        sim.waveNodStart = now;
        sim.microHappyUntil = now + 1800;
        sim.waveSmileUntil = now + 1400;
        sim.browRaiseUntil = now + 700;
        sim.blushPulse = Math.max(sim.blushPulse, 0.55);
        sim.forceGazeAt = now;
        brain.affection = clamp(brain.affection + 0.05, 0, 1);
        brain.attention = clamp(brain.attention + 0.2, 0, 1);
        triggerBlink();
        pushMemory('User waved', 2500);
      }
    }
  };

  // Track pointer across the window so clicking controls on the right does not mark the user away.
  useEffect(() => {
    const setAbsent = (now: number) => {
      const p = pointerRef.current;
      if (!p.present) return;
      p.present = false;
      p.absentSince = now;
      p.longSilenceFlagged = false;
    };

    const onMove = (e: PointerEvent) => {
      if (controlsRef.current.simulateAway) return;
      const el = stageRef.current;
      if (!el) return;
      const now = performance.now();
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.62;
      const p = pointerRef.current;

      if (p.lastAt > 0) {
        const dt = Math.max(1, now - p.lastAt) / 1000;
        const inst = Math.hypot(e.clientX - p.lastX, e.clientY - p.lastY) / dt;
        p.speed = lerp(p.speed, inst, 0.5);
      }
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      p.lastAt = now;
      p.lastMoveAt = now;

      p.gazeX = clamp((e.clientX - cx) / (r.width * 0.65), -1, 1) * 12;
      p.gazeY = clamp((e.clientY - cy) / (r.height * 0.65), -1, 1) * 8;
      p.dist = Math.hypot(e.clientX - cx, e.clientY - cy) / (r.width * 0.55);

      if (!p.present) {
        const absentFor = p.hasBeen ? now - p.absentSince : 0;
        p.present = true;
        p.hasBeen = true;
        simRef.current.forceGazeAt = now;
        if (absentFor > 2000) {
          pushMemory('User returned');
          brainRef.current.energy = clamp(brainRef.current.energy + 0.06, 0, 1);
          if (brainRef.current.affection > 0.35) {
            simRef.current.microHappyUntil = now + 1400;
          }
        }
      }

      if (p.speed > 1500 && now > simRef.current.suddenUntil) {
        simRef.current.suddenUntil = now + 900;
        simRef.current.browRaiseUntil = now + 600;
        simRef.current.forceGazeAt = now;
        simRef.current.lookAwayUntil = 0;
        brainRef.current.attention = clamp(brainRef.current.attention + 0.15, 0, 1);
        pushMemory('Sudden movement', 3000);
      }
    };

    const onLeave = () => {
      if (controlsRef.current.cameraActive || controlsRef.current.floating) return;
      setAbsent(performance.now());
    };
    const targets: Window[] = [window];
    if (animWindow && animWindow !== window) {
      targets.push(animWindow);
    }
    targets.forEach((w) => w.addEventListener('pointermove', onMove));
    document.addEventListener('mouseleave', onLeave);
    return () => {
      targets.forEach((w) => w.removeEventListener('pointermove', onMove));
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [stageRef, animWindow]);

  useEffect(() => {
    const p = pointerRef.current;
    const now = performance.now();
    if (controls.simulateAway) {
      if (p.present) {
        p.present = false;
        p.absentSince = now;
        p.longSilenceFlagged = false;
        pushMemory('Simulated away');
      }
    } else if (!p.present) {
      p.present = true;
      p.longSilenceFlagged = false;
      simRef.current.forceGazeAt = now;
      pushMemory('User returned');
    }
  }, [controls.simulateAway]);

  useEffect(() => {
    if (!controls.autoBlink) return;
    let alive = true;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (!alive) return;
        triggerBlink();
        if (Math.random() < 0.22) {
          window.setTimeout(() => {
            if (alive) triggerBlink();
          }, 380);
        }
        schedule();
      }, rand(2200, 5500));
    };
    schedule();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [controls.autoBlink]);

  useEffect(() => {
    const rafHost = animWindow ?? window;
    let raf = 0;
    let last = performance.now();
    const sim = simRef.current;
    sim.breathStart = last;
    sim.nextBurstAt = last + rand(4000, 9000);

    const tick = (_rafTs: number) => {
      const now = performance.now();
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      const dtS = dt / 1000;
      const t = now / 1000;
      const s = controlsRef.current;
      const p = pointerRef.current;
      const brain = brainRef.current;
      const cam = s.cameraActive ? cameraPerceptionRef?.current ?? null : null;
      if (cam && !s.simulateAway) {
        p.hasBeen = true;
        if (cam.present) {
          p.present = true;
          p.absentSince = 0;
          p.longSilenceFlagged = false;
          p.lastMoveAt = now;
          const camBlend = 1 - Math.exp(-dt / 90);
          p.gazeX = lerp(p.gazeX, cam.gazeX, camBlend);
          p.gazeY = lerp(p.gazeY, cam.gazeY, camBlend);
          p.dist = cam.proximity > 0.34 ? 0.35 : cam.proximity > 0.16 ? 0.75 : 1.3;
          if (cam.proximity > 0.34) {
            sim.blushPulse = Math.max(sim.blushPulse, 0.8);
            pushMemory('User leaned close', 5000);
          }
        } else {
          if (p.present) {
            p.present = false;
            p.absentSince = now;
          }
        }
      }
      const absent = s.simulateAway || (p.hasBeen && !p.present);
      const absentFor = absent ? now - p.absentSince : 0;

      const moodTarget = VALENCE[s.expression] * 0.55;
      brain.mood = lerp(brain.mood, moodTarget, 1 - Math.exp(-dt / 4000));
      if (absent) brain.energy -= dtS * (absentFor > 8000 ? 0.02 : 0.008);
      else if (p.present) brain.energy += dtS * 0.004;
      if (s.expression === 'Happy') brain.affection += dtS * 0.01;
      if (s.expression === 'Annoyed') brain.affection -= dtS * 0.008;
      if (s.mode === 'Talking') brain.affection += dtS * 0.006;

      const pointerMoving = p.present && now - p.lastMoveAt < 1000 && p.speed > 30;
      const attentionTarget =
        s.mode === 'Listening'
          ? 0.92
          : s.mode === 'Talking'
            ? 0.75
            : pointerMoving
              ? 0.8
              : p.present
                ? 0.55
                : 0.15;
      brain.attention = lerp(brain.attention, attentionTarget, 1 - Math.exp(-dt / 1200));
      brain.energy = clamp(brain.energy, 0.05, 1);
      brain.affection = clamp(brain.affection, 0, 1);
      brain.mood = clamp(brain.mood, -1, 1);

      if (absentFor > 8000 && !p.longSilenceFlagged) {
        p.longSilenceFlagged = true;
        brain.energy = clamp(brain.energy - 0.08, 0.05, 1);
        pushMemory('Long silence');
      }

      if (sim.lastMode !== s.mode) {
        sim.lastMode = s.mode;
        if (s.mode === 'Talking') {
          sim.talkPhase = 'inhale';
          sim.talkPhaseStart = now;
          sim.talkMouth = 'closed';
          sim.talkBreath = 0;
        }
        if (s.mode === 'Listening') {
          sim.nextNodAt = now + rand(2500, 5000);
          sim.nextBackchannelAt = now + rand(3000, 6000);
        }
        sim.forceGazeAt = Math.min(sim.forceGazeAt || now, now);
      }
      if (sim.lastExpr !== s.expression) {
        sim.lastExpr = s.expression;
        sim.forceGazeAt = now + 60;
      }
      if (sim.lastThinking !== s.thinking) {
        sim.lastThinking = s.thinking;
        sim.forceGazeAt = now;
      }

      sim.idleAmp = lerp(sim.idleAmp, s.naturalIdle ? 1 : 0, 1 - Math.exp(-dt / 220));
      const idleAmp = sim.idleAmp;
      const modeAmp = s.mode === 'Idle' ? idleAmp : Math.max(idleAmp, 0.7);

      const preset = PRESETS[s.expression];
      const micro = now < sim.microHappyUntil ? 0.72 : 0;
      const eff = (
        key:
          | 'irisX'
          | 'irisY'
          | 'irisScale'
          | 'browY'
          | 'browLeftRotate'
          | 'browRightRotate'
          | 'eyelid'
          | 'mouthSX'
          | 'mouthSY'
          | 'blush',
      ) => lerp(preset[key], PRESETS.Happy[key], micro);

      const inten = s.sliders.emotion;
      const absentLid = absentFor > 8000 ? 0.16 : 0;
      const targets = {
        irisScale: 1 + (eff('irisScale') - 1) * inten,
        browY: eff('browY') * inten - brain.mood * 2.0,
        browLeftRotate: eff('browLeftRotate') * inten,
        browRightRotate: eff('browRightRotate') * inten,
        eyelid: clamp(eff('eyelid') * inten + absentLid, 0, 0.82),
        mouthSX: 1 + (eff('mouthSX') - 1) * inten,
        mouthSY: 1 + (eff('mouthSY') - 1) * inten,
        blush: clamp(eff('blush') * inten, 0, 1),
      };

      const taus = {
        eyelid: 60,
        mouthSX: 140,
        mouthSY: 140,
        browY: 230,
        browLeftRotate: 230,
        browRightRotate: 230,
        blush: 450,
        irisScale: 180,
      };
      (Object.keys(taus) as (keyof typeof taus)[]).forEach((key) => {
        sim[key] = lerp(sim[key], targets[key], 1 - Math.exp(-dt / taus[key]));
      });

      const presetIrisX = eff('irisX') * inten;
      const presetIrisY = eff('irisY') * inten;
      const userBase = s.follow && p.present ? { x: p.gazeX, y: p.gazeY } : { x: 0, y: 0 };

      const chooseBase = (): { x: number; y: number; away: boolean } => {
        if (s.thinking) {
          return { x: 9, y: -3, away: true };
        }
        if (now < sim.actionGazeUntil) {
          return { x: sim.actionGazeX, y: sim.actionGazeY, away: true };
        }
        if (absent && idleAmp > 0.05) {
          sim.searchSide *= -1;
          return { x: 11 * sim.searchSide, y: rand(-1, 3), away: false };
        }
        if (s.mode === 'Listening') {
          return { x: userBase.x + rand(-1, 1), y: userBase.y + rand(-0.6, 0.6), away: false };
        }
        if (s.mode === 'Talking') {
          if (Math.random() < 0.22) {
            return { x: rand(8, 12) * (Math.random() < 0.5 ? -1 : 1), y: rand(-2, 4), away: true };
          }
          return { ...userBase, away: false };
        }
        if (s.follow && p.present) {
          const awayChance = s.expression === 'Shy' ? 0.3 : 0.12;
          if (Math.random() < awayChance) {
            return { x: rand(8, 12) * (Math.random() < 0.5 ? -1 : 1), y: rand(2, 7), away: true };
          }
          return { ...userBase, away: false };
        }
        if (idleAmp <= 0.05) return { x: 0, y: 0, away: false };
        const w = WANDER[Math.floor(Math.random() * WANDER.length)];
        return { x: w.x * idleAmp, y: w.y * idleAmp, away: false };
      };

      const startSaccade = (baseX: number, baseY: number, holdMs: number) => {
        sim.fromX = sim.gazeX;
        sim.fromY = sim.gazeY;
        sim.toX = clamp(baseX + presetIrisX + s.sliders.pupilX, -20, 20);
        sim.toY = clamp(baseY + presetIrisY + s.sliders.pupilY, -14, 14);
        sim.lastBaseX = baseX;
        sim.lastBaseY = baseY;
        sim.saccadeStart = now;
        sim.saccadeDur = rand(60, 90);
        sim.holdUntil = now + holdMs;
        sim.microAt = Math.random() < 0.35 ? now + holdMs * rand(0.4, 0.7) : Infinity;
        const dist = Math.hypot(sim.toX - sim.fromX, sim.toY - sim.fromY);
        if (s.autoBlink && dist > 6 && Math.random() < 0.18) triggerBlink();
      };

      const holdFor = () =>
        s.mode === 'Listening'
          ? rand(1200, 2500)
          : s.mode === 'Talking'
            ? rand(900, 1800)
            : rand(800, 2500);

      const mouseMoved =
        s.follow &&
        p.present &&
        now >= sim.lookAwayUntil &&
        Math.hypot(p.gazeX - sim.lastBaseX, p.gazeY - sim.lastBaseY) > 7 &&
        now - sim.saccadeStart > 400;

      if ((sim.forceGazeAt > 0 && now >= sim.forceGazeAt) || now >= sim.holdUntil || mouseMoved) {
        sim.forceGazeAt = 0;
        const base = chooseBase();
        const hold = holdFor();
        if (base.away) sim.lookAwayUntil = now + hold;
        startSaccade(base.x, base.y, hold);
      } else if (now >= sim.microAt) {
        sim.microAt = Infinity;
        sim.fromX = sim.gazeX;
        sim.fromY = sim.gazeY;
        sim.toX = clamp(sim.toX + rand(-1.5, 1.5), -20, 20);
        sim.toY = clamp(sim.toY + rand(-1.1, 1.1), -14, 14);
        sim.saccadeStart = now;
        sim.saccadeDur = 50;
        sim.holdUntil += 300;
      }

      const st = clamp((now - sim.saccadeStart) / sim.saccadeDur, 0, 1);
      const back = 1.2;
      const ease = 1 + (back + 1) * Math.pow(st - 1, 3) + back * Math.pow(st - 1, 2);
      sim.gazeX = lerp(sim.fromX, sim.toX, ease);
      sim.gazeY = lerp(sim.fromY, sim.toY, ease);

      if (now >= sim.nextBurstAt) {
        sim.burstTarget = rand(0.02, 0.035) * (Math.random() < 0.5 ? -1 : 1);
        sim.burstUntil = now + rand(800, 1600);
        sim.nextBurstAt = now + rand(4000, 9000);
      }
      const burst = s.thinking ? 0.022 : now < sim.burstUntil ? sim.burstTarget : 0;
      const headTarget =
        (noise(t * 0.5) * 0.012 + burst + noise(t * 0.23 + 9) * 0.006) *
        s.sliders.headMotion *
        modeAmp;
      sim.headVel += (28 * (headTarget - sim.headAngle) - 7 * sim.headVel) * dtS;
      sim.headAngle += sim.headVel * dtS;

      let breathPhase = (now - sim.breathStart) / sim.breathPeriod;
      if (breathPhase >= 1) {
        sim.breathStart = now;
        sim.breathPeriod = rand(3600, 4600);
        breathPhase = 0;
      }
      const naturalBreath =
        breathPhase < 0.38
          ? smooth(breathPhase / 0.38)
          : breathPhase < 0.85
            ? 1 - smooth((breathPhase - 0.38) / 0.47)
            : 0;

      let mouth: Mouth = s.manualMouth ?? (now < sim.waveSmileUntil ? 'E' : preset.mouth);
      let mouthSX = s.manualMouth ? 1 : sim.mouthSX;
      let mouthSY = s.manualMouth ? 1 : sim.mouthSY;
      const waveNodElapsed = now - sim.waveNodStart;
      const waveNod =
        waveNodElapsed >= 0 && waveNodElapsed < 700
          ? Math.sin((Math.PI * waveNodElapsed) / 350) * 0.65
          : 0;
      let nod = noise(t * 0.41 + 3) * 0.08 * idleAmp + waveNod;
      let browExtra = s.thinking ? -2.5 : 0;
      if (now < sim.browRaiseUntil) {
        browExtra -= 6 * clamp((sim.browRaiseUntil - now) / 600, 0, 1);
      }

      if (s.mode === 'Talking') {
        if (voiceRefs?.speakingRef.current) {
          const mapped = mapVolumeToMouth(voiceRefs.levelRef.current, now);
          mouth = mapped.mouth;
          mouthSX = mapped.scaleX;
          mouthSY = mapped.scaleY;
          sim.talkBreath = lerp(sim.talkBreath, 0.38, 1 - Math.exp(-dt / 400));
        } else {
          const phaseFor = now - sim.talkPhaseStart;
          if (sim.talkPhase === 'inhale') {
            sim.talkMouth = 'closed';
            sim.talkBreath = smooth(phaseFor / 350);
            if (phaseFor >= 350) {
              sim.talkPhase = 'phrase';
              sim.talkPhaseStart = now;
              sim.phraseEndsAt = now + rand(1500, 2400);
              sim.nextMouthAt = now;
            }
          } else if (sim.talkPhase === 'phrase') {
            sim.talkBreath = lerp(sim.talkBreath, 0.45, 1 - Math.exp(-dt / 600));
            if (now >= sim.nextMouthAt) {
              sim.talkMouth = TALK_SEQ[sim.talkIdx % TALK_SEQ.length];
              sim.talkIdx += 1;
              sim.nextMouthAt = now + rand(115, 165);
            }
            if (now >= sim.phraseEndsAt) {
              sim.talkPhase = 'pause';
              sim.talkPhaseStart = now;
              sim.talkPauseDur = rand(450, 800);
              sim.talkMouth = 'closed';
              triggerBlink();
            }
          } else {
            sim.talkMouth = 'closed';
            sim.talkBreath = lerp(sim.talkBreath, 0.12, 1 - Math.exp(-dt / 250));
            if (phaseFor >= sim.talkPauseDur) {
              sim.talkPhase = 'inhale';
              sim.talkPhaseStart = now;
            }
          }
          mouth = sim.talkMouth;
          mouthSX = 1;
          mouthSY = sim.talkPhase === 'phrase' ? 0.95 + 0.12 * Math.abs(Math.sin(now / 95)) : 1;
        }
        nod += noise(t * 0.9 + 5) * 0.15;
      } else if (s.mode === 'Listening') {
        if (now >= sim.nextNodAt) {
          sim.nodStart = now;
          sim.nextNodAt = now + rand(2500, 5000);
        }
        const nodFor = now - sim.nodStart;
        const nodPulse = nodFor >= 0 && nodFor < 650 ? Math.sin((Math.PI * nodFor) / 650) : 0;
        nod += nodPulse * 0.9;
        browExtra += -2 - 1.5 * nodPulse;
        if (now >= sim.nextBackchannelAt) {
          sim.backchannelUntil = now + 250;
          sim.nextBackchannelAt = now + rand(3000, 6000);
        }
        if (now < sim.backchannelUntil) {
          mouth = 'U';
          mouthSX = 0.9;
          mouthSY = 0.9;
        }
      }

      const breath =
        Math.max(
          naturalBreath * idleAmp * (s.mode === 'Listening' ? 1.1 : 1),
          s.mode === 'Talking' ? sim.talkBreath : 0,
        ) * s.sliders.breathing;

      sim.hairPhase += dtS * (0.12 + noise(t * 0.31) * 0.1) - sim.headVel * dtS * 1.5;
      const hairTarget =
        s.sliders.sway * idleAmp * (1 + Math.min(1.2, Math.abs(sim.headVel) * 18));
      sim.hairAmpSmooth = lerp(sim.hairAmpSmooth, hairTarget, 1 - Math.exp(-dt / 350));
      sim.blushPulse *= Math.exp(-dt / 600);

      const bt = now - blinkStartRef.current;
      let blink = 0;
      if (bt >= 0 && bt < 80) blink = bt / 80;
      else if (bt >= 80 && bt < 150) blink = 1;
      else if (bt >= 150 && bt < 270) blink = 1 - (bt - 150) / 120;
      blink = blink * blink * (3 - 2 * blink);

      setFrame({
        irisScale: sim.irisScale,
        browY: sim.browY,
        browLeftRotate: sim.browLeftRotate,
        browRightRotate: sim.browRightRotate,
        eyelid: sim.eyelid,
        blush: clamp(sim.blush + sim.blushPulse * 0.35, 0, 1),
        blink,
        gazeX: sim.gazeX,
        gazeY: sim.gazeY,
        headAngle: sim.headAngle,
        headNod: clamp(nod * s.sliders.headMotion, -1, 1),
        breath,
        hairAmp: sim.hairAmpSmooth,
        hairPhase: sim.hairPhase,
        mouth,
        mouthSX,
        mouthSY,
        browExtra,
      });

      if (now - sim.lastSnapshotAt >= 250) {
        sim.lastSnapshotAt = now;
        setSnapshot({
          present: p.present && !s.simulateAway,
          distance: !p.present || s.simulateAway ? 'Away' : p.dist < 0.55 ? 'Near' : p.dist < 1.1 ? 'Medium' : 'Far',
          pointerState: !p.present || s.simulateAway ? 'Away' : pointerMoving ? 'Moving' : 'Still',
          sudden: now < sim.suddenUntil,
          mood: brain.mood,
          energy: brain.energy,
          affection: brain.affection,
          attention: brain.attention,
          memory: memoryRef.current.slice(-3).reverse(),
          now,
        });
      }
      raf = rafHost.requestAnimationFrame(tick);
    };

    raf = rafHost.requestAnimationFrame(tick);
    return () => rafHost.cancelAnimationFrame(raf);
  }, [animWindow]);

  const resetSim = () => {
    brainRef.current = { ...BRAIN_DEFAULT };
    memoryRef.current = [{ label: 'Rig reset', at: performance.now() }];
    const sim = simRef.current;
    sim.gazeX = 0;
    sim.gazeY = 0;
    sim.fromX = 0;
    sim.fromY = 0;
    sim.toX = 0;
    sim.toY = 0;
    sim.headAngle = 0;
    sim.headVel = 0;
    sim.blushPulse = 0;
    sim.microHappyUntil = 0;
    sim.waveSmileUntil = 0;
    sim.waveNodStart = -Infinity;
    sim.forceGazeAt = performance.now();
    pointerRef.current.present = true;
    pointerRef.current.longSilenceFlagged = false;
  };

  const interactCharacter = () => {
    const brain = brainRef.current;
    brain.attention = clamp(brain.attention + 0.2, 0, 1);
    brain.affection = clamp(brain.affection + 0.04, 0, 1);
    brain.energy = clamp(brain.energy + 0.03, 0, 1);
    simRef.current.blushPulse = 1;
    triggerBlink();
    pushMemory('Character tapped', 2000);
  };

  const triggerWave = () => {
    handlePerceptionEvents([
      {
        event: 'hand_wave',
        face_position: [0.5, 0.45],
        looking_at_screen: true,
        second_person: false,
        hand_wave: true,
        at: performance.now(),
      },
    ]);
  };

  const applyMotionCue = (
    now: number,
    opts: {
      headTilt: number;
      gaze: 'user' | 'away' | 'down' | 'search';
      nod: boolean;
      browRaise: boolean;
      blink: boolean;
    },
  ) => {
    const sim = simRef.current;
    const motionScale = controlsRef.current.sliders.headMotion;
    if (Math.abs(opts.headTilt) > 0.05) {
      sim.burstTarget = clamp(opts.headTilt, -1, 1) * 0.035;
      sim.burstUntil = now + 1200;
      sim.headVel += clamp(opts.headTilt, -1, 1) * 0.08 * motionScale;
    }

    if (opts.gaze === 'away') {
      sim.actionGazeX = Math.random() < 0.5 ? -9 : 9;
      sim.actionGazeY = -1;
      sim.actionGazeUntil = now + 1500;
    } else if (opts.gaze === 'down') {
      sim.actionGazeX = -4;
      sim.actionGazeY = 6;
      sim.actionGazeUntil = now + 1600;
    } else {
      sim.actionGazeUntil = 0;
      if (opts.gaze === 'search') sim.lookAwayUntil = 0;
    }
    sim.forceGazeAt = now;

    if (opts.nod) sim.waveNodStart = now;
    if (opts.browRaise) sim.browRaiseUntil = now + 700;
    if (opts.blink) triggerBlink();
  };

  const applyActionPlan = (plan: ActionPlan) => {
    const now = performance.now();
    const sim = simRef.current;
    const brain = brainRef.current;

    applyMotionCue(now, {
      headTilt: plan.headTilt,
      gaze: plan.gaze === 'away' ? 'away' : plan.gaze === 'down' ? 'down' : 'user',
      nod: plan.gesture === 'small_wave' || plan.gesture === 'nod',
      browRaise: plan.gesture === 'small_wave',
      blink: plan.gesture === 'small_wave',
    });

    if (plan.moodChange === 'happier') {
      brain.mood = clamp(brain.mood + 0.14, -1, 1);
      brain.affection = clamp(brain.affection + 0.04, 0, 1);
      sim.blushPulse = Math.max(sim.blushPulse, 0.35);
    } else if (plan.moodChange === 'annoyed') {
      brain.mood = clamp(brain.mood - 0.16, -1, 1);
      brain.affection = clamp(brain.affection - 0.03, 0, 1);
    } else if (plan.moodChange === 'shy') {
      brain.affection = clamp(brain.affection + 0.05, 0, 1);
      sim.blushPulse = Math.max(sim.blushPulse, 0.75);
    }

    pushMemory(`Replied (${plan.emotion})`, 800);
  };

  const applyNonverbalReaction = (reaction: NonverbalReaction) => {
    const now = performance.now();
    const sim = simRef.current;
    const brain = brainRef.current;

    applyMotionCue(now, {
      headTilt: reaction.headTilt,
      gaze: reaction.gaze,
      nod: reaction.nod,
      browRaise: reaction.browRaise,
      blink: reaction.blink,
    });

    if (reaction.blushBoost > 0) {
      sim.blushPulse = Math.max(sim.blushPulse, reaction.blushBoost);
    }
    if (reaction.microHappyMs > 0) {
      sim.microHappyUntil = Math.max(sim.microHappyUntil, now + reaction.microHappyMs);
    }

    brain.mood = clamp(brain.mood + reaction.brainDelta.mood, -1, 1);
    brain.energy = clamp(brain.energy + reaction.brainDelta.energy, 0, 1);
    brain.affection = clamp(brain.affection + reaction.brainDelta.affection, 0, 1);
    brain.attention = clamp(brain.attention + reaction.brainDelta.attention, 0, 1);

    pushMemory(reaction.reasonLabel, 1500);
  };

  return {
    frame,
    snapshot,
    pushMemory,
    triggerBlink,
    triggerWave,
    applyActionPlan,
    applyNonverbalReaction,
    resetSim,
    interactCharacter,
    handlePerceptionEvents,
    defaultSliders: DEFAULT_SLIDERS,
  };
}
