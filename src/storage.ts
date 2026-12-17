import { APP_NAME, APP_VERSION, getSeoulDateKey, getSeoulTimestamp } from './version';
import type {
  BackupEnvelope,
  CloudConfig,
  DailyCompletionMap,
  DailyGoalItem,
  DailyNote,
  DailyRoutineRecordMap,
  GoalItem,
  GoalSubtask,
  MoodType,
  MyDailyDataset,
  RoutineItem,
  RoutineUnit,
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

export const DEFAULT_AREAS = ['영어공부', '운동', '독서', '생활', '기타'];

const LEGACY_KEYS = [
  'my-daily-data',
  'mydaily_data',
  'my_daily_store_v1',
  'my_daily_store_fallback_v1',
  'my_daily_data_v1',
];

const VALID_MOODS: MoodType[] = ['명료함', '안정', '평온', '침잠', '소모'];
const VALID_THEMES: ThemePreset[] = ['ivory-lavender', 'forest-calm', 'warm-sand'];
const VALID_UNITS: RoutineUnit[] = ['분', '회', '완료'];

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

function normalizeUnit(val: unknown): RoutineUnit {
  if (typeof val === 'string' && (VALID_UNITS as string[]).includes(val)) {
    return val as RoutineUnit;
  }
  return '완료';
}

function normalizeDaysOfWeek(val: unknown): number[] {
  if (Array.isArray(val)) {
    const cleaned = val
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (cleaned.length > 0) return Array.from(new Set(cleaned)).sort((a, b) => a - b);
  }
  return [0, 1, 2, 3, 4, 5, 6];
}

export function createDefaultDataset(): MyDailyDataset {
  const now = Date.now();
  const today = getSeoulDateKey();
  const defaultRoutines: RoutineItem[] = [
    { id: 'r-1', title: '하루 감사 1줄', area: '생활', unit: '완료', target: null, daysOfWeek: [0,1,2,3,4,5,6], tone: 'sand', order: 0, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-2', title: '팔굽혀펴기', area: '운동', unit: '회', target: 30, daysOfWeek: [0,1,2,3,4,5,6], tone: 'mint', order: 1, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-3', title: '듀오링고(Duolingo)', area: '영어공부', unit: '분', target: 15, daysOfWeek: [0,1,2,3,4,5,6], tone: 'sky', order: 2, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-4', title: '스픽(SPEAK)', area: '영어공부', unit: '분', target: 20, daysOfWeek: [1,2,3,4,5], tone: 'lavender', order: 3, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-5', title: '하루독서', area: '독서', unit: '분', target: 30, daysOfWeek: [0,1,2,3,4,5,6], tone: 'ivory', order: 4, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-6', title: '훌라후프', area: '운동', unit: '분', target: 5, daysOfWeek: [0,1,2,3,4,5,6], tone: 'mint', order: 5, createdAt: now, updatedAt: now, deletedAt: null },
    { id: 'r-7', title: '어머니에게 전화하기', area: '생활', unit: '완료', target: null, daysOfWeek: [0,2,4,6], tone: 'sky', order: 6, createdAt: now, updatedAt: now, deletedAt: null },
  ];

  return {
    areas: [...DEFAULT_AREAS],
    routines: defaultRoutines,
    completions: { [today]: {} },
    routineRecords: { [today]: {} },
    dailyGoals: [],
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
        category: '독서',
        title: '매주 학술 논문 1편 완독 및 요약 정리',
        description: '핵심 방법론과 결론을 노트로 정리합니다.',
        startDate: today,
        endDate: '2026-12-31',
        progress: 40,
        subtasks: [
          { id: 'st-1', title: '이번 주 논문 선정 및 초독', done: true },
          { id: 'st-2', title: '핵심 요약 3줄 정리', done: false },
        ],
        completed: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: 'g-2',
        category: '운동',
        title: '매일 팔굽혀펴기 & 훌라후프 5분 유지 (박동일지)',
        description: '무리하지 않고 꾸준한 습관을 유지합니다.',
        startDate: today,
        endDate: '2026-12-31',
        progress: 70,
        subtasks: [],
        completed: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ],
    theme: 'ivory-lavender',
    updatedAt: now,
  };
}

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

  const areas = Array.isArray(obj.areas) && obj.areas.length > 0
    ? Array.from(new Set(obj.areas.map((a) => String(a).trim()).filter(Boolean)))
    : [...DEFAULT_AREAS];

  const routines: RoutineItem[] = Array.isArray(obj.routines)
    ? obj.routines.map((r, idx) => {
        const item = (r ?? {}) as Record<string, unknown>;
        const createdAt = parseTimestamp(item.createdAt, fallbackTs);
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `r-migrated-${idx}`,
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '루틴 항목',
          area: typeof item.area === 'string' && item.area.trim() ? item.area.trim() : '기타',
          unit: normalizeUnit(item.unit),
          target: typeof item.target === 'number' && Number.isFinite(item.target) && item.target > 0 ? item.target : null,
          daysOfWeek: normalizeDaysOfWeek(item.daysOfWeek),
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

  const routineRecords: DailyRoutineRecordMap = {};
  if (obj.routineRecords && typeof obj.routineRecords === 'object') {
    for (const [dateKey, dayVal] of Object.entries(obj.routineRecords as Record<string, unknown>)) {
      if (!dayVal || typeof dayVal !== 'object') continue;
      const cleanDay: DailyRoutineRecordMap[string] = {};
      for (const [rid, entryVal] of Object.entries(dayVal as Record<string, unknown>)) {
        if (!entryVal || typeof entryVal !== 'object') continue;
        const e = entryVal as Record<string, unknown>;
        cleanDay[rid] = {
          value: typeof e.value === 'number' && Number.isFinite(e.value) ? Math.max(0, e.value) : 0,
          done: Boolean(e.done),
          updatedAt: parseTimestamp(e.updatedAt, fallbackTs),
        };
      }
      routineRecords[dateKey] = cleanDay;
    }
  }

  const dailyGoals: DailyGoalItem[] = Array.isArray(obj.dailyGoals)
    ? obj.dailyGoals.map((g, idx) => {
        const item = (g ?? {}) as Record<string, unknown>;
        const createdAt = parseTimestamp(item.createdAt, fallbackTs);
        const status =
          item.status === 'doing' || item.status === 'done' || item.status === 'todo'
            ? item.status
            : 'todo';
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `dg-migrated-${idx}`,
          dateKey: typeof item.dateKey === 'string' && item.dateKey.trim() ? item.dateKey.trim() : getSeoulDateKey(),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '일일 목표',
          area: typeof item.area === 'string' && item.area.trim() ? item.area.trim() : '기타',
          status,
          carriedFrom: typeof item.carriedFrom === 'string' ? item.carriedFrom : undefined,
          createdAt,
          updatedAt: parseTimestamp(item.updatedAt, createdAt),
          deletedAt:
            typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt)
              ? item.deletedAt
              : null,
        };
      })
    : [];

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
            : getSeoulDateKey();
        const endDate =
          typeof item.endDate === 'string' && item.endDate.trim()
            ? item.endDate.trim()
            : '2026-12-31';
        const subtasks: GoalSubtask[] = Array.isArray(item.subtasks)
          ? item.subtasks.map((st, sIdx) => {
              const s = (st ?? {}) as Record<string, unknown>;
              return {
                id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `st-${idx}-${sIdx}`,
                title: typeof s.title === 'string' ? s.title : '',
                done: Boolean(s.done),
              };
            })
          : [];

        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `g-migrated-${idx}`,
          category:
            typeof item.category === 'string' && item.category.trim()
              ? item.category.trim()
              : '기타',
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '목표 항목',
          description: typeof item.description === 'string' ? item.description : '',
          startDate,
          endDate,
          progress: Math.max(0, Math.min(100, Math.round(rawProgress))),
          subtasks,
          completed: Boolean(item.completed),
          completedAt: typeof item.completedAt === 'string' ? item.completedAt : undefined,
          createdAt,
          updatedAt: parseTimestamp(item.updatedAt, createdAt),
          deletedAt:
            typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt)
              ? item.deletedAt
              : null,
        };
      })
    : base.goals;

  return {
    areas,
    routines,
    completions,
    routineRecords,
    dailyGoals,
    notes,
    goals,
    theme: normalizeTheme(obj.theme),
    lastBackupAt: typeof obj.lastBackupAt === 'string' ? obj.lastBackupAt : undefined,
    lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
    updatedAt: fallbackTs,
  };
}

export function mergeDatasets(local: MyDailyDataset, remote: MyDailyDataset): MyDailyDataset {
  const areaSet = new Set<string>([...(remote.areas ?? DEFAULT_AREAS), ...(local.areas ?? DEFAULT_AREAS)]);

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
      routineMap.set(r.id, { ...r, deletedAt: r.deletedAt ?? prev.deletedAt ?? null });
    } else {
      routineMap.set(r.id, { ...prev, deletedAt: prev.deletedAt ?? r.deletedAt ?? null });
    }
  }

  const dailyGoalMap = new Map<string, DailyGoalItem>();
  for (const dg of [...(remote.dailyGoals ?? []), ...(local.dailyGoals ?? [])]) {
    const prev = dailyGoalMap.get(dg.id);
    if (!prev || dg.updatedAt >= prev.updatedAt) {
      dailyGoalMap.set(dg.id, dg);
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
      goalMap.set(g.id, { ...g, deletedAt: g.deletedAt ?? prev.deletedAt ?? null });
    } else {
      goalMap.set(g.id, { ...prev, deletedAt: prev.deletedAt ?? g.deletedAt ?? null });
    }
  }

  const mergedCompletions: DailyCompletionMap = {};
  const allDates = new Set([...Object.keys(remote.completions), ...Object.keys(local.completions)]);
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

  const mergedRecords: DailyRoutineRecordMap = {};
  const rRec = remote.routineRecords ?? {};
  const lRec = local.routineRecords ?? {};
  const allRecDates = new Set([...Object.keys(rRec), ...Object.keys(lRec)]);
  for (const dateKey of allRecDates) {
    const rd = rRec[dateKey] ?? {};
    const ld = lRec[dateKey] ?? {};
    const combined = { ...rd };
    for (const [rid, entry] of Object.entries(ld)) {
      const prev = combined[rid];
      if (!prev || (entry.updatedAt ?? 0) >= (prev.updatedAt ?? 0)) {
        combined[rid] = entry;
      }
    }
    mergedRecords[dateKey] = combined;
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
    areas: Array.from(areaSet),
    routines: Array.from(routineMap.values()).sort((a, b) => a.order - b.order),
    completions: mergedCompletions,
    routineRecords: mergedRecords,
    dailyGoals: Array.from(dailyGoalMap.values()),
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
    // Fallback
  }

  try {
    const primaryLs = localStorage.getItem(LS_FALLBACK_KEY);
    if (primaryLs) {
      return { dataset: normalizeDataset(JSON.parse(primaryLs)) };
    }
  } catch {
    // Ignore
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
      // Continue
    }
  }

  return { dataset: createDefaultDataset() };
}

export async function saveDataset(dataset: MyDailyDataset): Promise<void> {
  const normalized = normalizeDataset({ ...dataset, updatedAt: dataset.updatedAt || Date.now() });

  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore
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
