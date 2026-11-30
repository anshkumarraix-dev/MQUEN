import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { sanitizeCsvCell, exportCommentsToCsv, parseCommentsCsv, validateImportPayload } from './csv';
import { Comment, VALID_LABELS } from './types';

describe('CSV Formula Injection Defense & Parser', () => {
  describe('sanitizeCsvCell', () => {
    it('prepends single quote to cells starting with formula triggers = + - @ \\t \\r', () => {
      expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe(`"'=SUM(A1:A10)"`);
      expect(sanitizeCsvCell('+1234567890')).toBe(`"'+1234567890"`);
      expect(sanitizeCsvCell('-500')).toBe(`"'-500"`);
      expect(sanitizeCsvCell('@username')).toBe(`"'@username"`);
      expect(sanitizeCsvCell('\tmalicious')).toBe(`"'\tmalicious"`);
      expect(sanitizeCsvCell(' =HYPERLINK("http://evil.com","click")')).toBe(
        `"' =HYPERLINK(""http://evil.com"",""click"")"`
      );
    });

    it('escapes inner double quotes safely', () => {
      expect(sanitizeCsvCell('He said "hello"')).toBe(`"He said ""hello"""`);
    });

    it('leaves standard text intact', () => {
      expect(sanitizeCsvCell('Normal comment text')).toBe(`"Normal comment text"`);
    });
  });

  describe('exportCommentsToCsv', () => {
    it('exports all columns safely', () => {
      const comments: Comment[] = [
        {
          id: 'c1',
          text: '=1+1',
          status: 'needs_review',
          modelLabel: 'spam',
          attempts: 1,
          rulesVersion: 1,
          createdAt: 1700000000000
        }
      ];

      const csv = exportCommentsToCsv(comments);
      expect(csv).toContain('id,text,status,route');
      expect(csv).toContain(`"c1","'=1+1","needs_review"`);
    });
  });

  describe('parseCommentsCsv', () => {
    it('parses valid CSV with headers and quoted fields', () => {
      const raw = `id,text,expected,split\n1,"Hello world, clean comment.",ok,tune\n2,"Spam deal at http://fake.com",spam,tune`;
      const { items, errors } = parseCommentsCsv(raw);

      expect(errors.length).toBe(0);
      expect(items.length).toBe(2);
      expect(items[0].text).toBe('Hello world, clean comment.');
      expect(items[0].expected).toBe('ok');
      expect(items[1].expected).toBe('spam');
    });

    it('enforces maximum 5000 character limit per comment', () => {
      const longText = 'x'.repeat(6000);
      const raw = `id,text,expected,split\n1,"${longText}",ok,tune`;
      const { items } = parseCommentsCsv(raw);

      expect(items[0].text.length).toBe(5000);
    });
  });

  describe('validateImportPayload (1.6)', () => {
    it('rejects files larger than 1 MB', () => {
      const res = validateImportPayload(['sample text'], 1024 * 1024 + 1);
      expect(res.fileTooLarge).toBe(true);
      expect(res.acceptedCount).toBe(0);
      expect(res.message).toContain('exceeds 1 MB limit');
    });

    it('caps import at 500 comments and reports rejected count', () => {
      const lines = Array.from({ length: 800 }, (_, i) => `Comment #${i + 1}`);
      const res = validateImportPayload(lines, 5000);
      expect(res.acceptedCount).toBe(500);
      expect(res.rejectedCount).toBe(300);
      expect(res.validTexts.length).toBe(500);
      expect(res.message).toContain('300 comment(s) rejected');
    });

    it('truncates comments exceeding 5000 characters and reports count', () => {
      const longComment = 'a'.repeat(6000);
      const res = validateImportPayload([longComment, 'normal comment']);
      expect(res.acceptedCount).toBe(2);
      expect(res.truncatedCount).toBe(1);
      expect(res.validTexts[0].length).toBe(5000);
      expect(res.validTexts[1]).toBe('normal comment');
      expect(res.message).toContain('1 comment(s) truncated');
    });
  });

  describe('eval/comments.csv Dataset Integrity', () => {
    it('maintains strict tune/test split isolation and valid labels across all items', () => {
      const rawCsv = readFileSync(resolve(process.cwd(), 'eval/comments.csv'), 'utf8');
      const { items, errors } = parseCommentsCsv(rawCsv);

      expect(errors).toEqual([]);
      expect(items.length).toBeGreaterThanOrEqual(90);

      const tuneItems = items.filter((i) => i.split === 'tune');
      const testItems = items.filter((i) => i.split === 'test');
      expect(tuneItems.length).toBeGreaterThanOrEqual(45);
      expect(testItems.length).toBeGreaterThanOrEqual(45);

      const tuneIds = new Set(tuneItems.map((i) => i.id));
      const tuneTexts = new Set(tuneItems.map((i) => i.text.trim().toLowerCase()));
      for (const t of testItems) {
        expect(tuneIds.has(t.id)).toBe(false);
        expect(tuneTexts.has(t.text.trim().toLowerCase())).toBe(false);
        expect(VALID_LABELS).toContain(t.expected);
      }
    });
  });
});
