import { Comment, Label, VALID_LABELS } from './types';
import { EvalItem } from './metrics';

/**
 * Sanitizes a cell to prevent CSV formula injection attacks in Excel / Google Sheets.
 * Section 9: "CSV export neutralizes cells starting = + - @ tab CR, with correct quoting."
 */
export function sanitizeCsvCell(value: string | number | undefined | null): string {
  if (value === null || value === undefined) {
    return '""';
  }

  let str = String(value);

  // Neutralize formula trigger characters even after leading spaces
  if (/^[ \t\r\n]*[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }

  // Escape inner double quotes
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Exports comments array to CSV with formula injection defense.
 */
export function exportCommentsToCsv(comments: Comment[]): string {
  const headers = [
    'id',
    'text',
    'status',
    'route',
    'routeReason',
    'modelLabel',
    'humanLabel',
    'source',
    'latencyMs',
    'attempts',
    'explanation',
    'rulesVersion',
    'createdAt'
  ];

  const rows = comments.map((c) => [
    sanitizeCsvCell(c.id),
    sanitizeCsvCell(c.text),
    sanitizeCsvCell(c.status),
    sanitizeCsvCell(c.route),
    sanitizeCsvCell(c.routeReason),
    sanitizeCsvCell(c.modelLabel),
    sanitizeCsvCell(c.humanLabel),
    sanitizeCsvCell(c.source),
    sanitizeCsvCell(c.latencyMs),
    sanitizeCsvCell(c.attempts),
    sanitizeCsvCell(c.explanation),
    sanitizeCsvCell(c.rulesVersion),
    sanitizeCsvCell(c.createdAt)
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Parses eval or import CSV content.
 * Supports standard CSV with quoted text. Max 500 comments, 5000 chars per comment.
 */
export function parseCommentsCsv(csvText: string): { items: EvalItem[]; errors: string[] } {
  const items: EvalItem[] = [];
  const errors: string[] = [];

  if (!csvText || !csvText.trim()) {
    return { items, errors: ['CSV content is empty.'] };
  }

  // Simple and robust CSV line splitter that respects quoted strings containing newlines/commas
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentField += '"';
        i++; // skip escaped quote
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some((f) => f.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += char;
    }
  }

  if (currentField || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((f) => f.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length <= 1) {
    return { items, errors: ['CSV contains no data rows beyond headers.'] };
  }

  const headerRow = rows[0].map((h) => h.trim().toLowerCase());
  const idIdx = headerRow.indexOf('id');
  const textIdx = headerRow.indexOf('text');
  const expectedIdx = headerRow.indexOf('expected') !== -1 ? headerRow.indexOf('expected') : headerRow.indexOf('true_label');
  const splitIdx = headerRow.indexOf('split');

  if (textIdx === -1) {
    return { items, errors: ['Missing required "text" column in CSV header.'] };
  }

  // Enforce Section 9 limit: max 500 comments
  const dataRows = rows.slice(1, 501);

  for (let idx = 0; idx < dataRows.length; idx++) {
    const row = dataRows[idx];
    const text = (row[textIdx] || '').slice(0, 5000).trim(); // Cap at 5000 chars
    if (!text) continue;

    const id = idIdx !== -1 && row[idIdx] ? row[idIdx].trim() : `eval-${idx + 1}`;
    const rawExpected = expectedIdx !== -1 && row[expectedIdx] ? row[expectedIdx].trim().toLowerCase() : 'ok';
    const split = splitIdx !== -1 && row[splitIdx] ? row[splitIdx].trim().toLowerCase() : 'test';

    const expected: Label = (VALID_LABELS as readonly string[]).includes(rawExpected)
      ? (rawExpected as Label)
      : 'ok';

    items.push({
      id,
      text,
      expected,
      split
    });
  }

  return { items, errors };
}

export interface ImportValidationResult {
  validTexts: string[];
  totalFound: number;
  acceptedCount: number;
  rejectedCount: number;
  truncatedCount: number;
  fileTooLarge: boolean;
  message: string;
}

/**
 * Section 1.6: Shared validator for paste, .txt and .csv:
 * - File up to 1 MB (1,048,576 bytes)
 * - Maximum 500 comments per import
 * - Maximum 5,000 characters per comment
 * Informs the user of rejected comments or truncation.
 */
export function validateImportPayload(
  rawLinesOrTexts: string[],
  fileSizeBytes?: number
): ImportValidationResult {
  const MAX_FILE_SIZE = 1024 * 1024; // 1 MB
  const MAX_COMMENTS = 500;
  const MAX_CHARS_PER_COMMENT = 5000;

  if (fileSizeBytes !== undefined && fileSizeBytes > MAX_FILE_SIZE) {
    return {
      validTexts: [],
      totalFound: rawLinesOrTexts.length,
      acceptedCount: 0,
      rejectedCount: rawLinesOrTexts.length,
      truncatedCount: 0,
      fileTooLarge: true,
      message: `File size exceeds 1 MB limit (${(fileSizeBytes / (1024 * 1024)).toFixed(2)} MB). Import rejected.`
    };
  }

  const cleaned = rawLinesOrTexts.map((t) => t.trim()).filter((t) => t.length > 0);
  const totalFound = cleaned.length;

  let truncatedCount = 0;
  // Cap at 500 comments
  const candidateSlice = cleaned.slice(0, MAX_COMMENTS);
  const rejectedCount = Math.max(0, totalFound - MAX_COMMENTS);

  const validTexts = candidateSlice.map((text) => {
    if (text.length > MAX_CHARS_PER_COMMENT) {
      truncatedCount++;
      return text.slice(0, MAX_CHARS_PER_COMMENT);
    }
    return text;
  });

  const notes: string[] = [];
  notes.push(`Accepted ${validTexts.length} comment(s).`);
  if (rejectedCount > 0) {
    notes.push(`${rejectedCount} comment(s) rejected (exceeded 500 comment limit).`);
  }
  if (truncatedCount > 0) {
    notes.push(`${truncatedCount} comment(s) truncated to 5,000 characters.`);
  }

  return {
    validTexts,
    totalFound,
    acceptedCount: validTexts.length,
    rejectedCount,
    truncatedCount,
    fileTooLarge: false,
    message: notes.join(' ')
  };
}
