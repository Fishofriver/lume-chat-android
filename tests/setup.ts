import { beforeEach } from "vitest";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const localStorage = new MemoryStorage();
const sessionStorage = new MemoryStorage();

const globals = globalThis as unknown as {
  window?: typeof globalThis;
  localStorage?: Storage;
  sessionStorage?: Storage;
};

if (!globals.window) {
  globals.window = globalThis;
}
globals.localStorage = localStorage;
globals.sessionStorage = sessionStorage;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
