import { useEffect, useState } from 'react';
import { Blush, Brows, Eyelids, MouthStack, stageLayerStyle } from './FaceOverlays';
import { WarpedBase } from './WarpedBase';
import { RIG_ASSETS, clamp, type Frame } from './types';

interface CompanionStageProps {
  stageRef?: React.MutableRefObject<HTMLDivElement | null>;
  frame: Frame;
  eyelidTrim: number;
  browYTrim: number;
  onInteract: () => void;
  compact?: boolean;
}

export function CompanionStage({
  stageRef,
  frame,
  eyelidTrim,
  browYTrim,
  onInteract,
  compact = false,
}: CompanionStageProps) {
  const [localEl, setLocalEl] = useState<HTMLDivElement | null>(null);
  const [stageW, setStageW] = useState(compact ? 340 : 640);

  const setRef = (node: HTMLDivElement | null) => {
    setLocalEl(node);
    if (stageRef) {
      stageRef.current = node;
    }
  };

  useEffect(() => {
    if (!localEl) return;
    setStageW(localEl.clientWidth || (compact ? 340 : 640));
    const ro = new ResizeObserver(() => {
      setStageW(localEl.clientWidth || (compact ? 340 : 640));
    });
    ro.observe(localEl);
    return () => ro.disconnect();
  }, [localEl, compact]);

  const scale = stageW / 1616;
  const px = (v: number) => v * scale;

  const gazeLid = frame.gazeY > 0 ? frame.gazeY * 0.006 : frame.gazeY * 0.004;
  const eyelidBase = clamp(frame.eyelid + eyelidTrim + gazeLid, 0, 1);
  const eyelidL = Math.max(clamp(eyelidBase + 0.015, 0, 1), frame.blink);
  const eyelidR = Math.max(clamp(eyelidBase - 0.015, 0, 1), frame.blink);
  const browY = frame.browY + browYTrim + frame.browExtra;

  return (
    <div
      ref={setRef}
      onPointerDown={onInteract}
      className="relative mx-auto cursor-pointer touch-none select-none"
      style={{
        aspectRatio: '1616 / 1584',
        width: compact ? 'min(100%, 100vh)' : 'min(100%, calc((100dvh - 132px) * 1.02))',
        maxHeight: compact ? '100%' : 'calc(100dvh - 132px)',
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
          <Brows
            y={browY}
            leftRotate={frame.browLeftRotate}
            rightRotate={frame.browRightRotate}
          />
          <MouthStack active={frame.mouth} scaleX={frame.mouthSX} scaleY={frame.mouthSY} />
        </div>
      </div>
    </div>
  );
}
