import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraState } from './types';

function describeMediaError(err: unknown): { reason: 'denied' | 'unavailable'; message: string } {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return { reason: 'denied', message: 'Camera permission was blocked in browser settings.' };
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return { reason: 'unavailable', message: 'No webcam device was found on this computer.' };
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return { reason: 'unavailable', message: 'Webcam is already in use by another app.' };
    }
  }
  return { reason: 'unavailable', message: 'Could not start webcam stream.' };
}

export function useCameraFeed() {
  const [camera, setCamera] = useState<CameraState>({ kind: 'off' });
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const disableCamera = useCallback(() => {
    stopStream();
    setCamera({ kind: 'off' });
  }, [stopStream]);

  const enableCamera = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCamera({
        kind: 'error',
        reason: 'unavailable',
        message: 'This browser context does not expose webcam capture.',
      });
      return;
    }

    stopStream();
    setCamera({ kind: 'requesting' });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const label = track?.label || 'Local webcam';
      if (track) {
        track.onended = () => {
          streamRef.current = null;
          setCamera({ kind: 'off' });
        };
      }
      setCamera({ kind: 'active', stream, label });
    } catch (err) {
      stopStream();
      const parsed = describeMediaError(err);
      setCamera({ kind: 'error', ...parsed });
    }
  }, [stopStream]);

  useEffect(() => stopStream, [stopStream]);

  return { camera, enableCamera, disableCamera };
}
