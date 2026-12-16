import { APP_NAME, APP_VERSION, getSeoulDateKey, getSeoulTimestamp } from './version';
import type {
  BackupEnvelope,
  CloudConfig,
  DailyCompletionMap,
  DailyNote,
  GoalItem,
  MyDailyDataset,
  RoutineItem,
} from './types';

const DB_NAME = 'my_daily_local_first_db';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const PRIMARY_KEY = 'primary_dataset_v1';
const LS_FALLBACK_KEY = 'my_daily_dataset_ls_v1';
const CLOUD_CFG_KEY = 'my_daily_cloud_config_v1';

// Legacy keys scanned during automatic recovery migration
const LEGACY_KEYS = [
  'my-daily-data',
  'mydaily_data',
  'my_daily_store_v1',
  'my_daily_store_fallback_v1',
  'my_daily_data_v1',
];

export function createDefaultDataset(): MyDailyDataset {
  const now = Date.now();
  const today = getSeoulDateKey();
  const defaultRoutines: RoutineItem[] = [
    { id: 'r-1', title: '하루 감사 1줄', tone: 'sand', order: 0, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-2', title: '팔굽혀펴기 10개', tone: 'mint', order: 1, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-3', title: '듀오링고(Duolingo)', tone: 'sky', order: 2, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-4', title: '스픽(SPEAK)', tone: 'lavender', order: 3, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-5', title: '하루독서', tone: 'ivory', order: 4, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-6', title: '훌라후프(5분)', tone: 'mint', order: 5, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-7', title: '어머니에게 전화하기', tone: 'sky', order: 6, createdAt: now, updatedAt: now, deletedAt: null },
  ];

  return {
    routines: defaultRoutines,
    completions: { [today]: {} },
    notes: {
      [today]: {
        dateKey: today,
        mood: '안정',
        tags: ['여유'],
        quickNote: '',
        reflection: '',
        tomorrowPlan: '',
        updatedAt: now,
      },
    },
    goals: [
      {
        id: 'g-1',
        category: '학업 · 독서',
        title: '매주 학술 논문 1편 완독 및 요약 정리',
        startDate: today,
        endDate: '2026-12-31',
        progress: 40,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'g-2',
        category: '건강 루틴',
        title: '매일 팔굽혀펴기 & 훌라후프 5분 유지 (박동일지)',
        startDate: today,
        endDate: '2026-12-31',
        progress: 70,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    updatedAt: now,
  };
}

export function normalizeDataset(raw: unknown): MyDailyDataset {
  const base = createDefaultDataset();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const routines: RoutineItem[] = Array.isArray(obj.routines)
    ? obj.routines.map((r, idx) => {
        const item = (r ?? {}) as Record<string, unknown>;
        return {
          id: typeof item.id === 'string' ? item.id : `r-migrated-${idx}`,
          title: typeof item.title === 'string' ? item.title : '루틴 항목',
          tone: (['ivory', 'mint', 'sky', 'lavender', 'sand'].includes(String(item.tone))
            ? item.tone
            : 'ivory') as RoutineItem['tone'],
          order: typeof item.order === 'number' ? item.order : idx,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
          deletedAt: typeof item.deletedAt === 'number' ? item.deletedAt : null,
        };
      })
    : base.routines;

  const completions: DailyCompletionMap =
    obj.completions && typeof obj.completions === 'object'
      ? (obj.completions as DailyCompletionMap)
      : {};

  const notes: Record<string, DailyNote> =
    obj.notes && typeof obj.notes === 'object'
      ? (obj.notes as Record<string, DailyNote>)
      : {};

  const goals: GoalItem[] = Array.isArray(obj.goals)
    ? obj.goals.map((g, idx) => {
        const item = (g ?? {}) as Record<string, unknown>;
        return {
          id: typeof item.id === 'string' ? item.id : `g-migrated-${idx}`,
          category: typeof item.category === 'string' ? item.category : '일반 목표',
          title: typeof item.title === 'string' ? item.title : '목표 항목',
          startDate: typeof item.startDate === 'string' ? item.startDate : getSeoulDateKey(),
          endDate: typeof item.endDate === 'string' ? item.endDate : '2026-12-31',
          progress: typeof item.progress === 'number' ? Math.max(0, Math.min(100, item.progress)) : 0,
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
          deletedAt: typeof item.deletedAt === 'number' ? item.deletedAt : null,
        };
      })
    : base.goals;

  return {
    routines,
    completions,
    notes,
    goals,
    lastBackupAt: typeof obj.lastBackupAt === 'string' ? obj.lastBackupAt : undefined,
    lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

export function mergeDatasets(local: MyDailyDataset, remote: MyDailyDataset): MyDailyDataset {
  const routineMap = new Map<string, RoutineItem>();
  for (const r of [...local.routines, ...remote.routines]) {
    const prev = routineMap.get(r.id);
    if (!prev || r.updatedAt >= prev.updatedAt) {
      // Preserve deletedAt tombstone if either side deleted it more recently
      routineMap.set(r.id, r);
    }
  }

  const goalMap = new Map<string, GoalItem>();
  for (const g of [...local.goals, ...remote.goals]) {
    const prev = goalMap.get(g.id);
    if (!prev || g.updatedAt >= prev.updatedAt) {
      goalMap.set(g.id, g);
    }
  }

  const mergedCompletions: DailyCompletionMap = { ...remote.completions };
  for (const [dateKey, dayMap] of Object.entries(local.completions)) {
    mergedCompletions[dateKey] = {
      ...(mergedCompletions[dateKey] ?? {}),
      ...dayMap,
    };
  }

  const mergedNotes: Record<string, DailyNote> = { ...remote.notes };
  for (const [dateKey, note] of Object.entries(local.notes)) {
    const prev = mergedNotes[dateKey];
    if (!prev || note.updatedAt >= prev.updatedAt) {
      mergedNotes[dateKey] = note;
    }
  }

  return {
    routines: Array.from(routineMap.values()).sort((a, b) => a.order - b.order),
    completions: mergedCompletions,
    notes: mergedNotes,
    goals: Array.from(goalMap.values()),
    lastBackupAt: local.lastBackupAt ?? remote.lastBackupAt,
    lastSyncedAt: getSeoulTimestamp(),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
  };
}

function openDB(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open error'));
  });
}

export async function loadDataset(): Promise<{ dataset: MyDailyDataset; recoveredFrom?: string }> {
  try {
    const db = await openDB();
    const idbData = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PRIMARY_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (idbData && typeof idbData === 'object') {
      return { dataset: normalizeDataset(idbData) };
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const primaryLs = localStorage.getItem(LS_FALLBACK_KEY);
    if (primaryLs) {
      return { dataset: normalizeDataset(JSON.parse(primaryLs)) };
    }
  } catch {
    // Ignore parse error
  }

  // Scan legacy localStorage keys if present
  for (const key of LEGACY_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        const candidate = parsed?.data ? parsed.data : parsed;
        if (candidate && typeof candidate === 'object') {
          return { dataset: normalizeDataset(candidate), recoveredFrom: key };
        }
      }
    } catch {
      // Continue scanning
    }
  }

  return { dataset: createDefaultDataset() };
}

export async function saveDataset(dataset: MyDailyDataset): Promise<void> {
  const normalized = normalizeDataset({ ...dataset, updatedAt: Date.now() });

  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota errors
  }

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(normalized, PRIMARY_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Fallback already saved
  }
}

export function createBackupEnvelope(dataset: MyDailyDataset): BackupEnvelope {
  return {
    app: APP_NAME,
    version: APP_VERSION,
    exportedAtSeoul: `${getSeoulTimestamp()} (Asia/Seoul)`,
    data: normalizeDataset(dataset),
  };
}

export function validateBackupEnvelope(raw: unknown): {
  ok: boolean;
  message: string;
  data?: MyDailyDataset;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: '올바른 JSON 객체가 아닙니다.' };
  }
  const obj = raw as Record<string, unknown>;
  const target = obj.data && typeof obj.data === 'object' ? obj.data : obj;
  const normalized = normalizeDataset(target);
  const ver = typeof obj.version === 'string' ? obj.version : '레거시 백업';
  return {
    ok: true,
    message: `검증 완료 (${ver})`,
    data: normalized,
  };
}

export function loadCloudConfig(): CloudConfig {
  try {
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        databaseUrl: typeof parsed.databaseUrl === 'string' ? parsed.databaseUrl : '',
        syncPath: typeof parsed.syncPath === 'string' && parsed.syncPath ? parsed.syncPath : 'my-daily/primary',
        autoSync: Boolean(parsed.autoSync),
      };
    }
  } catch {
    // Ignore
  }
  return {
    databaseUrl: '',
    syncPath: 'my-daily/primary',
    autoSync: false,
  };
}

export function saveCloudConfig(cfg: CloudConfig): void {
  try {
    localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore
  }
}
