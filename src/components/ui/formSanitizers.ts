import { daysBetweenISO } from '../../domain/format';

export function sanitizeDecimalInput(
  previous: string,
  proposed: string,
  maxDecimals = 2,
  maxLength = 7,
): string {
  if (proposed === '') return '';
  const normalized = proposed.replace(/,/g, '.');
  let result = '';
  let sawDot = false;
  let decimals = 0;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (ch >= '0' && ch <= '9') {
      if (sawDot) {
        if (decimals >= maxDecimals) continue;
        decimals += 1;
      }
      result += ch;
    } else if (ch === '.' && !sawDot) {
      sawDot = true;
      result += result === '' ? '0.' : '.';
    }
  }

  if (result.length > maxLength) {
    return previous;
  }
  return result;
}

export function sanitizeDayInput(proposed: string): string {
  return proposed.replace(/\D/g, '').slice(0, 2);
}

export function formatIsoDateBeforeChange(
  previous: string,
  proposed: string,
): string {
  if (proposed === '') return '';
  const digits = proposed.replace(/\D/g, '').slice(0, 8);
  const prevDigits = previous.replace(/\D/g, '');
  const isDeleting = proposed.length < previous.length;
  if (
    isDeleting &&
    digits === prevDigits &&
    (previous.endsWith('-') || proposed.length <= 4)
  ) {
    return proposed;
  }
  if (digits.length <= 4) {
    return !isDeleting && proposed.endsWith('-') && digits.length === 4
      ? `${digits}-`
      : digits;
  }
  if (digits.length <= 6) {
    const monthPart = `${digits.slice(0, 4)}-${digits.slice(4)}`;
    return !isDeleting && proposed.endsWith('-') && digits.length === 6
      ? `${monthPart}-`
      : monthPart;
  }
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

export function isValidISODateInput(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  try {
    daysBetweenISO(value, value);
    return true;
  } catch {
    return false;
  }
}
