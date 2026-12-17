import type { LandmarkPoint } from './faceMapper';
import {
  INITIAL_SIGNALS,
  type DistanceBand,
  type HandGestureKind,
  type PresenceEvent,
  type PresenceEventType,
  type SmoothedSignals,
} from './types.ts';

export interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

export interface RawPerceptionFrame {
  faceLandmarks: readonly (readonly LandmarkPoint[])[];
  faceBlendshapes?: readonly (readonly BlendshapeCategory[])[];
  handLandmarks?: readonly (readonly LandmarkPoint[])[];
  waved?: boolean;
  meanLuma?: number;
}

export interface PresenceDetectorState {
  lastAt: number;
  signals: SmoothedSignals;
  hasEntered: boolean;
  absentSince: number;
  lastSeenAt: number;
  prevCenterX: number;
  prevCenterY: number;
  eyesClosedSince: number;
  lookAwaySince: number;
  lookedAwayFired: boolean;
  cameCloseSince: number;
  wasNear: boolean;
  smileSince: number;
  laughSince: number;
  tiredSince: number;
  fingerHeartSince: number;
  thumbsUpSince: number;
  secondFaceSince: number;
  secondFaceActive: boolean;
  enteredSince: number;
  cooldowns: Partial<Record<PresenceEventType, number>>;
}

export const INITIAL_PRESENCE_STATE: PresenceDetectorState = {
  lastAt: 0,
  signals: INITIAL_SIGNALS,
  hasEntered: false,
  absentSince: 0,
  lastSeenAt: 0,
  prevCenterX: 0.5,
  prevCenterY: 0.45,
  eyesClosedSince: 0,
  lookAwaySince: 0,
  lookedAwayFired: false,
  cameCloseSince: 0,
  wasNear: false,
  smileSince: 0,
  laughSince: 0,
  tiredSince: 0,
  fingerHeartSince: 0,
  thumbsUpSince: 0,
  secondFaceSince: 0,
  secondFaceActive: false,
  enteredSince: 0,
  cooldowns: {},
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist2d = (a: LandmarkPoint, b: LandmarkPoint) => Math.hypot(a.x - b.x, a.y - b.y);

function blendshapeMap(cats: readonly BlendshapeCategory[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!cats) return out;
  for (const c of cats) {
    out[c.categoryName] = c.score;
  }
  return out;
}

export function estimateHeadPose(landmarks: readonly LandmarkPoint[]): { yaw: number; pitch: number } {
  const nose = landmarks[1];
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const browMid = landmarks[168];
  const upperLip = landmarks[13];
  if (!nose || !leftEye || !rightEye) return { yaw: 0, pitch: 0 };

  const eyeSpan = Math.max(0.02, Math.abs(rightEye.x - leftEye.x));
  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const yaw = clamp(((nose.x - eyeMidX) / eyeSpan) * 1.8, -1, 1);

  if (!browMid || !upperLip) return { yaw, pitch: 0 };
  const faceSpanY = Math.max(0.02, upperLip.y - browMid.y);
  const relY = (nose.y - browMid.y) / faceSpanY;
  const pitch = clamp((relY - 0.62) * 2.2, -1, 1);
  return { yaw, pitch };
}

export function detectStaticHandGesture(
  handLandmarks: readonly (readonly LandmarkPoint[])[],
): HandGestureKind {
  if (handLandmarks.length === 0) return 'none';
  const h = handLandmarks[0];
  const wrist = h[0];
  const thumbMcp = h[2];
  const thumbTip = h[4];
  const indexMcp = h[5];
  const indexPip = h[6];
  const indexTip = h[8];
  const middlePip = h[10];
  const middleTip = h[12];
  const ringPip = h[14];
  const ringTip = h[16];
  const pinkyPip = h[18];
  const pinkyTip = h[20];
  if (!wrist || !thumbMcp || !thumbTip || !indexMcp || !indexPip || !indexTip) return 'none';

  const palmSize = Math.max(0.04, dist2d(wrist, indexMcp));

  // Korean finger heart: thumb tip and index tip cross or pinch near each other while other fingers curl.
  const pinchRatio = dist2d(thumbTip, indexTip) / palmSize;
  const othersCurled =
    (!middlePip || !middleTip || middleTip.y > middlePip.y - 0.01) &&
    (!ringPip || !ringTip || ringTip.y > ringPip.y - 0.01) &&
    (!pinkyPip || !pinkyTip || pinkyTip.y > pinkyPip.y - 0.01);
  if (pinchRatio < 0.42 && thumbTip.y < wrist.y && indexTip.y < wrist.y && othersCurled) {
    return 'finger_heart';
  }

  // Thumbs up: thumb tip clearly raised above thumb MCP and wrist while fingers fold toward palm.
  const thumbUp = thumbTip.y < thumbMcp.y - palmSize * 0.45 && thumbTip.y < indexMcp.y;
  const fingersFolded =
    dist2d(indexTip, wrist) < dist2d(indexPip, wrist) * 1.15 &&
    (!middleTip || !middlePip || dist2d(middleTip, wrist) < dist2d(middlePip, wrist) * 1.15);
  if (thumbUp && fingersFolded) {
    return 'thumbs_up';
  }

  return 'none';
}

function classifyDistance(span: number): DistanceBand {
  if (span > 0.34) return 'near';
  if (span > 0.16) return 'medium';
  return 'far';
}

export function updatePresenceSignals(
  frame: RawPerceptionFrame,
  prev: PresenceDetectorState,
  now: number,
): {
  signals: SmoothedSignals;
  nextState: PresenceDetectorState;
  events: PresenceEvent[];
} {
  const dt = prev.lastAt > 0 ? clamp(now - prev.lastAt, 16, 250) : 55;
  const alpha = 1 - Math.exp(-dt / 450);
  const events: PresenceEvent[] = [];
  const cooldowns = { ...prev.cooldowns };

  const canFire = (type: PresenceEventType, cooldownMs: number) =>
    now >= (cooldowns[type] ?? 0) && !(cooldowns[type] && now - cooldowns[type]! < cooldownMs);

  const emit = (
    type: PresenceEventType,
    confidence: number,
    startedAt: number,
    intensity: number,
    cooldownMs: number,
    context: Record<string, string | number | boolean> = {},
  ) => {
    if (now < (cooldowns[type] ?? 0)) return;
    cooldowns[type] = now + cooldownMs;
    events.push({
      type,
      confidence: clamp(confidence, 0, 1),
      startedAt,
      durationMs: Math.max(0, now - startedAt),
      intensity: clamp(intensity, 0, 1),
      context,
    });
  };

  const handLandmarks = frame.handLandmarks ?? [];
  const handPresent = handLandmarks.length > 0;
  const staticGesture = detectStaticHandGesture(handLandmarks);
  const handGesture: HandGestureKind = frame.waved ? 'wave' : staticGesture;

  const faces = frame.faceLandmarks;
  const lightingDark = typeof frame.meanLuma === 'number' ? frame.meanLuma < 0.16 : prev.signals.lightingDark;

  if (faces.length === 0) {
    const missingFor = prev.hasEntered ? now - prev.lastSeenAt : 0;
    const stillPresent = prev.signals.facePresent && missingFor < 700;

    if (prev.signals.facePresent && !stillPresent) {
      emit('user_left', 0.9, prev.lastSeenAt, 0.7, 2000);
    }

    const absentSince = prev.signals.facePresent && !stillPresent ? now : prev.absentSince;
    const signals: SmoothedSignals = {
      ...prev.signals,
      facePresent: stillPresent,
      absenceDurationMs: stillPresent || !prev.hasEntered ? 0 : now - absentSince,
      handPresent,
      handGesture,
      secondPerson: false,
      lightingDark,
      confidence: stillPresent ? prev.signals.confidence * 0.85 : 0,
    };

    return {
      signals,
      nextState: {
        ...prev,
        lastAt: now,
        signals,
        absentSince,
        enteredSince: 0,
        smileSince: 0,
        laughSince: 0,
        tiredSince: 0,
        fingerHeartSince: 0,
        thumbsUpSince: 0,
        secondFaceSince: 0,
        secondFaceActive: false,
        cooldowns,
      },
      events,
    };
  }

  // Pick largest face as primary.
  let bestIdx = 0;
  let bestSpan = 0;
  let bestCx = 0.5;
  let bestCy = 0.45;
  for (let i = 0; i < faces.length; i++) {
    const pts = faces[i];
    if (pts.length === 0) continue;
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const span = maxX - minX;
    if (span >= bestSpan) {
      bestSpan = span;
      bestIdx = i;
      bestCx = (minX + maxX) / 2;
      bestCy = (minY + maxY) / 2;
    }
  }

  const primary = faces[bestIdx];
  const pose = estimateHeadPose(primary);
  const bs = blendshapeMap(frame.faceBlendshapes?.[bestIdx]);

  const rawSmile =
    typeof bs.mouthSmileLeft === 'number' && typeof bs.mouthSmileRight === 'number'
      ? (bs.mouthSmileLeft + bs.mouthSmileRight) / 2
      : 0;
  const rawMouthOpen = typeof bs.jawOpen === 'number' ? bs.jawOpen : 0;
  const rawEyesClosed =
    typeof bs.eyeBlinkLeft === 'number' && typeof bs.eyeBlinkRight === 'number'
      ? (bs.eyeBlinkLeft + bs.eyeBlinkRight) / 2
      : 0;

  const headYaw = prev.signals.headYaw + (pose.yaw - prev.signals.headYaw) * alpha;
  const headPitch = prev.signals.headPitch + (pose.pitch - prev.signals.headPitch) * alpha;
  const smileScore = prev.signals.smileScore + (rawSmile - prev.signals.smileScore) * alpha;
  const mouthOpen = prev.signals.mouthOpen + (rawMouthOpen - prev.signals.mouthOpen) * alpha;
  const gazeAtCamera = Math.abs(headYaw) < 0.34 && Math.abs(headPitch) < 0.34;
  const distance = classifyDistance(bestSpan);

  const eyesClosedSince =
    rawEyesClosed > 0.55 ? (prev.eyesClosedSince || now) : 0;
  const eyesClosedDurationMs = eyesClosedSince ? now - eyesClosedSince : 0;

  const rawTired =
    (rawEyesClosed > 0.38 ? 0.55 : 0) +
    (rawMouthOpen > 0.45 && rawSmile < 0.2 ? 0.45 : 0) +
    (eyesClosedDurationMs > 1200 ? 0.35 : 0);
  const tiredScore = clamp(
    prev.signals.tiredScore + (clamp(rawTired, 0, 1) - prev.signals.tiredScore) * (alpha * 0.65),
    0,
    1,
  );
  const confidence = clamp(prev.signals.confidence + (0.92 - prev.signals.confidence) * alpha, 0, 1);

  const enteredSince = prev.signals.facePresent ? prev.enteredSince || now : now;
  let hasEntered = prev.hasEntered;
  if (!hasEntered && now - enteredSince >= 200) {
    hasEntered = true;
    emit('user_entered', confidence, enteredSince, 0.85, 60000);
  } else if (hasEntered && !prev.signals.facePresent && prev.absentSince > 0) {
    const awayMs = now - prev.absentSince;
    if (awayMs >= 2000) {
      emit('user_returned', confidence, now, clamp(awayMs / 60000, 0.3, 1), 3000, {
        absenceDurationMs: awayMs,
      });
    }
  }

  // Sudden movement check before smoothing erases it.
  const jump = Math.hypot(bestCx - prev.prevCenterX, bestCy - prev.prevCenterY);
  if (prev.signals.facePresent && dt < 220 && jump > 0.12) {
    emit('user_sudden_movement', 0.85, now, clamp(jump * 4, 0.5, 1), 3000);
  }

  // Sustained smile and laughing.
  const laughSince =
    smileScore >= 0.45 && mouthOpen >= 0.35 ? (prev.laughSince || now) : 0;
  const smileSince = smileScore >= 0.42 ? (prev.smileSince || now) : 0;
  if (laughSince && now - laughSince >= 450 && canFire('user_laughing', 15000)) {
    emit('user_laughing', confidence, laughSince, smileScore, 15000);
  } else if (smileSince && now - smileSince >= 450) {
    emit('user_smiled', confidence, smileSince, smileScore, 12000);
  }

  // Sustained tiredness.
  const tiredSince = tiredScore >= 0.5 ? (prev.tiredSince || now) : 0;
  if (tiredSince && now - tiredSince >= 2000) {
    emit('user_tired', confidence, tiredSince, tiredScore, 30000);
  }

  // Look away / looked back.
  let lookAwaySince = !gazeAtCamera ? (prev.lookAwaySince || now) : 0;
  let lookedAwayFired = prev.lookedAwayFired;
  if (lookAwaySince && !lookedAwayFired && now - lookAwaySince >= 6000) {
    lookedAwayFired = true;
    emit('user_looked_away_long', confidence, lookAwaySince, 0.7, 30000);
  }
  if (gazeAtCamera && lookedAwayFired) {
    lookedAwayFired = false;
    lookAwaySince = 0;
    emit('user_looked_back', confidence, now, 0.65, 5000);
  }

  // Proximity transitions.
  const cameCloseSince = distance === 'near' ? (prev.cameCloseSince || now) : 0;
  let wasNear = prev.wasNear;
  if (cameCloseSince && !wasNear && now - cameCloseSince >= 450) {
    wasNear = true;
    emit('user_came_close', confidence, cameCloseSince, 0.85, 8000);
  } else if (wasNear && distance !== 'near') {
    wasNear = false;
    emit('user_moved_away', confidence, now, 0.5, 5000);
  }

  // Gestures.
  if (frame.waved) {
    emit('user_waved', 0.92, now, 0.9, 6000);
  }
  const fingerHeartSince =
    staticGesture === 'finger_heart' ? (prev.fingerHeartSince || now) : 0;
  if (fingerHeartSince && now - fingerHeartSince >= 280) {
    emit('user_finger_heart', 0.88, fingerHeartSince, 0.95, 5000);
  }
  const thumbsUpSince = staticGesture === 'thumbs_up' ? (prev.thumbsUpSince || now) : 0;
  if (thumbsUpSince && now - thumbsUpSince >= 280) {
    emit('user_thumbs_up', 0.86, thumbsUpSince, 0.8, 5000);
  }

  // Second person.
  const secondFaceSince = faces.length >= 2 ? (prev.secondFaceSince || now) : 0;
  let secondFaceActive = prev.secondFaceActive;
  if (secondFaceSince && !secondFaceActive && now - secondFaceSince >= 350) {
    secondFaceActive = true;
    emit('second_person_entered', 0.88, secondFaceSince, 0.9, 10000);
  } else if (faces.length < 2) {
    secondFaceActive = false;
  }

  const signals: SmoothedSignals = {
    facePresent: true,
    absenceDurationMs: 0,
    distance,
    headYaw,
    headPitch,
    gazeAtCamera,
    smileScore,
    mouthOpen,
    eyesClosedDurationMs,
    tiredScore,
    handPresent,
    handGesture,
    secondPerson: faces.length >= 2,
    lightingDark,
    confidence,
  };

  return {
    signals,
    nextState: {
      lastAt: now,
      signals,
      hasEntered,
      absentSince: 0,
      lastSeenAt: now,
      prevCenterX: bestCx,
      prevCenterY: bestCy,
      eyesClosedSince,
      lookAwaySince,
      lookedAwayFired,
      cameCloseSince,
      wasNear,
      smileSince,
      laughSince,
      tiredSince,
      fingerHeartSince,
      thumbsUpSince,
      secondFaceSince,
      secondFaceActive,
      enteredSince,
      cooldowns,
    },
    events,
  };
}
