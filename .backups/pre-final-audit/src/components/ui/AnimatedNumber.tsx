import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface AnimatedNumberProps {
  value: number;
  formatter?: (val: number) => string;
  durationMs?: number;
  className?: string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  formatter = (v) => new Intl.NumberFormat('fr-FR').format(Math.round(v)),
  durationMs = 450,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeTarget);
  const prevValueRef = useRef<number>(safeTarget);

  useEffect(() => {
    if (prefersReducedMotion) {
      prevValueRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = prevValueRef.current;
    const delta = safeTarget - startValue;
    if (Math.abs(delta) < 0.01) {
      setDisplayValue(safeTarget);
      prevValueRef.current = safeTarget;
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp financial deceleration
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startValue + delta * eased;
      setDisplayValue(current);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevValueRef.current = safeTarget;
        setDisplayValue(safeTarget);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      prevValueRef.current = safeTarget;
    };
  }, [safeTarget, durationMs, prefersReducedMotion]);

  const formatted = formatter(displayValue).replace(/\u202f/g, '\u00a0');

  return (
    <span className={`tabular-nums whitespace-nowrap ${className}`}>
      {formatted}
    </span>
  );
};
