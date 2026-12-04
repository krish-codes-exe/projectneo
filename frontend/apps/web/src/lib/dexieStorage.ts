import Dexie, { type Table } from 'dexie';
import type { Storage } from '@eventshield/core';

interface KvRecord {
  key: string;
  value: unknown;
}

class EventShieldDexieDb extends Dexie {
  kv!: Table<KvRecord, string>;

  constructor() {
    super('eventshield_local');
    this.version(1).stores({
      kv: 'key',
    });
  }
}

/**
 * IndexedDBStorage implements @eventshield/core's Storage interface using Dexie.
 */
export class IndexedDBStorage implements Storage {
  private readonly db = new EventShieldDexieDb();

  async get<T>(key: string): Promise<T | undefined> {
    const row = await this.db.kv.get(key);
    return row ? (row.value as T) : undefined;
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.db.kv.put({ key, value });
  }

  async delete(key: string): Promise<void> {
    await this.db.kv.delete(key);
  }

  async list<T>(prefix: string): Promise<T[]> {
    const rows = await this.db.kv.where('key').startsWith(prefix).toArray();
    return rows.map((r) => r.value as T);
  }
}
