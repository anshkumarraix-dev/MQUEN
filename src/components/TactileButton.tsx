import React, { useEffect, useRef, useState } from 'react';
import { HTMLMotionProps, motion, useReducedMotion } from 'framer-motion';

export type TactileVariant =
  | 'primary'
  | 'info'
  | 'success'
  | 'danger'
  | 'warning'
  | 'secondary'
  | 'ghost'
  | 'indigo';

export type TactileSize = 'sm' | 'md';

export interface TactileButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'type' | 'children'> {
  variant?: TactileVariant;
  size?: TactileSize;
  type?: 'button' | 'submit' | 'reset';
  children: React.ReactNode;
}

interface RippleWave {
  id: number;
  x: number;
  y: number;
  size: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const TactileButton: React.FC<TactileButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className = '',
  disabled = false,
  onPointerDown,
  onKeyDown,
  onKeyUp,
  onBlur,
  children,
  ...rest
}) => {
  const [ripples, setRipples] = useState<RippleWave[]>([]);
  const [isPressed, setIsPressed] = useState(false);
  const reducedMotionHook = useReducedMotion();
  const isReducedMotion = Boolean(reducedMotionHook) || prefersReducedMotion();
  const nextIdRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) {
        window.clearTimeout(timer);
      }
      timersRef.current = [];
    };
  }, []);

  const spawnRipple = (x: number, y: number, width: number, height: number) => {
    if (disabled || prefersReducedMotion()) return;
    const radius = Math.max(Math.hypot(width, height), 48);
    const id = ++nextIdRef.current;
    setRipples((prev) => [...prev.slice(-3), { id, x, y, size: radius * 2 }]);

    const timer = window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
      timersRef.current = timersRef.current.filter((t) => t !== timer);
    }, 450);
    timersRef.current.push(timer);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!disabled && (e.pointerType !== 'mouse' || e.button === 0)) {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = rect.width > 0 ? e.clientX - rect.left : 24;
      const y = rect.height > 0 ? e.clientY - rect.top : 24;
      spawnRipple(x, y, rect.width, rect.height);
    }
    onPointerDown?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!disabled && (e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      setIsPressed(true);
      const rect = e.currentTarget.getBoundingClientRect();
      const x = rect.width > 0 ? rect.width / 2 : 24;
      const y = rect.height > 0 ? rect.height / 2 : 24;
      spawnRipple(x, y, rect.width, rect.height);

      const pressTimer = window.setTimeout(() => {
        setIsPressed(false);
        timersRef.current = timersRef.current.filter((t) => t !== pressTimer);
      }, 220);
      timersRef.current.push(pressTimer);
    }
    onKeyDown?.(e);
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      setIsPressed(false);
    }
    onKeyUp?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLButtonElement>) => {
    setIsPressed(false);
    onBlur?.(e);
  };

  const classes = [
    'tactile-btn',
    `tactile-btn--${variant}`,
    `tactile-btn--${size}`,
    className
  ]
    .filter(Boolean)
    .join(' ');

  const enableSpring = !disabled && !isReducedMotion;

  return (
    <motion.button
      type={type}
      disabled={disabled}
      className={classes}
      data-pressed={isPressed ? 'true' : undefined}
      whileHover={enableSpring ? { y: -1, scale: 1.01 } : undefined}
      whileTap={enableSpring ? { scale: 0.97 } : undefined}
      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={handleBlur}
      {...rest}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className="tactile-ripple"
          data-ripple="true"
          aria-hidden="true"
          style={{
            left: `${r.x}px`,
            top: `${r.y}px`,
            width: `${r.size}px`,
            height: `${r.size}px`
          }}
          onAnimationEnd={() => setRipples((prev) => prev.filter((item) => item.id !== r.id))}
        />
      ))}
      {children}
    </motion.button>
  );
};
