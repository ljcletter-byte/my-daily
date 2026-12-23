import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_NAME,
  APP_VERSION,
  addDaysToDateKey,
  formatSeoulDisplayDate,
  getSeoulDateKey,
  getSeoulTimestamp,
  getWeekdayIndex,
} from './version';
import {
  DEFAULT_AREAS,
  DEFAULT_DATABASE_URL,
  DEFAULT_SYNC_PATH,
  createBackupEnvelope,
  createDefaultDataset,
  loadCloudConfig,
  loadDataset,
  normalizeTheme,
  saveCloudConfig,
  saveDataset,
  validateBackupEnvelope,
} from './storage';
import { syncWithFirebase, validateCloudConfig } from './cloudSync';
import type {
  CloudConfig,
  DailyGoalItem,
  DailyGoalStatus,
  DailyNote,
  GoalItem,
  GoalSubtask,
  MoodType,
  MyDailyDataset,
  RoutineItem,
  RoutineTone,
  RoutineUnit,
  TabKey,
  ThemePreset,
} from './types';

const NAV_ITEMS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'today', label: '오늘의 실천', icon: '✓' },
  { key: 'goals', label: '목표 관리', icon: '◎' },
  { key: 'calendar', label: '달력 기록', icon: '▦' },
  { key: 'summary', label: '통계 분석', icon: '▤' },
  { key: 'settings', label: '환경 설정', icon: '⚙' },
];

const MOOD_OPTIONS: MoodType[] = ['명료함', '안정', '평온', '침잠', '소모'];
const TAG_OPTIONS = ['집중', '여유', '성취', '정리', '휴식', '회복'];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const TONE_CYCLE: RoutineTone[] = ['sand', 'mint', 'sky', 'lavender', 'ivory'];
const THEME_OPTIONS: { id: ThemePreset; label: string; desc: string }[] = [
  { id: 'ivory-lavender', label: '웜 아이보리', desc: '차분한 아이보리 · 딥 그린 · 라벤더' },
  { id: 'forest-calm', label: '딥 그린', desc: '눈이 편안한 숲 톤 · 높은 집중감' },
  { id: 'warm-sand', label: '라벤더 · 샌드', desc: '따뜻한 노트 감성 · 부드러운 대비' },
];

const AREA_PALETTE = [
  { bg: '#e8eef5', color: '#334e68' },
  { bg: '#e6f0ea', color: '#2b543c' },
  { bg: '#efeaf4', color: '#534168' },
  { bg: '#f5ece4', color: '#6b4730' },
  { bg: '#ebecee', color: '#454a52' },
];

const COLLAPSED_AREAS_KEY = 'my_daily_collapsed_areas_v1';
const MEMO_STORAGE_KEY = 'my_daily_v103_memo_board';

type CalendarViewMode = 'closed' | 'day' | 'week' | 'month';
type CalendarFilterMode = 'all' | 'goals' | 'notes';

interface MemoCard {
  id: string;
  body: string;
  pinned: boolean;
  updatedAt: string;
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getAreaStyle(area: string, areas: string[]): React.CSSProperties {
  const idx = Math.max(0, areas.indexOf(area));
  const p = AREA_PALETTE[idx % AREA_PALETTE.length];
  return { background: p.bg, color: p.color };
}

function getGoalProgress(g: GoalItem): number {
  if (g.completed) return 100;
  const subs = g.subtasks ?? [];
  if (subs.length > 0) {
    const done = subs.filter((s) => s.done).length;
    return Math.round((done / subs.length) * 100);
  }
  return Math.max(0, Math.min(100, g.progress ?? 0));
}

function loadCollapsedAreas(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_AREAS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function loadMemoCards(): MemoCard[] {
  try {
    const raw = localStorage.getItem(MEMO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => getSeoulDateKey());
  const [dataset, setDataset] = useState<MyDailyDataset>(() => createDefaultDataset());
  const [loaded, setLoaded] = useState(false);

  const todayKey = useMemo(() => getSeoulDateKey(), []);
  const currentTheme = normalizeTheme(dataset.theme);
  const areas = useMemo(
    () => (dataset.areas && dataset.areas.length > 0 ? dataset.areas : DEFAULT_AREAS),
    [dataset.areas]
  );

  // Accordion state (persisted in localStorage)
  const [collapsedAreas, setCollapsedAreas] = useState<Record<string, boolean>>(() =>
    loadCollapsedAreas()
  );

  const toggleAreaCollapse = (areaKey: string) => {
    setCollapsedAreas((prev) => {
      const next = { ...prev, [areaKey]: !prev[areaKey] };
      try {
        localStorage.setItem(COLLAPSED_AREAS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const setAllAreasCollapsed = (areaNames: string[], collapsed: boolean) => {
    setCollapsedAreas((prev) => {
      const next = { ...prev };
      for (const a of areaNames) next[a] = collapsed;
      try {
        localStorage.setItem(COLLAPSED_AREAS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // v1.0.3 Calendar records & Memo Board states
  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>('closed');
  const [calendarFilterMode, setCalendarFilterMode] = useState<CalendarFilterMode>('all');
  const [memoBoardOpen, setMemoBoardOpen] = useState(true);
  const [memoInput, setMemoInput] = useState('');
  const [memoCards, setMemoCards] = useState<MemoCard[]>(() => loadMemoCards());

  useEffect(() => {
    try {
      localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify(memoCards));
    } catch {
      // ignore
    }
  }, [memoCards]);

  const handleAddMemo = (e: React.FormEvent) => {
    e.preventDefault();
    const body = memoInput.trim();
    if (!body) return;
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    setMemoCards((prev) => [
      { id: `m-${Date.now()}`, body, pinned: false, updatedAt: `${mm}.${dd}` },
      ...prev,
    ]);
    setMemoInput('');
  };

  const toggleMemoPin = (id: string) => {
    setMemoCards((prev) => prev.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m)));
  };

  const removeMemo = (id: string) => {
    setMemoCards((prev) => prev.filter((m) => m.id !== id));
  };

  const sortedMemoCards = useMemo(
    () => [...memoCards].sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    [memoCards]
  );

  // Banner & Sync
  const [cloudCfg, setCloudCfg] = useState<CloudConfig>(() => loadCloudConfig());
  const [syncing, setSyncing] = useState(false);
  const [syncOk, setSyncOk] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline forms
  const [newDailyTitle, setNewDailyTitle] = useState('');
  const [newDailyArea, setNewDailyArea] = useState('기타');
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});

  // Goal Management add forms
  const [newAreaName, setNewAreaName] = useState('');
  const [newRoutineTitle, setNewRoutineTitle] = useState('');
  const [newRoutineArea, setNewRoutineArea] = useState('영어공부');
  const [newRoutineUnit, setNewRoutineUnit] = useState<RoutineUnit>('분');
  const [newRoutineTarget, setNewRoutineTarget] = useState('20');
  const [newRoutineDays, setNewRoutineDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  const [newGoalCategory, setNewGoalCategory] = useState('독서');
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalDesc, setNewGoalDesc] = useState('');
  const [newGoalStart, setNewGoalStart] = useState(() => getSeoulDateKey());
  const [newGoalEnd, setNewGoalEnd] = useState('2026-12-31');

  // Inline Edit states: Routine
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [editRoutineTitle, setEditRoutineTitle] = useState('');
  const [editRoutineArea, setEditRoutineArea] = useState('기타');
  const [editRoutineUnit, setEditRoutineUnit] = useState<RoutineUnit>('완료');
  const [editRoutineTarget, setEditRoutineTarget] = useState('1');
  const [editRoutineDays, setEditRoutineDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  // Inline Edit states: Period Goal
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editGoalCategory, setEditGoalCategory] = useState('기타');
  const [editGoalTitle, setEditGoalTitle] = useState('');
  const [editGoalDesc, setEditGoalDesc] = useState('');
  const [editGoalStart, setEditGoalStart] = useState('');
  const [editGoalEnd, setEditGoalEnd] = useState('');

  // Calendar view month
  const [calYear, setCalYear] = useState(() => Number(getSeoulDateKey().slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(getSeoulDateKey().slice(5, 7)));

  useEffect(() => {
    document.body.setAttribute('data-theme', currentTheme);
  }, [currentTheme]);

  useEffect(() => {
    let active = true;
    loadDataset().then(async ({ dataset: initial, recoveredFrom }) => {
      if (!active) return;
      let working = initial;
      setDataset(working);
      setLoaded(true);

      if (recoveredFrom) {
        setStatusBanner(`기존 로컬 저장소(${recoveredFrom})에서 기록을 복구했습니다.`);
        await saveDataset(working);
      }

      const initialCfg = loadCloudConfig();
      setCloudCfg(initialCfg);

      if (initialCfg.autoSync && initialCfg.databaseUrl.trim()) {
        setSyncing(true);
        try {
          const synced = await syncWithFirebase(initialCfg, working);
          if (active) {
            working = synced.dataset;
            setDataset(working);
            setCloudCfg(synced.normalizedConfig);
            saveCloudConfig(synced.normalizedConfig);
            await saveDataset(working);
            setSyncOk(true);
            setStatusBanner(`${synced.status} (${getSeoulTimestamp()})`);
          }
        } catch (err) {
          if (active) {
            setSyncOk(false);
            setStatusBanner(err instanceof Error ? err.message : '클라우드 동기화 오류');
          }
        } finally {
          if (active) setSyncing(false);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const commitDataset = async (next: MyDailyDataset) => {
    const stamped: MyDailyDataset = { ...next, updatedAt: Date.now() };
    setDataset(stamped);
    await saveDataset(stamped);
  };

  // Active data helpers
  const activeRoutines = useMemo(
    () => dataset.routines.filter((r) => !r.deletedAt).sort((a, b) => a.order - b.order),
    [dataset.routines]
  );

  const selectedWeekday = useMemo(() => getWeekdayIndex(selectedDateKey), [selectedDateKey]);

  const todayRoutines = useMemo(
    () =>
      activeRoutines.filter((r) => {
        const days = r.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6];
        return days.includes(selectedWeekday);
      }),
    [activeRoutines, selectedWeekday]
  );

  const dayCompletions = dataset.completions[selectedDateKey] ?? {};
  const dayRecords = dataset.routineRecords?.[selectedDateKey] ?? {};

  const isRoutineDoneOn = (dateKey: string, r: RoutineItem): boolean => {
    const rec = dataset.routineRecords?.[dateKey]?.[r.id];
    if (rec) {
      if ((r.unit ?? '완료') === '완료') return Boolean(rec.done);
      if (r.target && r.target > 0) return rec.value >= r.target;
      return rec.value > 0 || Boolean(rec.done);
    }
    return Boolean(dataset.completions[dateKey]?.[r.id]);
  };

  const todayRoutineDoneCount = todayRoutines.filter((r) => isRoutineDoneOn(selectedDateKey, r)).length;

  const groupedTodayRoutines = useMemo(() => {
    const map = new Map<string, RoutineItem[]>();
    for (const r of todayRoutines) {
      const a = r.area || '기타';
      const list = map.get(a) ?? [];
      list.push(r);
      map.set(a, list);
    }
    return Array.from(map.entries());
  }, [todayRoutines]);

  const groupedAllRoutines = useMemo(() => {
    const map = new Map<string, RoutineItem[]>();
    for (const r of activeRoutines) {
      const a = r.area || '기타';
      const list = map.get(a) ?? [];
      list.push(r);
      map.set(a, list);
    }
    return Array.from(map.entries());
  }, [activeRoutines]);

  const todayDailyGoals = useMemo(
    () =>
      (dataset.dailyGoals ?? []).filter(
        (g) => !g.deletedAt && g.dateKey === selectedDateKey
      ),
    [dataset.dailyGoals, selectedDateKey]
  );
  const dailyGoalDoneCount = todayDailyGoals.filter((g) => g.status === 'done').length;

  const activeGoals = useMemo(
    () => dataset.goals.filter((g) => !g.deletedAt),
    [dataset.goals]
  );

  const totalTodayItems = todayRoutines.length + todayDailyGoals.length;
  const totalTodayDone = todayRoutineDoneCount + dailyGoalDoneCount;
  const overallPct = totalTodayItems > 0 ? Math.round((totalTodayDone / totalTodayItems) * 100) : 0;

  const currentNote: DailyNote = useMemo(
    () =>
      dataset.notes[selectedDateKey] ?? {
        dateKey: selectedDateKey,
        mood: '안정',
        tags: ['여유'],
        quickNote: '',
        reflection: '',
        tomorrowPlan: '',
        updatedAt: Date.now(),
      },
    [dataset.notes, selectedDateKey]
  );

  // Actions: Routines
  const toggleRoutineDone = async (r: RoutineItem) => {
    const currentlyDone = isRoutineDoneOn(selectedDateKey, r);
    const nextDone = !currentlyDone;
    const prevRec = dayRecords[r.id] ?? { value: 0, done: false };
    const nextValue =
      (r.unit ?? '완료') !== '완료' && nextDone && r.target && prevRec.value < r.target
        ? r.target
        : nextDone
          ? prevRec.value || 1
          : 0;

    await commitDataset({
      ...dataset,
      completions: {
        ...dataset.completions,
        [selectedDateKey]: { ...dayCompletions, [r.id]: nextDone },
      },
      routineRecords: {
        ...(dataset.routineRecords ?? {}),
        [selectedDateKey]: {
          ...dayRecords,
          [r.id]: { value: nextValue, done: nextDone, updatedAt: Date.now() },
        },
      },
    });
  };

  const updateRoutineValue = async (r: RoutineItem, rawVal: string) => {
    const num = Math.max(0, Number(rawVal) || 0);
    const nextDone = r.target && r.target > 0 ? num >= r.target : num > 0;
    await commitDataset({
      ...dataset,
      completions: {
        ...dataset.completions,
        [selectedDateKey]: { ...dayCompletions, [r.id]: nextDone },
      },
      routineRecords: {
        ...(dataset.routineRecords ?? {}),
        [selectedDateKey]: {
          ...dayRecords,
          [r.id]: { value: num, done: nextDone, updatedAt: Date.now() },
        },
      },
    });
  };

  // Actions: Routine Edit
  const startEditRoutine = (r: RoutineItem) => {
    setEditingRoutineId(r.id);
    setEditRoutineTitle(r.title);
    setEditRoutineArea(r.area || '기타');
    setEditRoutineUnit(r.unit ?? '완료');
    setEditRoutineTarget(String(r.target ?? 1));
    setEditRoutineDays(r.daysOfWeek ? [...r.daysOfWeek] : [0, 1, 2, 3, 4, 5, 6]);
  };

  const saveEditRoutine = async () => {
    if (!editingRoutineId) return;
    const title = editRoutineTitle.trim();
    if (!title) return;
    const targetNum = editRoutineUnit === '완료' ? null : Math.max(1, Number(editRoutineTarget) || 1);
    const days = editRoutineDays.length > 0 ? editRoutineDays : [0, 1, 2, 3, 4, 5, 6];
    const nextRoutines = dataset.routines.map((r) =>
      r.id === editingRoutineId
        ? {
            ...r,
            title,
            area: editRoutineArea || '기타',
            unit: editRoutineUnit,
            target: targetNum,
            daysOfWeek: days,
            updatedAt: Date.now(),
          }
        : r
    );
    setEditingRoutineId(null);
    await commitDataset({ ...dataset, routines: nextRoutines });
    setStatusBanner(`"${title}" 루틴이 수정되었습니다. (기존 기록 유지)`);
  };

  // Actions: Daily Goals
  const handleAddDailyGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newDailyTitle.trim();
    if (!title) return;
    const now = Date.now();
    const item: DailyGoalItem = {
      id: `dg-${now}`,
      dateKey: selectedDateKey,
      title,
      area: newDailyArea || '기타',
      status: 'todo',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    setNewDailyTitle('');
    await commitDataset({
      ...dataset,
      dailyGoals: [...(dataset.dailyGoals ?? []), item],
    });
  };

  const cycleDailyGoalStatus = async (id: string) => {
    const order: DailyGoalStatus[] = ['todo', 'doing', 'done'];
    const next = (dataset.dailyGoals ?? []).map((g) => {
      if (g.id !== id) return g;
      const nextStatus = order[(order.indexOf(g.status) + 1) % order.length];
      return {
        ...g,
        status: nextStatus,
        completedAt: nextStatus === 'done' ? getCurrentTimeHHMM() : undefined,
        updatedAt: Date.now(),
      };
    });
    await commitDataset({ ...dataset, dailyGoals: next });
  };

  const carryDailyGoalTomorrow = async (id: string) => {
    const nextDate = addDaysToDateKey(selectedDateKey, 1);
    const next = (dataset.dailyGoals ?? []).map((g) =>
      g.id === id ? { ...g, dateKey: nextDate, carriedFrom: selectedDateKey, updatedAt: Date.now() } : g
    );
    await commitDataset({ ...dataset, dailyGoals: next });
    setStatusBanner(`일일 목표를 ${nextDate}로 이월했습니다.`);
  };

  const deleteDailyGoal = async (id: string) => {
    const now = Date.now();
    const next = (dataset.dailyGoals ?? []).map((g) =>
      g.id === id ? { ...g, deletedAt: now, updatedAt: now } : g
    );
    await commitDataset({ ...dataset, dailyGoals: next });
  };

  // Actions: Period Goals & Subtasks
  const toggleGoalSubtask = async (goalId: string, subId: string) => {
    const nextGoals = dataset.goals.map((g) => {
      if (g.id !== goalId) return g;
      const subs = (g.subtasks ?? []).map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
      const pct = subs.length > 0 ? Math.round((subs.filter((s) => s.done).length / subs.length) * 100) : g.progress;
      return { ...g, subtasks: subs, progress: pct, updatedAt: Date.now() };
    });
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const addGoalSubtask = async (goalId: string) => {
    const title = (subtaskDrafts[goalId] ?? '').trim();
    if (!title) return;
    const sub: GoalSubtask = { id: `st-${Date.now()}`, title, done: false };
    const nextGoals = dataset.goals.map((g) => {
      if (g.id !== goalId) return g;
      const subs = [...(g.subtasks ?? []), sub];
      const pct = Math.round((subs.filter((s) => s.done).length / subs.length) * 100);
      return { ...g, subtasks: subs, progress: pct, updatedAt: Date.now() };
    });
    setSubtaskDrafts({ ...subtaskDrafts, [goalId]: '' });
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const toggleGoalCompleted = async (goalId: string) => {
    const nextGoals = dataset.goals.map((g) => {
      if (g.id !== goalId) return g;
      const nextComp = !g.completed;
      return {
        ...g,
        completed: nextComp,
        completedAt: nextComp ? todayKey : undefined,
        progress: nextComp ? 100 : g.progress,
        updatedAt: Date.now(),
      };
    });
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const deleteGoal = async (goalId: string) => {
    const now = Date.now();
    const nextGoals = dataset.goals.map((g) =>
      g.id === goalId ? { ...g, deletedAt: now, updatedAt: now } : g
    );
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  // Actions: Period Goal Edit
  const startEditGoal = (g: GoalItem) => {
    setEditingGoalId(g.id);
    setEditGoalCategory(g.category || '기타');
    setEditGoalTitle(g.title);
    setEditGoalDesc(g.description || '');
    setEditGoalStart(g.startDate || todayKey);
    setEditGoalEnd(g.endDate || todayKey);
  };

  const saveEditGoal = async () => {
    if (!editingGoalId) return;
    const title = editGoalTitle.trim();
    if (!title) return;
    const nextGoals = dataset.goals.map((g) =>
      g.id === editingGoalId
        ? {
            ...g,
            category: editGoalCategory || '기타',
            title,
            description: editGoalDesc.trim(),
            startDate: editGoalStart || g.startDate,
            endDate: editGoalEnd || g.endDate,
            updatedAt: Date.now(),
          }
        : g
    );
    setEditingGoalId(null);
    await commitDataset({ ...dataset, goals: nextGoals });
    setStatusBanner(`"${title}" 기간 목표가 수정되었습니다. (세부 과제·진행률 유지)`);
  };

  // Actions: Goal Management tab add
  const handleAddArea = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newAreaName.trim();
    if (!name || areas.includes(name)) return;
    setNewAreaName('');
    await commitDataset({ ...dataset, areas: [...areas, name] });
  };

  const handleAddRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newRoutineTitle.trim();
    if (!title) return;
    const now = Date.now();
    const targetNum = newRoutineUnit === '완료' ? null : Math.max(1, Number(newRoutineTarget) || 1);
    const item: RoutineItem = {
      id: `r-${now}`,
      title,
      area: newRoutineArea || '기타',
      unit: newRoutineUnit,
      target: targetNum,
      daysOfWeek: newRoutineDays.length > 0 ? newRoutineDays : [0, 1, 2, 3, 4, 5, 6],
      tone: TONE_CYCLE[activeRoutines.length % TONE_CYCLE.length],
      order: dataset.routines.length,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    setNewRoutineTitle('');
    await commitDataset({ ...dataset, routines: [...dataset.routines, item] });
    setStatusBanner(`"${title}" 루틴이 추가되었습니다.`);
  };

  const deleteRoutine = async (id: string) => {
    const now = Date.now();
    const nextRoutines = dataset.routines.map((r) =>
      r.id === id ? { ...r, deletedAt: now, updatedAt: now } : r
    );
    await commitDataset({ ...dataset, routines: nextRoutines });
  };

  const handleAddPeriodGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) return;
    const now = Date.now();
    const item: GoalItem = {
      id: `g-${now}`,
      category: newGoalCategory || '기타',
      title,
      description: newGoalDesc.trim(),
      startDate: newGoalStart || todayKey,
      endDate: newGoalEnd || todayKey,
      progress: 0,
      subtasks: [],
      completed: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    setNewGoalTitle('');
    setNewGoalDesc('');
    await commitDataset({ ...dataset, goals: [...dataset.goals, item] });
    setStatusBanner(`"${title}" 기간 목표가 등록되었습니다.`);
  };

  // Notes
  const updateNoteField = async (patch: Partial<DailyNote>) => {
    const updated: DailyNote = { ...currentNote, ...patch, dateKey: selectedDateKey, updatedAt: Date.now() };
    await commitDataset({ ...dataset, notes: { ...dataset.notes, [selectedDateKey]: updated } });
  };

  // Backup / Restore / Sync
  const handleExportBackup = async () => {
    const stamp = getSeoulTimestamp();
    const nextDataset: MyDailyDataset = { ...dataset, lastBackupAt: stamp };
    await commitDataset(nextDataset);
    const envelope = createBackupEnvelope(nextDataset);
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-daily-backup-${todayKey}-${APP_VERSION}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusBanner(`JSON 백업 파일이 저장되었습니다 (${stamp})`);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const checked = validateBackupEnvelope(JSON.parse(text));
      if (!checked.ok || !checked.data) {
        setStatusBanner(`복원 실패: ${checked.message}`);
        return;
      }
      await commitDataset(checked.data);
      setStatusBanner(`복원 완료: ${checked.message}`);
    } catch {
      setStatusBanner('복원 실패: 올바른 JSON 백업 파일이 아닙니다.');
    } finally {
      e.target.value = '';
    }
  };

  const handleManualCloudSync = async () => {
    const checked = validateCloudConfig(cloudCfg);
    if (!checked.ok || !checked.normalized) {
      setStatusBanner(checked.message || 'Firebase URL을 확인해 주세요.');
      return;
    }
    const normCfg = checked.normalized;
    setCloudCfg(normCfg);
    saveCloudConfig(normCfg);
    setSyncing(true);
    try {
      const res = await syncWithFirebase(normCfg, dataset);
      await commitDataset(res.dataset);
      setSyncOk(true);
      setShowSyncModal(false);
      setStatusBanner(`${res.status} (${getSeoulTimestamp()})`);
    } catch (err) {
      setSyncOk(false);
      setStatusBanner(err instanceof Error ? err.message : '동기화 실패');
    } finally {
      setSyncing(false);
    }
  };

  // Calendar calculation
  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(calYear, calMonth - 1, 1, 12, 0, 0)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(calYear, calMonth, 0, 12, 0, 0)).getUTCDate();
    const cells: (null | { dateKey: string; day: number; pct: number })[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dk = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const wd = getWeekdayIndex(dk);
      const rList = activeRoutines.filter((r) => (r.daysOfWeek ?? [0,1,2,3,4,5,6]).includes(wd));
      const rDone = rList.filter((r) => isRoutineDoneOn(dk, r)).length;
      const pct = rList.length > 0 ? Math.round((rDone / rList.length) * 100) : 0;
      cells.push({ dateKey: dk, day: d, pct });
    }
    return cells;
  }, [calYear, calMonth, activeRoutines, dataset.completions, dataset.routineRecords]);

  // Calendar record summaries (day / week / month)
  const calendarDateKeys = useMemo(() => {
    if (calendarViewMode === 'day') return [selectedDateKey];
    if (calendarViewMode === 'week') {
      const wd = getWeekdayIndex(selectedDateKey);
      return Array.from({ length: 7 }, (_, i) => addDaysToDateKey(selectedDateKey, i - wd));
    }
    if (calendarViewMode === 'month') {
      const prefix = `${calYear}-${String(calMonth).padStart(2, '0')}`;
      const daysInMonth = new Date(Date.UTC(calYear, calMonth, 0, 12, 0, 0)).getUTCDate();
      return Array.from({ length: daysInMonth }, (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`);
    }
    return [selectedDateKey];
  }, [calendarViewMode, selectedDateKey, calYear, calMonth]);

  const calendarCompletedGoals = useMemo(() => {
    const keySet = new Set(calendarDateKeys);
    return (dataset.dailyGoals ?? [])
      .filter((g) => !g.deletedAt && g.status === 'done' && keySet.has(g.dateKey))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [dataset.dailyGoals, calendarDateKeys]);

  const calendarNotes = useMemo(() => {
    return calendarDateKeys
      .map((dk) => dataset.notes[dk])
      .filter((n): n is DailyNote => Boolean(n && (n.reflection?.trim() || n.quickNote?.trim())))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [dataset.notes, calendarDateKeys]);

  const selectedDayDoneCount = useMemo(
    () => (dataset.dailyGoals ?? []).filter((g) => !g.deletedAt && g.status === 'done' && g.dateKey === selectedDateKey).length,
    [dataset.dailyGoals, selectedDateKey]
  );

  const selectedDayHasNote = useMemo(() => {
    const n = dataset.notes[selectedDateKey];
    return Boolean(n && (n.reflection?.trim() || n.quickNote?.trim()));
  }, [dataset.notes, selectedDateKey]);

  // Weekly stats (last 7 days)
  const weeklyStats = useMemo(() => {
    const rows = [];
    for (let i = 6; i >= 0; i--) {
      const dk = addDaysToDateKey(todayKey, -i);
      const wd = getWeekdayIndex(dk);
      const rList = activeRoutines.filter((r) => (r.daysOfWeek ?? [0,1,2,3,4,5,6]).includes(wd));
      const rDone = rList.filter((r) => isRoutineDoneOn(dk, r)).length;
      const pct = rList.length > 0 ? Math.round((rDone / rList.length) * 100) : 0;
      rows.push({ dateKey: dk, label: dk.slice(5), done: rDone, total: rList.length, pct });
    }
    return rows;
  }, [todayKey, activeRoutines, dataset.completions, dataset.routineRecords]);

  if (!loaded) {
    return <div style={{ padding: 24 }}>My Daily {APP_VERSION} 불러오는 중...</div>;
  }

  return (
    <div className="layout-root">
      {/* Desktop Sidebar */}
      <aside className="sidebar">
        <div className="brand-box">
          <h1 className="brand-title">
            {APP_NAME} <span className="version-pill">{APP_VERSION}</span>
          </h1>
          <div className="brand-sub">{formatSeoulDisplayDate(selectedDateKey)}</div>
        </div>
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`nav-btn ${activeTab === item.key ? 'active' : ''}`}
            onClick={() => setActiveTab(item.key)}
          >
            <span>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <header className="top-header">
          <div>
            <h2 className="page-title">
              {NAV_ITEMS.find((n) => n.key === activeTab)?.label}{' '}
              <span className="version-pill" style={{ verticalAlign: 'middle' }}>
                {APP_VERSION}
              </span>
            </h2>
            <div className="page-subtitle">{formatSeoulDisplayDate(selectedDateKey)}</div>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className={`sync-badge ${syncing ? 'busy' : syncOk ? 'ok' : ''}`}
              onClick={() => setShowSyncModal(true)}
            >
              {syncing ? '↻ 동기화 중' : syncOk ? '☁ 연결됨' : '☁ 로컬/동기화'}
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => fileInputRef.current?.click()}
              title="JSON 복원"
            >
              ↓
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={handleExportBackup}
              title="JSON 백업"
            >
              ↑
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportBackup}
              style={{ display: 'none' }}
            />
          </div>
        </header>

        {statusBanner && (
          <div className="card banner">
            <span>{statusBanner}</span>
            <button type="button" className="ghost-btn" onClick={() => setStatusBanner('')}>
              닫기
            </button>
          </div>
        )}

        {/* 1. 오늘의 실천 */}
        {activeTab === 'today' && (
          <>
            <section className="card">
              <div className="section-head">
                <div>
                  <h3 className="section-title">오늘의 전체 현황</h3>
                  <div className="section-sub">루틴과 일일 목표 달성률</div>
                </div>
                <span className="status-pill status-done" style={{ fontSize: 13 }}>
                  {overallPct}%
                </span>
              </div>
              <div className="metric-grid">
                <div className="metric-box">
                  <div className="metric-label">루틴 완료</div>
                  <div className="metric-value">
                    {todayRoutineDoneCount} / {todayRoutines.length}
                  </div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">일일 목표</div>
                  <div className="metric-value">
                    {dailyGoalDoneCount} / {todayDailyGoals.length}
                  </div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">진행 중인 기간 목표</div>
                  <div className="metric-value">
                    {activeGoals.filter((g) => !g.completed).length}
                  </div>
                </div>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${overallPct}%` }} />
              </div>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3 className="section-title">루틴 목표 (영역별)</h3>
                  <div className="section-sub">영역 헤더를 눌러 축소/확대할 수 있습니다</div>
                </div>
                {groupedTodayRoutines.length > 0 && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() =>
                        setAllAreasCollapsed(
                          groupedTodayRoutines.map(([a]) => a),
                          false
                        )
                      }
                    >
                      전체 펼치기
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() =>
                        setAllAreasCollapsed(
                          groupedTodayRoutines.map(([a]) => a),
                          true
                        )
                      }
                    >
                      전체 접기
                    </button>
                  </div>
                )}
              </div>
              {groupedTodayRoutines.length === 0 ? (
                <div className="section-sub">오늘 요일에 예정된 루틴이 없습니다.</div>
              ) : (
                groupedTodayRoutines.map(([area, list]) => {
                  const doneCount = list.filter((r) => isRoutineDoneOn(selectedDateKey, r)).length;
                  const statusClass =
                    doneCount === list.length
                      ? 'status-done'
                      : doneCount > 0
                        ? 'status-doing'
                        : 'status-todo';
                  const statusLabel =
                    doneCount === list.length ? '완료' : doneCount > 0 ? '진행 중' : '미완료';
                  const isCollapsed = Boolean(collapsedAreas[area]);

                  return (
                    <div key={area} className="area-group">
                      <div
                        className={`area-group-head clickable ${isCollapsed ? '' : 'open'}`}
                        onClick={() => toggleAreaCollapse(area)}
                      >
                        <div className="area-group-left">
                          <span className={`collapse-arrow ${isCollapsed ? 'collapsed' : ''}`}>
                            ▼
                          </span>
                          <span className="area-badge" style={getAreaStyle(area, areas)}>
                            {area}
                          </span>
                        </div>
                        <span className={`status-pill ${statusClass}`}>
                          {statusLabel} ({doneCount}/{list.length})
                        </span>
                      </div>
                      {!isCollapsed &&
                        list.map((r) => {
                          const done = isRoutineDoneOn(selectedDateKey, r);
                          const recVal =
                            dayRecords[r.id]?.value ?? (done && r.target ? r.target : 0);
                          return (
                            <div key={r.id} className="routine-row">
                              <div
                                className="routine-check-area"
                                onClick={() => toggleRoutineDone(r)}
                              >
                                <span className={`check-circle ${done ? 'done' : ''}`}>
                                  {done ? '✓' : ''}
                                </span>
                                <span className={`item-title ${done ? 'done' : ''}`}>
                                  {r.title}
                                </span>
                              </div>
                              {(r.unit ?? '완료') !== '완료' && (
                                <div className="inline-num-wrap">
                                  <input
                                    type="number"
                                    min={0}
                                    className="inline-num-input"
                                    value={recVal}
                                    onChange={(e) => updateRoutineValue(r, e.target.value)}
                                  />
                                  <span>
                                    {r.target ? `/ ${r.target}` : ''}
                                    {r.unit}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  );
                })
              )}
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3 className="section-title">일일 목표</h3>
                  <div className="section-sub">상태 버튼을 눌러 대기 · 진행 중 · 완료로 전환하거나 내일로 이월하세요</div>
                </div>
              </div>
              {todayDailyGoals.map((g) => (
                <div key={g.id} className="routine-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                    <button
                      type="button"
                      className={`status-pill ${
                        g.status === 'done'
                          ? 'status-done'
                          : g.status === 'doing'
                            ? 'status-doing'
                            : 'status-todo'
                      }`}
                      style={{ border: 'none', cursor: 'pointer' }}
                      onClick={() => cycleDailyGoalStatus(g.id)}
                    >
                      {g.status === 'done' ? '완료' : g.status === 'doing' ? '진행 중' : '대기'}
                    </button>
                    <span className={`item-title ${g.status === 'done' ? 'done' : ''}`}>{g.title}</span>
                    <span className="area-badge" style={getAreaStyle(g.area, areas)}>
                      {g.area}
                    </span>
                    {g.status === 'done' && g.completedAt && (
                      <span className="section-sub" style={{ marginLeft: 4 }}>
                        {g.completedAt}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => carryDailyGoalTomorrow(g.id)}
                      title="내일로 이월"
                    >
                      이월 →
                    </button>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => deleteDailyGoal(g.id)}
                      title="삭제"
                    >
                      삭제
                    </button>
                  </div>
                </div>
              ))}
              <form className="inline-form" onSubmit={handleAddDailyGoal}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="오늘 집중할 일일 목표 입력..."
                  value={newDailyTitle}
                  onChange={(e) => setNewDailyTitle(e.target.value)}
                />
                <select
                  className="select-input"
                  value={newDailyArea}
                  onChange={(e) => setNewDailyArea(e.target.value)}
                >
                  {areas.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <button type="submit" className="primary-btn">
                  추가
                </button>
              </form>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3 className="section-title">기간 목표</h3>
                  <div className="section-sub">세부 과제를 체크하면 진행률이 자동으로 계산됩니다</div>
                </div>
              </div>
              {activeGoals.map((g) => {
                const pct = getGoalProgress(g);
                const isOverdue = !g.completed && g.endDate < todayKey;
                return (
                  <div key={g.id} className="goal-card">
                    <div className="goal-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="area-badge" style={getAreaStyle(g.category, areas)}>
                          {g.category}
                        </span>
                        <strong className={`item-title ${g.completed ? 'done' : ''}`}>{g.title}</strong>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {isOverdue && <span className="status-pill status-overdue">기한 경과</span>}
                        <span className={`status-pill ${g.completed ? 'status-done' : 'status-doing'}`}>
                          {pct}%
                        </span>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => toggleGoalCompleted(g.id)}
                        >
                          {g.completed ? '완료 취소' : '완료 처리'}
                        </button>
                      </div>
                    </div>
                    <div className="section-sub">
                      {g.startDate} ~ {g.endDate}
                      {g.description ? ` · ${g.description}` : ''}
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="subtask-list">
                      {(g.subtasks ?? []).map((s) => (
                        <label key={s.id} className="subtask-item">
                          <input
                            type="checkbox"
                            checked={s.done}
                            onChange={() => toggleGoalSubtask(g.id, s.id)}
                          />
                          <span style={{ textDecoration: s.done ? 'line-through' : 'none', opacity: s.done ? 0.6 : 1 }}>
                            {s.title}
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="inline-form">
                      <input
                        type="text"
                        className="text-input"
                        placeholder="세부 과제 추가..."
                        value={subtaskDrafts[g.id] ?? ''}
                        onChange={(e) =>
                          setSubtaskDrafts({ ...subtaskDrafts, [g.id]: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => addGoalSubtask(g.id)}
                      >
                        과제 추가
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="card">
              <div className="section-head">
                <h3 className="section-title">데일리 노트</h3>
              </div>
              <div className="chip-row" style={{ marginBottom: 8 }}>
                {MOOD_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip-btn ${currentNote.mood === m ? 'active' : ''}`}
                    onClick={() => updateNoteField({ mood: m })}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <div className="chip-row" style={{ marginBottom: 10 }}>
                {TAG_OPTIONS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`chip-btn ${currentNote.tags.includes(t) ? 'active' : ''}`}
                    onClick={() => {
                      const exists = currentNote.tags.includes(t);
                      const nextTags = exists
                        ? currentNote.tags.filter((x) => x !== t)
                        : [...currentNote.tags, t];
                      void updateNoteField({ tags: nextTags });
                    }}
                  >
                    #{t}
                  </button>
                ))}
              </div>
              <textarea
                className="text-area"
                rows={3}
                placeholder="오늘의 회고나 기록을 남겨보세요."
                value={currentNote.reflection}
                onChange={(e) => updateNoteField({ reflection: e.target.value })}
              />
            </section>
          </>
        )}

        {/* 2. 목표 관리 */}
        {activeTab === 'goals' && (
          <>
            <section className="card">
              <h3 className="section-title" style={{ marginBottom: 8 }}>
                영역 관리
              </h3>
              <div className="chip-row" style={{ marginBottom: 10 }}>
                {areas.map((a) => (
                  <span key={a} className="area-badge" style={getAreaStyle(a, areas)}>
                    {a}
                  </span>
                ))}
              </div>
              <form className="inline-form" onSubmit={handleAddArea}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="새 영역 이름 (예: 재테크, 자격증)"
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                />
                <button type="submit" className="primary-btn">
                  영역 추가
                </button>
              </form>
            </section>

            <section className="card">
              <div className="section-head">
                <div>
                  <h3 className="section-title">루틴 목표 추가 / 수정</h3>
                  <div className="section-sub">영역 헤더로 축소/확대 · 수정 버튼으로 기존 기록을 유지한 채 변경</div>
                </div>
                {groupedAllRoutines.length > 0 && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() =>
                        setAllAreasCollapsed(
                          groupedAllRoutines.map(([a]) => `manage:${a}`),
                          false
                        )
                      }
                    >
                      전체 펼치기
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() =>
                        setAllAreasCollapsed(
                          groupedAllRoutines.map(([a]) => `manage:${a}`),
                          true
                        )
                      }
                    >
                      전체 접기
                    </button>
                  </div>
                )}
              </div>

              <form onSubmit={handleAddRoutine} style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
                <div className="inline-form" style={{ marginTop: 0 }}>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="루틴 이름 (예: 영어 쉐도잉)"
                    value={newRoutineTitle}
                    onChange={(e) => setNewRoutineTitle(e.target.value)}
                  />
                  <select
                    className="select-input"
                    value={newRoutineArea}
                    onChange={(e) => setNewRoutineArea(e.target.value)}
                  >
                    {areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="inline-form" style={{ marginTop: 0 }}>
                  <select
                    className="select-input"
                    value={newRoutineUnit}
                    onChange={(e) => setNewRoutineUnit(e.target.value as RoutineUnit)}
                  >
                    <option value="분">분</option>
                    <option value="회">회</option>
                    <option value="완료">완료 체크</option>
                  </select>
                  {newRoutineUnit !== '완료' && (
                    <input
                      type="number"
                      className="text-input"
                      placeholder="목표 수치"
                      value={newRoutineTarget}
                      onChange={(e) => setNewRoutineTarget(e.target.value)}
                    />
                  )}
                  <button type="submit" className="primary-btn">
                    루틴 등록
                  </button>
                </div>
                <div className="chip-row">
                  {WEEKDAYS.map((wd, idx) => {
                    const active = newRoutineDays.includes(idx);
                    return (
                      <button
                        key={wd}
                        type="button"
                        className={`chip-btn ${active ? 'active' : ''}`}
                        onClick={() =>
                          setNewRoutineDays(
                            active
                              ? newRoutineDays.filter((d) => d !== idx)
                              : [...newRoutineDays, idx].sort((a, b) => a - b)
                          )
                        }
                      >
                        {wd}
                      </button>
                    );
                  })}
                </div>
              </form>

              {groupedAllRoutines.map(([area, list]) => {
                const manageKey = `manage:${area}`;
                const isCollapsed = Boolean(collapsedAreas[manageKey]);
                return (
                  <div key={area} className="area-group">
                    <div
                      className={`area-group-head clickable ${isCollapsed ? '' : 'open'}`}
                      onClick={() => toggleAreaCollapse(manageKey)}
                    >
                      <div className="area-group-left">
                        <span className={`collapse-arrow ${isCollapsed ? 'collapsed' : ''}`}>▼</span>
                        <span className="area-badge" style={getAreaStyle(area, areas)}>
                          {area}
                        </span>
                      </div>
                      <span className="status-pill status-todo">{list.length}개</span>
                    </div>

                    {!isCollapsed &&
                      list.map((r) =>
                        editingRoutineId === r.id ? (
                          <div key={r.id} className="edit-card">
                            <div className="edit-card-title">루틴 수정 중</div>
                            <div className="inline-form" style={{ marginTop: 0 }}>
                              <input
                                type="text"
                                className="text-input"
                                value={editRoutineTitle}
                                onChange={(e) => setEditRoutineTitle(e.target.value)}
                              />
                              <select
                                className="select-input"
                                value={editRoutineArea}
                                onChange={(e) => setEditRoutineArea(e.target.value)}
                              >
                                {areas.map((a) => (
                                  <option key={a} value={a}>
                                    {a}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="inline-form" style={{ marginTop: 0 }}>
                              <select
                                className="select-input"
                                value={editRoutineUnit}
                                onChange={(e) =>
                                  setEditRoutineUnit(e.target.value as RoutineUnit)
                                }
                              >
                                <option value="분">분</option>
                                <option value="회">회</option>
                                <option value="완료">완료 체크</option>
                              </select>
                              {editRoutineUnit !== '완료' && (
                                <input
                                  type="number"
                                  className="text-input"
                                  value={editRoutineTarget}
                                  onChange={(e) => setEditRoutineTarget(e.target.value)}
                                />
                              )}
                            </div>
                            <div className="chip-row">
                              {WEEKDAYS.map((wd, idx) => {
                                const active = editRoutineDays.includes(idx);
                                return (
                                  <button
                                    key={wd}
                                    type="button"
                                    className={`chip-btn ${active ? 'active' : ''}`}
                                    onClick={() =>
                                      setEditRoutineDays(
                                        active
                                          ? editRoutineDays.filter((d) => d !== idx)
                                          : [...editRoutineDays, idx].sort((a, b) => a - b)
                                      )
                                    }
                                  >
                                    {wd}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="edit-actions">
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => setEditingRoutineId(null)}
                              >
                                취소
                              </button>
                              <button
                                type="button"
                                className="primary-btn"
                                onClick={() => void saveEditRoutine()}
                              >
                                저장
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div key={r.id} className="routine-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="item-title">{r.title}</span>
                              <span className="section-sub">
                                {(r.unit ?? '완료') === '완료'
                                  ? '완료 체크'
                                  : `${r.target ?? 0}${r.unit}`}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => startEditRoutine(r)}
                              >
                                수정
                              </button>
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={() => deleteRoutine(r.id)}
                              >
                                삭제
                              </button>
                            </div>
                          </div>
                        )
                      )}
                  </div>
                );
              })}
            </section>

            <section className="card">
              <h3 className="section-title" style={{ marginBottom: 8 }}>
                기간 목표 등록 / 수정
              </h3>
              <form onSubmit={handleAddPeriodGoal} style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
                <div className="inline-form" style={{ marginTop: 0 }}>
                  <select
                    className="select-input"
                    value={newGoalCategory}
                    onChange={(e) => setNewGoalCategory(e.target.value)}
                  >
                    {areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="기간 목표 제목"
                    value={newGoalTitle}
                    onChange={(e) => setNewGoalTitle(e.target.value)}
                  />
                </div>
                <input
                  type="text"
                  className="text-input"
                  placeholder="간단한 설명 (선택)"
                  value={newGoalDesc}
                  onChange={(e) => setNewGoalDesc(e.target.value)}
                />
                <div className="inline-form" style={{ marginTop: 0 }}>
                  <input
                    type="date"
                    className="text-input"
                    value={newGoalStart}
                    onChange={(e) => setNewGoalStart(e.target.value)}
                  />
                  <input
                    type="date"
                    className="text-input"
                    value={newGoalEnd}
                    onChange={(e) => setNewGoalEnd(e.target.value)}
                  />
                  <button type="submit" className="primary-btn">
                    등록
                  </button>
                </div>
              </form>
              {activeGoals.map((g) =>
                editingGoalId === g.id ? (
                  <div key={g.id} className="edit-card">
                    <div className="edit-card-title">기간 목표 수정 중 (진행률·세부 과제 유지)</div>
                    <div className="inline-form" style={{ marginTop: 0 }}>
                      <select
                        className="select-input"
                        value={editGoalCategory}
                        onChange={(e) => setEditGoalCategory(e.target.value)}
                      >
                        {areas.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="text-input"
                        value={editGoalTitle}
                        onChange={(e) => setEditGoalTitle(e.target.value)}
                      />
                    </div>
                    <input
                      type="text"
                      className="text-input"
                      placeholder="간단한 설명 (선택)"
                      value={editGoalDesc}
                      onChange={(e) => setEditGoalDesc(e.target.value)}
                    />
                    <div className="inline-form" style={{ marginTop: 0 }}>
                      <input
                        type="date"
                        className="text-input"
                        value={editGoalStart}
                        onChange={(e) => setEditGoalStart(e.target.value)}
                      />
                      <input
                        type="date"
                        className="text-input"
                        value={editGoalEnd}
                        onChange={(e) => setEditGoalEnd(e.target.value)}
                      />
                    </div>
                    <div className="edit-actions">
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => setEditingGoalId(null)}
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={() => void saveEditGoal()}
                      >
                        저장
                      </button>
                    </div>
                  </div>
                ) : (
                  <div key={g.id} className="routine-row">
                    <div>
                      <span className="area-badge" style={getAreaStyle(g.category, areas)}>
                        {g.category}
                      </span>{' '}
                      <span className="item-title">{g.title}</span>
                      <div className="section-sub">
                        {g.startDate} ~ {g.endDate} ({getGoalProgress(g)}%)
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => startEditGoal(g)}
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => deleteGoal(g.id)}
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                )
              )}
            </section>
          </>
        )}

        {/* 3. 달력 기록 (v1.0.3: 일/주/월 추림 패널 + 메모 보드판) */}
        {activeTab === 'calendar' && (
          <>
            <section className="card">
              <div className="section-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      if (calMonth === 1) {
                        setCalYear(calYear - 1);
                        setCalMonth(12);
                      } else {
                        setCalMonth(calMonth - 1);
                      }
                    }}
                  >
                    ‹
                  </button>
                  <h3 className="section-title">
                    {calYear}년 {calMonth}월
                  </h3>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      if (calMonth === 12) {
                        setCalYear(calYear + 1);
                        setCalMonth(1);
                      } else {
                        setCalMonth(calMonth + 1);
                      }
                    }}
                  >
                    ›
                  </button>
                </div>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setSelectedDateKey(todayKey);
                    setCalYear(Number(todayKey.slice(0, 4)));
                    setCalMonth(Number(todayKey.slice(5, 7)));
                  }}
                >
                  오늘로 이동
                </button>
              </div>
              <div className="calendar-grid">
                {WEEKDAYS.map((wd) => (
                  <div key={wd} className="cal-head">
                    {wd}
                  </div>
                ))}
                {calendarCells.map((cell, idx) =>
                  cell ? (
                    <div
                      key={cell.dateKey}
                      className={`cal-cell ${cell.dateKey === selectedDateKey ? 'selected' : ''}`}
                      onClick={() => setSelectedDateKey(cell.dateKey)}
                      onDoubleClick={() => {
                        setSelectedDateKey(cell.dateKey);
                        setActiveTab('today');
                      }}
                    >
                      <div className="cal-day-num">{cell.day}</div>
                      <div>
                        <div className="progress-track" style={{ height: 4, margin: '4px 0 2px' }}>
                          <div className="progress-fill" style={{ width: `${cell.pct}%` }} />
                        </div>
                        <div className="cal-pct">{cell.pct}%</div>
                      </div>
                    </div>
                  ) : (
                    <div key={`empty-${idx}`} className="cal-cell empty" />
                  )
                )}
              </div>

              {/* v1.0.3 일/주/월 보기 전환 */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border)',
                  flexWrap: 'wrap',
                }}
              >
                <div className="chip-row">
                  {(
                    [
                      ['closed', '닫기'],
                      ['day', '일'],
                      ['week', '주'],
                      ['month', '월'],
                    ] as [CalendarViewMode, string][]
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`chip-btn ${calendarViewMode === mode ? 'active' : ''}`}
                      onClick={() => setCalendarViewMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="section-sub">{formatSeoulDisplayDate(selectedDateKey)}</span>
              </div>

              {calendarViewMode === 'closed' ? (
                <div
                  className="routine-row"
                  style={{ marginTop: 10, cursor: 'pointer' }}
                  onClick={() => setCalendarViewMode('day')}
                >
                  <span style={{ fontSize: 13 }}>
                    {selectedDateKey === todayKey ? '오늘 기록' : selectedDateKey}: 완료{' '}
                    {selectedDayDoneCount}건 · 노트 {selectedDayHasNote ? 1 : 0}건
                  </span>
                  <span className="status-pill status-done">펼쳐보기</span>
                </div>
              ) : (
                <div style={{ marginTop: 12 }}>
                  <div className="chip-row" style={{ marginBottom: 10 }}>
                    {(
                      [
                        ['all', '전체'],
                        ['goals', '일일 목표 완료 기록'],
                        ['notes', '데일리 노트'],
                      ] as [CalendarFilterMode, string][]
                    ).map(([f, label]) => (
                      <button
                        key={f}
                        type="button"
                        className={`chip-btn ${calendarFilterMode === f ? 'active' : ''}`}
                        onClick={() => setCalendarFilterMode(f)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {(calendarFilterMode === 'all' || calendarFilterMode === 'goals') && (
                    <div className="area-group" style={{ marginBottom: 10 }}>
                      <div className="area-group-head">
                        <span style={{ fontSize: 13, fontWeight: 700 }}>
                          일일 목표 완료 기록 ({calendarCompletedGoals.length}건)
                        </span>
                      </div>
                      {calendarCompletedGoals.length === 0 ? (
                        <div className="section-sub">해당 기간에 완료된 일일 목표가 없습니다.</div>
                      ) : (
                        calendarCompletedGoals.map((g) => (
                          <div key={g.id} className="routine-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="status-pill status-done">완료</span>
                              <span className="item-title">{g.title}</span>
                              <span className="area-badge" style={getAreaStyle(g.area, areas)}>
                                {g.area}
                              </span>
                            </div>
                            <span className="section-sub">
                              {g.dateKey} · {g.completedAt || '-'}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {(calendarFilterMode === 'all' || calendarFilterMode === 'notes') && (
                    <div className="area-group">
                      <div className="area-group-head">
                        <span style={{ fontSize: 13, fontWeight: 700 }}>
                          데일리 노트 ({calendarNotes.length}건)
                        </span>
                      </div>
                      {calendarNotes.length === 0 ? (
                        <div className="section-sub">해당 기간에 작성된 데일리 노트가 없습니다.</div>
                      ) : (
                        calendarNotes.map((n) => (
                          <div key={n.dateKey} className="routine-row" style={{ display: 'block' }}>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                marginBottom: 4,
                              }}
                            >
                              <strong style={{ fontSize: 13 }}>{n.dateKey}</strong>
                              <span className="status-pill status-doing">{n.mood}</span>
                            </div>
                            <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>
                              {n.reflection || n.quickNote}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* v1.0.3 메모 보드판 (기기별 localStorage 저장) */}
            <section className="card">
              <div
                className="section-head"
                style={{ cursor: 'pointer', marginBottom: memoBoardOpen ? 10 : 0 }}
                onClick={() => setMemoBoardOpen((v) => !v)}
              >
                <div>
                  <h3 className="section-title">메모 보드판</h3>
                  <div className="section-sub">이 기기에만 저장되는 간단 메모</div>
                </div>
                <span className="status-pill status-todo">
                  {memoCards.length}장 {memoBoardOpen ? '▲' : '▼'}
                </span>
              </div>

              {memoBoardOpen && (
                <div>
                  <form className="inline-form" onSubmit={handleAddMemo} style={{ marginTop: 0, marginBottom: 12 }}>
                    <textarea
                      className="text-area"
                      rows={2}
                      placeholder="간단하게 메모를 적어 보드에 붙여 두세요..."
                      value={memoInput}
                      onChange={(e) => setMemoInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button type="submit" className="primary-btn">
                      붙이기
                    </button>
                  </form>

                  {sortedMemoCards.length === 0 ? (
                    <div className="section-sub" style={{ textAlign: 'center', padding: '12px 0' }}>
                      아직 붙여 둔 메모가 없습니다.
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                        gap: 10,
                      }}
                    >
                      {sortedMemoCards.map((card) => (
                        <article
                          key={card.id}
                          style={{
                            border: '1px solid var(--border)',
                            borderRadius: 12,
                            padding: 12,
                            background: 'var(--bg)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <p style={{ margin: 0, fontSize: 13, whiteSpace: 'pre-line', flex: 1 }}>
                              {card.body}
                            </p>
                            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={() => toggleMemoPin(card.id)}
                                title={card.pinned ? '고정 해제' : '상단 고정'}
                              >
                                {card.pinned ? '📌' : '📍'}
                              </button>
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={() => removeMemo(card.id)}
                                title="삭제"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              fontSize: 11,
                              color: 'var(--text-muted)',
                            }}
                          >
                            <span>{card.pinned ? '고정됨' : '메모'}</span>
                            <span>{card.updatedAt}</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {/* 4. 통계 분석 */}
        {activeTab === 'summary' && (
          <section className="card">
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              최근 7일 루틴 달성 추이
            </h3>
            {weeklyStats.map((row) => (
              <div key={row.dateKey} style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <strong>{row.label}</strong>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {row.done}/{row.total} ({row.pct}%)
                  </span>
                </div>
                <div className="progress-track" style={{ margin: '4px 0' }}>
                  <div className="progress-fill" style={{ width: `${row.pct}%` }} />
                </div>
              </div>
            ))}
          </section>
        )}

        {/* 5. 환경 설정 */}
        {activeTab === 'settings' && (
          <>
            <section className="card">
              <h3 className="section-title" style={{ marginBottom: 10 }}>
                화면 테마 선택
              </h3>
              <div style={{ display: 'grid', gap: 8 }}>
                {THEME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="routine-row"
                    style={{
                      cursor: 'pointer',
                      borderColor: currentTheme === t.id ? 'var(--accent-primary)' : 'var(--border)',
                      background: currentTheme === t.id ? 'var(--accent-primary-soft)' : 'var(--bg)',
                    }}
                    onClick={() => commitDataset({ ...dataset, theme: t.id })}
                  >
                    <div style={{ textAlign: 'left' }}>
                      <div className="item-title">{t.label}</div>
                      <div className="section-sub">{t.desc}</div>
                    </div>
                    {currentTheme === t.id && <span className="status-pill status-done">적용됨</span>}
                  </button>
                ))}
              </div>
            </section>

            <section className="card">
              <h3 className="section-title" style={{ marginBottom: 8 }}>
                데이터 백업 및 Firebase 동기화
              </h3>
              <p className="section-sub" style={{ marginBottom: 12 }}>
                최근 백업: {dataset.lastBackupAt ?? '없음'} · 최근 동기화: {dataset.lastSyncedAt ?? '로컬 전용'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="primary-btn" onClick={() => setShowSyncModal(true)}>
                  Firebase 클라우드 설정
                </button>
                <button type="button" className="secondary-btn" onClick={handleExportBackup}>
                  JSON 백업 내보내기
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  JSON 백업 복원
                </button>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="bottom-nav">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`nav-btn ${activeTab === item.key ? 'active' : ''}`}
            onClick={() => setActiveTab(item.key)}
          >
            <span>{item.icon}</span>
            <span>{item.label.replace('의 실천', '').replace(' 관리', '').replace(' 기록', '').replace(' 분석', '')}</span>
          </button>
        ))}
      </nav>

      {/* Firebase Sync Modal */}
      {showSyncModal && (
        <div className="modal-backdrop" onClick={() => setShowSyncModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="section-title" style={{ marginBottom: 6 }}>
              Firebase 클라우드 동기화 ({APP_VERSION})
            </h3>
            <p className="section-sub" style={{ marginBottom: 12 }}>
              iPhone · Android · PC에서 동일한 URL과 경로를 사용하면 자동 병합됩니다.
            </p>
            <div style={{ display: 'grid', gap: 8 }}>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Firebase Realtime Database URL</label>
              <input
                type="url"
                className="text-input"
                value={cloudCfg.databaseUrl}
                onChange={(e) => setCloudCfg({ ...cloudCfg, databaseUrl: e.target.value })}
                placeholder={DEFAULT_DATABASE_URL}
              />
              <label style={{ fontSize: 12, fontWeight: 700 }}>데이터 경로</label>
              <input
                type="text"
                className="text-input"
                value={cloudCfg.syncPath}
                onChange={(e) => setCloudCfg({ ...cloudCfg, syncPath: e.target.value })}
                placeholder={DEFAULT_SYNC_PATH}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={cloudCfg.autoSync}
                  onChange={(e) => setCloudCfg({ ...cloudCfg, autoSync: e.target.checked })}
                />
                앱 시작 시 자동 동기화
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowSyncModal(false)}
              >
                닫기
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={syncing}
                onClick={() => void handleManualCloudSync()}
              >
                {syncing ? '동기화 중...' : '저장 및 지금 동기화'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}