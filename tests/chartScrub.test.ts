import { describe, expect, test } from 'bun:test';
import { chartScrubIndex } from '../src/components/chartScrub';

describe('chart scrub position', () => {
  test('selects the nearest point at the current touch position', () => {
    expect(chartScrubIndex(6, 6, 300, 101)).toBe(0);
    expect(chartScrubIndex(81, 6, 300, 101)).toBe(25);
    expect(chartScrubIndex(231, 6, 300, 101)).toBe(75);
    expect(chartScrubIndex(306, 6, 300, 101)).toBe(100);
  });
  test('clamps touches beyond the plot and handles degenerate data', () => {
    expect(chartScrubIndex(-100, 6, 300, 101)).toBe(0);
    expect(chartScrubIndex(500, 6, 300, 101)).toBe(100);
    expect(chartScrubIndex(42, 6, 300, 1)).toBe(0);
    expect(chartScrubIndex(6, 6, 0, 101)).toBe(0);
  });
});
