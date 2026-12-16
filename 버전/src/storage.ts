import { APP_NAME, APP_VERSION, getSeoulTimestamp } from './version';
import type { BackupEnvelope, MyDailyStore } from './types';

const DB_NAME = 'my_daily_db';
const DB_VERSION = 1;
const STORE_NAME = 'state';
const RECORD_KEY = 'primary_store';
const FALLBACK_LS_KEY = 'my_daily_store_fallback_v1';
const BACKUP_META_KEY = 'my_daily_last_backup_meta';

const DEFAULT_STORE: MyDailyStore = {
  entries: [],
  goals: [],
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export function normalizeStore(raw: unknown): MyDailyStore {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STORE };
  }
  const obj = raw as Record<string, unknown>;
  const entries = Array.isArray(obj.entries) ? obj.entries : [];
  const goals = Array.isArray(obj.goals) ? obj.goals : [];
  const lastSyncedAt = typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined;
  return { entries, goals, lastSyncedAt };
}

export async function loadStore(): Promise<MyDailyStore> {
  try {
    const db = await openDatabase();
    const data = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (data) {
      return normalizeStore(data);
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const cached = localStorage.getItem(FALLBACK_LS_KEY);
    if (cached) {
      return normalizeStore(JSON.parse(cached));
    }
  } catch {
    // Ignore parse error
  }

  return { ...DEFAULT_STORE };
}

export async function saveStore(storeData: MyDailyStore): Promise<void> {
  const normalized = normalizeStore(storeData);

  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota limits
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(normalized, RECORD_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // IndexedDB unavailable; localStorage already saved
  }
}

export function createBackupEnvelope(payload: MyDailyStore): BackupEnvelope<MyDailyStore> {
  const envelope: BackupEnvelope<MyDailyStore> = {
    app: APP_NAME,
    version: APP_VERSION,
    exportedAtSeoul: `${getSeoulTimestamp()} (Asia/Seoul)`,
    data: normalizeStore(payload),
  };

  try {
    localStorage.setItem(
      BACKUP_META_KEY,
      JSON.stringify({
        version: envelope.version,
        exportedAtSeoul: envelope.exportedAtSeoul,
      })
    );
  } catch {
    // Ignore storage error
  }

  return envelope;
}

export function validateBackupEnvelope(raw: unknown): {
  ok: boolean;
  message: string;
  data?: MyDailyStore;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: '올바른 JSON 객체 형식이 아닙니다.' };
  }
  const obj = raw as Record<string, unknown>;
  if (!obj.data || typeof obj.data !== 'object') {
    return { ok: false, message: '복원할 data 영역이 없거나 손상되었습니다.' };
  }
  const versionLabel = typeof obj.version === 'string' ? obj.version : '버전 미기재';
  return {
    ok: true,
    message: `검증 완료 (${versionLabel})`,
    data: normalizeStore(obj.data),
  };
}

let syncInFlight = false;

export async function runGuardedSync(syncFn: () => Promise<void>): Promise<boolean> {
  if (syncInFlight) return false;
  syncInFlight = true;
  try {
    await syncFn();
    return true;
  } finally {
    syncInFlight = false;
  }
}
