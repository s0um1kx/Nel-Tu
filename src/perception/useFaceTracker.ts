import { useEffect, useRef, useState } from 'react';
import {
  INITIAL_TRACKER_STATE,
  mapFaceLandmarks,
  type FaceTrackerState,
} from './faceMapper';
import type { PerceptionEvent, PerceptionInput } from './types';

export type FaceTrackerStatus = 'idle' | 'loading' | 'ready' | 'error';

const WASM_BASE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type FaceLandmarkerInstance = {
  detectForVideo(video: HTMLVideoElement, timestamp: number): {
    faceLandmarks?: { x: number; y: number; z?: number }[][];
  };
  close?: () => void;
};

let cachedLandmarkerPromise: Promise<FaceLandmarkerInstance> | null = null;

async function getFaceLandmarker(): Promise<FaceLandmarkerInstance> {
  if (cachedLandmarkerPromise) return cachedLandmarkerPromise;
  cachedLandmarkerPromise = (async () => {
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE_URL);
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
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;

  useEffect(() => {
    if (!enabled) {
      perceptionRef.current = null;
      stateRef.current = INITIAL_TRACKER_STATE;
      setFacePresent(false);
      setStatus('idle');
      setError(null);
      return;
    }

    let cancelled = false;
    let timer = 0;
    let lastTimestamp = 0;
    setStatus('loading');
    setError(null);

    const start = async () => {
      try {
        const landmarker = await getFaceLandmarker();
        if (cancelled) return;
        setStatus('ready');

        const step = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0) {
            const now = performance.now();
            const ts = Math.max(now, lastTimestamp + 1);
            lastTimestamp = ts;
            try {
              const result = landmarker.detectForVideo(video, ts);
              const mapped = mapFaceLandmarks(result.faceLandmarks ?? [], stateRef.current, now);
              stateRef.current = mapped.nextState;
              perceptionRef.current = mapped.perception;
              setFacePresent(mapped.perception.present);
              if (mapped.events.length > 0) {
                onEventsRef.current(mapped.events);
              }
            } catch {
              // Skip transient video frame decode hiccups without killing tracker.
            }
          }
          timer = window.setTimeout(step, 55);
        };

        step();
      } catch {
        if (cancelled) return;
        setStatus('error');
        setError('Could not load MediaPipe face tracker. Check internet access for model download.');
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
