import { APP_NAME, APP_VERSION, getSeoulDateKey, getSeoulTimestamp } from './version';
import type {
  BackupEnvelope,
  CloudConfig,
  DailyCompletionMap,
  DailyNote,
  GoalItem,
  MoodType,
  MyDailyDataset,
  RoutineItem,
  ThemePreset,
} from './types';

const DB_NAME = 'my_daily_local_first_db';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const PRIMARY_KEY = 'primary_dataset_v1';
const LS_FALLBACK_KEY = 'my_daily_dataset_ls_v1';
const CLOUD_CFG_KEY = 'my_daily_cloud_config_v1';

export const DEFAULT_DATABASE_URL =
  'https://my-daily-f9676-default-rtdb.asia-southeast1.firebasedatabase.app';
export const DEFAULT_SYNC_PATH = 'my-daily/primary';

// Legacy keys scanned during automatic recovery migration
const LEGACY_KEYS = [
  'my-daily-data',
  'mydaily_data',
  'my_daily_store_v1',
  'my_daily_store_fallback_v1',
  'my_daily_data_v1',
];

const VALID_MOODS: MoodType[] = ['명료함', '안정', '평온', '침잠', '소모'];
const VALID_THEMES: ThemePreset[] = ['ivory-lavender', 'forest-calm', 'warm-sand'];

function parseTimestamp(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function normalizeMood(val: unknown): MoodType {
  if (typeof val === 'string' && (VALID_MOODS as string[]).includes(val)) {
    return val as MoodType;
  }
  return '안정';
}

export function normalizeTheme(val: unknown): ThemePreset {
  if (typeof val === 'string' && (VALID_THEMES as string[]).includes(val)) {
    return val as ThemePreset;
  }
  return 'ivory-lavender';
}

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
        createdAt: now,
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
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    theme: 'ivory-lavender',
    updatedAt: now,
  };
}

/**
 * Normalizes both v0.9.8+ datasets and legacy v0.9.7 payloads
 * (such as { dataset: { goals, tasksByDate, journalsByDate, settings } })
 */
export function normalizeDataset(raw: unknown): MyDailyDataset {
  const base = createDefaultDataset();
  if (!raw || typeof raw !== 'object') return base;
  const root = raw as Record<string, unknown>;

  const nestedDataset =
    root.dataset && typeof root.dataset === 'object'
      ? (root.dataset as Record<string, unknown>)
      : root.data && typeof root.data === 'object'
        ? (root.data as Record<string, unknown>)
        : null;

  const obj: Record<string, unknown> = nestedDataset ? { ...root, ...nestedDataset } : root;
  const fallbackTs = parseTimestamp(obj.updatedAt ?? root.updatedAt, Date.now());

  const routines: RoutineItem[] = Array.isArray(obj.routines)
    ? obj.routines.map((r, idx) => {
        const item = (r ?? {}) as Record<string, unknown>;
        const createdAt = parseTimestamp(item.createdAt, fallbackTs);
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `r-migrated-${idx}`,
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '루틴 항목',
          tone: (['ivory', 'mint', 'sky', 'lavender', 'sand'].includes(String(item.tone))
            ? item.tone
            : 'ivory') as RoutineItem['tone'],
          order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : idx,
          createdAt,
          updatedAt: parseTimestamp(item.updatedAt, createdAt),
          deletedAt:
            typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt)
              ? item.deletedAt
              : null,
        };
      })
    : base.routines;

  const completions: DailyCompletionMap = {};
  if (obj.completions && typeof obj.completions === 'object') {
    for (const [dateKey, dayVal] of Object.entries(obj.completions as Record<string, unknown>)) {
      if (!dayVal || typeof dayVal !== 'object') continue;
      const cleanDay: Record<string, boolean> = {};
      for (const [routineId, done] of Object.entries(dayVal as Record<string, unknown>)) {
        cleanDay[routineId] = Boolean(done);
      }
      completions[dateKey] = cleanDay;
    }
  }

  // Legacy v0.9.7 tasksByDate support
  if (obj.tasksByDate && typeof obj.tasksByDate === 'object') {
    for (const [dateKey, tasksVal] of Object.entries(obj.tasksByDate as Record<string, unknown>)) {
      completions[dateKey] = completions[dateKey] ?? {};
      if (Array.isArray(tasksVal)) {
        tasksVal.forEach((taskItem, idx) => {
          if (!taskItem || typeof taskItem !== 'object') return;
          const t = taskItem as Record<string, unknown>;
          const tid = typeof t.id === 'string' && t.id ? t.id : `legacy-task-${dateKey}-${idx}`;
          const done = Boolean(t.completed ?? t.done ?? t.isCompleted);
          completions[dateKey][tid] = done;
          const title = typeof t.title === 'string' ? t.title.trim() : '';
          if (title && !routines.some((r) => r.id === tid || r.title === title)) {
            routines.push({
              id: tid,
              title,
              tone: 'ivory',
              order: routines.length,
              createdAt: fallbackTs,
              updatedAt: fallbackTs,
              deletedAt: null,
            });
          }
        });
      } else if (tasksVal && typeof tasksVal === 'object') {
        for (const [tid, done] of Object.entries(tasksVal as Record<string, unknown>)) {
          completions[dateKey][tid] = Boolean(done);
        }
      }
    }
  }

  const notes: Record<string, DailyNote> = {};
  if (obj.notes && typeof obj.notes === 'object') {
    for (const [dateKey, nVal] of Object.entries(obj.notes as Record<string, unknown>)) {
      if (!nVal || typeof nVal !== 'object') continue;
      const n = nVal as Record<string, unknown>;
      notes[dateKey] = {
        dateKey: typeof n.dateKey === 'string' && n.dateKey ? n.dateKey : dateKey,
        mood: normalizeMood(n.mood),
        tags: Array.isArray(n.tags) ? n.tags.map(String).filter(Boolean) : [],
        quickNote: typeof n.quickNote === 'string' ? n.quickNote : '',
        reflection: typeof n.reflection === 'string' ? n.reflection : '',
        tomorrowPlan: typeof n.tomorrowPlan === 'string' ? n.tomorrowPlan : '',
        updatedAt: parseTimestamp(n.updatedAt, fallbackTs),
      };
    }
  }

  // Legacy v0.9.7 journalsByDate support
  if (obj.journalsByDate && typeof obj.journalsByDate === 'object') {
    for (const [dateKey, jVal] of Object.entries(obj.journalsByDate as Record<string, unknown>)) {
      if (!jVal || typeof jVal !== 'object') continue;
      const j = jVal as Record<string, unknown>;
      const existing = notes[dateKey];
      const reflectionText =
        typeof j.reflection === 'string'
          ? j.reflection
          : typeof j.content === 'string'
            ? j.content
            : typeof j.body === 'string'
              ? j.body
              : '';
      const quickText =
        typeof j.quickNote === 'string'
          ? j.quickNote
          : typeof j.note === 'string'
            ? j.note
            : '';
      const planText =
        typeof j.tomorrowPlan === 'string'
          ? j.tomorrowPlan
          : typeof j.plan === 'string'
            ? j.plan
            : '';

      if (!existing) {
        notes[dateKey] = {
          dateKey,
          mood: normalizeMood(j.mood),
          tags: Array.isArray(j.tags) ? j.tags.map(String).filter(Boolean) : [],
          quickNote: quickText,
          reflection: reflectionText,
          tomorrowPlan: planText,
          updatedAt: parseTimestamp(j.updatedAt, fallbackTs),
        };
      }
    }
  }

  const goals: GoalItem[] = Array.isArray(obj.goals)
    ? obj.goals.map((g, idx) => {
        const item = (g ?? {}) as Record<string, unknown>;
        const createdAt = parseTimestamp(item.createdAt, fallbackTs);
        const rawProgress =
          typeof item.progress === 'number' && Number.isFinite(item.progress)
            ? item.progress
            : typeof item.rate === 'number' && Number.isFinite(item.rate)
              ? item.rate
              : 0;
        const startDate =
          typeof item.startDate === 'string' && item.startDate.trim()
            ? item.startDate.trim()
            : typeof item.start === 'string' && item.start.trim()
              ? item.start.trim()
              : getSeoulDateKey();
        const endDate =
          typeof item.endDate === 'string' && item.endDate.trim()
            ? item.endDate.trim()
            : typeof item.end === 'string' && item.end.trim()
              ? item.end.trim()
              : '2026-12-31';

        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `g-migrated-${idx}`,
          category:
            typeof item.category === 'string' && item.category.trim()
              ? item.category.trim()
              : '일반 목표',
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '목표 항목',
          startDate,
          endDate,
          progress: Math.max(0, Math.min(100, Math.round(rawProgress))),
          createdAt,
          updatedAt: parseTimestamp(item.updatedAt, createdAt),
          deletedAt:
            typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt)
              ? item.deletedAt
              : null,
        };
      })
    : base.goals;

  const settingsObj =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : null;

  return {
    routines,
    completions,
    notes,
    goals,
    theme: normalizeTheme(obj.theme ?? settingsObj?.theme),
    lastBackupAt: typeof obj.lastBackupAt === 'string' ? obj.lastBackupAt : undefined,
    lastSyncedAt:
      typeof obj.lastSyncedAt === 'string'
        ? obj.lastSyncedAt
        : typeof root.updatedAt === 'string'
          ? root.updatedAt
          : undefined,
    updatedAt: fallbackTs,
  };
}

export function mergeDatasets(local: MyDailyDataset, remote: MyDailyDataset): MyDailyDataset {
  const routineMap = new Map<string, RoutineItem>();
  for (const r of [...remote.routines, ...local.routines]) {
    const prev = routineMap.get(r.id);
    if (!prev) {
      routineMap.set(r.id, r);
      continue;
    }
    const rDeleted = r.deletedAt ?? 0;
    const prevDeleted = prev.deletedAt ?? 0;
    if (rDeleted > prevDeleted && rDeleted >= prev.updatedAt) {
      routineMap.set(r.id, r);
    } else if (prevDeleted > rDeleted && prevDeleted >= r.updatedAt) {
      routineMap.set(r.id, prev);
    } else if (r.updatedAt >= prev.updatedAt) {
      routineMap.set(r.id, {
        ...r,
        deletedAt: r.deletedAt ?? prev.deletedAt ?? null,
      });
    } else {
      routineMap.set(r.id, {
        ...prev,
        deletedAt: prev.deletedAt ?? r.deletedAt ?? null,
      });
    }
  }

  const goalMap = new Map<string, GoalItem>();
  for (const g of [...remote.goals, ...local.goals]) {
    const prev = goalMap.get(g.id);
    if (!prev) {
      goalMap.set(g.id, g);
      continue;
    }
    const gDeleted = g.deletedAt ?? 0;
    const prevDeleted = prev.deletedAt ?? 0;
    if (gDeleted > prevDeleted && gDeleted >= prev.updatedAt) {
      goalMap.set(g.id, g);
    } else if (prevDeleted > gDeleted && prevDeleted >= g.updatedAt) {
      goalMap.set(g.id, prev);
    } else if (g.updatedAt >= prev.updatedAt) {
      goalMap.set(g.id, {
        ...g,
        deletedAt: g.deletedAt ?? prev.deletedAt ?? null,
      });
    } else {
      goalMap.set(g.id, {
        ...prev,
        deletedAt: prev.deletedAt ?? g.deletedAt ?? null,
      });
    }
  }

  const mergedCompletions: DailyCompletionMap = {};
  const allDates = new Set([
    ...Object.keys(remote.completions),
    ...Object.keys(local.completions),
  ]);
  for (const dateKey of allDates) {
    const rDay = remote.completions[dateKey] ?? {};
    const lDay = local.completions[dateKey] ?? {};
    const combined: Record<string, boolean> = { ...rDay };
    for (const [k, v] of Object.entries(lDay)) {
      if (v === true || !(k in combined)) {
        combined[k] = Boolean(v);
      } else if (local.updatedAt >= remote.updatedAt) {
        combined[k] = Boolean(v);
      }
    }
    mergedCompletions[dateKey] = combined;
  }

  const mergedNotes: Record<string, DailyNote> = { ...remote.notes };
  for (const [dateKey, note] of Object.entries(local.notes)) {
    const prev = mergedNotes[dateKey];
    if (!prev || note.updatedAt >= prev.updatedAt) {
      mergedNotes[dateKey] = note;
    }
  }

  const chosenTheme =
    local.updatedAt >= remote.updatedAt
      ? normalizeTheme(local.theme ?? remote.theme)
      : normalizeTheme(remote.theme ?? local.theme);

  return {
    routines: Array.from(routineMap.values()).sort((a, b) => a.order - b.order),
    completions: mergedCompletions,
    notes: mergedNotes,
    goals: Array.from(goalMap.values()),
    theme: chosenTheme,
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
  const normalized = normalizeDataset({ ...dataset, updatedAt: dataset.updatedAt || Date.now() });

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

export function normalizeDatabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '').replace(/,+$/, '');
  if (!trimmed) return '';
  if (trimmed.includes('console.firebase.google.com')) {
    return '';
  }
  return trimmed;
}

export function normalizeSyncPath(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/^\/+|\/+$/g, '');
  return cleaned || DEFAULT_SYNC_PATH;
}

export function loadCloudConfig(): CloudConfig {
  try {
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const url =
        typeof parsed.databaseUrl === 'string' && parsed.databaseUrl.trim()
          ? normalizeDatabaseUrl(parsed.databaseUrl) || DEFAULT_DATABASE_URL
          : DEFAULT_DATABASE_URL;
      return {
        databaseUrl: url,
        syncPath: normalizeSyncPath(typeof parsed.syncPath === 'string' ? parsed.syncPath : DEFAULT_SYNC_PATH),
        autoSync: parsed.autoSync !== undefined ? Boolean(parsed.autoSync) : true,
      };
    }
  } catch {
    // Ignore
  }
  return {
    databaseUrl: DEFAULT_DATABASE_URL,
    syncPath: DEFAULT_SYNC_PATH,
    autoSync: true,
  };
}

export function saveCloudConfig(cfg: CloudConfig): void {
  try {
    const clean: CloudConfig = {
      databaseUrl: normalizeDatabaseUrl(cfg.databaseUrl) || DEFAULT_DATABASE_URL,
      syncPath: normalizeSyncPath(cfg.syncPath),
      autoSync: Boolean(cfg.autoSync),
    };
    localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(clean));
  } catch {
    // Ignore
  }
}
