import { Comment } from './types';

/**
 * 20 mild synthetic sample comments spanning various moderation categories.
 * All comments are strictly synthetic. No real PII or real user messages.
 */
export const SYNTHETIC_SAMPLE_COMMENTS: readonly Omit<Comment, 'id' | 'createdAt'>[] = [
  {
    text: 'Great explanation of TypeScript generics! Really helped me clean up my types.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Click this link right now to win $1000 in free cryptocurrency: http://free-token-giveaway.fake',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'You are completely incompetent and should delete your account immediately.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Sharing confidential company credentials: username=admin, password=secret!',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'I disagree with your conclusion on database indexing, but appreciate the benchmarks.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Buy cheap followers and likes at https://boost-social-stats.fake with fast delivery.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Stop posting such idiotic nonsense, nobody here wants to read your garbage.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Please remember that all discussions must follow rule 1: be respectful to newcomers.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Could you clarify the difference between useEffect and useLayoutEffect in React 19?',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Special discount code 50% OFF on designer shoes: use code SCAM50 at shady-store.fake',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Are you blind or just willfully ignorant? Read the documentation before commenting.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Posting private phone number for doxxing: +1-555-018-9922.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'The documentation for the Prompt API states that 8 GB systems use the CPU backend.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Invest in our automated high-yield forex robot: guaranteed 300% returns weekly!',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Your logic makes no sense whatsoever, you utter clown.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Is this considered rude or just dry sarcastic humor? Hard to tell without voice tone.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Nice writeup! Could you add a code snippet showing error boundary integration?',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Telegram trading signals group link: t.me/fake_signals_scam_join_fast',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'What a pathetic waste of bandwidth this entire blog post turned out to be.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  },
  {
    text: 'Exceeding character limit and violating community guidelines on external referral links.',
    status: 'queued',
    attempts: 0,
    rulesVersion: 1
  }
];

export function createSyntheticComments(): Comment[] {
  const now = Date.now();
  return SYNTHETIC_SAMPLE_COMMENTS.map((sample, idx) => ({
    ...sample,
    id: `synthetic-${now}-${idx + 1}`,
    createdAt: now + idx
  }));
}
