import { useEffect, useRef, useState } from 'react';
import {
  INITIAL_TRACKER_STATE,
  mapFaceLandmarks,
  type FaceTrackerState,
} from './faceMapper';
import type { PerceptionEvent, PerceptionInput } from './types';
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
  };
};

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
      });
    } catch {
      return await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 2,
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
) {
  const [status, setStatus] = useState<FaceTrackerStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [facePresent, setFacePresent] = useState(false);

  const localPerceptionRef = useRef<PerceptionInput | null>(null);
  const perceptionRef = outPerceptionRef ?? localPerceptionRef;
  const stateRef = useRef<FaceTrackerState>(INITIAL_TRACKER_STATE);
  const waveRef = useRef<WaveTrackerState>(INITIAL_WAVE_STATE);
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;

  useEffect(() => {
    if (!enabled) {
      perceptionRef.current = null;
      stateRef.current = INITIAL_TRACKER_STATE;
      waveRef.current = INITIAL_WAVE_STATE;
      setFacePresent(false);
      setStatus('idle');
      setError(null);
      return;
    }

    let cancelled = false;
    let timer = 0;
    let lastTimestamp = 0;
    let tickCount = 0;
    let handLandmarker: HandLandmarkerInstance | null = null;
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

              if (handLandmarker && tickCount % 2 === 0) {
                const handResult = handLandmarker.detectForVideo(video, ts + 0.5);
                const wave = updateWaveDetector(handResult.landmarks ?? [], waveRef.current, now);
                waveRef.current = wave.nextState;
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
    };
  }, [enabled, videoRef, perceptionRef]);

  return { status, error, facePresent, perceptionRef };
}
