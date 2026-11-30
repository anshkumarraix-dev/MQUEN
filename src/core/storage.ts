import { Comment, Label, ModelLabel, Route, Source, Status, VALID_LABELS } from './types';

const VALID_STATUSES: readonly Status[] = [
  'queued',
  'running',
  'waiting_network',
  'needs_review',
  'approved',
  'removed',
  'failed'
];

const VALID_ROUTES: readonly Route[] = [
  'prefer_device',
  'only_device',
  'only_cloud',
  'wait',
  'manual'
];

const VALID_SOURCES: readonly Source[] = ['on_device', 'in_cloud'];

function isValidLabel(v: unknown): v is Label {
  return typeof v === 'string' && (VALID_LABELS as readonly string[]).includes(v);
}

function isValidModelLabel(v: unknown): v is ModelLabel {
  return v === 'invalid' || isValidLabel(v);
}

/**
 * Validates and recovers a raw record loaded from IndexedDB.
 * Returns `{ comment: null, modified: true }` for unrecoverable records missing id/text,
 * resets interrupted `'running'` statuses to `'queued'`, and strips corrupt enum fields.
 */
export function sanitizeStoredComment(raw: unknown): {
  comment: Comment | null;
  modified: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return { comment: null, modified: true };
  }

  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim() || typeof record.text !== 'string') {
    return { comment: null, modified: true };
  }

  let modified = false;

  let status: Status;
  if (record.status === 'running') {
    status = 'queued';
    modified = true;
  } else if (typeof record.status === 'string' && (VALID_STATUSES as readonly string[]).includes(record.status)) {
    status = record.status as Status;
  } else {
    status = 'needs_review';
    modified = true;
  }

  const attempts =
    typeof record.attempts === 'number' && Number.isFinite(record.attempts) && record.attempts >= 0
      ? Math.floor(record.attempts)
      : (modified = true, 0);

  const rulesVersion =
    typeof record.rulesVersion === 'number' && Number.isFinite(record.rulesVersion) && record.rulesVersion >= 1
      ? Math.floor(record.rulesVersion)
      : (modified = true, 1);

  const createdAt =
    typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
      ? record.createdAt
      : (modified = true, Date.now());

  const modelLabel = isValidModelLabel(record.modelLabel)
    ? record.modelLabel
    : (record.modelLabel !== undefined && (modified = true), undefined);

  const humanLabel = isValidLabel(record.humanLabel)
    ? record.humanLabel
    : (record.humanLabel !== undefined && (modified = true), undefined);

  const source =
    typeof record.source === 'string' && (VALID_SOURCES as readonly string[]).includes(record.source)
      ? (record.source as Source)
      : (record.source !== undefined && (modified = true), undefined);

  const route =
    typeof record.route === 'string' && (VALID_ROUTES as readonly string[]).includes(record.route)
      ? (record.route as Route)
      : (record.route !== undefined && (modified = true), undefined);

  const latencyMs =
    typeof record.latencyMs === 'number' && Number.isFinite(record.latencyMs) && record.latencyMs >= 0
      ? record.latencyMs
      : undefined;

  const comment: Comment = {
    id: record.id,
    text: record.text.slice(0, 5000),
    status,
    attempts,
    rulesVersion,
    createdAt,
    ...(route ? { route } : {}),
    ...(typeof record.routeReason === 'string' ? { routeReason: record.routeReason } : {}),
    ...(modelLabel ? { modelLabel } : {}),
    ...(humanLabel ? { humanLabel } : {}),
    ...(source ? { source } : {}),
    ...(latencyMs !== undefined ? { latencyMs } : {}),
    ...(typeof record.explanation === 'string' ? { explanation: record.explanation } : {}),
    ...(typeof record.errorCode === 'string' ? { errorCode: record.errorCode } : {})
  };

  if (record.text.length > 5000) {
    modified = true;
  }

  return { comment, modified };
}
