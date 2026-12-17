import { useCallback, useState } from 'react';

export interface HairlineOffset {
  x: number;
  y: number;
  active: boolean;
}

export function useHairlinePointer() {
  const [offset, setOffset] = useState<HairlineOffset>({ x: 0, y: 0, active: false });

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
      active: true,
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    setOffset({ x: 0, y: 0, active: false });
  }, []);

  return { offset, onPointerMove, onPointerLeave };
}

interface HairlineIncubatorBlueprintProps {
  occupancyPct: number;
  offset: HairlineOffset;
  className?: string;
}

export function HairlineIncubatorBlueprint({
  occupancyPct,
  offset,
  className = '',
}: HairlineIncubatorBlueprintProps) {
  const clamped = Math.max(0, Math.min(100, occupancyPct));
  const r = 46;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (clamped / 100) * circ;

  const shiftOuter = `translate3d(${(offset.x * 4).toFixed(2)}px, ${(offset.y * 4).toFixed(2)}px, 0)`;
  const shiftEgg = `translate3d(${(offset.x * 7).toFixed(2)}px, ${(offset.y * 7).toFixed(2)}px, 0)`;
  const shiftCross = `translate3d(${(-offset.x * 3).toFixed(2)}px, ${(-offset.y * 3).toFixed(2)}px, 0)`;

  return (
    <svg
      viewBox="0 0 140 140"
      fill="none"
      aria-hidden="true"
      className={`select-none ${className}`}
    >
      {/* Calibrated crosshairs */}
      <g
        style={{ transform: shiftCross }}
        className="hairline-motion transition-transform duration-300 ease-out"
      >
        <line x1="70" y1="6" x2="70" y2="20" stroke="#34D399" strokeOpacity="0.4" strokeWidth="1" />
        <line x1="70" y1="120" x2="70" y2="134" stroke="#34D399" strokeOpacity="0.4" strokeWidth="1" />
        <line x1="6" y1="70" x2="20" y2="70" stroke="#34D399" strokeOpacity="0.4" strokeWidth="1" />
        <line x1="120" y1="70" x2="134" y2="70" stroke="#34D399" strokeOpacity="0.4" strokeWidth="1" />
        <circle cx="70" cy="70" r="60" stroke="#ECFDF5" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="2 4" />
      </g>

      {/* Live capacity arc + base track */}
      <g
        style={{ transform: shiftOuter }}
        className="hairline-motion transition-transform duration-300 ease-out"
      >
        <circle cx="70" cy="70" r={r} stroke="#ECFDF5" strokeOpacity="0.16" strokeWidth="1.25" />
        <circle
          cx="70"
          cy="70"
          r={r}
          stroke={clamped >= 95 ? '#FBBF24' : '#34D399'}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 70 70)"
          className="transition-all duration-500 ease-out"
        />
        {/* Cardinal tray ticks */}
        <circle cx="70" cy="24" r="2" fill="#34D399" fillOpacity="0.85" />
        <circle cx="116" cy="70" r="1.5" fill="#ECFDF5" fillOpacity="0.45" />
        <circle cx="70" cy="116" r="1.5" fill="#ECFDF5" fillOpacity="0.45" />
        <circle cx="24" cy="70" r="1.5" fill="#ECFDF5" fillOpacity="0.45" />
      </g>

      {/* Inner hairline egg silhouette & thermal wave */}
      <g
        style={{ transform: shiftEgg }}
        className="hairline-motion transition-transform duration-200 ease-out"
      >
        <path
          d="M70 40C59 40 50 56 50 72C50 85.5 58.8 96 70 96C81.2 96 90 85.5 90 72C90 56 81 40 70 40Z"
          stroke="#ECFDF5"
          strokeOpacity="0.85"
          strokeWidth="1.2"
        />
        <path
          d="M54 71C60 67.5 65 74.5 70 71C75 67.5 80 74.5 86 71"
          stroke="#34D399"
          strokeOpacity="0.9"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M58 60.5C63.5 58.5 76.5 58.5 82 60.5"
          stroke="#ECFDF5"
          strokeOpacity="0.35"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

interface HairlineWeatherHorizonProps {
  tone: 'warm' | 'cool' | 'rain' | 'optimal';
  offset: HairlineOffset;
  className?: string;
}

export function HairlineWeatherHorizon({
  tone,
  offset,
  className = '',
}: HairlineWeatherHorizonProps) {
  const strokeMain =
    tone === 'warm'
      ? '#D97706'
      : tone === 'cool' || tone === 'rain'
      ? '#0284C7'
      : '#059669';

  const shiftBack = `translate3d(${(-offset.x * 5).toFixed(2)}px, ${(-offset.y * 3).toFixed(2)}px, 0)`;
  const shiftFront = `translate3d(${(offset.x * 6).toFixed(2)}px, ${(offset.y * 4).toFixed(2)}px, 0)`;

  return (
    <svg
      viewBox="0 0 220 72"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      {/* Horizon coordinate grid */}
      <g
        style={{ transform: shiftBack }}
        className="hairline-motion transition-transform duration-300 ease-out"
      >
        <line x1="8" y1="54" x2="212" y2="54" stroke="#94A3B8" strokeOpacity="0.25" strokeWidth="1" />
        <path
          d="M12 44C42 26 76 58 112 36C148 14 182 48 210 30"
          stroke={strokeMain}
          strokeOpacity="0.28"
          strokeWidth="1"
        />
        <circle cx="176" cy="24" r="10" stroke={strokeMain} strokeOpacity="0.45" strokeWidth="1" />
        <circle cx="176" cy="24" r="16" stroke={strokeMain} strokeOpacity="0.18" strokeWidth="1" strokeDasharray="2 3" />
      </g>

      {/* Primary atmospheric thermal curve */}
      <g
        style={{ transform: shiftFront }}
        className="hairline-motion transition-transform duration-200 ease-out"
      >
        <path
          d="M14 50C52 34 80 56 122 30C156 10 184 36 208 24"
          stroke={strokeMain}
          strokeOpacity="0.72"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        {tone === 'rain' ? (
          <>
            <line x1="162" y1="40" x2="158" y2="50" stroke={strokeMain} strokeOpacity="0.65" strokeWidth="1" strokeLinecap="round" />
            <line x1="176" y1="42" x2="172" y2="52" stroke={strokeMain} strokeOpacity="0.65" strokeWidth="1" strokeLinecap="round" />
            <line x1="190" y1="39" x2="186" y2="49" stroke={strokeMain} strokeOpacity="0.65" strokeWidth="1" strokeLinecap="round" />
          </>
        ) : (
          <circle cx="122" cy="30" r="2.2" fill={strokeMain} fillOpacity="0.85" />
        )}
      </g>
    </svg>
  );
}

interface HairlineEmptyStateSketchProps {
  variant: 'incubator' | 'flock' | 'ledger' | 'feed';
  className?: string;
}

export function HairlineEmptyStateSketch({
  variant,
  className = '',
}: HairlineEmptyStateSketchProps) {
  return (
    <svg
      viewBox="0 0 96 72"
      fill="none"
      aria-hidden="true"
      className={`mx-auto select-none text-slate-400 ${className}`}
    >
      <circle cx="48" cy="36" r="28" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="2 3" />
      <line x1="12" y1="58" x2="84" y2="58" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />

      {variant === 'incubator' && (
        <>
          <path
            d="M48 16C39.5 16 33 28.5 33 40.5C33 49.8 39.6 56 48 56C56.4 56 63 49.8 63 40.5C63 28.5 56.5 16 48 16Z"
            stroke="#059669"
            strokeOpacity="0.7"
            strokeWidth="1.2"
          />
          <path
            d="M37 40C41.5 37.5 44.5 42.5 48 40C51.5 37.5 54.5 42.5 59 40"
            stroke="#059669"
            strokeOpacity="0.7"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </>
      )}

      {variant === 'flock' && (
        <>
          <path
            d="M30 44C30 33 38 26 48 26C56 26 62 30.5 64 38L71 40L64.5 44C62.5 51 56 55 48 55C37.5 55 30 50.5 30 44Z"
            stroke="#059669"
            strokeOpacity="0.7"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="58" cy="35" r="1.5" fill="#059669" fillOpacity="0.8" />
          <path d="M40 42C44 40 49 41 53 45" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" strokeLinecap="round" />
        </>
      )}

      {variant === 'feed' && (
        <>
          <line x1="26" y1="28" x2="70" y2="28" stroke="#059669" strokeOpacity="0.75" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="48" y1="18" x2="48" y2="54" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M26 28L20 42H32L26 28Z" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round" />
          <path d="M70 28L64 42H76L70 28Z" stroke="#059669" strokeOpacity="0.7" strokeWidth="1" strokeLinejoin="round" />
        </>
      )}

      {variant === 'ledger' && (
        <>
          <rect x="28" y="18" width="40" height="36" rx="4" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.1" />
          <line x1="35" y1="28" x2="61" y2="28" stroke="#059669" strokeOpacity="0.75" strokeWidth="1.15" strokeLinecap="round" />
          <line x1="35" y1="36" x2="55" y2="36" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.1" strokeLinecap="round" />
          <line x1="35" y1="44" x2="49" y2="44" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.1" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
