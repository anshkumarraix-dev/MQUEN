import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export interface AnimatedCounterProps {
  value: number;
  className?: string;
}

/**
 * Displays a numeric counter whose DOM text updates immediately while sliding
 * smoothly between values when reduced motion is off.
 */
export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({ value, className = '' }) => {
  const reducedMotion = useReducedMotion();

  if (reducedMotion) {
    return <span className={`mono-metric ${className}`.trim()}>{value}</span>;
  }

  return (
    <span className={`animated-counter ${className}`.trim()}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          className="mono-metric animated-counter__digit"
          initial={{ y: -6, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 6, opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
};
