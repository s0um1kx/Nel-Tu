import { useEffect, useRef, useState } from 'react';
import type { LandmarkPoint } from './faceMapper';
import {
  INITIAL_TRACKER_STATE,
  mapFaceLandmarks,
  type FaceTrackerState,
} from './faceMapper';
import {
  INITIAL_PRESENCE_STATE,
  updatePresenceSignals,
  type PresenceDetectorState,
} from './presenceSignals';
import {
  INITIAL_SIGNALS,
  type PerceptionEvent,
  type PerceptionInput,
  type PresenceEvent,
  type SmoothedSignals,
} from './types';
import {
  INITIAL_WAVE_STATE,
  updateWaveDetector,
  type WaveTrackerState,
} from './waveDetector';

export type FaceTrackerStatus = 'idle' | 'loading' | 'ready' | 'error';

const LOCAL_WASM_URL = '/mediapipe/wasm';
const CDN_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

type FaceLandmarkerInstance = {
  detectForVideo(video: HTMLVideoElement, timestamp: number): {
    faceLandmarks?: { x: number; y: number; z?: number }[][];
    faceBlendshapes?: { categories?: { categoryName: string; score: number }[] }[];
  };
};

function sampleMeanLuma(video: HTMLVideoElement, canvas: HTMLCanvasElement): number | undefined {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  }
  return pixels > 0 ? sum / pixels : undefined;
}

type HandLandmarkerInstance = {
  detectForVideo(video: HTMLVideoElement, timestamp: number): {
    landmarks?: { x: number; y: number; z?: number }[][];
  };
};

let cachedLandmarkerPromise: Promise<FaceLandmarkerInstance> | null = null;
let cachedHandPromise: Promise<HandLandmarkerInstance | null> | null = null;

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err instanceof Event) return 'Failed to load MediaPipe WASM script.';
  return String(err);
}

async function resolveVisionFileset(vision: typeof import('@mediapipe/tasks-vision')) {
  try {
    const probe = await fetch(`${LOCAL_WASM_URL}/vision_wasm_internal.js`, { method: 'HEAD' });
    if (probe.ok) {
      return await vision.FilesetResolver.forVisionTasks(LOCAL_WASM_URL);
    }
  } catch {
    // Fall back to CDN if local WASM route is unavailable.
  }
  return await vision.FilesetResolver.forVisionTasks(CDN_WASM_URL);
}

async function getFaceLandmarker(): Promise<FaceLandmarkerInstance> {
  if (cachedLandmarkerPromise) return cachedLandmarkerPromise;
  cachedLandmarkerPromise = (async () => {
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await resolveVisionFileset(vision);
    try {
      return await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numFaces: 2,
        outputFaceBlendshapes: true,
      });
    } catch {
      return await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 2,
        outputFaceBlendshapes: true,
      });
    }
  })().catch((err) => {
    cachedLandmarkerPromise = null;
    throw err;
  });
  return cachedLandmarkerPromise;
}

// Hand wave detection is optional; a failed model load never blocks face tracking.
async function getHandLandmarker(): Promise<HandLandmarkerInstance | null> {
  if (cachedHandPromise) return cachedHandPromise;
  cachedHandPromise = (async () => {
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await resolveVisionFileset(vision);
    try {
      return await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
      });
    } catch {
      return await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
      });
    }
  })().catch(() => {
    cachedHandPromise = null;
    return null;
  });
  return cachedHandPromise;
}

export function useFaceTracker(
  videoRef: React.MutableRefObject<HTMLVideoElement | null>,
  enabled: boolean,
  onEvents: (events: PerceptionEvent[]) => void,
  outPerceptionRef?: React.MutableRefObject<PerceptionInput | null>,
  onPresenceEvents?: (events: PresenceEvent[]) => void,
) {
  const [status, setStatus] = useState<FaceTrackerStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [facePresent, setFacePresent] = useState(false);
  const [signals, setSignals] = useState<SmoothedSignals>(INITIAL_SIGNALS);

  const localPerceptionRef = useRef<PerceptionInput | null>(null);
  const perceptionRef = outPerceptionRef ?? localPerceptionRef;
  const signalsRef = useRef<SmoothedSignals>(INITIAL_SIGNALS);
  const stateRef = useRef<FaceTrackerState>(INITIAL_TRACKER_STATE);
  const presenceRef = useRef<PresenceDetectorState>(INITIAL_PRESENCE_STATE);
  const waveRef = useRef<WaveTrackerState>(INITIAL_WAVE_STATE);
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;
  const onPresenceEventsRef = useRef(onPresenceEvents);
  onPresenceEventsRef.current = onPresenceEvents;

  useEffect(() => {
    if (!enabled) {
      perceptionRef.current = null;
      signalsRef.current = INITIAL_SIGNALS;
      stateRef.current = INITIAL_TRACKER_STATE;
      presenceRef.current = INITIAL_PRESENCE_STATE;
      waveRef.current = INITIAL_WAVE_STATE;
      setFacePresent(false);
      setSignals(INITIAL_SIGNALS);
      setStatus('idle');
      setError(null);
      return;
    }

    let cancelled = false;
    let timer = 0;
    let lastTimestamp = 0;
    let lastSignalUiAt = 0;
    let tickCount = 0;
    let lastHandLandmarks: readonly (readonly LandmarkPoint[])[] = [];
    let lastMeanLuma: number | undefined;
    let handLandmarker: HandLandmarkerInstance | null = null;
    const lumaCanvas = document.createElement('canvas');
    lumaCanvas.width = 16;
    lumaCanvas.height = 12;
    setStatus('loading');
    setError(null);

    const start = async () => {
      try {
        const landmarker = await getFaceLandmarker();
        if (cancelled) return;
        setStatus('ready');

        void getHandLandmarker().then((hl) => {
          if (!cancelled) handLandmarker = hl;
        });

        const step = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0) {
            const now = performance.now();
            const ts = Math.max(now, lastTimestamp + 1);
            lastTimestamp = ts;
            tickCount += 1;
            try {
              const result = landmarker.detectForVideo(video, ts);
              const mapped = mapFaceLandmarks(result.faceLandmarks ?? [], stateRef.current, now);
              stateRef.current = mapped.nextState;
              const events = [...mapped.events];

              let wavedThisTick = false;
              if (handLandmarker && tickCount % 2 === 0) {
                const handResult = handLandmarker.detectForVideo(video, ts + 0.5);
                lastHandLandmarks = handResult.landmarks ?? [];
                const wave = updateWaveDetector(lastHandLandmarks, waveRef.current, now);
                waveRef.current = wave.nextState;
                wavedThisTick = wave.waved;
                if (wave.waved) {
                  events.push({
                    event: 'hand_wave',
                    face_position: [0.5, 0.45],
                    looking_at_screen: true,
                    second_person: mapped.perception.secondPerson,
                    hand_wave: true,
                    at: now,
                  });
                }
                mapped.perception.waving = wave.waved;
              }

              if (tickCount % 9 === 1) {
                lastMeanLuma = sampleMeanLuma(video, lumaCanvas);
              }

              const blendshapes = (result.faceBlendshapes ?? []).map((b) => b.categories ?? []);
              const presence = updatePresenceSignals(
                {
                  faceLandmarks: result.faceLandmarks ?? [],
                  faceBlendshapes: blendshapes,
                  handLandmarks: lastHandLandmarks,
                  waved: wavedThisTick,
                  meanLuma: lastMeanLuma,
                },
                presenceRef.current,
                now,
              );
              presenceRef.current = presence.nextState;
              signalsRef.current = presence.signals;
              if (now - lastSignalUiAt >= 250) {
                lastSignalUiAt = now;
                setSignals(presence.signals);
              }
              if (presence.events.length > 0 && onPresenceEventsRef.current) {
                onPresenceEventsRef.current(presence.events);
              }

              perceptionRef.current = mapped.perception;
              setFacePresent(mapped.perception.present);
              if (events.length > 0) {
                onEventsRef.current(events);
              }
            } catch {
              // Skip transient video frame decode hiccups without killing tracker.
            }
          }
          timer = window.setTimeout(step, 55);
        };

        step();
      } catch (err) {
        if (cancelled) return;
        const detail = formatError(err);
        console.error('[Nel-Tu] Face tracker load failed:', err);
        setStatus('error');
        setError(`Face tracker failed: ${detail}`);
      }
    };

    void start();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      perceptionRef.current = null;
      signalsRef.current = INITIAL_SIGNALS;
    };
  }, [enabled, videoRef, perceptionRef]);

  return { status, error, facePresent, perceptionRef, signals, signalsRef };
}
