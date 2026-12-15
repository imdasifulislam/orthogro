import React, { useEffect, useRef } from 'react';

interface ScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

function getWindowMetrics(): ScrollMetrics {
  const doc = document.documentElement;
  const body = document.body;
  const scrollTop = window.scrollY || doc.scrollTop || body.scrollTop || 0;
  const clientHeight = window.innerHeight || doc.clientHeight || 0;
  const scrollHeight = Math.max(doc.scrollHeight, body.scrollHeight);
  return { scrollTop, clientHeight, scrollHeight };
}

function getElementMetrics(el: HTMLElement): ScrollMetrics {
  return {
    scrollTop: el.scrollTop,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  };
}

function applyGlowVisual(
  el: HTMLDivElement | null,
  opacity: number,
  scaleY: number,
  mode: 'instant' | 'pull' | 'in' | 'out'
) {
  if (!el) return;
  if (mode === 'instant') {
    el.style.transition = 'none';
  } else if (mode === 'pull') {
    el.style.transition =
      'opacity 110ms ease-out, transform 120ms ease-out';
  } else if (mode === 'in') {
    el.style.transition =
      'opacity 460ms cubic-bezier(0.22, 1, 0.36, 1), transform 520ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else {
    el.style.transition =
      'opacity 820ms cubic-bezier(0.4, 0, 0.2, 1), transform 880ms cubic-bezier(0.4, 0, 0.2, 1)';
  }
  el.style.opacity = String(opacity);
  el.style.transform = `scaleY(${scaleY})`;
}

/**
 * Shared transient overscroll edge-glow controller:
 * Never stays permanently visible — smoothly swells in when hitting the bottom
 * while scrolling down, wheeling down at the bottom, or pulling up at the bottom,
 * then gently dissolves back to 0.
 */
function attachTransientBottomGlow(
  target: Window | HTMLElement,
  glowEl: HTMLDivElement,
  getMetrics: () => ScrollMetrics,
  minOverflowPx: number,
  bottomThresholdPx: number
): () => void {
  let wasAtBottom = false;
  let lastScrollTop = getMetrics().scrollTop;
  let pullStartY: number | null = null;
  let isPullingOverscroll = false;
  let fadeTimer: number | null = null;

  const clearFadeTimer = () => {
    if (fadeTimer !== null) {
      window.clearTimeout(fadeTimer);
      fadeTimer = null;
    }
  };

  const fadeOut = () => {
    clearFadeTimer();
    applyGlowVisual(glowEl, 0, 0.55, 'out');
  };

  const triggerTransientBloom = (scaleY = 1.08, holdMs = 480) => {
    clearFadeTimer();
    applyGlowVisual(glowEl, 0.96, scaleY, 'in');
    fadeTimer = window.setTimeout(() => {
      fadeTimer = null;
      if (!isPullingOverscroll) {
        applyGlowVisual(glowEl, 0, 0.55, 'out');
      }
    }, holdMs);
  };

  const handleScroll = () => {
    const { scrollTop, clientHeight, scrollHeight } = getMetrics();
    const scrollingDown = scrollTop > lastScrollTop + 0.5;
    lastScrollTop = scrollTop;

    const canScroll = scrollHeight > clientHeight + minOverflowPx;
    if (!canScroll) {
      wasAtBottom = false;
      if (!isPullingOverscroll) fadeOut();
      return;
    }

    const distFromBottom = scrollHeight - (scrollTop + clientHeight);

    if (distFromBottom <= bottomThresholdPx) {
      if (!wasAtBottom && scrollingDown) {
        wasAtBottom = true;
        triggerTransientBloom(1.1, 500);
      } else {
        wasAtBottom = true;
      }
    } else if (distFromBottom > bottomThresholdPx + 10) {
      wasAtBottom = false;
      if (!isPullingOverscroll) {
        fadeOut();
      }
    }
  };

  const handleWheel = (e: Event) => {
    const we = e as WheelEvent;
    if (we.deltaY <= 0) return;
    const { scrollTop, clientHeight, scrollHeight } = getMetrics();
    if (scrollHeight <= clientHeight + minOverflowPx) return;
    const distFromBottom = scrollHeight - (scrollTop + clientHeight);
    if (distFromBottom <= bottomThresholdPx + 2) {
      wasAtBottom = true;
      const boost = Math.min(0.24, Math.abs(we.deltaY) / 300);
      triggerTransientBloom(1.04 + boost, 460);
    }
  };

  const handleTouchStart = (e: Event) => {
    const te = e as TouchEvent;
    if (te.touches.length !== 1) return;
    const { scrollTop, clientHeight, scrollHeight } = getMetrics();
    if (scrollHeight <= clientHeight + minOverflowPx) {
      pullStartY = null;
      return;
    }
    const distFromBottom = scrollHeight - (scrollTop + clientHeight);
    pullStartY = distFromBottom <= bottomThresholdPx + 10 ? te.touches[0].clientY : null;
  };

  const handleTouchMove = (e: Event) => {
    const te = e as TouchEvent;
    if (pullStartY === null || te.touches.length !== 1) return;
    const { scrollTop, clientHeight, scrollHeight } = getMetrics();
    const distFromBottom = scrollHeight - (scrollTop + clientHeight);
    if (distFromBottom > bottomThresholdPx + 10) {
      pullStartY = null;
      if (isPullingOverscroll) {
        isPullingOverscroll = false;
        fadeOut();
      }
      return;
    }
    const pullUpPx = pullStartY - te.touches[0].clientY;
    if (pullUpPx > 4) {
      clearFadeTimer();
      isPullingOverscroll = true;
      const factor = Math.min(1, pullUpPx / 120);
      applyGlowVisual(glowEl, 0.35 + factor * 0.65, 0.78 + factor * 0.44, 'pull');
    } else if (isPullingOverscroll) {
      isPullingOverscroll = false;
      fadeOut();
    }
  };

  const handleTouchEnd = () => {
    pullStartY = null;
    if (isPullingOverscroll) {
      isPullingOverscroll = false;
      fadeOut();
    }
  };

  // Start completely hidden
  applyGlowVisual(glowEl, 0, 0.55, 'instant');
  const initMetrics = getMetrics();
  wasAtBottom =
    initMetrics.scrollHeight > initMetrics.clientHeight + minOverflowPx &&
    initMetrics.scrollHeight - (initMetrics.scrollTop + initMetrics.clientHeight) <=
      bottomThresholdPx;

  target.addEventListener('scroll', handleScroll, { passive: true });
  target.addEventListener('wheel', handleWheel, { passive: true });
  target.addEventListener('touchstart', handleTouchStart, { passive: true });
  target.addEventListener('touchmove', handleTouchMove, { passive: true });
  target.addEventListener('touchend', handleTouchEnd, { passive: true });
  target.addEventListener('touchcancel', handleTouchEnd, { passive: true });

  return () => {
    clearFadeTimer();
    target.removeEventListener('scroll', handleScroll);
    target.removeEventListener('wheel', handleWheel);
    target.removeEventListener('touchstart', handleTouchStart);
    target.removeEventListener('touchmove', handleTouchMove);
    target.removeEventListener('touchend', handleTouchEnd);
    target.removeEventListener('touchcancel', handleTouchEnd);
  };
}

/**
 * Native-feeling transient emerald radial glow at the bottom of the main window scroll area
 * (Home / Recent Transactions, Saved Bazar Memos, Personal Notes).
 */
export const WindowBottomScrollGlow: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const glowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const glowEl = glowRef.current;
    if (!glowEl) return;
    if (!enabled) {
      applyGlowVisual(glowEl, 0, 0.55, 'out');
      return;
    }
    return attachTransientBottomGlow(window, glowEl, getWindowMetrics, 28, 8);
  }, [enabled]);

  return (
    <div
      ref={glowRef}
      aria-hidden="true"
      style={{ opacity: 0, transform: 'scaleY(0.55)' }}
      className="pointer-events-none fixed inset-x-0 bottom-16 z-30 h-20 origin-bottom overflow-hidden will-change-transform lg:bottom-0 lg:left-60"
    >
      <div className="bottom-scroll-glow-arc h-full w-full" />
      <div className="bottom-scroll-glow-rim absolute inset-x-0 bottom-0 h-[1.5px]" />
    </div>
  );
};

/**
 * Transient bottom edge overscroll glow for inner scrollable containers (Transaction modals,
 * Bazar Memo item list, Personal Note editor). Place inside a `relative` wrapper.
 */
export const ContainerBottomScrollGlow: React.FC<{
  scrollRef: React.RefObject<HTMLElement | null>;
  className?: string;
}> = ({ scrollRef, className = '' }) => {
  const glowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    const glowEl = glowRef.current;
    if (!container || !glowEl) return;
    return attachTransientBottomGlow(
      container,
      glowEl,
      () => getElementMetrics(container),
      20,
      6
    );
  }, [scrollRef]);

  return (
    <div
      ref={glowRef}
      aria-hidden="true"
      style={{ opacity: 0, transform: 'scaleY(0.55)' }}
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-14 origin-bottom overflow-hidden will-change-transform ${className}`}
    >
      <div className="bottom-scroll-glow-arc h-full w-full" />
      <div className="bottom-scroll-glow-rim absolute inset-x-0 bottom-0 h-[1.5px]" />
    </div>
  );
};
