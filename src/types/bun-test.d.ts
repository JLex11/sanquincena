declare module 'bun:test' {
  type TestFn = () => void | Promise<void>;

  export interface DescribeFn {
    (label: string, fn: () => void): void;
    skip: (label: string, fn: () => void) => void;
    only: (label: string, fn: () => void) => void;
    todo: (label: string, fn?: () => void) => void;
  }

  export interface TestCaseFn {
    (label: string, fn: TestFn, timeoutMs?: number): void;
    skip: (label: string, fn: TestFn) => void;
    only: (label: string, fn: TestFn) => void;
    todo: (label: string, fn?: TestFn) => void;
    each: <T>(cases: ReadonlyArray<T>) => (
      label: string,
      fn: (...args: T extends ReadonlyArray<unknown> ? T : [T]) => void | Promise<void>,
    ) => void;
  }

  export interface Matchers<T> {
    readonly not: Matchers<T>;
    toBe(expected: T): void;
    toEqual(expected: unknown): void;
    toStrictEqual(expected: unknown): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeDefined(): void;
    toBeTruthy(): void;
    toBeFalsy(): void;
    toBeNaN(): void;
    toBeGreaterThan(expected: number | bigint): void;
    toBeGreaterThanOrEqual(expected: number | bigint): void;
    toBeLessThan(expected: number | bigint): void;
    toBeLessThanOrEqual(expected: number | bigint): void;
    toBeCloseTo(expected: number, numDigits?: number): void;
    toContain(expected: unknown): void;
    toContainEqual(expected: unknown): void;
    toHaveLength(expected: number): void;
    toHaveProperty(keyPath: string | ReadonlyArray<string>, value?: unknown): void;
    toMatch(expected: string | RegExp): void;
    toMatchObject(expected: Record<string, unknown>): void;
    toThrow(expected?: string | RegExp | Error | (new (...args: never[]) => Error)): void;
    toBeInstanceOf(expected: new (...args: never[]) => unknown): void;
  }

  export const describe: DescribeFn;
  export const test: TestCaseFn;
  export const it: TestCaseFn;

  export function expect<T>(actual: T): Matchers<T>;
  export function beforeAll(fn: TestFn): void;
  export function afterAll(fn: TestFn): void;
  export function beforeEach(fn: TestFn): void;
  export function afterEach(fn: TestFn): void;
  export function setSystemTime(date?: Date | number): void;
}
