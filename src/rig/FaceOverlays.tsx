import { MOUTHS, type Mouth, clamp, lerp } from './types';

export const stageLayerStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  pointerEvents: 'none',
  userSelect: 'none',
};

const EYES = [
  {
    id: 'eyeClipL',
    points: '514,938 556,918 638,920 678,948 662,986 608,1010 544,1002 518,970',
    top: 918,
    bottom: 1010,
    minX: 514,
    maxX: 678,
    tiltDeg: 5,
  },
  {
    id: 'eyeClipR',
    points: '840,932 880,896 958,874 1012,888 1014,934 972,968 896,974 850,954',
    top: 874,
    bottom: 974,
    minX: 840,
    maxX: 1014,
    tiltDeg: -6,
  },
];

// Keep the closed lash inside the eye clip so full blinks and Sleepy never turn into blank skin ovals.
export function Eyelids({ amountL, amountR }: { amountL: number; amountR: number }) {
  const amounts = [clamp(amountL, 0, 1), clamp(amountR, 0, 1)];
  return (
    <svg viewBox="0 0 1616 1584" preserveAspectRatio="none" style={stageLayerStyle} aria-hidden="true">
      <defs>
        <linearGradient id="lidShade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#dfb28b" />
          <stop offset="65%" stopColor="#f0c7a4" />
          <stop offset="100%" stopColor="#f7d8be" />
        </linearGradient>
        {EYES.map((e) => (
          <clipPath key={e.id} id={e.id}>
            <polygon points={e.points} />
          </clipPath>
        ))}
      </defs>
      {EYES.map((e, i) => {
        const a = amounts[i];
        if (a <= 0.005) return null;
        const maxEdge = e.bottom - 18;
        const edge = e.top + a * (maxEdge - e.top);
        const midX = (e.minX + e.maxX) / 2;
        const closedBlend = clamp((a - 0.65) / 0.35, 0, 1);
        const arch = lerp(7 * clamp(a * 2.5, 0, 1), -8, closedBlend);
        const outerTilt = i === 0 ? 5 : -5;
        const yLeft = edge + (i === 0 ? 0 : outerTilt * closedBlend);
        const yRight = edge + (i === 0 ? outerTilt * closedBlend : 0);
        const lid = `M ${e.minX - 16} ${e.top - 28} L ${e.maxX + 16} ${e.top - 28} L ${e.maxX + 16} ${yRight} Q ${midX} ${edge + arch} ${e.minX - 16} ${yLeft} Z`;
        const lash = `M ${e.minX - 10} ${yLeft} Q ${midX} ${edge + arch} ${e.maxX + 10} ${yRight}`;
        const creaseY = edge - 14;
        const crease = `M ${e.minX + 12} ${creaseY} Q ${midX} ${creaseY - 6} ${e.maxX - 12} ${creaseY}`;
        return (
          <g key={e.id} clipPath={`url(#${e.id})`}>
            <path d={lid} fill="url(#lidShade)" />
            {a > 0.25 && (
              <path
                d={crease}
                fill="none"
                stroke="#b88461"
                strokeWidth={2.5}
                strokeLinecap="round"
                opacity={clamp((a - 0.25) * 1.4, 0, 0.55)}
              />
            )}
            <path
              d={lash}
              fill="none"
              stroke="#241b17"
              strokeWidth={8.5}
              strokeLinecap="round"
              opacity={clamp(a * 4, 0, 1)}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function Blush({ amount }: { amount: number }) {
  return (
    <svg viewBox="0 0 1616 1584" preserveAspectRatio="none" style={stageLayerStyle} aria-hidden="true">
      <defs>
        <filter id="blushBlur" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="20" />
        </filter>
      </defs>
      <g filter="url(#blushBlur)" fill="#ff7fa0" opacity={clamp(amount, 0, 1) * 0.28}>
        <ellipse cx={630} cy={1075} rx={70} ry={30} />
        <ellipse cx={955} cy={1032} rx={65} ry={28} />
      </g>
    </svg>
  );
}

// Keep all six mouth PNGs mounted so lip-sync swaps never flash a broken or loading frame.
export function MouthStack({
  active,
  scaleX,
  scaleY,
}: {
  active: Mouth;
  scaleX: number;
  scaleY: number;
}) {
  return (
    <>
      {MOUTHS.map((m) => (
        <img
          key={m.id}
          src={m.src}
          alt=""
          draggable={false}
          decoding="sync"
          style={{
            ...stageLayerStyle,
            opacity: active === m.id ? 1 : 0,
            transformOrigin: '50.12% 72.10%',
            transform: `scale(${scaleX}, ${scaleY})`,
          }}
        />
      ))}
    </>
  );
}

// Tapered cel-shaded brows matching the base linework and hair palette; left brow clips under the skull teeth.
export function Brows({
  y,
  leftRotate,
  rightRotate,
}: {
  y: number;
  leftRotate: number;
  rightRotate: number;
}) {
  return (
    <svg viewBox="0 0 1616 1584" preserveAspectRatio="none" style={stageLayerStyle} aria-hidden="true">
      <defs>
        <linearGradient id="browTeal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#35998e" />
          <stop offset="55%" stopColor="#1e756c" />
          <stop offset="100%" stopColor="#134e48" />
        </linearGradient>
        <clipPath id="browClipL">
          <path d="M 495 892 L 545 896 L 582 904 L 618 898 L 656 890 L 692 885 L 692 965 L 495 965 Z" />
        </clipPath>
      </defs>

      <g clipPath="url(#browClipL)">
        <g transform={`translate(0 ${y}) rotate(${leftRotate} 596 907)`}>
          <path
            d="M 522 907 C 556 899, 608 898, 666 909 C 612 908, 560 908, 522 907 Z"
            fill="url(#browTeal)"
            stroke="#20281b"
            strokeWidth={3.2}
            strokeLinejoin="round"
          />
          <path
            d="M 538 905 C 568 900, 610 900, 650 906"
            fill="none"
            stroke="#5fc0b4"
            strokeWidth={1.6}
            strokeLinecap="round"
            opacity={0.55}
          />
        </g>
      </g>

      <g transform={`translate(0 ${y}) rotate(${rightRotate} 886 846)`}>
        <path
          d="M 812 882 C 842 848, 896 824, 964 822 C 912 835, 862 854, 822 883 C 816 885, 811 884, 812 882 Z"
          fill="url(#browTeal)"
          stroke="#20281b"
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <path
          d="M 822 874 C 852 846, 898 828, 948 825"
          fill="none"
          stroke="#5fc0b4"
          strokeWidth={1.8}
          strokeLinecap="round"
          opacity={0.62}
        />
      </g>
    </svg>
  );
}
