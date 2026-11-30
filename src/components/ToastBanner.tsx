import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { TactileButton } from './TactileButton';
import { IconAlert, IconCheck, IconClose, IconInfo } from './Icons';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
}

export interface ToastBannerProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

export const ToastBanner: React.FC<ToastBannerProps> = ({ toast, onDismiss }) => {
  const reducedMotion = useReducedMotion();

  if (!toast) return null;

  const isError = toast.tone === 'error';

  const renderIcon = () => {
    switch (toast.tone) {
      case 'success':
        return <IconCheck size={16} />;
      case 'warning':
      case 'error':
        return <IconAlert size={16} />;
      default:
        return <IconInfo size={16} />;
    }
  };

  return (
    <motion.div
      key={toast.id}
      className={`toast-banner toast-banner--${toast.tone} glass-surface`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      initial={reducedMotion ? false : { opacity: 0, y: -6 }}
      animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="toast-banner__message">
        {renderIcon()}
        <span>{toast.message}</span>
      </span>
      <TactileButton
        variant="secondary"
        size="sm"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        <IconClose size={14} />
        <span>Dismiss</span>
      </TactileButton>
    </motion.div>
  );
};
