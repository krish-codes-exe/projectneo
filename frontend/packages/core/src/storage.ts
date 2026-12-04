export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  list<T>(prefix: string): Promise<T[]>;
}

/**
 * Pure in-memory Storage implementation for unit tests and ephemeral runners.
 */
export class MemoryStorage implements Storage {
  private readonly store = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    return this.store.get(key) as T | undefined;
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list<T>(prefix: string): Promise<T[]> {
    const results: T[] = [];
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) {
        results.push(v as T);
      }
    }
    return results;
  }

  clear(): void {
    this.store.clear();
  }
}
