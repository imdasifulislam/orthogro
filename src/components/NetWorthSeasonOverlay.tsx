import React, { useId, useMemo, useRef, useState } from 'react';

export type BanglaSeason =
  | 'winter'
  | 'monsoon'
  | 'grishmo'
  | 'sharat'
  | 'hemanta'
  | 'basanta';

export type NetWorthPrivacyMode = 'season' | 'hidden' | 'visible';

export const NET_WORTH_PRIVACY_STORAGE_KEY = 'orthogro_net_worth_privacy_mode_v2';
const LEGACY_SEASON_STORAGE_KEY = 'orthogro_net_worth_season_mode_v1';

export function readStoredNetWorthPrivacyMode(): NetWorthPrivacyMode {
  try {
    const v2 = localStorage.getItem(NET_WORTH_PRIVACY_STORAGE_KEY);
    if (v2 === 'season' || v2 === 'hidden' || v2 === 'visible') return v2;

    const legacy = localStorage.getItem(LEGACY_SEASON_STORAGE_KEY);
    if (legacy === 'off') return 'visible';
    if (legacy === 'auto' || legacy) return 'season';
  } catch {
    // ignore storage errors
  }
  return 'season';
}

export function getBanglaSeason(date: Date = new Date()): BanglaSeason {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if ((m === 4 && d >= 14) || m === 5 || (m === 6 && d <= 14)) return 'grishmo';
  if ((m === 6 && d >= 15) || m === 7 || (m === 8 && d <= 15)) return 'monsoon';
  if ((m === 8 && d >= 16) || m === 9 || (m === 10 && d <= 15)) return 'sharat';
  if ((m === 10 && d >= 16) || m === 11 || (m === 12 && d <= 15)) return 'hemanta';
  if ((m === 12 && d >= 16) || m === 1 || (m === 2 && d <= 12)) return 'winter';
  return 'basanta';
}

const THEME_CLASS: Record<BanglaSeason, string> = {
  winter: 'nw-theme-winter',
  monsoon: 'nw-theme-monsoon',
  grishmo: 'nw-theme-grishmo',
  sharat: 'nw-theme-sharat',
  hemanta: 'nw-theme-hemanta',
  basanta: 'nw-theme-basanta',
};

const BORDER_COLORS: Record<BanglaSeason, { stroke: string; glow: string }> = {
  winter: { stroke: 'rgba(224, 242, 254, 0.9)', glow: 'rgba(186, 230, 253, 0.38)' },
  monsoon: { stroke: 'rgba(125, 211, 252, 0.88)', glow: 'rgba(56, 189, 248, 0.34)' },
  grishmo: { stroke: 'rgba(254, 240, 138, 0.88)', glow: 'rgba(251, 146, 60, 0.34)' },
  sharat: { stroke: 'rgba(255, 255, 255, 0.88)', glow: 'rgba(226, 232, 240, 0.36)' },
  hemanta: { stroke: 'rgba(253, 224, 71, 0.88)', glow: 'rgba(251, 191, 36, 0.36)' },
  basanta: { stroke: 'rgba(251, 207, 232, 0.9)', glow: 'rgba(244, 114, 182, 0.34)' },
};

function edgePos(i: number) {
  const side = i % 4;
  const t = ((i * 37) % 86) + 7;
  if (side === 0) return { left: ((i * 5) % 16) + 2, top: t };
  if (side === 1) return { left: 82 + ((i * 7) % 15), top: t };
  if (side === 2) return { left: 16 + ((i * 19) % 68), top: ((i * 3) % 14) + 2 };
  return { left: 16 + ((i * 23) % 68), top: 84 + ((i * 5) % 12) };
}

function buildOrganicBlobPath(maxRadius: number, seed: number): string {
  const points = 28;
  const p1 = (seed * 1.73) % (Math.PI * 2);
  const p2 = (seed * 2.91 + 1.1) % (Math.PI * 2);
  const p3 = (seed * 4.37 + 2.4) % (Math.PI * 2);
  const baseR = maxRadius * 1.56;
  const coords: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2;
    const wave =
      1 +
      0.16 * Math.sin(angle * 3 + p1) +
      0.11 * Math.cos(angle * 5 - p2) +
      0.07 * Math.sin(angle * 7 + p3);
    const r = baseR * wave;
    coords.push({
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
    });
  }

  let d = '';
  for (let i = 0; i < points; i++) {
    const curr = coords[i];
    const next = coords[(i + 1) % points];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    if (i === 0) {
      const prev = coords[points - 1];
      d += `M ${((prev.x + curr.x) / 2).toFixed(1)} ${((prev.y + curr.y) / 2).toFixed(1)}`;
    }
    d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  return `${d} Z`;
}

const MiniCloudSvg: React.FC<{ width: number; height: number; opacity: number; gradId: string }> = ({
  width,
  height,
  opacity,
  gradId,
}) => (
  <svg width={width} height={height} viewBox="0 0 120 56" fill="none" style={{ opacity }}>
    <path
      d="M26 45H94C103 45 110 39 110 31.5C110 24.5 104.5 19 97.5 18.4C94.8 10 87 4 77.8 4C70.2 4 63.4 8.2 59.8 14.5C56.8 12.6 53.1 11.5 49.2 11.5C39 11.5 30.8 19.2 30 29C22.6 29.8 17 35.6 17 42.3C17 43.9 21 45 26 45Z"
      fill={`url(#${gradId})`}
    />
    <defs>
      <linearGradient id={gradId} x1="60" y1="4" x2="60" y2="45" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
        <stop offset="80%" stopColor="#F8FAFC" stopOpacity="0.82" />
        <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.52" />
      </linearGradient>
    </defs>
  </svg>
);

interface NetWorthSeasonOverlayProps {
  season: BanglaSeason;
  revealed: boolean;
  onReveal: () => void;
  ariaLabel: string;
}

interface TapOrigin {
  x: number;
  y: number;
  w: number;
  h: number;
  maxR: number;
  seq: number;
}

export const NetWorthSeasonOverlay: React.FC<NetWorthSeasonOverlayProps> = ({
  season,
  revealed,
  onReveal,
  ariaLabel,
}) => {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const maskId = `nw-org-mask-${safeId}`;
  const blurId = `nw-org-blur-${safeId}`;

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const hasInteractedRef = useRef(false);
  const [tapOrigin, setTapOrigin] = useState<TapOrigin>({
    x: 160,
    y: 80,
    w: 340,
    h: 160,
    maxR: 220,
    seq: 0,
  });

  const blobPath = useMemo(
    () => buildOrganicBlobPath(tapOrigin.maxR, tapOrigin.seq + 1),
    [tapOrigin.maxR, tapOrigin.seq]
  );

  const particles = useMemo(() => {
    if (season === 'winter') {
      return Array.from({ length: 22 }, (_, i) => {
        const p = edgePos(i);
        const sz = 2.5 + (i % 4) * 1.1;
        return {
          key: i,
          style: {
            left: `${p.left}%`,
            top: `${p.top - 12}%`,
            width: `${sz}px`,
            height: `${sz}px`,
            animationDuration: `${3.8 + (i % 5) * 0.7}s`,
            animationDelay: `-${(i * 0.45).toFixed(2)}s`,
          } as React.CSSProperties,
        };
      });
    }
    if (season === 'monsoon') {
      return Array.from({ length: 24 }, (_, i) => ({
        key: i,
        style: {
          left: `${3 + ((i * 4.1) % 94)}%`,
          top: '-10px',
          height: `${10 + (i % 4) * 4}px`,
          animationDuration: `${1.05 + (i % 4) * 0.22}s`,
          animationDelay: `-${(i * 0.16).toFixed(2)}s`,
        } as React.CSSProperties,
      }));
    }
    if (season === 'grishmo') {
      return Array.from({ length: 18 }, (_, i) => {
        const p = edgePos(i);
        const sz = 3 + (i % 3) * 2;
        return {
          key: i,
          style: {
            left: `${p.left}%`,
            top: `${p.top}%`,
            width: `${sz}px`,
            height: `${sz}px`,
            animationDuration: `${2.2 + (i % 4) * 0.55}s`,
            animationDelay: `-${(i * 0.35).toFixed(2)}s`,
          } as React.CSSProperties,
        };
      });
    }
    if (season === 'hemanta') {
      return Array.from({ length: 18 }, (_, i) => {
        const p = edgePos(i);
        const sz = 3 + (i % 3) * 2;
        return {
          key: i,
          style: {
            left: `${p.left}%`,
            top: `${p.top}%`,
            width: `${sz}px`,
            height: `${sz}px`,
            animationDuration: `${3.2 + (i % 4) * 0.7}s`,
            animationDelay: `-${(i * 0.4).toFixed(2)}s`,
          } as React.CSSProperties,
        };
      });
    }
    if (season === 'basanta') {
      return Array.from({ length: 20 }, (_, i) => {
        const p = edgePos(i);
        const sz = 5 + (i % 3) * 2.2;
        return {
          key: i,
          style: {
            left: `${p.left}%`,
            top: `${p.top - 10}%`,
            width: `${sz}px`,
            height: `${(sz * 0.72).toFixed(1)}px`,
            animationDuration: `${3.4 + (i % 4) * 0.65}s`,
            animationDelay: `-${(i * 0.4).toFixed(2)}s`,
          } as React.CSSProperties,
        };
      });
    }
    return [];
  }, [season]);

  const triggerRevealAt = (clientX?: number, clientY?: number) => {
    hasInteractedRef.current = true;
    const rect = overlayRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const rawX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const rawY = clientY !== undefined ? clientY - rect.top : rect.height / 2;
      const x = Math.max(0, Math.min(rect.width, rawX));
      const y = Math.max(0, Math.min(rect.height, rawY));
      const maxR = Math.ceil(
        Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y))
      );
      setTapOrigin((prev) => ({
        x,
        y,
        w: Math.ceil(rect.width),
        h: Math.ceil(rect.height),
        maxR,
        seq: prev.seq + 1,
      }));
    } else {
      setTapOrigin((prev) => ({ ...prev, seq: prev.seq + 1 }));
    }
    onReveal();
  };

  const stateClass = revealed
    ? ' revealed'
    : hasInteractedRef.current
      ? ' returning'
      : '';

  const maskStyle =
    revealed && tapOrigin.seq > 0
      ? ({
          WebkitMaskImage: `url(#${maskId})`,
          maskImage: `url(#${maskId})`,
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
        } as React.CSSProperties)
      : undefined;

  const borderPalette = BORDER_COLORS[season];

  return (
    <>
      {revealed && tapOrigin.seq > 0 && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[21] h-full w-full overflow-hidden rounded-3xl"
          viewBox={`0 0 ${tapOrigin.w} ${tapOrigin.h}`}
          preserveAspectRatio="none"
        >
          <defs>
            <filter id={blurId} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
            <mask
              id={maskId}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={tapOrigin.w}
              height={tapOrigin.h}
            >
              <rect x="0" y="0" width={tapOrigin.w} height={tapOrigin.h} fill="white" />
              <g transform={`translate(${tapOrigin.x} ${tapOrigin.y})`}>
                <g key={`m-${tapOrigin.seq}`} className="nw-organic-expand">
                  <path d={blobPath} fill="black" filter={`url(#${blurId})`} />
                </g>
              </g>
            </mask>
          </defs>

          <g transform={`translate(${tapOrigin.x} ${tapOrigin.y})`}>
            <g key={`b-${tapOrigin.seq}`} className="nw-organic-border-expand">
              <path
                d={blobPath}
                fill="none"
                stroke={borderPalette.glow}
                strokeWidth="7"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
              <path
                d={blobPath}
                fill="none"
                stroke={borderPalette.stroke}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </g>
          </g>
        </svg>
      )}

      <div
        ref={overlayRef}
        role="button"
        tabIndex={revealed ? -1 : 0}
        aria-label={ariaLabel}
        aria-hidden={revealed}
        onClick={(e) => {
          e.stopPropagation();
          triggerRevealAt(e.clientX, e.clientY);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            triggerRevealAt();
          }
        }}
        style={maskStyle}
        className={`nw-season-overlay ${THEME_CLASS[season]}${stateClass}`}
      >
        <div className="nw-season-particles pointer-events-none absolute inset-0" aria-hidden="true">
          {season === 'sharat' && (
            <>
              <div className="nw-p-cloud" style={{ left: -8, top: -6, animationDelay: '0s' }}>
                <MiniCloudSvg width={74} height={34} opacity={0.78} gradId="nw-sc1" />
              </div>
              <div className="nw-p-cloud" style={{ right: -10, top: 4, animationDelay: '-2.6s' }}>
                <MiniCloudSvg width={64} height={30} opacity={0.66} gradId="nw-sc2" />
              </div>
              <div className="nw-p-cloud" style={{ left: '12%', bottom: -8, animationDelay: '-4.4s' }}>
                <MiniCloudSvg width={58} height={27} opacity={0.58} gradId="nw-sc3" />
              </div>
              <div className="nw-p-cloud" style={{ right: '6%', bottom: -8, animationDelay: '-1.7s' }}>
                <MiniCloudSvg width={68} height={32} opacity={0.68} gradId="nw-sc4" />
              </div>
              <div className="nw-p-cloud" style={{ left: '44%', top: -10, animationDelay: '-5.5s' }}>
                <MiniCloudSvg width={54} height={25} opacity={0.48} gradId="nw-sc5" />
              </div>
            </>
          )}

          {season === 'winter' &&
            particles.map((p) => <span key={p.key} className="nw-p-snow" style={p.style} />)}

          {season === 'monsoon' &&
            particles.map((p) => <span key={p.key} className="nw-p-rain" style={p.style} />)}

          {season === 'grishmo' &&
            particles.map((p) => <span key={p.key} className="nw-p-spark" style={p.style} />)}

          {season === 'basanta' &&
            particles.map((p) => <span key={p.key} className="nw-p-petal" style={p.style} />)}

          {season === 'hemanta' && (
            <>
              {particles.map((p) => (
                <span key={p.key} className="nw-p-harvest" style={p.style} />
              ))}
              <svg
                style={{
                  position: 'absolute',
                  left: '4%',
                  bottom: 4,
                  width: 46,
                  height: 24,
                  opacity: 0.88,
                }}
                viewBox="0 0 60 30"
                fill="none"
              >
                <path
                  d="M4 26C18 22 34 14 54 6"
                  stroke="#FDE68A"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <ellipse
                  cx="22"
                  cy="18"
                  rx="5"
                  ry="2.2"
                  transform="rotate(-24 22 18)"
                  fill="#FBBF24"
                />
                <ellipse
                  cx="34"
                  cy="13"
                  rx="5"
                  ry="2.2"
                  transform="rotate(-24 34 13)"
                  fill="#FDE68A"
                />
                <ellipse
                  cx="46"
                  cy="9"
                  rx="4.5"
                  ry="2"
                  transform="rotate(-24 46 9)"
                  fill="#FEF3C7"
                />
              </svg>
            </>
          )}
        </div>
      </div>
    </>
  );
};
