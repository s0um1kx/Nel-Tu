import { useEffect, useRef, useState } from 'react';
import {
  RotateCcw, MousePointer2, Waves, MessageCircle, Eye, Sparkles, Ear, Brain,
} from 'lucide-react';
import baseImg from 'container:///mnt/data/src/assets/b3e1c399ae8552c8-00_base.png';
import hairWeightImg from 'container:///mnt/data/src/assets/1368f672b012bfb3-hair_weight.png';
import chestWeightImg from 'container:///mnt/data/src/assets/f58b14147b1985ae-chest_weight.png';
import headWeightImg from 'container:///mnt/data/src/assets/ad55c60948963923-head_weight.png';
import irisLeft from 'container:///mnt/data/src/assets/bebdde393b1b5cc8-05_iris_left.png';
import irisRight from 'container:///mnt/data/src/assets/e81a3ea62122a026-05_iris_right.png';
import browImg from 'container:///mnt/data/src/assets/18bb7e3adca0d80c-06_brow.png';
import mouthClosed from 'container:///mnt/data/src/assets/764940505248c56b-07_mouth_closed.png';
import mouthA from 'container:///mnt/data/src/assets/17716c844fa62276-07_mouth_A.png';
import mouthE from 'container:///mnt/data/src/assets/403eb5a7c645ddeb-07_mouth_E.png';
import mouthI from 'container:///mnt/data/src/assets/6016e4ecee215b86-07_mouth_I.png';
import mouthO from 'container:///mnt/data/src/assets/e29c32cac85398a0-07_mouth_O.png';
import mouthU from 'container:///mnt/data/src/assets/69f40adc1d1c2240-07_mouth_U.png';

type Mouth = 'closed' | 'A' | 'E' | 'I' | 'O' | 'U';
type ExprName = 'Neutral' | 'Happy' | 'Sleepy' | 'Annoyed' | 'Surprised' | 'Shy';
type Mode = 'Idle' | 'Listening' | 'Talking';

interface Preset {
  irisX: number; irisY: number; irisScale: number;
  browY: number; browRotate: number; eyelid: number;
  mouth: Mouth; mouthSX: number; mouthSY: number; blush: number;
}

const PRESETS: Record<ExprName, Preset> = {
  Neutral:   { irisX: 0,   irisY: 0,  irisScale: 1,    browY: 0,   browRotate: 0,  eyelid: 0,    mouth: 'closed', mouthSX: 1,    mouthSY: 1,    blush: 0 },
  Happy:     { irisX: 0,   irisY: -3, irisScale: 1.02, browY: -12, browRotate: 2,  eyelid: 0.22, mouth: 'E',      mouthSX: 1.1,  mouthSY: 1,    blush: 0.35 },
  Sleepy:    { irisX: 0,   irisY: 8,  irisScale: 0.97, browY: 6,   browRotate: -2, eyelid: 0.8,  mouth: 'A',      mouthSX: 0.72, mouthSY: 0.8,  blush: 0 },
  Annoyed:   { irisX: 11,  irisY: 2,  irisScale: 0.98, browY: 9,   browRotate: -7, eyelid: 0.42, mouth: 'I',      mouthSX: 0.95, mouthSY: 0.8,  blush: 0 },
  Surprised: { irisX: 0,   irisY: -2, irisScale: 0.88, browY: -19, browRotate: 3,  eyelid: 0,    mouth: 'O',      mouthSX: 0.95, mouthSY: 1.05, blush: 0.15 },
  Shy:       { irisX: -9,  irisY: 7,  irisScale: 0.98, browY: -8,  browRotate: 6,  eyelid: 0.5,  mouth: 'U',      mouthSX: 0.9,  mouthSY: 0.9,  blush: 0.85 },
};
const VALENCE: Record<ExprName, number> = {
  Neutral: 0, Happy: 0.8, Sleepy: -0.2, Annoyed: -0.7, Surprised: 0.3, Shy: 0.4,
};
const EXPRESSIONS = Object.keys(PRESETS) as ExprName[];
const MODES: { id: Mode; icon: React.ReactNode }[] = [
  { id: 'Idle', icon: <Waves size={15} /> },
  { id: 'Listening', icon: <Ear size={15} /> },
  { id: 'Talking', icon: <MessageCircle size={15} /> },
];
const MOUTHS: { id: Mouth; label: string; src: string }[] = [
  { id: 'closed', label: 'Closed', src: mouthClosed },
  { id: 'A', label: 'A', src: mouthA },
  { id: 'E', label: 'E', src: mouthE },
  { id: 'I', label: 'I', src: mouthI },
  { id: 'O', label: 'O', src: mouthO },
  { id: 'U', label: 'U', src: mouthU },
];
const TALK_SEQ: Mouth[] = ['A', 'E', 'I', 'O', 'U', 'A'];
const WANDER = [
  { x: 0, y: 0 }, { x: 0, y: 0 }, { x: -11, y: 1 }, { x: 11, y: 1 },
  { x: -8, y: 6 }, { x: 8, y: 6 }, { x: 0, y: -3 }, { x: -5, y: 3 }, { x: 5, y: 3 },
];
const DEFAULT_SLIDERS = {
  pupilX: 0, pupilY: 0, browY: 0, eyelid: 0,
  sway: 1.0, breathing: 1.0, headMotion: 1.0, emotion: 1.0,
};
const BRAIN_DEFAULT = { mood: 0, energy: 0.75, affection: 0.3, attention: 0.5 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
// Summed sines at irrational-ish frequencies: never a perfect loop.
const noise = (t: number) => (
  Math.sin(t * 0.3713) + Math.sin(t * 0.9137 + 1.7) * 0.6 + Math.sin(t * 1.7311 + 4.1) * 0.35
) / 1.95;

interface Frame {
  irisScale: number; browY: number; browRotate: number; eyelid: number; blush: number;
  blink: number; gazeX: number; gazeY: number;
  headAngle: number; headNod: number; breath: number; hairAmp: number; hairPhase: number;
  mouth: Mouth; mouthSX: number; mouthSY: number; browExtra: number;
}
const FRAME0: Frame = {
  irisScale: 1, browY: 0, browRotate: 0, eyelid: 0, blush: 0, blink: 0,
  gazeX: 0, gazeY: 0, headAngle: 0, headNod: 0, breath: 0, hairAmp: 0, hairPhase: 0,
  mouth: 'closed', mouthSX: 1, mouthSY: 1, browExtra: 0,
};

interface MemoryEvent { label: string; at: number }
interface Snapshot {
  present: boolean; distance: string; pointerState: string; sudden: boolean;
  mood: number; energy: number; affection: number; attention: number;
  memory: MemoryEvent[]; now: number;
}

const layerStyle: React.CSSProperties = {
  position: 'absolute', inset: 0, width: '100%', height: '100%',
  objectFit: 'contain', pointerEvents: 'none', userSelect: 'none',
};

const EYES = [
  { id: 'eyeClipL', points: '512,938 555,916 640,918 680,946 664,988 608,1014 543,1006 516,972', top: 916, bottom: 1014, minX: 512, maxX: 680 },
  { id: 'eyeClipR', points: '838,932 878,894 958,870 1014,884 1016,936 974,970 894,978 848,956', top: 870, bottom: 978, minX: 838, maxX: 1016 },
];

// Left/right amounts differ slightly (~0.03) for natural asymmetry.
function Eyelids({ amountL, amountR }: { amountL: number; amountR: number }) {
  const amounts = [clamp(amountL, 0, 1), clamp(amountR, 0, 1)];
  return (
    <svg viewBox="0 0 1616 1584" preserveAspectRatio="none" style={layerStyle} aria-hidden="true">
      <defs>
        {EYES.map((e) => (
          <clipPath key={e.id} id={e.id}>
            <polygon points={e.points} />
          </clipPath>
        ))}
      </defs>
      {EYES.map((e, i) => {
        const a = amounts[i];
        if (a <= 0.005) return null;
        const edge = e.top + a * (e.bottom - e.top);
        const dip = 12 * clamp(a * 3, 0, 1);
        const midX = (e.minX + e.maxX) / 2;
        const lid = `M ${e.minX - 12} ${e.top - 24} L ${e.maxX + 12} ${e.top - 24} L ${e.maxX + 12} ${edge} Q ${midX} ${edge + dip * 2} ${e.minX - 12} ${edge} Z`;
        const lash = `M ${e.minX - 12} ${edge} Q ${midX} ${edge + dip * 2} ${e.maxX + 12} ${edge}`;
        return (
          <g key={e.id} clipPath={`url(#${e.id})`}>
            <path d={lid} fill="#f7d8be" />
            <path d={lash} fill="none" stroke="#2b211c" strokeWidth={7}
              strokeLinecap="round" opacity={clamp(a * 4, 0, 1)} />
          </g>
        );
      })}
    </svg>
  );
}

function Blush({ amount }: { amount: number }) {
  return (
    <svg viewBox="0 0 1616 1584" preserveAspectRatio="none" style={layerStyle} aria-hidden="true">
      <defs>
        <filter id="blushBlur" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="20" />
        </filter>
      </defs>
      <g filter="url(#blushBlur)" fill="#ff82a0" opacity={clamp(amount, 0, 1) * 0.28}>
        <ellipse cx={630} cy={1075} rx={70} ry={30} />
        <ellipse cx={955} cy={1032} rx={65} ry={28} />
      </g>
    </svg>
  );
}

const VERT_SRC = `
attribute vec2 aPos;
attribute vec2 aUv;
varying vec2 vUv;
uniform float uTime;
uniform float uHairAmp;
uniform float uHairPhase;
uniform float uBreath;
uniform float uHeadAngle;
uniform float uHeadNod;
uniform sampler2D uHairW;
uniform sampler2D uChestW;
uniform sampler2D uHeadW;
void main() {
  vUv = aUv;
  vec2 position = aPos;
  float imgX = aUv.x;
  float imgY = 1.0 - aUv.y;
  float hairW = texture2D(uHairW, aUv).r;
  float chestW = texture2D(uChestW, aUv).r;
  float headW = texture2D(uHeadW, aUv).r;
  // Face safety pin on top of the painted hair map.
  hairW *= smoothstep(1.0, 1.35, length(vec2((imgX - 0.50) / 0.21, (imgY - 0.62) / 0.18)));
  vec2 d = vec2(0.0);
  // Hair sway: tips move, roots and shoulders pinned by the map.
  d.x += sin(uTime * 0.95 + imgY * 4.0 + uHairPhase) * 0.006 * uHairAmp * hairW;
  d.y += cos(uTime * 0.8 + imgX * 2.0) * 0.002 * uHairAmp * hairW;
  // Chest breathing: center chest only.
  d.y += -0.0024 * uBreath * chestW;
  d.x += (imgX - 0.5) * 0.004 * uBreath * chestW;
  // Head micro-tilt about pivot (0.50, 0.80), plus nod.
  float a = uHeadAngle;
  d.x += -a * (imgY - 0.80) * headW;
  d.y += a * (imgX - 0.50) * headW;
  d.y += uHeadNod * 0.003 * headW;
  position.x += d.x * 2.0;
  position.y -= d.y * 2.0;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() {
  gl_FragColor = texture2D(uTex, vUv);
}
`;

interface Motion { hairAmp: number; hairPhase: number; breath: number; headAngle: number; headNod: number }

// Base artwork on a WebGL mesh, warped by three painted weight maps.
// If a weight texture fails to load, that motion stays 0 — never a broad warp.
function WarpedBase({ src, motion }: { src: string; motion: Motion }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    let disposed = false;
    try {
      const gl = canvas.getContext('webgl', {
        alpha: true, premultipliedAlpha: false, antialias: true,
      }) as WebGLRenderingContext | null;
      if (!gl) throw new Error('no webgl');

      const compile = (type: number, source: string) => {
        const sh = gl.createShader(type);
        if (!sh) throw new Error('shader');
        gl.shaderSource(sh, source);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('compile');
        return sh;
      };
      const prog = gl.createProgram();
      if (!prog) throw new Error('program');
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(prog);

      const SEG = 48;
      const verts: number[] = [];
      for (let j = 0; j <= SEG; j++) {
        for (let i = 0; i <= SEG; i++) {
          const u = i / SEG;
          const v = j / SEG;
          verts.push(u * 2 - 1, v * 2 - 1, u, v);
        }
      }
      const idx: number[] = [];
      for (let j = 0; j < SEG; j++) {
        for (let i = 0; i < SEG; i++) {
          const a = j * (SEG + 1) + i;
          const b = a + 1;
          const c = a + SEG + 1;
          const d2 = c + 1;
          idx.push(a, c, b, b, c, d2);
        }
      }
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      const aUv = gl.getAttribLocation(prog, 'aUv');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
      const uTime = gl.getUniformLocation(prog, 'uTime');
      const uHairAmp = gl.getUniformLocation(prog, 'uHairAmp');
      const uHairPhase = gl.getUniformLocation(prog, 'uHairPhase');
      const uBreath = gl.getUniformLocation(prog, 'uBreath');
      const uHeadAngle = gl.getUniformLocation(prog, 'uHeadAngle');
      const uHeadNod = gl.getUniformLocation(prog, 'uHeadNod');
      gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
      gl.uniform1i(gl.getUniformLocation(prog, 'uHairW'), 1);
      gl.uniform1i(gl.getUniformLocation(prog, 'uChestW'), 2);
      gl.uniform1i(gl.getUniformLocation(prog, 'uHeadW'), 3);

      const setupTex = (unit: number) => {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return tex;
      };

      const tex = setupTex(0);
      let texReady = false;
      const img = new Image();
      img.onload = () => {
        if (disposed) return;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        texReady = true;
      };
      img.onerror = () => { if (!disposed) setFailed(true); };
      img.src = src;

      // Weight maps start as one black (fully pinned) pixel each. A map
      // that fails to load leaves its motion at 0.
      const vertexTexUnits = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) as number;
      const ready = { hair: false, chest: false, head: false };
      const weightTexes: (WebGLTexture | null)[] = [];
      const loadWeight = (weightSrc: string, unit: number, key: keyof typeof ready) => {
        const wTex = setupTex(unit);
        weightTexes.push(wTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA,
          gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        const wImg = new Image();
        wImg.onload = () => {
          if (disposed || vertexTexUnits < 4) return;
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, wTex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wImg);
          ready[key] = true;
        };
        wImg.onerror = () => { ready[key] = false; };
        wImg.src = weightSrc;
      };
      loadWeight(hairWeightImg, 1, 'hair');
      loadWeight(chestWeightImg, 2, 'chest');
      loadWeight(headWeightImg, 3, 'head');

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, canvas.width, canvas.height);
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);

      const draw = (now: number) => {
        if (disposed) return;
        const m = motionRef.current;
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (texReady) {
          gl.uniform1f(uTime, now / 1000);
          gl.uniform1f(uHairAmp, ready.hair ? m.hairAmp : 0);
          gl.uniform1f(uHairPhase, m.hairPhase);
          gl.uniform1f(uBreath, ready.chest ? m.breath : 0);
          gl.uniform1f(uHeadAngle, ready.head ? m.headAngle : 0);
          gl.uniform1f(uHeadNod, ready.head ? m.headNod : 0);
          gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
        }
        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        ro.disconnect();
        gl.deleteBuffer(vbo);
        gl.deleteBuffer(ibo);
        gl.deleteTexture(tex);
        weightTexes.forEach((t) => gl.deleteTexture(t));
        gl.deleteProgram(prog);
      };
    } catch {
      setFailed(true);
      return () => { disposed = true; cancelAnimationFrame(raf); };
    }
  }, [src]);

  if (failed) {
    return <img src={src} alt="Layered bust companion character" draggable={false} style={layerStyle} />;
  }
  return (
    <canvas ref={canvasRef} role="img" aria-label="Layered bust companion character"
      style={{ ...layerStyle, display: 'block' }} />
  );
}

export default function App() {
  const [expression, setExpression] = useState<ExprName>('Neutral');
  const [mode, setMode] = useState<Mode>('Idle');
  const [manualMouth, setManualMouth] = useState<Mouth | null>(null);
  const [follow, setFollow] = useState(true);
  const [naturalIdle, setNaturalIdle] = useState(true);
  const [autoBlink, setAutoBlink] = useState(true);
  const [sliders, setSliders] = useState({ ...DEFAULT_SLIDERS });
  const [stageW, setStageW] = useState(640);
  const [frame, setFrame] = useState<Frame>(FRAME0);
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    present: false, distance: 'Away', pointerState: 'Away', sudden: false,
    ...BRAIN_DEFAULT,
    memory: [{ label: 'Session started', at: performance.now() }],
    now: performance.now(),
  }));

  const stageRef = useRef<HTMLDivElement>(null);
  const blinkStartRef = useRef(-Infinity);
  const brainRef = useRef({ ...BRAIN_DEFAULT });
  const memoryRef = useRef<MemoryEvent[]>([{ label: 'Session started', at: performance.now() }]);
  const lastEventRef = useRef<Record<string, number>>({});
  const pointerRef = useRef({
    present: false, hasBeen: false, gazeX: 0, gazeY: 0, dist: 99,
    speed: 0, lastMoveAt: 0, lastX: 0, lastY: 0, lastAt: 0,
    absentSince: 0, longSilenceFlagged: false,
  });
  const simRef = useRef({
    // blended preset params
    irisScale: 1, browY: 0, browRotate: 0, eyelid: 0, blush: 0, mouthSX: 1, mouthSY: 1,
    idleAmp: 1, lastExpr: 'Neutral' as ExprName, lastMode: 'Idle' as Mode,
    // gaze saccades
    gazeX: 0, gazeY: 0, fromX: 0, fromY: 0, toX: 0, toY: 0,
    saccadeStart: 0, saccadeDur: 75, holdUntil: 0, microAt: Infinity,
    lastBaseX: 0, lastBaseY: 0, lookAwayUntil: 0, forceGazeAt: 0, searchSide: 1,
    // head spring + bursts
    headAngle: 0, headVel: 0, burstTarget: 0, burstUntil: 0, nextBurstAt: 5000,
    hairPhase: 0, hairAmpSmooth: 0,
    // breathing
    breathStart: 0, breathPeriod: 4100,
    // talking / listening
    talkPhase: 'inhale' as 'inhale' | 'phrase' | 'pause', talkPhaseStart: 0,
    talkMouth: 'closed' as Mouth, talkIdx: 0, nextMouthAt: 0, phraseEndsAt: 0, talkBreath: 0,
    talkPauseDur: 700,
    nextNodAt: 0, nodStart: -Infinity, nextBackchannelAt: 0, backchannelUntil: 0,
    // perception reactions
    suddenUntil: 0, browRaiseUntil: 0, microHappyUntil: 0, blushPulse: 0,
    lastSnapshotAt: 0,
  });
  const settingsRef = useRef({ expression, mode, manualMouth, follow, naturalIdle, autoBlink, sliders });
  settingsRef.current = { expression, mode, manualMouth, follow, naturalIdle, autoBlink, sliders };

  const pushMemory = (label: string, throttleMs = 0) => {
    const now = performance.now();
    if (throttleMs && now - (lastEventRef.current[label] ?? -Infinity) < throttleMs) return;
    lastEventRef.current[label] = now;
    memoryRef.current = [...memoryRef.current.slice(-11), { label, at: now }];
  };
  const triggerBlink = () => { blinkStartRef.current = performance.now(); };

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth || 640));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Simulated perception: the pointer stands in for the user.
  useEffect(() => {
    const setAbsent = (now: number) => {
      const p = pointerRef.current;
      if (!p.present) return;
      p.present = false;
      p.absentSince = now;
      p.longSilenceFlagged = false;
    };
    const onMove = (e: PointerEvent) => {
      const el = stageRef.current;
      if (!el) return;
      const now = performance.now();
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.62;
      const inside = e.clientX >= r.left && e.clientX <= r.right
        && e.clientY >= r.top && e.clientY <= r.bottom;
      const p = pointerRef.current;
      if (p.lastAt > 0) {
        const dt = Math.max(1, now - p.lastAt) / 1000;
        const inst = Math.hypot(e.clientX - p.lastX, e.clientY - p.lastY) / dt;
        p.speed = lerp(p.speed, inst, 0.5);
      }
      p.lastX = e.clientX; p.lastY = e.clientY; p.lastAt = now; p.lastMoveAt = now;
      if (!inside) { setAbsent(now); return; }
      p.gazeX = clamp((e.clientX - cx) / (r.width * 0.55), -1, 1) * 12;
      p.gazeY = clamp((e.clientY - cy) / (r.height * 0.55), -1, 1) * 8;
      p.dist = Math.hypot(e.clientX - cx, e.clientY - cy) / (r.width * 0.5);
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
      // Sudden movement: glance at the pointer, brows up for 600ms.
      if (p.speed > 1400 && now > simRef.current.suddenUntil) {
        simRef.current.suddenUntil = now + 900;
        simRef.current.browRaiseUntil = now + 600;
        simRef.current.forceGazeAt = now;
        simRef.current.lookAwayUntil = 0;
        brainRef.current.attention = clamp(brainRef.current.attention + 0.15, 0, 1);
        pushMemory('Sudden movement', 3000);
      }
    };
    const onLeave = () => setAbsent(performance.now());
    window.addEventListener('pointermove', onMove);
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Irregular auto blink: 2.2–5.5s, occasional double.
  useEffect(() => {
    if (!autoBlink) return;
    let alive = true;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (!alive) return;
        triggerBlink();
        if (Math.random() < 0.22) {
          window.setTimeout(() => { if (alive) triggerBlink(); }, 380);
        }
        schedule();
      }, rand(2200, 5500));
    };
    schedule();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [autoBlink]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const sim = simRef.current;
    sim.breathStart = last;
    sim.nextBurstAt = last + rand(4000, 9000);

    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const dtS = dt / 1000;
      const t = now / 1000;
      const s = settingsRef.current;
      const p = pointerRef.current;
      const brain = brainRef.current;
      const absent = p.hasBeen && !p.present;
      const absentFor = absent ? now - p.absentSince : 0;

      // ---- brain ----
      const moodTarget = VALENCE[s.expression] * 0.55;
      brain.mood = lerp(brain.mood, moodTarget, 1 - Math.exp(-dt / 4000));
      if (absent) brain.energy -= dtS * (absentFor > 8000 ? 0.02 : 0.008);
      else if (p.present) brain.energy += dtS * 0.004;
      if (s.expression === 'Happy') brain.affection += dtS * 0.01;
      if (s.expression === 'Annoyed') brain.affection -= dtS * 0.008;
      if (s.mode === 'Talking') brain.affection += dtS * 0.006;
      const pointerMoving = p.present && now - p.lastMoveAt < 1000 && p.speed > 30;
      const attentionTarget = s.mode === 'Listening' ? 0.92
        : s.mode === 'Talking' ? 0.75
        : pointerMoving ? 0.8
        : p.present ? 0.55 : 0.15;
      brain.attention = lerp(brain.attention, attentionTarget, 1 - Math.exp(-dt / 1200));
      brain.energy = clamp(brain.energy, 0.05, 1);
      brain.affection = clamp(brain.affection, 0, 1);
      brain.mood = clamp(brain.mood, -1, 1);
      if (absentFor > 8000 && !p.longSilenceFlagged) {
        p.longSilenceFlagged = true;
        brain.energy = clamp(brain.energy - 0.08, 0.05, 1);
        pushMemory('Long silence');
      }

      // ---- mode entry ----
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
        sim.forceGazeAt = now + 60; // iris offset changes by saccade
      }

      sim.idleAmp = lerp(sim.idleAmp, s.naturalIdle ? 1 : 0, 1 - Math.exp(-dt / 220));
      const idleAmp = sim.idleAmp;
      const modeAmp = s.mode === 'Idle' ? idleAmp : Math.max(idleAmp, 0.7);

      // ---- emotion blend, per-parameter rates ----
      const preset = PRESETS[s.expression];
      const micro = now < sim.microHappyUntil ? 0.55 : 0;
      const eff = (key: 'irisX' | 'irisY' | 'irisScale' | 'browY' | 'browRotate' | 'eyelid' | 'mouthSX' | 'mouthSY' | 'blush') =>
        lerp(preset[key], PRESETS.Happy[key], micro);
      const inten = s.sliders.emotion;
      const lowEnergyLid = Math.max(0, 0.45 - brain.energy) * 0.5;
      const absentLid = absentFor > 8000 ? 0.18 : 0;
      const targets = {
        irisScale: 1 + (eff('irisScale') - 1) * inten,
        browY: eff('browY') * inten - brain.mood * 2.5,
        browRotate: eff('browRotate') * inten,
        eyelid: clamp(eff('eyelid') * inten - brain.mood * 0.03 + lowEnergyLid + absentLid, 0, 1),
        mouthSX: 1 + (eff('mouthSX') - 1) * inten,
        mouthSY: 1 + (eff('mouthSY') - 1) * inten,
        blush: clamp(eff('blush') * inten, 0, 1),
      };
      const taus = { eyelid: 60, mouthSX: 140, mouthSY: 140, browY: 230, browRotate: 230, blush: 450, irisScale: 180 };
      (Object.keys(taus) as (keyof typeof taus)[]).forEach((key) => {
        sim[key] = lerp(sim[key], targets[key], 1 - Math.exp(-dt / taus[key]));
      });
      const presetIrisX = eff('irisX') * inten;
      const presetIrisY = eff('irisY') * inten;

      // ---- gaze saccades ----
      const userBase = s.follow && p.present ? { x: p.gazeX, y: p.gazeY } : { x: 0, y: 0 };
      const chooseBase = (): { x: number; y: number; away: boolean } => {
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
        sim.fromX = sim.gazeX; sim.fromY = sim.gazeY;
        sim.toX = clamp(baseX + presetIrisX + s.sliders.pupilX, -22, 22);
        sim.toY = clamp(baseY + presetIrisY + s.sliders.pupilY, -16, 16);
        sim.lastBaseX = baseX; sim.lastBaseY = baseY;
        sim.saccadeStart = now;
        sim.saccadeDur = rand(60, 90);
        sim.holdUntil = now + holdMs;
        sim.microAt = Math.random() < 0.35 ? now + holdMs * rand(0.4, 0.7) : Infinity;
        const dist = Math.hypot(sim.toX - sim.fromX, sim.toY - sim.fromY);
        if (s.autoBlink && dist > 6 && Math.random() < 0.18) triggerBlink();
      };
      const holdFor = () => (s.mode === 'Listening' ? rand(1200, 2500)
        : s.mode === 'Talking' ? rand(900, 1800) : rand(800, 2500));
      const mouseMoved = s.follow && p.present && now >= sim.lookAwayUntil
        && Math.hypot(p.gazeX - sim.lastBaseX, p.gazeY - sim.lastBaseY) > 7
        && now - sim.saccadeStart > 400;
      if ((sim.forceGazeAt > 0 && now >= sim.forceGazeAt) || now >= sim.holdUntil || mouseMoved) {
        sim.forceGazeAt = 0;
        const base = chooseBase();
        const hold = holdFor();
        if (base.away) sim.lookAwayUntil = now + hold;
        startSaccade(base.x, base.y, hold);
      } else if (now >= sim.microAt) {
        // Microsaccade: tiny jump, hold continues.
        sim.microAt = Infinity;
        sim.fromX = sim.gazeX; sim.fromY = sim.gazeY;
        sim.toX = clamp(sim.toX + rand(-1.6, 1.6), -22, 22);
        sim.toY = clamp(sim.toY + rand(-1.2, 1.2), -16, 16);
        sim.saccadeStart = now;
        sim.saccadeDur = 50;
        sim.holdUntil += 300;
      }
      const st = clamp((now - sim.saccadeStart) / sim.saccadeDur, 0, 1);
      const back = 1.2; // tiny overshoot, then settle
      const ease = 1 + (back + 1) * Math.pow(st - 1, 3) + back * Math.pow(st - 1, 2);
      sim.gazeX = lerp(sim.fromX, sim.toX, ease);
      sim.gazeY = lerp(sim.fromY, sim.toY, ease);

      // ---- head spring with noise + tilt bursts ----
      if (now >= sim.nextBurstAt) {
        sim.burstTarget = rand(0.02, 0.035) * (Math.random() < 0.5 ? -1 : 1);
        sim.burstUntil = now + rand(800, 1600);
        sim.nextBurstAt = now + rand(4000, 9000);
      }
      const burst = now < sim.burstUntil ? sim.burstTarget : 0;
      const headTarget = (noise(t * 0.5) * 0.012 + burst + noise(t * 0.23 + 9) * 0.006)
        * s.sliders.headMotion * modeAmp;
      const stiffness = 28;
      const damping = 7; // underdamped: slight overshoot and settle
      sim.headVel += (stiffness * (headTarget - sim.headAngle) - damping * sim.headVel) * dtS;
      sim.headAngle += sim.headVel * dtS;

      // ---- breathing: variable period, inhale faster, short pause ----
      let breathPhase = (now - sim.breathStart) / sim.breathPeriod;
      if (breathPhase >= 1) {
        sim.breathStart = now;
        sim.breathPeriod = rand(3600, 4600);
        breathPhase = 0;
      }
      const naturalBreath = breathPhase < 0.38 ? smooth(breathPhase / 0.38)
        : breathPhase < 0.85 ? 1 - smooth((breathPhase - 0.38) / 0.47)
        : 0;

      // ---- talking / listening behaviour ----
      let mouth: Mouth = s.manualMouth ?? preset.mouth;
      let mouthSX = s.manualMouth ? 1 : sim.mouthSX;
      let mouthSY = s.manualMouth ? 1 : sim.mouthSY;
      let nod = noise(t * 0.41 + 3) * 0.08 * idleAmp;
      let browExtra = 0;
      if (now < sim.browRaiseUntil) {
        browExtra -= 6 * clamp((sim.browRaiseUntil - now) / 600, 0, 1);
      }
      if (s.mode === 'Talking') {
        const phaseFor = now - sim.talkPhaseStart;
        if (sim.talkPhase === 'inhale') {
          sim.talkMouth = 'closed';
          sim.talkBreath = smooth(phaseFor / 450);
          if (phaseFor >= 450) {
            sim.talkPhase = 'phrase';
            sim.talkPhaseStart = now;
            sim.phraseEndsAt = now + rand(1400, 2200);
            sim.nextMouthAt = now;
          }
        } else if (sim.talkPhase === 'phrase') {
          sim.talkBreath = lerp(sim.talkBreath, 0.45, 1 - Math.exp(-dt / 600));
          if (now >= sim.nextMouthAt) {
            sim.talkMouth = TALK_SEQ[sim.talkIdx % TALK_SEQ.length];
            sim.talkIdx += 1;
            sim.nextMouthAt = now + rand(120, 170);
          }
          if (now >= sim.phraseEndsAt) {
            sim.talkPhase = 'pause';
            sim.talkPhaseStart = now;
            sim.talkPauseDur = rand(500, 900);
            sim.talkMouth = 'closed';
            triggerBlink(); // blink at phrase end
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
        mouthSY = sim.talkPhase === 'phrase'
          ? 0.92 + 0.16 * Math.abs(Math.sin(now / 90)) : 1; // jaw bob
        nod += noise(t * 0.9 + 5) * 0.15;
      } else if (s.mode === 'Listening') {
        if (now >= sim.nextNodAt) {
          sim.nodStart = now;
          sim.nextNodAt = now + rand(2500, 5000);
        }
        const nodFor = now - sim.nodStart;
        const nodPulse = nodFor >= 0 && nodFor < 650 ? Math.sin(Math.PI * nodFor / 650) : 0;
        nod += nodPulse * 0.9;
        browExtra += -2 - 1.5 * nodPulse; // brow micro-raise
        if (now >= sim.nextBackchannelAt) {
          sim.backchannelUntil = now + 250;
          sim.nextBackchannelAt = now + rand(3000, 6000);
        }
        if (now < sim.backchannelUntil) {
          mouth = 'U';
          mouthSX = 0.9; mouthSY = 0.9;
        }
      }
      const breath = Math.max(
        naturalBreath * idleAmp * (s.mode === 'Listening' ? 1.1 : 1),
        s.mode === 'Talking' ? sim.talkBreath : 0,
      ) * s.sliders.breathing;

      // ---- hair: phase drift, amplitude lags head movement ----
      sim.hairPhase += dtS * (0.12 + noise(t * 0.31) * 0.1) - sim.headVel * dtS * 1.5;
      const hairTarget = s.sliders.sway * idleAmp
        * (1 + Math.min(1.2, Math.abs(sim.headVel) * 18));
      sim.hairAmpSmooth = lerp(sim.hairAmpSmooth, hairTarget, 1 - Math.exp(-dt / 350));

      sim.blushPulse *= Math.exp(-dt / 600);

      // ---- blink envelope ----
      const bt = now - blinkStartRef.current;
      let blink = 0;
      if (bt >= 0 && bt < 80) blink = bt / 80;
      else if (bt >= 80 && bt < 150) blink = 1;
      else if (bt >= 150 && bt < 270) blink = 1 - (bt - 150) / 120;
      blink = blink * blink * (3 - 2 * blink);

      setFrame({
        irisScale: sim.irisScale, browY: sim.browY, browRotate: sim.browRotate,
        eyelid: sim.eyelid, blush: clamp(sim.blush + sim.blushPulse * 0.35, 0, 1),
        blink, gazeX: sim.gazeX, gazeY: sim.gazeY,
        headAngle: sim.headAngle,
        headNod: clamp(nod * s.sliders.headMotion, -1, 1),
        breath, hairAmp: sim.hairAmpSmooth, hairPhase: sim.hairPhase,
        mouth, mouthSX, mouthSY, browExtra,
      });

      // Perception + brain panel refresh, about 4 times per second.
      if (now - sim.lastSnapshotAt >= 250) {
        sim.lastSnapshotAt = now;
        setSnapshot({
          present: p.present,
          distance: !p.present ? 'Away' : p.dist < 0.55 ? 'Near' : p.dist < 1.1 ? 'Medium' : 'Far',
          pointerState: !p.present ? 'Away' : pointerMoving ? 'Moving' : 'Still',
          sudden: now < sim.suddenUntil,
          mood: brain.mood, energy: brain.energy,
          affection: brain.affection, attention: brain.attention,
          memory: memoryRef.current.slice(-4).reverse(),
          now,
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scale = stageW / 1616;
  const px = (v: number) => v * scale;

  // Eyelids follow gaze height; left/right differ by ~0.03.
  const gazeLid = frame.gazeY > 0 ? frame.gazeY * 0.008 : frame.gazeY * 0.005;
  const eyelidBase = clamp(frame.eyelid + sliders.eyelid + gazeLid, 0, 1);
  const eyelidL = Math.max(clamp(eyelidBase + 0.015, 0, 1), frame.blink);
  const eyelidR = Math.max(clamp(eyelidBase - 0.015, 0, 1), frame.blink);
  const browY = frame.browY + sliders.browY + frame.browExtra;

  const status = mode !== 'Idle' ? mode
    : frame.blink > 0.35 ? 'Blinking'
    : follow ? 'Following mouse'
    : naturalIdle ? 'Idle' : 'Manual';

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
  const pickMouth = (m: Mouth) => { setManualMouth(m); setMode('Idle'); };
  const clickCharacter = () => {
    const brain = brainRef.current;
    brain.attention = clamp(brain.attention + 0.2, 0, 1);
    brain.affection = clamp(brain.affection + 0.04, 0, 1);
    brain.energy = clamp(brain.energy + 0.03, 0, 1);
    simRef.current.blushPulse = 1;
    triggerBlink();
    pushMemory('Character clicked', 2000);
  };
  const reset = () => {
    setExpression('Neutral');
    setMode('Idle');
    setManualMouth(null);
    setFollow(true); setNaturalIdle(true); setAutoBlink(true);
    setSliders({ ...DEFAULT_SLIDERS });
    brainRef.current = { ...BRAIN_DEFAULT };
    memoryRef.current = [{ label: 'Reset', at: performance.now() }];
    const sim = simRef.current;
    sim.gazeX = 0; sim.gazeY = 0; sim.fromX = 0; sim.fromY = 0; sim.toX = 0; sim.toY = 0;
    sim.headAngle = 0; sim.headVel = 0; sim.blushPulse = 0; sim.microHappyUntil = 0;
    sim.forceGazeAt = performance.now();
  };

  const toggles: { label: string; icon: React.ReactNode; value: boolean; set: (v: boolean) => void }[] = [
    { label: 'Follow mouse', icon: <MousePointer2 size={16} />, value: follow, set: setFollow },
    { label: 'Natural Idle', icon: <Waves size={16} />, value: naturalIdle, set: setNaturalIdle },
    { label: 'Auto blink', icon: <Eye size={16} />, value: autoBlink, set: setAutoBlink },
  ];

  const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  const sliderDefs: { key: keyof typeof sliders; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
    { key: 'pupilX', label: 'Pupil X', min: -14, max: 14, step: 1, fmt: signed },
    { key: 'pupilY', label: 'Pupil Y', min: -9, max: 9, step: 1, fmt: signed },
    { key: 'browY', label: 'Brow Y', min: -20, max: 12, step: 1, fmt: signed },
    { key: 'eyelid', label: 'Eyelid', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'sway', label: 'Hair sway', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'breathing', label: 'Breathing (chest only)', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'headMotion', label: 'Head motion', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'emotion', label: 'Emotion intensity', min: 0, max: 1.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  ];

  const relTime = (at: number) => {
    const sec = Math.max(0, Math.round((snapshot.now - at) / 1000));
    if (sec < 3) return 'just now';
    if (sec < 60) return `${sec}s ago`;
    return `${Math.floor(sec / 60)}m ago`;
  };

  const meters: { label: string; value: number; display: string; centered?: boolean }[] = [
    { label: 'Mood', value: snapshot.mood, display: snapshot.mood.toFixed(2), centered: true },
    { label: 'Energy', value: snapshot.energy, display: `${Math.round(snapshot.energy * 100)}%` },
    { label: 'Affection', value: snapshot.affection, display: `${Math.round(snapshot.affection * 100)}%` },
    { label: 'Attention', value: snapshot.attention, display: `${Math.round(snapshot.attention * 100)}%` },
  ];
  const perceptionRows: [string, string][] = [
    ['User present', snapshot.present ? 'Yes' : 'No'],
    ['Distance', snapshot.distance],
    ['Pointer', snapshot.pointerState],
    ['Sudden movement', snapshot.sudden ? 'Yes' : 'No'],
  ];

  const sectionHead = 'mono mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-[var(--muted)]';

  return (
    <div data-safe-area-inset-root className="overflow-x-clip text-[var(--ink)]"
      style={{ boxSizing: 'border-box', paddingTop: 'var(--safe-area-inset-top)', minHeight: '100dvh', background: 'var(--bg)' }}>
      <div className="mx-auto max-w-[1440px] px-4 pb-5 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <p className="mono text-xs uppercase tracking-[0.22em] text-[var(--muted)]">Companion Rig Tester</p>
          <p className="mono text-xs uppercase tracking-[0.18em] text-[var(--muted)]">
            mouth {frame.mouth} · eyelid {Math.round(eyelidBase * 100)}%
          </p>
        </header>

        <main className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_384px]">
          <section aria-label="Character stage"
            className="relative overflow-hidden rounded-[28px] border border-[var(--line)] px-3 py-3 sm:px-4"
            style={{ background: 'radial-gradient(ellipse 75% 62% at 50% 42%, #33254d 0%, #241b38 52%, var(--stage) 100%)' }}>
            <div className="pointer-events-none absolute inset-0 opacity-[0.1]"
              style={{ backgroundImage: 'radial-gradient(circle, #cbb8ff 1px, transparent 1px)', backgroundSize: '26px 26px' }} />
            <div className="absolute left-4 top-4 z-10 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-full border border-[var(--line)] bg-black/45 px-3.5 py-1.5 backdrop-blur-sm">
              <h1 className="text-sm font-semibold leading-none">{expression}</h1>
              <span className="mono flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[var(--mint)]">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--mint)]" />
                {status}
              </span>
            </div>
            <div className="relative mx-auto touch-none select-none"
              style={{
                aspectRatio: '1616 / 1584',
                width: 'min(100%, calc((100vh - 170px) * 1.02))',
                maxHeight: 'calc(100vh - 170px)',
              }} ref={stageRef} onPointerDown={clickCharacter}>
              {/* Static wrapper: shoulders, arms, and body stay locked still */}
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                {/* 1 intact base artwork, warped by hair/chest/head weight maps */}
                <WarpedBase src={baseImg} motion={{
                  hairAmp: frame.hairAmp, hairPhase: frame.hairPhase,
                  breath: frame.breath, headAngle: frame.headAngle, headNod: frame.headNod,
                }} />
                {/* Feature group follows the head warp so features stay aligned */}
                <div style={{
                  position: 'absolute', inset: 0, pointerEvents: 'none',
                  transformOrigin: '50% 80%',
                  transform: `rotate(${(frame.headAngle * 180) / Math.PI}deg) translateY(${px(frame.headNod * 5)}px)`,
                }}>
                  {/* 2 blush */}
                  <Blush amount={frame.blush} />
                  {/* 3–4 irises (saccade gaze) */}
                  <img src={irisLeft} alt="" draggable={false} style={{
                    ...layerStyle, transformOrigin: '37.25% 60.73%',
                    transform: `translate(${px(frame.gazeX)}px, ${px(frame.gazeY)}px) scale(${frame.irisScale})`,
                  }} />
                  <img src={irisRight} alt="" draggable={false} style={{
                    ...layerStyle, transformOrigin: '57.55% 58.08%',
                    transform: `translate(${px(frame.gazeX)}px, ${px(frame.gazeY)}px) scale(${frame.irisScale})`,
                  }} />
                  {/* 5 eyelids, clipped to the eye polygons */}
                  <Eyelids amountL={eyelidL} amountR={eyelidR} />
                  {/* 6 brow */}
                  <img src={browImg} alt="" draggable={false} style={{
                    ...layerStyle, transformOrigin: '54.77% 53.91%',
                    transform: `translateY(${px(browY)}px) rotate(${frame.browRotate}deg)`,
                  }} />
                  {/* 7 exactly one mouth */}
                  {MOUTHS.filter((m) => m.id === frame.mouth).map((m) => (
                    <img key={m.id} src={m.src} alt="" draggable={false} style={{
                      ...layerStyle, transformOrigin: '50.12% 72.10%',
                      transform: `scale(${frame.mouthSX}, ${frame.mouthSY})`,
                    }} />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section aria-label="Rig controls"
            className="rounded-[28px] border border-[var(--line)] bg-[var(--panel)] p-5 lg:max-h-[calc(100dvh-110px)] lg:overflow-y-auto">
            <h2 className={sectionHead}><Sparkles size={14} /> Expression</h2>
            <div className="grid grid-cols-3 gap-2">
              {EXPRESSIONS.map((name) => (
                <button key={name} type="button" onClick={() => pickExpression(name)}
                  aria-pressed={expression === name}
                  className={`min-h-[48px] rounded-2xl px-2 text-[15px] font-semibold transition-colors ${
                    expression === name
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[var(--panel-2)] text-[var(--ink)] hover:bg-[#322654]'}`}>
                  {name}
                </button>
              ))}
            </div>
            <h3 className="mono mb-3 mt-5 text-xs uppercase tracking-[0.22em] text-[var(--muted)]">Mouth shape</h3>
            <div className="grid grid-cols-[1.7fr_repeat(5,1fr)] gap-2">
              {MOUTHS.map((m) => (
                <button key={m.id} type="button" onClick={() => pickMouth(m.id)}
                  aria-pressed={mode === 'Idle' && frame.mouth === m.id}
                  className={`min-h-[48px] rounded-2xl px-1 text-[13px] font-semibold transition-colors sm:text-sm ${
                    mode === 'Idle' && frame.mouth === m.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[var(--panel-2)] text-[var(--ink)] hover:bg-[#322654]'}`}>
                  {m.label}
                </button>
              ))}
            </div>

            <h2 className={`${sectionHead} mt-7`}><MessageCircle size={14} /> Mode</h2>
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[var(--panel-2)] p-1" role="group" aria-label="Mode">
              {MODES.map((m) => (
                <button key={m.id} type="button" onClick={() => pickMode(m.id)}
                  aria-pressed={mode === m.id}
                  className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-1 text-sm font-semibold transition-colors ${
                    mode === m.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--ink)] hover:bg-[#322654]'}`}>
                  {m.icon}{m.id}
                </button>
              ))}
            </div>

            <h2 className={`${sectionHead} mt-7`}><Waves size={14} /> Natural Idle</h2>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              {toggles.map((tg) => (
                <button key={tg.label} type="button" role="switch" aria-checked={tg.value}
                  onClick={() => tg.set(!tg.value)}
                  className="flex min-h-[52px] items-center justify-between gap-2 rounded-2xl bg-[var(--panel-2)] px-3.5 text-left">
                  <span className="flex items-center gap-2 text-sm font-medium">{tg.icon}{tg.label}</span>
                  <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${tg.value ? 'bg-[var(--accent)]' : 'bg-[#453763]'}`}>
                    <span className="absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all"
                      style={{ left: tg.value ? 24 : 4 }} />
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-2">
              {sliderDefs.map((d) => {
                const v = sliders[d.key];
                const fill = ((v - d.min) / (d.max - d.min)) * 100;
                return (
                  <label key={d.key} className="block py-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">{d.label}</span>
                      <span className="mono text-xs text-[var(--muted)]">{d.fmt(v)}</span>
                    </span>
                    <input type="range" aria-label={d.label} min={d.min} max={d.max} step={d.step} value={v}
                      style={{ ['--fill' as string]: `${fill}%` }}
                      onChange={(e) => setSliders((s) => ({ ...s, [d.key]: Number(e.target.value) }))} />
                  </label>
                );
              })}
            </div>

            <h2 className={`${sectionHead} mt-7`}><Eye size={14} /> Simulated perception</h2>
            <div className="grid grid-cols-2 gap-2">
              {perceptionRows.map(([label, value]) => (
                <div key={label} className="rounded-2xl bg-[var(--panel-2)] px-3.5 py-2.5">
                  <p className="mono text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">{label}</p>
                  <p className="mt-0.5 text-[15px] font-semibold">{value}</p>
                </div>
              ))}
            </div>

            <h2 className={`${sectionHead} mt-7`}><Brain size={14} /> Brain and Memory</h2>
            <div>
              {meters.map((m) => (
                <div key={m.label} className="py-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{m.label}</span>
                    <span className="mono text-xs text-[var(--muted)]">{m.display}</span>
                  </div>
                  <div className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-[#3a2f55]">
                    {m.centered ? (
                      <>
                        <span className="absolute left-1/2 top-0 h-full w-px bg-[var(--muted)] opacity-60" />
                        <span className="absolute top-0 h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                          style={{
                            left: m.value >= 0 ? '50%' : `${50 + m.value * 50}%`,
                            width: `${Math.abs(m.value) * 50}%`,
                          }} />
                      </>
                    ) : (
                      <span className="absolute left-0 top-0 h-full rounded-full bg-[var(--mint)] transition-all duration-300"
                        style={{ width: `${clamp(m.value, 0, 1) * 100}%` }} />
                    )}
                  </div>
                </div>
              ))}
            </div>
            <h3 className="mono mb-2 mt-4 text-xs uppercase tracking-[0.22em] text-[var(--muted)]">Memory</h3>
            {snapshot.memory.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No events yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {snapshot.memory.map((ev, i) => (
                  <li key={`${ev.at}-${i}`} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-sm [overflow-wrap:anywhere]">{ev.label}</span>
                    <span className="mono shrink-0 text-xs text-[var(--muted)]">{relTime(ev.at)}</span>
                  </li>
                ))}
              </ul>
            )}

            <button type="button" onClick={reset}
              className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-transparent text-[15px] font-semibold transition-colors hover:bg-[var(--panel-2)]">
              <RotateCcw size={17} /> Reset rig
            </button>
          </section>
        </main>
      </div>
    </div>
  );
}
