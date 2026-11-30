import { describe, it, expect } from 'vitest';
import { sanitizeStoredComment } from './storage';

describe('IndexedDB Storage Record Integrity & Recovery', () => {
  it('discards unrecoverable non-object records or records missing id/text', () => {
    expect(sanitizeStoredComment(null)).toEqual({ comment: null, modified: true });
    expect(sanitizeStoredComment('corrupt')).toEqual({ comment: null, modified: true });
    expect(sanitizeStoredComment({ id: '', text: 'hello' })).toEqual({ comment: null, modified: true });
    expect(sanitizeStoredComment({ id: 'c1', text: 12345 })).toEqual({ comment: null, modified: true });
  });

  it('recovers interrupted running comments back to queued and strips corrupt enum values', () => {
    const res = sanitizeStoredComment({
      id: 'c-corrupt',
      text: 'Normal comment text',
      status: 'running',
      attempts: -3,
      rulesVersion: NaN,
      createdAt: 'not-a-number',
      modelLabel: 'hacked_label',
      humanLabel: 'invalid_human',
      source: 'unknown_source',
      route: 'bogus_route'
    });

    expect(res.modified).toBe(true);
    expect(res.comment).not.toBeNull();
    expect(res.comment?.status).toBe('queued');
    expect(res.comment?.attempts).toBe(0);
    expect(res.comment?.rulesVersion).toBe(1);
    expect(typeof res.comment?.createdAt).toBe('number');
    expect(res.comment?.modelLabel).toBeUndefined();
    expect(res.comment?.humanLabel).toBeUndefined();
    expect(res.comment?.source).toBeUndefined();
    expect(res.comment?.route).toBeUndefined();
  });

  it('preserves valid comments untouched without marking modified', () => {
    const valid = {
      id: 'c-ok',
      text: 'Valid comment',
      status: 'approved',
      attempts: 1,
      rulesVersion: 2,
      createdAt: 1700000000000,
      modelLabel: 'ok',
      humanLabel: 'ok',
      source: 'on_device',
      route: 'prefer_device'
    };

    const res = sanitizeStoredComment(valid);
    expect(res.modified).toBe(false);
    expect(res.comment).toMatchObject(valid);
  });
});
