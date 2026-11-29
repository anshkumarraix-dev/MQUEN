import { describe, it, expect } from 'vitest';
import { sanitizeCsvCell, exportCommentsToCsv, parseCommentsCsv } from './csv';
import { Comment } from './types';

describe('CSV Formula Injection Defense & Parser', () => {
  describe('sanitizeCsvCell', () => {
    it('prepends single quote to cells starting with formula triggers = + - @ \\t \\r', () => {
      expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe(`"'=SUM(A1:A10)"`);
      expect(sanitizeCsvCell('+1234567890')).toBe(`"'+1234567890"`);
      expect(sanitizeCsvCell('-500')).toBe(`"'-500"`);
      expect(sanitizeCsvCell('@username')).toBe(`"'@username"`);
      expect(sanitizeCsvCell('\tmalicious')).toBe(`"'\tmalicious"`);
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
});
