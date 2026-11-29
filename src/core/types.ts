export type Label = 'ok' | 'spam' | 'insult' | 'rule_break' | 'unsure';

export type ModelLabel = Label | 'invalid';

export const VALID_LABELS: readonly Label[] = [
  'ok',
  'spam',
  'insult',
  'rule_break',
  'unsure'
] as const;

export type Source = 'on_device' | 'in_cloud';

export type Route =
  | 'prefer_device'
  | 'only_device'
  | 'only_cloud'
  | 'wait'
  | 'manual';

export type Status =
  | 'queued'
  | 'waiting_network'
  | 'running'
  | 'needs_review'
  | 'approved'
  | 'removed'
  | 'failed';

export interface Comment {
  id: string;
  text: string;
  status: Status;
  route?: Route;
  routeReason?: string;
  modelLabel?: ModelLabel;
  humanLabel?: Label;
  source?: Source;
  latencyMs?: number;
  attempts: number;
  explanation?: string;
  errorCode?: string;
  rulesVersion: number;
  createdAt: number;
}

export interface RoutingInput {
  text: string;
  isOnline: boolean;
  hasConsented: boolean;
  previousAttempt?: {
    source: Source;
    label: ModelLabel;
  };
}
