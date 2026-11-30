import React from 'react';
import { AnimatedCounter } from './AnimatedCounter';

export interface BentoKpiStats {
  total: number;
  queued: number;
  running: number;
  waitingNetwork: number;
  needsReview: number;
  approved: number;
  removed: number;
  failed: number;
  flagged: number;
  completed: number;
  progressPercent: number;
  avgLatency: number;
  etaSeconds: number;
}

export interface BentoKpiStripProps {
  stats: BentoKpiStats;
}

export const BentoKpiStrip: React.FC<BentoKpiStripProps> = ({ stats }) => {
  return (
    <section
      className="bento-kpi-grid"
      role="region"
      aria-label="Moderation Queue Status"
    >
      {/* Card 1: Progress + Queued / Running Micro-Badges */}
      <div className="bento-card bento-card--progress">
        <div className="bento-card__top">
          <span className="bento-card__label">Queue Progress</span>
          <span className="bento-card__pct mono-metric">{stats.progressPercent}%</span>
        </div>

        <div className="bento-card__sub-row" aria-live="polite" aria-atomic="true">
          <span className="mono-metric">
            <AnimatedCounter value={stats.completed} /> / {stats.total} processed
          </span>
          {stats.queued > 0 && (
            <span className="bento-eta mono-metric">
              ~{stats.etaSeconds}s ETA
            </span>
          )}
        </div>

        <div
          className="progress-track"
          role="progressbar"
          aria-label="Moderation queue progress"
          aria-valuenow={stats.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="progress-fill" style={{ width: `${stats.progressPercent}%` }} />
        </div>

        <div className="quick-stats-row">
          <span className="bento-micro-badge">
            Queued: <strong style={{ color: '#f8fafc' }}><AnimatedCounter value={stats.queued} /></strong>
          </span>
          <span className="bento-micro-badge bento-micro-badge--cyan">
            Running: <strong style={{ color: '#38bdf8' }}><AnimatedCounter value={stats.running} /></strong>
          </span>
        </div>
      </div>

      {/* Card 2: Needs Review */}
      <div className="bento-card bento-card--amber">
        <div className="bento-card__top">
          <span className="bento-card__label">Needs Review</span>
          <span className="bento-dot bento-dot--amber" aria-hidden="true" />
        </div>
        <div className="bento-card__big-value" style={{ color: '#fbbf24' }}>
          <AnimatedCounter value={stats.needsReview} />
        </div>
        <div className="bento-card__footnote">
          {stats.waitingNetwork > 0 ? (
            <span className="bento-micro-badge bento-micro-badge--amber">
              Waiting Net: <AnimatedCounter value={stats.waitingNetwork} />
            </span>
          ) : (
            <span>Awaiting moderator decision</span>
          )}
        </div>
      </div>

      {/* Card 3: Flagged / Failed */}
      <div className="bento-card bento-card--rose">
        <div className="bento-card__top">
          <span className="bento-card__label">Flagged / Failed</span>
          <span className="bento-dot bento-dot--rose" aria-hidden="true" />
        </div>
        <div className="bento-card__split">
          <div>
            <div className="bento-card__big-value" style={{ color: '#fb7185' }}>
              <AnimatedCounter value={stats.flagged} />
            </div>
            <div className="bento-card__split-label">Flagged</div>
          </div>
          <div className="bento-card__divider" aria-hidden="true" />
          <div>
            <div
              className="bento-card__big-value"
              style={{ color: stats.failed > 0 ? '#f43f5e' : '#64748b' }}
            >
              <AnimatedCounter value={stats.failed} />
            </div>
            <div className="bento-card__split-label">Failed</div>
          </div>
        </div>
      </div>

      {/* Card 4: Finalized (Approved / Removed) */}
      <div className="bento-card bento-card--emerald">
        <div className="bento-card__top">
          <span className="bento-card__label">Finalized</span>
          <span className="bento-dot bento-dot--emerald" aria-hidden="true" />
        </div>
        <div className="bento-card__split">
          <div>
            <div className="bento-card__big-value" style={{ color: '#34d399' }}>
              <AnimatedCounter value={stats.approved} />
            </div>
            <div className="bento-card__split-label">Approved</div>
          </div>
          <div className="bento-card__divider" aria-hidden="true" />
          <div>
            <div className="bento-card__big-value" style={{ color: '#94a3b8' }}>
              <AnimatedCounter value={stats.removed} />
            </div>
            <div className="bento-card__split-label">Removed</div>
          </div>
        </div>
      </div>
    </section>
  );
};
