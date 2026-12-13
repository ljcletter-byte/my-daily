import {
  DailyBarPoint,
  GoalHistorySummary,
  GoalRecord,
  HeatmapCell,
  JournalRecord,
  MoodType,
  MyDailyDataset,
  PeriodSummary,
  RestoreMode,
  RestorePreview,
  RhythmInsight,
  TaskRecord,
  UserSettings,
} from './types';

const DB_NAME = 'my_daily_db';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const PRIMARY_KEY = 'primary';
const BACKUP_SNAPSHOT_KEY = 'my_daily_idb_fallback_v1';
const SETTINGS_KEY = 'my_daily_settings_v1';
export const CURRENT_SCHEMA_VERSION = 1;

export function getSeoulDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getSeoulNowIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+09:00`;
}

export function formatKoreanDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  return `${y}. ${String(m).padStart(2, '0')}. ${String(d).padStart(2, '0')} (${weekdays[dt.getUTCDay()]})`;
}

export function getWeekdayFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
}

export function compareDateKeys(a: string, b: string): number {
  return a.localeCompare(b);
}

export function createEmptyDataset(): MyDailyDataset {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    goals: [],
    tasksByDate: {},
    journalsByDate: {},
    settings: loadSettings(),
  };
}

export function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { defaultRestoreMode: 'merge', theme: 'light' };
    const parsed = JSON.parse(raw);
    return {
      lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : undefined,
      defaultRestoreMode: parsed.defaultRestoreMode === 'replace' ? 'replace' : 'merge',
      theme:
          parsed.theme === 'dark' ||
          parsed.theme === 'forest' ||
          parsed.theme === 'violet'
            ? parsed.theme
            : 'light',
    };
  } catch {
    return { defaultRestoreMode: 'merge', theme: 'light' };
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 저장 공간 제한 시 무시
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('이 브라우저는 IndexedDB를 지원하지 않습니다.'));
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
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 열기에 실패했습니다.'));
  });
}

function normalizeDataset(raw: unknown): MyDailyDataset {
  const base = createEmptyDataset();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const goals: GoalRecord[] = Array.isArray(obj.goals)
    ? obj.goals
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
        .map((g) => ({
          id: String(g.id ?? `goal-${Math.random().toString(36).slice(2, 8)}`),
          title: String(g.title ?? ''),
          repeatDays: Array.isArray(g.repeatDays)
            ? g.repeatDays.map(Number).filter((n) => n >= 0 && n <= 6)
            : [1, 2, 3, 4, 5],
          restDays: Array.isArray(g.restDays)
            ? g.restDays.map(Number).filter((n) => n >= 0 && n <= 6)
            : undefined,
          difficulty:
            g.difficulty === 'light' || g.difficulty === 'challenge' ? g.difficulty : 'normal',
          status: g.status === 'archived' ? 'archived' : 'active',
          createdAt: String(g.createdAt ?? getSeoulDateKey()),
          updatedAt: String(g.updatedAt ?? getSeoulNowIso()),
          deletedAt: typeof g.deletedAt === 'string' ? g.deletedAt : undefined,
          syncStatus: 'local',
        }))
    : [];

  const tasksByDate: Record<string, TaskRecord[]> = {};
  if (obj.tasksByDate && typeof obj.tasksByDate === 'object') {
    for (const [dateKey, list] of Object.entries(obj.tasksByDate as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      tasksByDate[dateKey] = list
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t) => ({
          id: String(t.id ?? `task-${dateKey}-${Math.random().toString(36).slice(2, 8)}`),
          goalId: typeof t.goalId === 'string' ? t.goalId : undefined,
          dateKey: String(t.dateKey ?? dateKey),
          title: String(t.title ?? ''),
          titleSnapshot: String(t.titleSnapshot ?? t.title ?? ''),
          completed: Boolean(t.completed),
          isAdhoc: Boolean(t.isAdhoc),
          createdAt: String(t.createdAt ?? getSeoulNowIso()),
          updatedAt: String(t.updatedAt ?? getSeoulNowIso()),
          deletedAt: typeof t.deletedAt === 'string' ? t.deletedAt : undefined,
          syncStatus: 'local',
        }));
    }
  }

  const journalsByDate: Record<string, JournalRecord> = {};
  if (obj.journalsByDate && typeof obj.journalsByDate === 'object') {
    for (const [dateKey, j] of Object.entries(obj.journalsByDate as Record<string, unknown>)) {
      if (!j || typeof j !== 'object') continue;
      const rec = j as Record<string, unknown>;
      journalsByDate[dateKey] = {
        id: String(rec.id ?? `journal-${dateKey}`),
        dateKey: String(rec.dateKey ?? dateKey),
        memo: String(rec.memo ?? ''),
        reflection: typeof rec.reflection === 'string' ? rec.reflection : '',
        mood:
          rec.mood === 'great' ||
          rec.mood === 'good' ||
          rec.mood === 'okay' ||
          rec.mood === 'low' ||
          rec.mood === 'tired'
            ? rec.mood
            : undefined,
        moodTags: Array.isArray(rec.moodTags)
          ? rec.moodTags.filter((x): x is string => typeof x === 'string')
          : [],
        tomorrowPlan: String(rec.tomorrowPlan ?? ''),
        createdAt: String(rec.createdAt ?? getSeoulNowIso()),
        updatedAt: String(rec.updatedAt ?? getSeoulNowIso()),
        deletedAt: typeof rec.deletedAt === 'string' ? rec.deletedAt : undefined,
        syncStatus: 'local',
      };
    }
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    goals,
    tasksByDate,
    journalsByDate,
    settings: loadSettings(),
  };
}

export async function initializeAndLoadDataset(): Promise<{
  dataset: MyDailyDataset;
  warning?: string;
}> {
  try {
    const db = await openDatabase();
    const record = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(PRIMARY_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('데이터 조회에 실패했습니다.'));
    });

    if (record) {
      return { dataset: normalizeDataset(record) };
    }

    const fallbackRaw = localStorage.getItem(BACKUP_SNAPSHOT_KEY);
    if (fallbackRaw) {
      const parsed = JSON.parse(fallbackRaw);
      const normalized = normalizeDataset(parsed);
      await writeDatasetToIndexedDb(normalized);
      return {
        dataset: normalized,
        warning: '로컬 백업 스냅샷에서 기록을 복구했습니다.',
      };
    }

    return { dataset: createEmptyDataset() };
  } catch {
    try {
      const fallbackRaw = localStorage.getItem(BACKUP_SNAPSHOT_KEY);
      if (fallbackRaw) {
        return {
          dataset: normalizeDataset(JSON.parse(fallbackRaw)),
          warning: 'IndexedDB 접근이 제한되어 보조 저장소에서 데이터를 불러왔습니다.',
        };
      }
    } catch {
      // 무시
    }
    return {
      dataset: createEmptyDataset(),
      warning: '브라우저 저장소에 접근할 수 없어 임시 상태로 시작합니다.',
    };
  }
}

export async function writeDatasetToIndexedDb(
  dataset: MyDailyDataset,
): Promise<{ ok: boolean; errorMessage?: string }> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(dataset, PRIMARY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('저장에 실패했습니다.'));
    });

    try {
      localStorage.setItem(BACKUP_SNAPSHOT_KEY, JSON.stringify(dataset));
    } catch {
      // 보조 스냅샷 용량 초과 시 무시
    }
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : '데이터 저장 중 오류가 발생했습니다.';
    return { ok: false, errorMessage: message };
  }
}

export function ensureTodayTasks(dataset: MyDailyDataset, todayKey: string): MyDailyDataset {
  const weekday = getWeekdayFromDateKey(todayKey);
  const existingTasks = dataset.tasksByDate[todayKey] ?? [];
  const existingGoalIds = new Set(
    existingTasks.filter((t) => Boolean(t.goalId)).map((t) => t.goalId as string),
  );

  const nowIso = getSeoulNowIso();
  const additions: TaskRecord[] = [];

  for (const goal of dataset.goals) {
    if (goal.deletedAt || goal.status !== 'active') continue;
    if (compareDateKeys(goal.createdAt.slice(0, 10), todayKey) > 0) continue;
    if (!goal.repeatDays.includes(weekday)) continue;
    if (goal.restDays && goal.restDays.includes(weekday)) continue;
    if (existingGoalIds.has(goal.id)) continue;

    additions.push({
      id: `task-${todayKey}-${goal.id}`,
      goalId: goal.id,
      dateKey: todayKey,
      title: goal.title,
      titleSnapshot: goal.title,
      completed: false,
      isAdhoc: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'local',
    });
  }

  if (additions.length === 0) {
    return dataset;
  }

  return {
    ...dataset,
    tasksByDate: {
      ...dataset.tasksByDate,
      [todayKey]: [...existingTasks, ...additions],
    },
  };
}

export function getTasksForDateReadOnly(dataset: MyDailyDataset, dateKey: string): TaskRecord[] {
  const list = dataset.tasksByDate[dateKey] ?? [];
  return list.filter((t) => !t.deletedAt);
}

export function getJournalForDateReadOnly(
  dataset: MyDailyDataset,
  dateKey: string,
): JournalRecord | undefined {
  const journal = dataset.journalsByDate[dateKey];
  if (!journal || journal.deletedAt) return undefined;
  return journal;
}

export function archiveGoalPreservingHistory(
  dataset: MyDailyDataset,
  goalId: string,
): MyDailyDataset {
  const nowIso = getSeoulNowIso();
  return {
    ...dataset,
    goals: dataset.goals.map((g) =>
      g.id === goalId
        ? { ...g, status: 'archived', updatedAt: nowIso, syncStatus: 'local' }
        : g,
    ),
  };
}

export function buildPeriodSummary(
  dataset: MyDailyDataset,
  todayKey: string,
  days: number,
): PeriodSummary {
  const startKey = shiftDateKey(todayKey, -(days - 1));
  let totalTasks = 0;
  let completedTasks = 0;
  let activeDays = 0;
  let journalDays = 0;

  for (let i = 0; i < days; i += 1) {
    const dk = shiftDateKey(startKey, i);
    const tasks = getTasksForDateReadOnly(dataset, dk);
    if (tasks.length > 0) {
      totalTasks += tasks.length;
      const done = tasks.filter((t) => t.completed).length;
      completedTasks += done;
      if (done > 0) activeDays += 1;
    }

    const journal = getJournalForDateReadOnly(dataset, dk);
    if (
      journal &&
      (journal.memo.trim() ||
        journal.reflection?.trim() ||
        journal.tomorrowPlan.trim() ||
        journal.mood ||
        (journal.moodTags && journal.moodTags.length > 0))
    ) {
      journalDays += 1;
    }
  }

  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  return {
    days,
    totalTasks,
    completedTasks,
    completionRate,
    activeDays,
    journalDays,
  };
}

export function buildRecentSevenDaysChart(
  dataset: MyDailyDataset,
  todayKey: string,
): DailyBarPoint[] {
  const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
  const points: DailyBarPoint[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const dk = shiftDateKey(todayKey, -i);
    const tasks = getTasksForDateReadOnly(dataset, dk);
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const wd = getWeekdayFromDateKey(dk);
    points.push({
      dateKey: dk,
      dayLabel: `${Number(dk.slice(8, 10))}`,
      weekdayLabel: weekdays[wd],
      total,
      completed,
      rate,
    });
  }
  return points;
}

export function buildMonthlyHeatmap(
  dataset: MyDailyDataset,
  todayKey: string,
): HeatmapCell[] {
  const cells: HeatmapCell[] = [];
  for (let i = 27; i >= 0; i -= 1) {
    const dk = shiftDateKey(todayKey, -i);
    const tasks = getTasksForDateReadOnly(dataset, dk);
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (total > 0 && completed > 0) {
      if (rate >= 100) level = 4;
      else if (rate >= 70) level = 3;
      else if (rate >= 40) level = 2;
      else level = 1;
    }

    cells.push({
      dateKey: dk,
      dayLabel: `${Number(dk.slice(8, 10))}`,
      total,
      completed,
      rate,
      level,
    });
  }
  return cells;
}

export function buildRhythmInsight(
  dataset: MyDailyDataset,
  todayKey: string,
): RhythmInsight {
  const weekdays = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const wdStats = Array.from({ length: 7 }, () => ({ total: 0, completed: 0 }));
  const moodStats = new Map<MoodType, { total: number; completed: number }>();

  for (let i = 0; i < 60; i += 1) {
    const dk = shiftDateKey(todayKey, -i);
    const tasks = getTasksForDateReadOnly(dataset, dk);
    if (tasks.length === 0) continue;
    const done = tasks.filter((t) => t.completed).length;
    const wd = getWeekdayFromDateKey(dk);
    wdStats[wd].total += tasks.length;
    wdStats[wd].completed += done;

    const journal = getJournalForDateReadOnly(dataset, dk);
    if (journal?.mood) {
      const prev = moodStats.get(journal.mood) ?? { total: 0, completed: 0 };
      moodStats.set(journal.mood, {
        total: prev.total + tasks.length,
        completed: prev.completed + done,
      });
    }
  }

  let bestWeekdayLabel: string | undefined;
  let bestWeekdayRate: number | undefined;
  wdStats.forEach((st, idx) => {
    if (st.total >= 2) {
      const rate = Math.round((st.completed / st.total) * 100);
      if (bestWeekdayRate === undefined || rate > bestWeekdayRate) {
        bestWeekdayRate = rate;
        bestWeekdayLabel = weekdays[idx];
      }
    }
  });

  let topMood: MoodType | undefined;
  let topMoodRate: number | undefined;
  moodStats.forEach((st, moodKey) => {
    if (st.total >= 2) {
      const rate = Math.round((st.completed / st.total) * 100);
      if (topMoodRate === undefined || rate > topMoodRate) {
        topMoodRate = rate;
        topMood = moodKey;
      }
    }
  });

  let streakDays = 0;
  const todayTasks = getTasksForDateReadOnly(dataset, todayKey);
  const startOffset = todayTasks.some((t) => t.completed) ? 0 : 1;
  for (let i = startOffset; i < 365; i += 1) {
    const dk = shiftDateKey(todayKey, -i);
    const tasks = getTasksForDateReadOnly(dataset, dk);
    if (tasks.some((t) => t.completed)) {
      streakDays += 1;
    } else {
      break;
    }
  }

  return {
    bestWeekdayLabel,
    bestWeekdayRate,
    topMood,
    topMoodRate,
    streakDays,
  };
}

export function buildGoalHistorySummaries(dataset: MyDailyDataset): GoalHistorySummary[] {
  const visibleGoals = dataset.goals.filter((g) => !g.deletedAt);
  const allDates = Object.keys(dataset.tasksByDate).sort(compareDateKeys);

  return visibleGoals.map((goal) => {
    let totalCount = 0;
    let completedCount = 0;
    let lastCompletedDate: string | undefined;

    for (const dk of allDates) {
      const tasks = dataset.tasksByDate[dk] ?? [];
      for (const task of tasks) {
        if (task.deletedAt || task.goalId !== goal.id) continue;
        totalCount += 1;
        if (task.completed) {
          completedCount += 1;
          if (!lastCompletedDate || compareDateKeys(dk, lastCompletedDate) > 0) {
            lastCompletedDate = dk;
          }
        }
      }
    }

    const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    return {
      goalId: goal.id,
      title: goal.title,
      status: goal.status,
      totalCount,
      completedCount,
      completionRate,
      lastCompletedDate,
    };
  });
}

export function exportPlainBackupJson(dataset: MyDailyDataset): string {
  return JSON.stringify(
    {
      app: 'my-daily',
      exportedAt: getSeoulNowIso(),
      encrypted: false,
      payload: dataset,
    },
    null,
    2,
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function exportEncryptedBackupJson(
  dataset: MyDailyDataset,
  passphrase: string,
): Promise<{ ok: boolean; json?: string; errorMessage?: string }> {
  if (passphrase.trim().length < 4) {
    return { ok: false, errorMessage: '암호화 비밀번호는 4자 이상 입력해 주세요.' };
  }
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt);
    const plainBytes = new TextEncoder().encode(JSON.stringify(dataset));
    const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);

    return {
      ok: true,
      json: JSON.stringify(
        {
          app: 'my-daily',
          exportedAt: getSeoulNowIso(),
          encrypted: true,
          salt: bytesToBase64(salt),
          iv: bytesToBase64(iv),
          ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
        },
        null,
        2,
      ),
    };
  } catch {
    return { ok: false, errorMessage: '암호화 백업 생성 중 오류가 발생했습니다.' };
  }
}

export async function inspectBackupAndBuildPreview(
  rawText: string,
  passphrase?: string,
  currentDataset?: MyDailyDataset,
): Promise<{
  ok: boolean;
  requiresPassphrase?: boolean;
  errorMessage?: string;
  preview?: RestorePreview;
  dataset?: MyDailyDataset;
}> {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return { ok: false, errorMessage: '유효한 JSON 백업 파일이 아닙니다.' };
  }

  let candidate: unknown = parsed.payload ?? parsed;

  if (parsed.encrypted === true) {
    if (!passphrase) {
      return {
        ok: false,
        requiresPassphrase: true,
        errorMessage: '암호화된 백업 파일입니다. 비밀번호를 입력해 주세요.',
      };
    }
    try {
      const salt = base64ToBytes(String(parsed.salt ?? ''));
      const iv = base64ToBytes(String(parsed.iv ?? ''));
      const ciphertext = base64ToBytes(String(parsed.ciphertext ?? ''));
      const key = await deriveAesKey(passphrase, salt);
      const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
      candidate = JSON.parse(new TextDecoder().decode(plainBuffer));
    } catch {
      return {
        ok: false,
        errorMessage: '비밀번호가 일치하지 않거나 암호화 데이터가 손상되었습니다.',
      };
    }
  }

  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, errorMessage: '백업 파일 내부 구조가 올바르지 않습니다.' };
  }

  const normalized = normalizeDataset(candidate);
  const dateKeys = Array.from(
    new Set([...Object.keys(normalized.tasksByDate), ...Object.keys(normalized.journalsByDate)]),
  ).sort(compareDateKeys);

  let taskCount = 0;
  for (const list of Object.values(normalized.tasksByDate)) {
    taskCount += list.filter((t) => !t.deletedAt).length;
  }

  const journalCount = Object.values(normalized.journalsByDate).filter((j) => !j.deletedAt).length;

  const currentGoalIds = new Set(
    (currentDataset?.goals ?? []).filter((g) => !g.deletedAt).map((g) => g.id),
  );
  const incomingGoals = normalized.goals.filter((g) => !g.deletedAt);
  const newGoalCount = incomingGoals.filter((g) => !currentGoalIds.has(g.id)).length;

  const currentDates = new Set([
    ...Object.keys(currentDataset?.tasksByDate ?? {}),
    ...Object.keys(currentDataset?.journalsByDate ?? {}),
  ]);
  let overlappingDateCount = 0;
  let newDateCount = 0;
  for (const dk of dateKeys) {
    if (currentDates.has(dk)) overlappingDateCount += 1;
    else newDateCount += 1;
  }

  return {
    ok: true,
    dataset: normalized,
    preview: {
      schemaVersion: normalized.schemaVersion,
      goalCount: incomingGoals.length,
      taskCount,
      journalCount,
      overlappingDateCount,
      newGoalCount,
      newDateCount,
      dateRangeStart: dateKeys[0],
      dateRangeEnd: dateKeys[dateKeys.length - 1],
      isEncrypted: Boolean(parsed.encrypted),
    },
  };
}

export function applyRestoreMode(
  current: MyDailyDataset,
  incoming: MyDailyDataset,
  mode: RestoreMode,
): MyDailyDataset {
  if (mode === 'replace') {
    return {
      ...incoming,
      settings: current.settings,
    };
  }

  const goalMap = new Map<string, GoalRecord>();
  for (const g of current.goals) goalMap.set(g.id, g);
  for (const g of incoming.goals) {
    const prev = goalMap.get(g.id);
    if (!prev || g.updatedAt >= prev.updatedAt) {
      goalMap.set(g.id, g);
    }
  }

  const mergedTasksByDate: Record<string, TaskRecord[]> = { ...current.tasksByDate };
  for (const [dateKey, incList] of Object.entries(incoming.tasksByDate)) {
    const curList = mergedTasksByDate[dateKey] ?? [];
    const taskMap = new Map<string, TaskRecord>();
    for (const t of curList) taskMap.set(t.id, t);
    for (const t of incList) {
      const prev = taskMap.get(t.id);
      if (!prev || t.updatedAt >= prev.updatedAt) {
        taskMap.set(t.id, t);
      }
    }
    mergedTasksByDate[dateKey] = Array.from(taskMap.values());
  }

  const mergedJournalsByDate: Record<string, JournalRecord> = { ...current.journalsByDate };
  for (const [dateKey, incJ] of Object.entries(incoming.journalsByDate)) {
    const prevJ = mergedJournalsByDate[dateKey];
    if (!prevJ || incJ.updatedAt >= prevJ.updatedAt) {
      mergedJournalsByDate[dateKey] = incJ;
    }
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    goals: Array.from(goalMap.values()),
    tasksByDate: mergedTasksByDate,
    journalsByDate: mergedJournalsByDate,
    settings: current.settings,
  };
}
