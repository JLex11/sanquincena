import { describe, expect, test } from 'bun:test';
import {
  addDaysISO,
  applyCopTextEdit,
  clampDayOfMonth,
  daysBetweenISO,
  daysInMonth,
  formatCOP,
  formatSpanishDate,
  parseCopDigits,
  todayISODate,
} from '../format';

describe('formatCOP', () => {
  test('formats standard COP amounts with dot thousands separator', () => {
    expect(formatCOP(0)).toBe('$0');
    expect(formatCOP(950)).toBe('$950');
    expect(formatCOP(1000)).toBe('$1.000');
    expect(formatCOP(4850000)).toBe('$4.850.000');
    expect(formatCOP(-1850000)).toBe('-$1.850.000');
  });

  test('normalizes -0, NaN, Infinity, and rounds decimals', () => {
    expect(formatCOP(-0)).toBe('$0');
    expect(formatCOP(Number.NaN)).toBe('$0');
    expect(formatCOP(Number.POSITIVE_INFINITY)).toBe('$0');
    expect(formatCOP(Number.NEGATIVE_INFINITY)).toBe('$0');
    expect(formatCOP(1234.6)).toBe('$1.235');
    expect(formatCOP(-1234.4)).toBe('-$1.234');
  });

  test('handles signed option', () => {
    expect(formatCOP(0, { signed: true })).toBe('$0');
    expect(formatCOP(-0, { signed: true })).toBe('$0');
    expect(formatCOP(5200000, { signed: true })).toBe('+$5.200.000');
    expect(formatCOP(-1200000, { signed: true })).toBe('-$1.200.000');
  });

  test('handles compact option including $1M boundary', () => {
    expect(formatCOP(0, { compact: true })).toBe('$0');
    expect(formatCOP(500, { compact: true })).toBe('$500');
    expect(formatCOP(850000, { compact: true })).toBe('$850K');
    expect(formatCOP(999900, { compact: true })).toBe('$1M');
    expect(formatCOP(1000000, { compact: true })).toBe('$1M');
    expect(formatCOP(4900000, { compact: true })).toBe('$4,9M');
    expect(formatCOP(-1500000, { compact: true })).toBe('-$1,5M');
    expect(formatCOP(2500000, { compact: true, signed: true })).toBe('+$2,5M');
    expect(formatCOP(1500000000, { compact: true })).toBe('$1,5MM');
  });
});

describe('applyCopTextEdit', () => {
  test('formats digits progressively across thousand and million boundaries', () => {
    expect(applyCopTextEdit('', '')).toBe('');
    expect(applyCopTextEdit('', '5')).toBe('5');
    expect(applyCopTextEdit('123', '1234')).toBe('1.234');
    expect(applyCopTextEdit('123.456', '123.4567')).toBe('1.234.567');
    expect(applyCopTextEdit('123.456', '1293.456')).toBe('1.293.456');
  });

  test('deletes the preceding digit when backspacing a dot separator', () => {
    expect(applyCopTextEdit('1.234', '1234')).toBe('234');
    expect(applyCopTextEdit('12.345.678', '12.345678')).toBe('1.234.678');
    expect(applyCopTextEdit('1.234.567', '1234.567')).toBe('234.567');
  });

  test('handles regular deletion and clearing to empty', () => {
    expect(applyCopTextEdit('1.234', '1.23')).toBe('123');
    expect(applyCopTextEdit('5', '')).toBe('');
  });

  test('rejects non-digit characters and parses pasted currency strings', () => {
    expect(applyCopTextEdit('1.234', '1.234a')).toBe('1.234');
    expect(applyCopTextEdit('1.234', '1.234.')).toBe('1.234');
    expect(applyCopTextEdit('', '$ 4.850.000 COP')).toBe('4.850.000');
  });

  test('collapses leading zeros while preserving single zero', () => {
    expect(applyCopTextEdit('', '0')).toBe('0');
    expect(applyCopTextEdit('0', '00')).toBe('0');
    expect(applyCopTextEdit('', '000')).toBe('0');
    expect(applyCopTextEdit('0', '05')).toBe('5');
    expect(applyCopTextEdit('', '004500')).toBe('4.500');
  });

  test('enforces maxDigits limit', () => {
    expect(applyCopTextEdit('999.999.999.999', '999.999.999.9991', 12)).toBe(
      '999.999.999.999',
    );
    expect(applyCopTextEdit('', '123456789012345', 12)).toBe(
      '123.456.789.012',
    );
  });
});

describe('parseCopDigits', () => {
  test('extracts integer value from formatted COP strings', () => {
    expect(parseCopDigits('')).toBe(0);
    expect(parseCopDigits('0')).toBe(0);
    expect(parseCopDigits('$4.850.000')).toBe(4850000);
    expect(parseCopDigits('abc')).toBe(0);
  });
});

describe('ISO YYYY-MM-DD date helpers', () => {
  test('daysInMonth respects leap years and Gregorian century rules', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(() => daysInMonth(2026, 13)).toThrow(RangeError);
    expect(() => daysInMonth(2026, 0)).toThrow(RangeError);
  });

  test('clampDayOfMonth clamps to month bounds', () => {
    expect(clampDayOfMonth(2026, 2, 31)).toBe('2026-02-28');
    expect(clampDayOfMonth(2028, 2, 31)).toBe('2028-02-29');
    expect(clampDayOfMonth(2026, 5, 0)).toBe('2026-05-01');
    expect(clampDayOfMonth(2026, 12, 15)).toBe('2026-12-15');
  });

  test('addDaysISO handles year rollovers, leap days, and negative offsets', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysISO('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysISO('2026-01-01', 365)).toBe('2027-01-01');
    expect(addDaysISO('2028-01-01', 366)).toBe('2029-01-01');
  });

  test('daysBetweenISO returns exact signed calendar day difference', () => {
    expect(daysBetweenISO('2026-12-02', '2026-12-02')).toBe(0);
    expect(daysBetweenISO('2026-01-01', '2027-01-01')).toBe(365);
    expect(daysBetweenISO('2027-01-01', '2026-01-01')).toBe(-365);
    expect(daysBetweenISO('2028-02-28', '2028-03-01')).toBe(2);
  });

  test('todayISODate uses local calendar year/month/day without UTC shift', () => {
    const lateEvening = new Date(2026, 11, 2, 23, 45, 0);
    expect(todayISODate(lateEvening)).toBe('2026-12-02');
    expect(() => todayISODate(new Date('invalid'))).toThrow(RangeError);
  });

  test('formatSpanishDate formats short, medium, and monthYear styles', () => {
    expect(formatSpanishDate('2026-12-05', 'short')).toBe('05 Dic');
    expect(formatSpanishDate('2026-12-02', 'medium')).toBe('2 Dic 2026');
    expect(formatSpanishDate('2026-12-02')).toBe('2 Dic 2026');
    expect(formatSpanishDate('2026-12-02', 'monthYear')).toBe('Diciembre 2026');
    expect(formatSpanishDate('2026-01-09', 'short')).toBe('09 Ene');
  });

  test('rejects invalid ISO date strings with RangeError', () => {
    expect(() => addDaysISO('2026-02-29', 1)).toThrow(RangeError);
    expect(() => addDaysISO('2026-13-01', 1)).toThrow(RangeError);
    expect(() => daysBetweenISO('not-a-date', '2026-12-02')).toThrow(RangeError);
    expect(() => formatSpanishDate('2026-04-31')).toThrow(RangeError);
  });
});
