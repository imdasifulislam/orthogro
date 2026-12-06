import React, { useEffect, useRef, useState } from 'react';
import lottie, { type AnimationItem } from 'lottie-web';

export type AnimatedEmojiName = 'shocked' | 'party' | 'mindblown' | 'starstruck';

const EMOJI_CONFIG: Record<
  AnimatedEmojiName,
  { path: string; fallback: string; speed: number }
> = {
  shocked: { path: '/emojis/shocked.json', fallback: '😱', speed: 0.58 },
  party: { path: '/emojis/party.json', fallback: '🥳', speed: 0.6 },
  mindblown: { path: '/emojis/mindblown.json', fallback: '🤯', speed: 0.68 },
  starstruck: { path: '/emojis/starstruck.json', fallback: '🤩', speed: 0.6 },
};

const ALL_EMOJI_NAMES: AnimatedEmojiName[] = [
  'shocked',
  'party',
  'mindblown',
  'starstruck',
];

const jsonCache = new Map<AnimatedEmojiName, Record<string, unknown>>();
const pendingFetches = new Map<
  AnimatedEmojiName,
  Promise<Record<string, unknown> | null>
>();

async function fetchEmojiData(
  name: AnimatedEmojiName
): Promise<Record<string, unknown> | null> {
  const cached = jsonCache.get(name);
  if (cached) return cached;

  const inflight = pendingFetches.get(name);
  if (inflight) return inflight;

  const request = fetch(EMOJI_CONFIG[name].path)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as Record<string, unknown>;
      jsonCache.set(name, data);
      return data;
    })
    .catch(() => null)
    .finally(() => {
      pendingFetches.delete(name);
    });

  pendingFetches.set(name, request);
  return request;
}

function cloneAnimationData(data: Record<string, unknown>): Record<string, unknown> {
  if (typeof structuredClone === 'function') {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
}

export function preloadAnimatedEmojis(names: AnimatedEmojiName[] = ALL_EMOJI_NAMES): void {
  names.forEach((name) => {
    void fetchEmojiData(name);
  });
}

interface AnimatedEmojiProps {
  name: AnimatedEmojiName;
  label: string;
  speed?: number;
  className?: string;
}

export const AnimatedEmoji: React.FC<AnimatedEmojiProps> = ({
  name,
  label,
  speed,
  className = 'h-24 w-24 sm:h-28 sm:w-28',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  const cfg = EMOJI_CONFIG[name];
  const playbackSpeed = speed ?? cfg.speed;

  useEffect(() => {
    let cancelled = false;
    let anim: AnimationItem | null = null;
    let startTimer: number | null = null;

    setFailed(false);

    const mountAnimation = async () => {
      const data = await fetchEmojiData(name);
      if (cancelled) return;

      const container = containerRef.current;
      if (!data || !container) {
        setFailed(true);
        return;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      anim = lottie.loadAnimation({
        container,
        renderer: 'svg',
        loop: false,
        autoplay: false,
        animationData: cloneAnimationData(data),
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet',
          progressiveLoad: false,
        },
      });

      anim.setSubframe(true);
      anim.setSpeed(playbackSpeed);

      if (prefersReducedMotion) {
        anim.goToAndStop(0, true);
      } else {
        // Hold resting frame briefly while the screen gently fades in, then play once smoothly
        anim.goToAndStop(0, true);
        startTimer = window.setTimeout(() => {
          if (!cancelled && anim) {
            anim.goToAndPlay(0, true);
          }
        }, 180);
      }
    };

    void mountAnimation();

    return () => {
      cancelled = true;
      if (startTimer !== null) {
        window.clearTimeout(startTimer);
      }
      if (anim) {
        anim.destroy();
      }
    };
  }, [name, playbackSpeed]);

  if (failed) {
    return (
      <span
        role="img"
        aria-label={label}
        className={`animate-onboard-emoji-pop inline-flex items-center justify-center text-7xl select-none sm:text-8xl ${className}`}
      >
        {cfg.fallback}
      </span>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={label}
      className={`animate-onboard-emoji-pop select-none drop-shadow-[0_10px_22px_rgba(17,24,39,0.12)] ${className}`}
    />
  );
};
