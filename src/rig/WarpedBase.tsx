import { useEffect, useRef, useState } from 'react';
import { RIG_ASSETS } from './types';

export interface Motion {
  hairAmp: number;
  hairPhase: number;
  breath: number;
  headAngle: number;
  headNod: number;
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
  hairW *= smoothstep(1.0, 1.35, length(vec2((imgX - 0.50) / 0.21, (imgY - 0.62) / 0.18)));
  vec2 d = vec2(0.0);
  d.x += sin(uTime * 0.95 + imgY * 4.0 + uHairPhase) * 0.006 * uHairAmp * hairW;
  d.y += cos(uTime * 0.8 + imgX * 2.0) * 0.002 * uHairAmp * hairW;
  d.y += -0.0024 * uBreath * chestW;
  d.x += (imgX - 0.5) * 0.004 * uBreath * chestW;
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

const stageImgStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  pointerEvents: 'none',
  userSelect: 'none',
  display: 'block',
};

export function WarpedBase({ motion }: { motion: Motion }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rafHost = canvas.ownerDocument.defaultView ?? window;
    let raf = 0;
    let disposed = false;

    try {
      const gl = canvas.getContext('webgl', {
        alpha: true,
        premultipliedAlpha: false,
        antialias: true,
      });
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
          idx.push(a, c, b, b, c, c + 1);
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
      img.onerror = () => {
        if (!disposed) setFailed(true);
      };
      img.src = RIG_ASSETS.baseImg;

      const vertexTexUnits = Number(gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) ?? 0);
      const ready = { hair: false, chest: false, head: false };
      const weightTexes: (WebGLTexture | null)[] = [];
      const loadWeight = (weightSrc: string, unit: number, key: keyof typeof ready) => {
        const wTex = setupTex(unit);
        weightTexes.push(wTex);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          1,
          1,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array([0, 0, 0, 255]),
        );
        const wImg = new Image();
        wImg.onload = () => {
          if (disposed || vertexTexUnits < 4) return;
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, wTex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wImg);
          ready[key] = true;
        };
        wImg.onerror = () => {
          ready[key] = false;
        };
        wImg.src = weightSrc;
      };
      loadWeight(RIG_ASSETS.hairWeightImg, 1, 'hair');
      loadWeight(RIG_ASSETS.chestWeightImg, 2, 'chest');
      loadWeight(RIG_ASSETS.headWeightImg, 3, 'head');

      const resize = () => {
        const dpr = Math.min(rafHost.devicePixelRatio || 1, 2);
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
        raf = rafHost.requestAnimationFrame(draw);
      };
      raf = rafHost.requestAnimationFrame(draw);

      return () => {
        disposed = true;
        rafHost.cancelAnimationFrame(raf);
        ro.disconnect();
        gl.deleteBuffer(vbo);
        gl.deleteBuffer(ibo);
        gl.deleteTexture(tex);
        weightTexes.forEach((t) => gl.deleteTexture(t));
        gl.deleteProgram(prog);
      };
    } catch {
      setFailed(true);
      return () => {
        disposed = true;
        rafHost.cancelAnimationFrame(raf);
      };
    }
  }, []);

  if (failed) {
    return (
      <img
        src={RIG_ASSETS.baseImg}
        alt="Layered bust companion character"
        draggable={false}
        style={stageImgStyle}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Layered bust companion character"
      style={stageImgStyle}
    />
  );
}
