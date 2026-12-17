import React, { useCallback, useState } from 'react';

export interface HairlineOffset {
  x: number;
  y: number;
}

export function useHairlinePointer() {
  const [offset, setOffset] = useState<HairlineOffset>({ x: 0, y: 0 });

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    setOffset({ x: 0, y: 0 });
  }, []);

  return { offset, onPointerMove, onPointerLeave };
}

export function HairlineIncubatorBlueprint({
  occupancyPct,
  offset,
  className = 'w-24 h-24',
}: {
  occupancyPct: number;
  offset: HairlineOffset;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, occupancyPct));
  const dx = (offset.x * 4).toFixed(2);
  const dy = (offset.y * 4).toFixed(2);
  const dxDeep = (offset.x * 7).toFixed(2);
  const dyDeep = (offset.y * 7).toFixed(2);

  return (
    <svg
      viewBox="0 0 112 112"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Outer technical registration frame */}
      <g
        className="hairline-motion transition-transform duration-300 ease-out"
        style={{ transform: `translate3d(${dx}px, ${dy}px, 0)` }}
      >
        <rect
          x="10"
          y="10"
          width="92"
          height="92"
          rx="14"
          stroke="rgba(167, 243, 208, 0.25)"
          strokeWidth="1"
        />
        <path
          d="M18 10V6M94 10V6M18 106v-4M94 106v-4M10 18H6M10 94H6M106 18h-4M106 94h-4"
          stroke="rgba(167, 243, 208, 0.35)"
          strokeWidth="1"
          strokeLinecap="round"
        />
        {/* Tray rails */}
        <line
          x1="20"
          y1="38"
          x2="92"
          y2="38"
          stroke="rgba(167, 243, 208, 0.22)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
        <line
          x1="20"
          y1="62"
          x2="92"
          y2="62"
          stroke="rgba(167, 243, 208, 0.22)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />
        <line
          x1="20"
          y1="86"
          x2="92"
          y2="86"
          stroke="rgba(167, 243, 208, 0.28)"
          strokeWidth="1"
        />
      </g>

      {/* Cursor-reactive central egg contour + thermal calibration ring */}
      <g
        className="hairline-motion transition-transform duration-300 ease-out"
        style={{ transform: `translate3d(${dxDeep}px, ${dyDeep}px, 0)` }}
      >
        <circle
          cx="56"
          cy="56"
          r="31"
          stroke="rgba(52, 211, 153, 0.22)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        {/* Egg silhouette */}
        <path
          d="M56 26C44.5 26 36 43 36 59C36 72.5 44.5 82 56 82C67.5 82 76 72.5 76 59C76 43 67.5 26 56 26Z"
          stroke="#6EE7B7"
          strokeWidth="1.25"
        />
        {/* Subtle inner fill line corresponding to occupancy */}
        <path
          d="M41 64C46 62 51 66 56 64C61 62 66 66 71 64"
          stroke={clamped >= 90 ? '#FBBF24' : '#34D399'}
          strokeWidth="1"
          strokeLinecap="round"
        />
        <circle cx="56" cy="48" r="2.25" stroke="#A7F3D0" strokeWidth="1" />
      </g>
    </svg>
  );
}

export function HairlineWeatherHorizon({
  tone,
  offset,
  className = 'w-36 h-12',
}: {
  tone: 'warm' | 'cool' | 'rain' | 'optimal';
  offset: HairlineOffset;
  className?: string;
}) {
  const strokeMain =
    tone === 'warm'
      ? '#D97706'
      : tone === 'cool' || tone === 'rain'
      ? '#0284C7'
      : '#059669';
  const strokeSoft =
    tone === 'warm'
      ? 'rgba(217, 119, 6, 0.28)'
      : tone === 'cool' || tone === 'rain'
      ? 'rgba(2, 132, 199, 0.28)'
      : 'rgba(5, 150, 105, 0.28)';

  const dx = (offset.x * 5).toFixed(2);
  const dy = (offset.y * 3).toFixed(2);
  const dxOrbit = (offset.x * 8).toFixed(2);
  const dyOrbit = (offset.y * 5).toFixed(2);

  return (
    <svg
      viewBox="0 0 144 48"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Horizon & shed roofline curve */}
      <g
        className="hairline-motion transition-transform duration-300 ease-out"
        style={{ transform: `translate3d(${dx}px, ${dy}px, 0)` }}
      >
        <path
          d="M4 38H140"
          stroke={strokeSoft}
          strokeWidth="1"
          strokeLinecap="round"
        />
        <path
          d="M12 34C32 24 52 24 72 30C92 36 112 22 132 28"
          stroke={strokeMain}
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeOpacity="0.6"
        />
        <path
          d="M26 38V29L42 22L58 29V38"
          stroke={strokeMain}
          strokeWidth="1"
          strokeOpacity="0.45"
          strokeLinejoin="round"
        />
      </g>

      {/* Atmospheric solar/thermal node */}
      <g
        className="hairline-motion transition-transform duration-300 ease-out"
        style={{ transform: `translate3d(${dxOrbit}px, ${dyOrbit}px, 0)` }}
      >
        <circle cx="106" cy="16" r="8" stroke={strokeMain} strokeWidth="1" strokeOpacity="0.65" />
        <circle cx="106" cy="16" r="13" stroke={strokeSoft} strokeWidth="1" strokeDasharray="2 3" />
        {tone === 'rain' && (
          <path
            d="M99 30L96 36M106 30L103 36M113 30L110 36"
            stroke={strokeMain}
            strokeWidth="1"
            strokeLinecap="round"
            strokeOpacity="0.7"
          />
        )}
      </g>
    </svg>
  );
}

export function HairlineEmptyStateSketch({
  variant,
  className = 'w-20 h-16',
}: {
  variant: 'incubator' | 'flock' | 'ledger' | 'feed';
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 88 68"
      fill="none"
      aria-hidden="true"
      className={`mx-auto ${className}`}
    >
      <rect
        x="6"
        y="6"
        width="76"
        height="56"
        rx="12"
        stroke="#CBD5E1"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      {variant === 'incubator' && (
        <>
          <path
            d="M44 17C37 17 32 27 32 36.5C32 44.5 37 50 44 50C51 50 56 44.5 56 36.5C56 27 51 17 44 17Z"
            stroke="#059669"
            strokeWidth="1.25"
          />
          <path
            d="M35 39C39 37 42 41 46 39C49 37.5 52 39.5 54 38.5"
            stroke="#64748B"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </>
      )}
      {variant === 'flock' && (
        <>
          <circle cx="38" cy="27" r="7" stroke="#059669" strokeWidth="1.25" />
          <path
            d="M27 49C28 40 33 36 44 36C54 36 59 41 60 49"
            stroke="#059669"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path d="M31 25L26 27L31 29" stroke="#64748B" strokeWidth="1" strokeLinejoin="round" />
        </>
      )}
      {variant === 'ledger' && (
        <>
          <rect x="24" y="16" width="40" height="36" rx="4" stroke="#059669" strokeWidth="1.25" />
          <path
            d="M31 26H57M31 34H51M31 42H45"
            stroke="#64748B"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </>
      )}
      {variant === 'feed' && (
        <>
          <path d="M22 44H66" stroke="#64748B" strokeWidth="1.15" strokeLinecap="round" />
          <path d="M44 20V44" stroke="#059669" strokeWidth="1.25" strokeLinecap="round" />
          <path
            d="M28 28L44 23L60 28"
            stroke="#059669"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="28" cy="34" r="4" stroke="#64748B" strokeWidth="1" />
          <circle cx="60" cy="34" r="4" stroke="#64748B" strokeWidth="1" />
        </>
      )}
    </svg>
  );
}
