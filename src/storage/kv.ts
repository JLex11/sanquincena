import type { Configuration, MMKV as NitroMMKV } from 'nitro-mmkv';

declare const require: (specifier: string) => unknown;

export interface SyncKeyValueStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
  clearAll(): void;
}

export function createMemoryStore(
  initial?: Record<string, string>,
): SyncKeyValueStore {
  const backing = new Map<string, string>(
    initial ? Object.entries(initial) : undefined,
  );
  return {
    getString(key: string): string | undefined {
      return backing.get(key);
    },
    set(key: string, value: string): void {
      backing.set(key, value);
    },
    remove(key: string): void {
      backing.delete(key);
    },
    clearAll(): void {
      backing.clear();
    },
  };
}

export function createMMKVStore(id?: string): SyncKeyValueStore {
  const mod = require('nitro-mmkv') as {
    MMKV: new (configuration?: Configuration) => NitroMMKV;
  };
  const trimmedId = id?.trim();
  const mmkv = trimmedId ? new mod.MMKV({ id: trimmedId }) : new mod.MMKV();
  return {
    getString(key: string): string | undefined {
      return mmkv.getString(key);
    },
    set(key: string, value: string): void {
      mmkv.set(key, value);
    },
    remove(key: string): void {
      mmkv.remove(key);
    },
    clearAll(): void {
      mmkv.clearAll();
    },
  };
}
