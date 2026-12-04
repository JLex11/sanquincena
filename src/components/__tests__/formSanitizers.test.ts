import { describe, expect, test } from 'bun:test';
import {
  formatIsoDateBeforeChange,
  isValidISODateInput,
  sanitizeDayInput,
  sanitizeDecimalInput,
} from '../ui/formSanitizers';

describe('components/ui/formSanitizers', () => {
  test('sanitizeDecimalInput accepts digits, normalizes commas, caps decimals & maxLength', () => {
    expect(sanitizeDecimalInput('', '26,8')).toBe('26.8');
    expect(sanitizeDecimalInput('10.', '10.259')).toBe('10.25');
    expect(sanitizeDecimalInput('', '.5')).toBe('0.5');
    expect(sanitizeDecimalInput('123.45', '123.4567')).toBe('123.45');
    expect(sanitizeDecimalInput('1234.56', '12345.67')).toBe('1234.56');
    expect(sanitizeDecimalInput('12', '')).toBe('');
  });

  test('sanitizeDayInput keeps at most 2 numeric digits', () => {
    expect(sanitizeDayInput('1a5b')).toBe('15');
    expect(sanitizeDayInput('315')).toBe('31');
    expect(sanitizeDayInput('abc')).toBe('');
  });

  test('formatIsoDateBeforeChange auto-formats YYYYMMDD -> YYYY-MM-DD and handles backspace cleanly', () => {
    expect(formatIsoDateBeforeChange('', '2026')).toBe('2026');
    expect(formatIsoDateBeforeChange('2026', '20260')).toBe('2026-0');
    expect(formatIsoDateBeforeChange('2026-03', '2026-0315')).toBe('2026-03-15');
    expect(formatIsoDateBeforeChange('2026-0', '2026-')).toBe('2026');
    expect(formatIsoDateBeforeChange('2026-', '2026')).toBe('2026');
    expect(formatIsoDateBeforeChange('', '2026031599')).toBe('2026-03-15');
    expect(formatIsoDateBeforeChange('2026', '')).toBe('');
  });

  test('isValidISODateInput validates format and real calendar dates', () => {
    expect(isValidISODateInput('2026-03-15')).toBe(true);
    expect(isValidISODateInput('2028-02-29')).toBe(true);
    expect(isValidISODateInput('2026-02-29')).toBe(false);
    expect(isValidISODateInput('2026-13-01')).toBe(false);
    expect(isValidISODateInput('20260315')).toBe(false);
  });
});
