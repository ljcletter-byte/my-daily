import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDownToLine,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CloudRain,
  Download,
  Edit3,
  Flame,
  Image as ImageIcon,
  LayoutList,
  Lock,
  Rows3,
  StickyNote,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Target,
  Trash2,
  Upload,
  Wind,
  X,
  Share2,
} from 'lucide-react';
import {
  applyRestoreMode,
  archiveGoalPreservingHistory,
  buildGoalHistorySummaries,
  buildMonthlyHeatmap,
  buildPeriodSummary,
  buildRecentSevenDaysChart,
  buildRhythmInsight,
  compareDateKeys,
  createEmptyDataset,
  ensureTodayTasks,
  exportEncryptedBackupJson,
  exportPlainBackupJson,
  formatKoreanDateLabel,
  getJournalForDateReadOnly,
  getSeoulDateKey,
  getSeoulNowIso,
  getTasksForDateReadOnly,
  initializeAndLoadDataset,
  inspectBackupAndBuildPreview,
  saveSettings,
  shiftDateKey,
  writeDatasetToIndexedDb,
} from './storage';
import {
  getSavedSyncKey,
  saveSyncKey,
  isValidSyncKey,
  pullCloudSnapshot,
  pushCloudSnapshot,
  subscribeCloudSnapshot,
} from './cloudSync';
import {
  GoalDifficulty,
  GoalRecord,
  JournalRecord,
  MoodType,
  MyDailyDataset,
  RestoreMode,
  RestorePreview,
  TaskRecord,
  ThemeMode,
  TodayViewMode,
} from './types';

type TabKey = 'today' | 'goals' | 'calendar' | 'stats';
type NoteTabKey = 'memo' | 'plan';

// 이모지 대신 절제된 기하학 라인 아이콘(lucide-react)으로 성숙한 AI 워크스페이스(Claude/ChatGPT) 톤 적용
const MOOD_META: Record<MoodType, { label: string; symbol: string; icon: React.ReactNode }> = {
  great: { label: '명료함', symbol: '✦', icon: <Sparkles size={15} strokeWidth={1.8} /> },
  good: { label: '안정', symbol: '◈', icon: <Sun size={15} strokeWidth={1.8} /> },
  okay: { label: '평온', symbol: '—', icon: <Wind size={15} strokeWidth={1.8} /> },
  low: { label: '침잠', symbol: '☾', icon: <Moon size={15} strokeWidth={1.8} /> },
  tired: { label: '소모', symbol: '◦', icon: <CloudRain size={15} strokeWidth={1.8} /> },
};

const MOOD_QUICK_TAGS = ['집중', '여유', '성취', '정리', '휴식', '회복'];

const QUICK_ROUTINE_PRESETS: Array<{
  title: string;
  repeatDays: number[];
  difficulty: GoalDifficulty;
}> = [
  { title: '물 1.5L 마시기', repeatDays: [0, 1, 2, 3, 4, 5, 6], difficulty: 'light' },
  { title: '독서 20분', repeatDays: [1, 2, 3, 4, 5], difficulty: 'normal' },
  { title: '가벼운 스트레칭', repeatDays: [0, 1, 2, 3, 4, 5, 6], difficulty: 'light' },
  { title: '하루 감사 1줄', repeatDays: [0, 1, 2, 3, 4, 5, 6], difficulty: 'light' },
];

const DIFFICULTY_LABELS: Record<GoalDifficulty, string> = {
  light: '가볍게',
  normal: '꾸준히',
  challenge: '집중',
};

const THEME_ORDER: ThemeMode[] = ['light', 'dark', 'forest', 'violet'];
const THEME_META: Record<ThemeMode, { label: string; shortLabel: string }> = {
  light: { label: '주간(라이트)', shortLabel: '주간' },
  dark: { label: '야간(다크)', shortLabel: '야간' },
  forest: { label: '진한 녹색', shortLabel: '녹색' },
  violet: { label: '연한 바이올렛', shortLabel: '바이올렛' },
};

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
const EN_MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const EN_WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface PendingRestoreState {
  rawText: string;
  preview: RestorePreview;
  dataset: MyDailyDataset;
  mode: RestoreMode;
}

interface SearchHit {
  dateKey: string;
  snippet: string;
  sourceLabel: string;
}

function buildMonthGrid(year: number, monthIndex0: number): Array<string | null> {
  const firstDay = new Date(Date.UTC(year, monthIndex0, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < firstDay; i += 1) {
    cells.push(null);
  }
  const mm = String(monthIndex0 + 1).padStart(2, '0');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dd = String(day).padStart(2, '0');
    cells.push(`${year}-${mm}-${dd}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export default function App() {
  const [dataset, setDataset] = useState<MyDailyDataset>(() => createEmptyDataset());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [noteTab, setNoteTab] = useState<NoteTabKey>('memo');

  const todayKey = getSeoulDateKey();
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);
  const tomorrowKey = useMemo(() => shiftDateKey(todayKey, 1), [todayKey]);

  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayKey);
  const [calendarYear, setCalendarYear] = useState<number>(() => Number(todayKey.slice(0, 4)));
  const [calendarMonth, setCalendarMonth] = useState<number>(() => Number(todayKey.slice(5, 7)) - 1);

  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isGoalComposerOpen, setIsGoalComposerOpen] = useState<boolean>(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newRepeatDays, setNewRepeatDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [newRestDays, setNewRestDays] = useState<number[]>([]);
  const [newDifficulty, setNewDifficulty] = useState<GoalDifficulty>('normal');
  const [showArchivedGoals, setShowArchivedGoals] = useState<boolean>(false);

  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editGoalTitle, setEditGoalTitle] = useState<string>('');
  const [editRepeatDays, setEditRepeatDays] = useState<number[]>([]);
  const [editRestDays, setEditRestDays] = useState<number[]>([]);
  const [editDifficulty, setEditDifficulty] = useState<GoalDifficulty>('normal');

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [reportDays, setReportDays] = useState<7 | 30>(7);

  const [savedIndicator, setSavedIndicator] = useState<boolean>(false);
  const [showShareCardModal, setShowShareCardModal] = useState<boolean>(false);
  const [selectedPlanLines, setSelectedPlanLines] = useState<string[]>([]);
  const [includeTagsInCard, setIncludeTagsInCard] = useState<boolean>(true);
  const [includeNoteInCard, setIncludeNoteInCard] = useState<boolean>(true);
  const [justStampedTaskId, setJustStampedTaskId] = useState<string | null>(null);
  const [showAllClearCeremony, setShowAllClearCeremony] = useState<boolean>(false);

  const [useEncryptedBackup, setUseEncryptedBackup] = useState<boolean>(false);
  const [backupPassphrase, setBackupPassphrase] = useState<string>('');
  const [awaitingRestorePassphrase, setAwaitingRestorePassphrase] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [syncKey, setSyncKey] = useState<string>(() => getSavedSyncKey());
  const [syncInput, setSyncInput] = useState<string>(() => getSavedSyncKey());
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'connected' | 'error'>('idle');
  const isApplyingRemoteRef = useRef<boolean>(false);
  const lastUploadedSignatureRef = useRef<string>('');

  const [notice, setNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const themeMode: ThemeMode =
    dataset.settings.theme === 'dark' ||
    dataset.settings.theme === 'forest' ||
    dataset.settings.theme === 'violet'
      ? dataset.settings.theme
      : 'light';
  const todayViewMode: TodayViewMode = dataset.settings.todayViewMode ?? 'list';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
    const themeColorMap: Record<ThemeMode, string> = {
      light: '#faf9f6',
      dark: '#1c1b18',
      forest: '#112119',
      violet: '#f5f1fc',
    };
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColorMap[themeMode]);
    }
    const metaStatusBar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (metaStatusBar) {
      metaStatusBar.setAttribute(
        'content',
        themeMode === 'dark' || themeMode === 'forest' ? 'black-translucent' : 'default',
      );
    }
  }, [themeMode]);

  const handleChangeViewMode = (mode: TodayViewMode) => {
    const updatedSettings = { ...dataset.settings, todayViewMode: mode };
    saveSettings(updatedSettings);
    setDataset({ ...dataset, settings: updatedSettings });
  };

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (showShareCardModal) {
          setShowShareCardModal(false);
        } else if (pendingRestore) {
          setPendingRestore(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showShareCardModal, pendingRestore]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const loaded = await initializeAndLoadDataset();
      if (!mounted) return;

      const syncedToday = ensureTodayTasks(loaded.dataset, getSeoulDateKey());
      setDataset(syncedToday);
      if (loaded.warning) {
        setNotice(loaded.warning);
      }
      if (syncedToday !== loaded.dataset) {
        const writeRes = await writeDatasetToIndexedDb(syncedToday);
        if (!writeRes.ok && mounted) {
          setErrorBanner(writeRes.errorMessage ?? '초기 동기화에 실패했습니다.');
        }
      }
      setIsLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const persistDataset = useCallback(
    async (next: MyDailyDataset, successMessage?: string) => {
      const result = await writeDatasetToIndexedDb(next);
      if (!result.ok) {
        setErrorBanner(
          result.errorMessage ?? '데이터 저장에 실패했습니다. 기존 화면 상태를 유지합니다.',
        );
        return false;
      }
      setErrorBanner(null);
      setDataset(next);
      setSavedIndicator(true);
      window.setTimeout(() => setSavedIndicator(false), 1600);
      if (successMessage) {
        setNotice(successMessage);
      }
      return true;
    },
    [],
  );

  const mergeRemoteIntoLocal = useCallback(
    async (remoteDataset: MyDailyDataset) => {
      isApplyingRemoteRef.current = true;
      try {
        const merged = applyRestoreMode(dataset, remoteDataset, 'merge');
        const synced = ensureTodayTasks(merged, getSeoulDateKey());
        const sig = JSON.stringify({
          goals: synced.goals,
          tasksByDate: synced.tasksByDate,
          journalsByDate: synced.journalsByDate,
        });
        lastUploadedSignatureRef.current = sig;
        const writeRes = await writeDatasetToIndexedDb(synced);
        if (writeRes.ok) {
          setDataset(synced);
          setSyncStatus('connected');
        }
      } finally {
        window.setTimeout(() => {
          isApplyingRemoteRef.current = false;
        }, 350);
      }
    },
    [dataset],
  );

  useEffect(() => {
    if (isLoading) return;
    if (!isValidSyncKey(syncKey)) {
      setSyncStatus('idle');
      return;
    }

    let active = true;
    setSyncStatus('syncing');

    pullCloudSnapshot(syncKey)
      .then(async (remote) => {
        if (!active) return;
        if (remote && remote.dataset) {
          await mergeRemoteIntoLocal(remote.dataset);
        } else {
          await pushCloudSnapshot(syncKey, dataset, '0.9.7');
          if (active) setSyncStatus('connected');
        }
      })
      .catch(() => {
        if (active) setSyncStatus('error');
      });

    const unsubscribe = subscribeCloudSnapshot(
      syncKey,
      (remote) => {
        if (active && remote && remote.dataset) {
          mergeRemoteIntoLocal(remote.dataset);
        }
      },
      (st) => {
        if (!active) return;
        if (st === 'connected') setSyncStatus('connected');
        if (st === 'error') setSyncStatus('error');
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [isLoading, syncKey]);

  useEffect(() => {
    if (isLoading || !isValidSyncKey(syncKey) || isApplyingRemoteRef.current) return;
    const signature = JSON.stringify({
      goals: dataset.goals,
      tasksByDate: dataset.tasksByDate,
      journalsByDate: dataset.journalsByDate,
    });
    if (signature === lastUploadedSignatureRef.current) return;

    const timer = window.setTimeout(() => {
      pushCloudSnapshot(syncKey, dataset, '0.9.7')
        .then(() => {
          lastUploadedSignatureRef.current = signature;
          setSyncStatus('connected');
        })
        .catch(() => {
          setSyncStatus('error');
        });
    }, 1100);

    return () => window.clearTimeout(timer);
  }, [isLoading, syncKey, dataset]);

  const handleSaveSyncKey = () => {
    const cleaned = saveSyncKey(syncInput);
    setSyncInput(cleaned);
    setSyncKey(cleaned);
    if (!cleaned) {
      setSyncStatus('idle');
      setNotice('실시간 클라우드 연동을 해제했습니다.');
      return;
    }
    if (!isValidSyncKey(cleaned)) {
      setErrorBanner('동기화 키는 영문/숫자 6자 이상으로 입력해 주세요.');
      return;
    }
    setErrorBanner(null);
    setNotice('동기화 키가 저장되었습니다. 클라우드와 연결합니다.');
  };

  const handleSelectTheme = (nextTheme: ThemeMode) => {
    const updatedSettings = { ...dataset.settings, theme: nextTheme };
    saveSettings(updatedSettings);
    setDataset({ ...dataset, settings: updatedSettings });
  };

  const handleToggleTheme = () => {
    const curIdx = THEME_ORDER.indexOf(themeMode);
    const nextTheme = THEME_ORDER[(curIdx + 1) % THEME_ORDER.length];
    handleSelectTheme(nextTheme);
  };

  const handleSelectTodayTab = async () => {
    const nowToday = getSeoulDateKey();
    setSelectedDateKey(nowToday);
    setActiveTab('today');
    const synced = ensureTodayTasks(dataset, nowToday);
    if (synced !== dataset) {
      await persistDataset(synced);
    }
  };

  const handleSelectCalendarDate = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    setCalendarYear(Number(dateKey.slice(0, 4)));
    setCalendarMonth(Number(dateKey.slice(5, 7)) - 1);
  };

  const handleMoveMonth = (delta: number) => {
    const nextDate = new Date(Date.UTC(calendarYear, calendarMonth + delta, 1));
    setCalendarYear(nextDate.getUTCFullYear());
    setCalendarMonth(nextDate.getUTCMonth());
  };

  const isViewingFutureInCalendar =
    activeTab === 'calendar' && compareDateKeys(selectedDateKey, todayKey) > 0;

  const targetDateKey = activeTab === 'today' ? todayKey : selectedDateKey;
  const targetTasks: TaskRecord[] = useMemo(
    () => getTasksForDateReadOnly(dataset, targetDateKey),
    [dataset, targetDateKey],
  );
  const targetJournal: JournalRecord | undefined = useMemo(
    () => getJournalForDateReadOnly(dataset, targetDateKey),
    [dataset, targetDateKey],
  );

  const yesterdayPlanLines = useMemo(() => {
    const yj = getJournalForDateReadOnly(dataset, yesterdayKey);
    const raw = yj?.tomorrowPlan ?? '';
    return raw
      .replace(/\r/g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  }, [dataset, yesterdayKey]);

  const yesterdayTomorrowPlan = useMemo(
    () => yesterdayPlanLines.join(' · '),
    [yesterdayPlanLines],
  );

  useEffect(() => {
    setSelectedPlanLines(yesterdayPlanLines);
  }, [yesterdayPlanLines]);

  const completedCount = targetTasks.filter((t) => t.completed).length;
  const completionRate =
    targetTasks.length > 0 ? Math.round((completedCount / targetTasks.length) * 100) : 0;

  const goalRecentStats = useMemo(() => {
    const recentKeys = Array.from({ length: 7 }, (_, i) => shiftDateKey(targetDateKey, -(6 - i)));
    const map = new Map<string, { done: number; total: number }>();
    for (const key of recentKeys) {
      const dayTasks = dataset.tasksByDate[key] ?? [];
      for (const t of dayTasks) {
        if (t.deletedAt || !t.goalId) continue;
        const cur = map.get(t.goalId) ?? { done: 0, total: 0 };
        cur.total += 1;
        if (t.completed) cur.done += 1;
        map.set(t.goalId, cur);
      }
    }
    return map;
  }, [dataset.tasksByDate, targetDateKey]);

  const monthCells = useMemo(
    () => buildMonthGrid(calendarYear, calendarMonth),
    [calendarYear, calendarMonth],
  );

  const searchResults: SearchHit[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];
    const allDates = Array.from(
      new Set([...Object.keys(dataset.tasksByDate), ...Object.keys(dataset.journalsByDate)]),
    ).sort((a, b) => compareDateKeys(b, a));

    for (const dateKey of allDates) {
      const tasks = dataset.tasksByDate[dateKey] ?? [];
      for (const task of tasks) {
        if (task.deletedAt) continue;
        const label = task.titleSnapshot || task.title;
        if (label.toLowerCase().includes(q)) {
          hits.push({
            dateKey,
            snippet: `${task.completed ? '완료' : '기록'}: ${label}`,
            sourceLabel: '할 일',
          });
        }
      }
      const j = dataset.journalsByDate[dateKey];
      if (j && !j.deletedAt) {
        if (j.memo && j.memo.toLowerCase().includes(q)) {
          hits.push({ dateKey, snippet: j.memo, sourceLabel: '단상' });
        }
        if (j.reflection && j.reflection.toLowerCase().includes(q)) {
          hits.push({ dateKey, snippet: j.reflection, sourceLabel: '회고' });
        }
        if (j.tomorrowPlan && j.tomorrowPlan.toLowerCase().includes(q)) {
          hits.push({ dateKey, snippet: j.tomorrowPlan, sourceLabel: '내일 계획' });
        }
      }
    }
    return hits.slice(0, 20);
  }, [dataset, searchQuery]);

  const periodSummary = useMemo(
    () => buildPeriodSummary(dataset, todayKey, reportDays),
    [dataset, todayKey, reportDays],
  );
  const sevenDaysChart = useMemo(
    () => buildRecentSevenDaysChart(dataset, todayKey),
    [dataset, todayKey],
  );
  const monthlyHeatmap = useMemo(
    () => buildMonthlyHeatmap(dataset, todayKey),
    [dataset, todayKey],
  );
  const rhythmInsight = useMemo(
    () => buildRhythmInsight(dataset, todayKey),
    [dataset, todayKey],
  );
  const goalHistoryList = useMemo(() => buildGoalHistorySummaries(dataset), [dataset]);

  const handleToggleTask = async (taskId: string) => {
    if (isViewingFutureInCalendar) {
      setNotice('미래 날짜는 읽기 전용이라 변경할 수 없습니다.');
      return;
    }
    const nowIso = getSeoulNowIso();
    const list = dataset.tasksByDate[targetDateKey] ?? [];
    const targetItem = list.find((t) => t.id === taskId);
    const willComplete = targetItem ? !targetItem.completed : false;

    const updated = list.map((t) =>
      t.id === taskId
        ? { ...t, completed: !t.completed, updatedAt: nowIso, syncStatus: 'local' as const }
        : t,
    );

    const nextDone = updated.filter((t) => !t.deletedAt && t.completed).length;
    const nextTotal = updated.filter((t) => !t.deletedAt).length;
    const allCompletedNow = willComplete && nextTotal > 0 && nextDone === nextTotal;

    if (willComplete) {
      setJustStampedTaskId(taskId);
      window.setTimeout(() => {
        setJustStampedTaskId((prev) => (prev === taskId ? null : prev));
      }, 650);
    }

    if (allCompletedNow) {
      setShowAllClearCeremony(true);
      window.setTimeout(() => {
        setShowAllClearCeremony(false);
      }, 2400);
    }

    await persistDataset(
      {
        ...dataset,
        tasksByDate: { ...dataset.tasksByDate, [targetDateKey]: updated },
      },
      allCompletedNow ? '오늘의 모든 실천을 100% 달성했습니다!' : undefined,
    );
  };

  const handleDeferTaskToTomorrow = async (task: TaskRecord) => {
    if (activeTab !== 'today') return;
    const nowIso = getSeoulNowIso();
    const titleText = (task.titleSnapshot || task.title).trim();

    const filteredToday = (dataset.tasksByDate[todayKey] ?? []).filter((t) => t.id !== task.id);
    const nextTasksByDate = { ...dataset.tasksByDate };
    if (filteredToday.length > 0) {
      nextTasksByDate[todayKey] = filteredToday;
    } else {
      delete nextTasksByDate[todayKey];
    }

    const tomorrowList = nextTasksByDate[tomorrowKey] ?? [];
    const alreadyExists = tomorrowList.some(
      (t) => !t.deletedAt && (t.titleSnapshot || t.title).trim() === titleText,
    );
    if (!alreadyExists) {
      nextTasksByDate[tomorrowKey] = [
        ...tomorrowList,
        {
          id: `task-${tomorrowKey}-defer-${Date.now()}`,
          dateKey: tomorrowKey,
          title: titleText,
          titleSnapshot: titleText,
          completed: false,
          isAdhoc: true,
          createdAt: nowIso,
          updatedAt: nowIso,
          syncStatus: 'local',
        },
      ];
    }

    await persistDataset(
      {
        ...dataset,
        tasksByDate: nextTasksByDate,
      },
      `"${titleText}" 항목을 내일(${tomorrowKey.slice(5)})로 넘겼습니다.`,
    );
  };

  const addSingleAdhocTask = async (title: string, successNotice?: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    if (isViewingFutureInCalendar) {
      setNotice('미래 날짜에는 할 일을 추가할 수 없습니다.');
      return;
    }

    const nowIso = getSeoulNowIso();
    const existingList = dataset.tasksByDate[targetDateKey] ?? [];
    const newId = `task-${targetDateKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const created: TaskRecord = {
      id: newId,
      dateKey: targetDateKey,
      title: trimmed,
      titleSnapshot: trimmed,
      completed: false,
      isAdhoc: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'local',
    };

    await persistDataset(
      {
        ...dataset,
        tasksByDate: {
          ...dataset.tasksByDate,
          [targetDateKey]: [...existingList, created],
        },
      },
      successNotice,
    );
  };

  const handleAddAdhocTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;
    setNewTaskTitle('');
    await addSingleAdhocTask(trimmed);
  };

  const togglePlanLineSelection = (line: string) => {
    setSelectedPlanLines((prev) =>
      prev.includes(line) ? prev.filter((item) => item !== line) : [...prev, line],
    );
  };

  const handleImportYesterdayPlan = async (linesToImport?: string[]) => {
    const targetLines = (linesToImport ?? selectedPlanLines)
      .map((l) => l.trim())
      .filter(Boolean);
    if (targetLines.length === 0) {
      setNotice('가져올 계획 항목을 하나 이상 선택해 주세요.');
      return;
    }
    const lines = targetLines;

    const nowIso = getSeoulNowIso();
    const existingList = dataset.tasksByDate[todayKey] ?? [];
    const existingTitles = new Set(existingList.map((t) => (t.titleSnapshot || t.title).trim()));
    const additions: TaskRecord[] = [];

    lines.forEach((line, idx) => {
      if (existingTitles.has(line)) return;
      additions.push({
        id: `task-${todayKey}-plan-${Date.now()}-${idx}`,
        dateKey: todayKey,
        title: line,
        titleSnapshot: line,
        completed: false,
        isAdhoc: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: 'local',
      });
    });

    if (additions.length === 0) {
      setNotice('어제 적은 내일 계획이 이미 오늘 목록에 있습니다.');
      return;
    }

    await persistDataset(
      {
        ...dataset,
        tasksByDate: {
          ...dataset.tasksByDate,
          [todayKey]: [...existingList, ...additions],
        },
      },
      `어제 남긴 내일 계획 ${additions.length}건을 가져왔습니다.`,
    );
  };

  const handleDeleteTaskWithConfirm = async (task: TaskRecord) => {
    const confirmed = window.confirm(`"${task.titleSnapshot || task.title}" 기록을 삭제할까요?`);
    if (!confirmed) return;

    const currentList = dataset.tasksByDate[targetDateKey] ?? [];
    const filtered = currentList.filter((t) => t.id !== task.id);

    const nextTasksByDate = { ...dataset.tasksByDate };
    if (filtered.length > 0) {
      nextTasksByDate[targetDateKey] = filtered;
    } else {
      delete nextTasksByDate[targetDateKey];
    }

    await persistDataset(
      {
        ...dataset,
        tasksByDate: nextTasksByDate,
      },
      '기록을 삭제했습니다.',
    );
  };

  const createGoalRecord = async (
    title: string,
    repeatDays: number[],
    restDays: number[],
    difficulty: GoalDifficulty,
  ) => {
    const trimmed = title.trim();
    if (!trimmed) return;

    const nowKey = getSeoulDateKey();
    const nowIso = getSeoulNowIso();
    const cleanRepeatDays =
      repeatDays.length > 0 ? [...repeatDays].sort((a, b) => a - b) : [1, 2, 3, 4, 5];
    const cleanRestDays = restDays
      .filter((d) => cleanRepeatDays.includes(d))
      .sort((a, b) => a - b);

    const goal: GoalRecord = {
      id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      repeatDays: cleanRepeatDays,
      restDays: cleanRestDays.length > 0 ? cleanRestDays : undefined,
      difficulty,
      status: 'active',
      createdAt: nowKey,
      updatedAt: nowIso,
      syncStatus: 'local',
    };

    const nextDataset = ensureTodayTasks(
      {
        ...dataset,
        goals: [...dataset.goals, goal],
      },
      nowKey,
    );

    await persistDataset(nextDataset, `"${trimmed}" 루틴을 추가했습니다.`);
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;
    await createGoalRecord(newGoalTitle, newRepeatDays, newRestDays, newDifficulty);
    setNewGoalTitle('');
    setIsGoalComposerOpen(false);
  };

  const startEditingGoal = (goal: GoalRecord) => {
    setEditingGoalId(goal.id);
    setEditGoalTitle(goal.title);
    setEditRepeatDays([...goal.repeatDays]);
    setEditRestDays(goal.restDays ? [...goal.restDays] : []);
    setEditDifficulty(goal.difficulty ?? 'normal');
  };

  const handleSaveEditedGoal = async (goalId: string) => {
    const trimmed = editGoalTitle.trim();
    if (!trimmed) return;

    const nowKey = getSeoulDateKey();
    const nowIso = getSeoulNowIso();
    const cleanRepeatDays =
      editRepeatDays.length > 0 ? [...editRepeatDays].sort((a, b) => a - b) : [1, 2, 3, 4, 5];
    const cleanRestDays = editRestDays
      .filter((d) => cleanRepeatDays.includes(d))
      .sort((a, b) => a - b);

    const updatedGoals = dataset.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            title: trimmed,
            repeatDays: cleanRepeatDays,
            restDays: cleanRestDays.length > 0 ? cleanRestDays : undefined,
            difficulty: editDifficulty,
            updatedAt: nowIso,
            syncStatus: 'local' as const,
          }
        : g,
    );

    const todayList = dataset.tasksByDate[nowKey] ?? [];
    const updatedTodayList = todayList.map((t) =>
      t.goalId === goalId && !t.completed
        ? { ...t, title: trimmed, titleSnapshot: trimmed, updatedAt: nowIso }
        : t,
    );

    const synced = ensureTodayTasks(
      {
        ...dataset,
        goals: updatedGoals,
        tasksByDate: {
          ...dataset.tasksByDate,
          [nowKey]: updatedTodayList,
        },
      },
      nowKey,
    );

    setEditingGoalId(null);
    await persistDataset(synced, '목표 설정을 수정했습니다.');
  };

  const handleArchiveGoal = async (goal: GoalRecord) => {
    const confirmed = window.confirm(
      `"${goal.title}" 목표를 보관 처리할까요? 기존 완료 기록과 당시 목표 이름은 그대로 남습니다.`,
    );
    if (!confirmed) return;

    const archived = archiveGoalPreservingHistory(dataset, goal.id);
    await persistDataset(archived, '목표를 보관 처리했습니다.');
  };

  const handleUpdateJournal = async (
    patch: Partial<
      Pick<JournalRecord, 'memo' | 'reflection' | 'mood' | 'moodTags' | 'tomorrowPlan'>
    >,
  ) => {
    if (isViewingFutureInCalendar) {
      setNotice('미래 날짜는 읽기 전용입니다.');
      return;
    }

    const nowIso = getSeoulNowIso();
    const prev: JournalRecord = targetJournal ?? {
      id: `journal-${targetDateKey}`,
      dateKey: targetDateKey,
      memo: '',
      reflection: '',
      moodTags: [],
      tomorrowPlan: '',
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'local',
    };

    const updated: JournalRecord = {
      ...prev,
      ...patch,
      updatedAt: nowIso,
      syncStatus: 'local',
    };

    await persistDataset({
      ...dataset,
      journalsByDate: {
        ...dataset.journalsByDate,
        [targetDateKey]: updated,
      },
    });
  };

  const handleToggleMoodTag = async (tag: string) => {
    const currentTags = targetJournal?.moodTags ?? [];
    const nextTags = currentTags.includes(tag)
      ? currentTags.filter((t) => t !== tag)
      : [...currentTags, tag];
    await handleUpdateJournal({ moodTags: nextTags });
  };

  const handleDownloadShareCardPng = () => {
    const canvas = document.createElement('canvas');
    const width = 720;
    const height = 920;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isDark = themeMode === 'dark';
    ctx.fillStyle = isDark ? '#1c1b18' : '#faf9f6';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = isDark ? '#262521' : '#ffffff';
    ctx.beginPath();
    ctx.roundRect(48, 48, width - 96, height - 96, 24);
    ctx.fill();

    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(24,24,22,0.09)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const accentHex = isDark ? '#d97b59' : '#c96442';

    ctx.fillStyle = accentHex;
    ctx.font = '700 24px sans-serif';
    ctx.fillText('MY DAILY', 92, 118);

    ctx.fillStyle = isDark ? '#a8a49c' : '#6e6a63';
    ctx.font = '500 21px sans-serif';
    ctx.fillText(formatKoreanDateLabel(targetDateKey), 92, 154);

    ctx.fillStyle = isDark ? '#f3f1ec' : '#181816';
    ctx.font = '700 66px sans-serif';
    ctx.fillText(`${completionRate}%`, 92, 248);

    if (targetTasks.length > 0 && completionRate === 100) {
      ctx.save();
      ctx.translate(width - 156, 170);
      ctx.rotate((-8 * Math.PI) / 180);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(-64, -26, 128, 52, 10);
      ctx.stroke();
      ctx.fillStyle = accentHex;
      ctx.font = '800 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CLEAR ✦', 0, 1);
      ctx.restore();
    }

    ctx.fillStyle = isDark ? '#a8a49c' : '#6e6a63';
    ctx.font = '500 21px sans-serif';
    ctx.fillText(
      `실천 ${completedCount}/${targetTasks.length}건 · 연속 ${rhythmInsight.streakDays}일째`,
      92,
      288,
    );

    ctx.fillStyle = isDark ? '#32302b' : '#eceae4';
    ctx.beginPath();
    ctx.roundRect(92, 314, width - 184, 10, 5);
    ctx.fill();

    if (completionRate > 0) {
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.roundRect(92, 314, Math.max(16, ((width - 184) * completionRate) / 100), 10, 5);
      ctx.fill();
    }

    let yPos = 388;
    ctx.font = '500 23px sans-serif';
    const previewTasks = targetTasks.slice(0, 6);
    if (previewTasks.length === 0) {
      ctx.fillStyle = isDark ? '#8b877f' : '#8a857c';
      ctx.fillText('오늘의 첫 기록을 기다리고 있습니다.', 92, yPos);
    } else {
      for (const task of previewTasks) {
        ctx.fillStyle = task.completed ? accentHex : isDark ? '#78746c' : '#9c978e';
        ctx.fillText(task.completed ? '●' : '○', 92, yPos);
        ctx.fillStyle = task.completed
          ? isDark
            ? '#eceae4'
            : '#181816'
          : isDark
            ? '#8b877f'
            : '#7c776e';
        const label = (task.titleSnapshot || task.title).slice(0, 26);
        ctx.fillText(label, 128, yPos);
        yPos += 48;
      }
    }

    const moodLabel = targetJournal?.mood
      ? `${MOOD_META[targetJournal.mood].symbol} ${MOOD_META[targetJournal.mood].label}`
      : '— 평온';
    const tagSuffix =
      includeTagsInCard && targetJournal?.moodTags && targetJournal.moodTags.length > 0
        ? ` · ${targetJournal.moodTags.map((t) => `#${t}`).join(' ')}`
        : '';
    ctx.fillStyle = isDark ? '#2e2d28' : '#f4f2ed';
    ctx.beginPath();
    ctx.roundRect(92, height - 210, width - 184, 108, 16);
    ctx.fill();

    ctx.fillStyle = accentHex;
    ctx.font = '700 20px sans-serif';
    ctx.fillText(`컨디션 · ${moodLabel}${tagSuffix}`.slice(0, 38), 118, height - 166);

    const memoLine = includeNoteInCard
      ? (
          targetJournal?.memo ||
          targetJournal?.reflection ||
          '차분한 기록이 쌓여 나만의 리듬을 만듭니다.'
        )
          .replace(/\r/g, ' ')
          .replace(/\n/g, ' ')
          .slice(0, 34)
      : `달성률 ${completionRate}% · ${completedCount}/${targetTasks.length}건 실천`;
    ctx.fillStyle = isDark ? '#d5d2ca' : '#3f3c37';
    ctx.font = '400 20px sans-serif';
    ctx.fillText(memoLine, 118, height - 128);

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `my-daily-card-${targetDateKey}.png`;
    a.click();
    setNotice('오늘의 기록 카드를 PNG 이미지로 저장했습니다.');
  };

  const handleExportBackup = async () => {
    const nowKey = getSeoulDateKey();
    const nowIso = getSeoulNowIso();

    let jsonText: string;
    let fileSuffix = 'plain';

    if (useEncryptedBackup) {
      const encResult = await exportEncryptedBackupJson(dataset, backupPassphrase);
      if (!encResult.ok || !encResult.json) {
        setErrorBanner(encResult.errorMessage ?? '암호화 백업 생성에 실패했습니다.');
        return;
      }
      jsonText = encResult.json;
      fileSuffix = 'encrypted';
    } else {
      jsonText = exportPlainBackupJson(dataset);
    }

    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `my-daily-${fileSuffix}-${nowKey}.json`;
    anchor.click();
    URL.revokeObjectURL(url);

    const updatedSettings = { ...dataset.settings, lastBackupAt: nowIso };
    saveSettings(updatedSettings);
    setDataset({ ...dataset, settings: updatedSettings });
    setErrorBanner(null);
    setNotice(
      useEncryptedBackup
        ? '암호화된 JSON 백업 파일을 내려받았습니다.'
        : 'JSON 백업 파일을 내려받았습니다.',
    );
  };

  const processBackupText = async (rawText: string, passphrase?: string) => {
    const inspected = await inspectBackupAndBuildPreview(rawText, passphrase, dataset);
    if (!inspected.ok) {
      if (inspected.requiresPassphrase) {
        setAwaitingRestorePassphrase(rawText);
        setNotice(inspected.errorMessage ?? '암호화 백업 비밀번호를 입력해 주세요.');
        return;
      }
      setErrorBanner(inspected.errorMessage ?? '백업 파일 검증에 실패해 기존 데이터를 유지합니다.');
      return;
    }

    if (!inspected.preview || !inspected.dataset) {
      setErrorBanner('복원 미리보기를 만들지 못해 기존 데이터를 유지합니다.');
      return;
    }

    setErrorBanner(null);
    setAwaitingRestorePassphrase(null);
    setPendingRestore({
      rawText,
      preview: inspected.preview,
      dataset: inspected.dataset,
      mode: dataset.settings.defaultRestoreMode ?? 'merge',
    });
  };

  const handleRestoreFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const rawText = await file.text();
    await processBackupText(rawText);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    const restoredDataset = applyRestoreMode(dataset, pendingRestore.dataset, pendingRestore.mode);
    const synced = ensureTodayTasks(restoredDataset, getSeoulDateKey());
    const ok = await persistDataset(
      synced,
      pendingRestore.mode === 'replace'
        ? '백업 데이터로 대체 복원했습니다.'
        : '백업 데이터를 기존 기록과 병합했습니다.',
    );
    if (ok) {
      setPendingRestore(null);
    }
  };

  const activeGoals = dataset.goals.filter((g) => !g.deletedAt && g.status === 'active');
  const archivedGoals = dataset.goals.filter((g) => !g.deletedAt && g.status === 'archived');
  const totalTaskDateCount = Object.keys(dataset.tasksByDate).length;
  const totalJournalCount = Object.keys(dataset.journalsByDate).length;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand-block">
          <div className="brand-row">
            <h1 className="brand-title">My Daily</h1>
            {rhythmInsight.streakDays > 0 && (
              <span className="streak-pill tabular-nums" title="연속 실천일">
                <Flame size={13} strokeWidth={2} />
                <span>{rhythmInsight.streakDays}일</span>
              </span>
            )}
            {(!dataset.settings.lastBackupAt ||
              Math.floor(
                (Date.now() - Date.parse(dataset.settings.lastBackupAt)) / (1000 * 60 * 60 * 24),
              ) >= 7) && (
              <button
                type="button"
                className="backup-due-pill"
                onClick={() => setActiveTab('stats')}
                title="7일 이상 백업 기록이 없습니다. 요약 탭에서 백업해 보세요."
              >
                백업 권장
              </button>
            )}
            {savedIndicator && <span className="saved-pill">저장됨</span>}
          </div>
          <p className="brand-subtitle">{formatKoreanDateLabel(todayKey)}</p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="icon-btn theme-cycle-btn"
            onClick={handleToggleTheme}
            title={`현재 테마: ${THEME_META[themeMode].label} (클릭 시 다음 테마로 전환)`}
            aria-label={`테마 전환 (현재 ${THEME_META[themeMode].label})`}
          >
            {themeMode === 'dark' ? (
              <Sun size={17} strokeWidth={1.8} />
            ) : (
              <Moon size={17} strokeWidth={1.8} />
            )}
            <span className={`theme-dot theme-dot-${themeMode}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleExportBackup}
            title="백업 내보내기"
            aria-label="백업 내보내기"
          >
            <Download size={17} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => fileInputRef.current?.click()}
            title="백업 불러오기"
            aria-label="백업 불러오기"
          >
            <Upload size={17} strokeWidth={1.8} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={handleRestoreFileChange}
          />
        </div>
      </header>

      {errorBanner && (
        <div className="banner banner-error" role="alert">
          <span>{errorBanner}</span>
          <button type="button" className="banner-close" onClick={() => setErrorBanner(null)}>
            닫기
          </button>
        </div>
      )}

      {notice && (
        <div className="banner banner-info" role="status">
          <span>{notice}</span>
          <button type="button" className="banner-close" onClick={() => setNotice(null)}>
            닫기
          </button>
        </div>
      )}

      {awaitingRestorePassphrase && (
        <section className="card card-elevated">
          <h3 className="card-heading">암호화된 백업 열기</h3>
          <p className="muted">백업할 때 설정한 비밀번호를 입력해 주세요.</p>
          <div className="inline-form">
            <input
              type="password"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              placeholder="백업 비밀번호"
              className="text-input"
            />
            <div className="action-row">
              <button
                type="button"
                className="primary-btn"
                onClick={() => processBackupText(awaitingRestorePassphrase, backupPassphrase)}
              >
                <Lock size={16} />
                <span>미리보기 확인</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setAwaitingRestorePassphrase(null)}
              >
                취소
              </button>
            </div>
          </div>
        </section>
      )}

      {pendingRestore && (
        <section className="card card-elevated">
          <h3 className="card-heading">복원 전 미리보기</h3>
          <p className="muted tabular-nums">
            목표 {pendingRestore.preview.goalCount}개 (신규 {pendingRestore.preview.newGoalCount}개) ·
            할 일 {pendingRestore.preview.taskCount}건 · 기록 {pendingRestore.preview.journalCount}건
          </p>
          <p className="muted tabular-nums">
            겹치는 날짜 {pendingRestore.preview.overlappingDateCount}일 · 신규 날짜{' '}
            {pendingRestore.preview.newDateCount}일
            {pendingRestore.preview.dateRangeStart && pendingRestore.preview.dateRangeEnd
              ? ` (${pendingRestore.preview.dateRangeStart} ~ ${pendingRestore.preview.dateRangeEnd})`
              : ''}
          </p>
          <div className="chip-row">
            <button
              type="button"
              className={`chip ${pendingRestore.mode === 'merge' ? 'chip-active' : ''}`}
              onClick={() => setPendingRestore({ ...pendingRestore, mode: 'merge' })}
            >
              기존 기록과 병합
            </button>
            <button
              type="button"
              className={`chip ${pendingRestore.mode === 'replace' ? 'chip-active' : ''}`}
              onClick={() => setPendingRestore({ ...pendingRestore, mode: 'replace' })}
            >
              현재 데이터 대체
            </button>
          </div>
          <div className="action-row">
            <button type="button" className="primary-btn" onClick={handleConfirmRestore}>
              복원 실행
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setPendingRestore(null)}
            >
              취소
            </button>
          </div>
        </section>
      )}

      {showShareCardModal && (
        <div className="modal-backdrop" onClick={() => setShowShareCardModal(false)}>
          <div className="share-modal" onClick={(e) => e.stopPropagation()}>
            <div className="share-modal-head">
              <span className="share-badge">DAILY SUMMARY</span>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => setShowShareCardModal(false)}
                aria-label="닫기"
              >
                <X size={17} />
              </button>
            </div>

            <div className="share-poster">
              <div className="share-poster-top">
                <span className="share-poster-brand">MY DAILY</span>
                <span className="share-poster-date">{formatKoreanDateLabel(targetDateKey)}</span>
              </div>

              <div className="share-poster-hero tabular-nums">
                <div className="share-poster-rate-row">
                  <strong>{completionRate}%</strong>
                  {targetTasks.length > 0 && completionRate === 100 && (
                    <span className="all-clear-seal">CLEAR ✦</span>
                  )}
                </div>
                <span>
                  {completedCount}/{targetTasks.length} 완료 · {rhythmInsight.streakDays}일 연속
                </span>
              </div>

              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${completionRate}%` }} />
              </div>

              <ul className="share-poster-list">
                {targetTasks.length === 0 ? (
                  <li className="muted">오늘 등록된 실천 항목이 없습니다.</li>
                ) : (
                  targetTasks.slice(0, 6).map((t) => (
                    <li key={t.id} className={t.completed ? 'is-done' : ''}>
                      <span>{t.completed ? '●' : '○'}</span>
                      <span>{t.titleSnapshot || t.title}</span>
                    </li>
                  ))
                )}
              </ul>

              <div className="share-poster-footer">
                <span className="share-mood">
                  {targetJournal?.mood
                    ? `${MOOD_META[targetJournal.mood].symbol} ${MOOD_META[targetJournal.mood].label}`
                    : '— 평온'}
                </span>
                <p>
                  {targetJournal?.memo ||
                    targetJournal?.reflection ||
                    '차분한 기록이 쌓여 나만의 리듬을 만듭니다.'}
                </p>
              </div>
            </div>

            <div className="share-options-row">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeTagsInCard}
                  onChange={(e) => setIncludeTagsInCard(e.target.checked)}
                />
                <span>상태 태그 포함</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeNoteInCard}
                  onChange={(e) => setIncludeNoteInCard(e.target.checked)}
                />
                <span>메모 한 줄 포함</span>
              </label>
            </div>

            <button
              type="button"
              className="primary-btn full-width"
              onClick={handleDownloadShareCardPng}
            >
              <ImageIcon size={17} />
              <span>기록 카드 이미지(PNG) 저장</span>
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <main className="main-content">
          <section className="card">
            <p className="muted">기록을 불러오는 중입니다...</p>
          </section>
        </main>
      ) : (
        <main className="main-content">
          {activeTab === 'calendar' && (
            <section className="card calendar-board-card">
              <div className={`calendar-notebook-sheet month-theme-${calendarMonth}`}>
                <span className="cal-tape cal-tape-top" aria-hidden="true" />
                <span className="cal-tape cal-tape-bottom" aria-hidden="true" />

                <div className="cal-binder-holes" aria-hidden="true">
                  <span className="cal-hole" />
                  <span className="cal-hole" />
                  <span className="cal-hole" />
                  <span className="cal-hole" />
                  <span className="cal-hole" />
                  <span className="cal-hole" />
                </div>

                <div className="cal-sheet-body">
                  <div className="cal-sheet-year-row">
                    <button
                      type="button"
                      className="text-link-btn cal-today-btn"
                      onClick={() => handleSelectCalendarDate(todayKey)}
                    >
                      오늘로 이동
                    </button>
                    <span className="cal-year-stamp tabular-nums">{calendarYear}</span>
                  </div>

                  <div className="calendar-header">
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm cal-nav-btn"
                      onClick={() => handleMoveMonth(-1)}
                      aria-label="이전 달"
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <div className="calendar-title-group">
                      <span className="cal-en-month">{EN_MONTH_NAMES[calendarMonth]}</span>
                      <h2 className="cal-ko-month tabular-nums">
                        {calendarYear}년 {calendarMonth + 1}월
                      </h2>
                    </div>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm cal-nav-btn"
                      onClick={() => handleMoveMonth(1)}
                      aria-label="다음 달"
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>

                  <div className="calendar-weekdays">
                    {EN_WEEKDAY_LABELS.map((w, idx) => (
                      <span
                        key={w}
                        className={`calendar-weekday ${idx === 0 ? 'is-sun' : idx === 6 ? 'is-sat' : ''}`}
                      >
                        {w}
                      </span>
                    ))}
                  </div>

                  <div className="calendar-grid">
                    {monthCells.map((cellKey, idx) => {
                      if (!cellKey) {
                        return <div key={`empty-${idx}`} className="calendar-cell is-empty" />;
                      }
                      const dayNum = Number(cellKey.slice(8, 10));
                      const weekdayIdx = idx % 7;
                      const tasks = dataset.tasksByDate[cellKey] ?? [];
                      const journal = dataset.journalsByDate[cellKey];
                      const hasCompleted = tasks.some((t) => !t.deletedAt && t.completed);
                      const hasJournal = Boolean(
                        journal &&
                          !journal.deletedAt &&
                          (journal.memo.trim() ||
                            journal.reflection?.trim() ||
                            journal.tomorrowPlan.trim() ||
                            journal.mood),
                      );
                      const isSelected = cellKey === selectedDateKey;
                      const isToday = cellKey === todayKey;

                      return (
                        <button
                          key={cellKey}
                          type="button"
                          onClick={() => handleSelectCalendarDate(cellKey)}
                          className={[
                            'calendar-cell',
                            weekdayIdx === 0 ? 'is-sun' : '',
                            weekdayIdx === 6 ? 'is-sat' : '',
                            isSelected ? 'is-selected' : '',
                            isToday ? 'is-today' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          <span className="calendar-day-num">{dayNum}</span>
                          <span className="calendar-dots" aria-hidden="true">
                            {hasCompleted && <span className="dot dot-task" />}
                            {hasJournal && <span className="dot dot-journal" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {(activeTab === 'today' || activeTab === 'calendar') && (
            <>
              <section
                className={[
                  'card',
                  'hero-practice-card',
                  targetTasks.length > 0 && completionRate === 100 ? 'is-all-clear' : '',
                  showAllClearCeremony ? 'is-celebrating' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {showAllClearCeremony && (
                  <div className="ceremony-particles" aria-hidden="true">
                    {Array.from({ length: 14 }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`ceremony-dot dot-p-${idx % 7}`}
                        style={{ '--p-idx': idx } as React.CSSProperties}
                      />
                    ))}
                  </div>
                )}

                <div className="section-header">
                  <div>
                    <div className="hero-title-with-seal">
                      <h2 className="card-heading">
                        {activeTab === 'today' ? '오늘의 실천' : formatKoreanDateLabel(targetDateKey)}
                      </h2>
                      {targetTasks.length > 0 && completionRate === 100 && (
                        <span
                          className={`all-clear-seal ${showAllClearCeremony ? 'is-slamming' : ''}`}
                          aria-label="100% 달성 완료 도장"
                        >
                          CLEAR
                        </span>
                      )}
                    </div>
                    <p className="muted tabular-nums">
                      {targetTasks.length === 0
                        ? '오늘 할 일을 추가해 보세요'
                        : `${targetTasks.length}개 중 ${completedCount}개 완료`}
                    </p>
                  </div>
                  <div className="hero-actions">
                    <div className="view-mode-switch" role="group" aria-label="목표 보기 형태">
                      <button
                        type="button"
                        className={`view-mode-btn ${todayViewMode === 'list' ? 'is-active' : ''}`}
                        onClick={() => handleChangeViewMode('list')}
                        title="리스트 보기"
                        aria-label="리스트 보기"
                      >
                        <LayoutList size={14} strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        className={`view-mode-btn ${todayViewMode === 'bar' ? 'is-active' : ''}`}
                        onClick={() => handleChangeViewMode('bar')}
                        title="바(게이지) 보기"
                        aria-label="바 보기"
                      >
                        <Rows3 size={14} strokeWidth={1.9} />
                      </button>
                      <button
                        type="button"
                        className={`view-mode-btn ${todayViewMode === 'memo' ? 'is-active' : ''}`}
                        onClick={() => handleChangeViewMode('memo')}
                        title="메모지 보기"
                        aria-label="메모지 보기"
                      >
                        <StickyNote size={14} strokeWidth={1.9} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      onClick={() => setShowShareCardModal(true)}
                      title="오늘의 기록 카드 보기"
                      aria-label="오늘의 기록 카드 보기"
                    >
                      <ImageIcon size={16} strokeWidth={1.8} />
                    </button>
                    <div className="rate-pill tabular-nums">{completionRate}%</div>
                  </div>
                </div>

                <div className="progress-track" aria-hidden="true">
                  <div className="progress-fill" style={{ width: `${completionRate}%` }} />
                </div>

                {activeTab === 'today' && yesterdayPlanLines.length > 0 && (
                  <div className="plan-carry-box">
                    <div className="plan-carry-text">
                      <span className="plan-carry-label">어제 남긴 내일 계획</span>
                      {yesterdayPlanLines.length === 1 ? (
                        <p className="plan-carry-body">{yesterdayPlanLines[0]}</p>
                      ) : (
                        <div className="plan-select-list">
                          {yesterdayPlanLines.map((line, i) => {
                            const checked = selectedPlanLines.includes(line);
                            return (
                              <label key={`${line}-${i}`} className="plan-select-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePlanLineSelection(line)}
                                />
                                <span>{line}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="plan-carry-actions">
                      <button
                        type="button"
                        className="secondary-btn compact-btn"
                        onClick={() => handleImportYesterdayPlan()}
                      >
                        <ArrowDownToLine size={14} />
                        <span>
                          {yesterdayPlanLines.length > 1
                            ? `선택 가져오기 (${selectedPlanLines.length})`
                            : '가져오기'}
                        </span>
                      </button>
                      {yesterdayPlanLines.length > 1 &&
                        selectedPlanLines.length < yesterdayPlanLines.length && (
                          <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => handleImportYesterdayPlan(yesterdayPlanLines)}
                          >
                            전체 가져오기
                          </button>
                        )}
                    </div>
                  </div>
                )}

                {isViewingFutureInCalendar && (
                  <p className="readonly-badge">
                    미래 날짜는 읽기 전용입니다. 조회만으로는 새 할 일이 생성되지 않습니다.
                  </p>
                )}

                {targetTasks.length === 0 ? (
                  <ul className="task-list">
                    <li className="empty-state">
                      <p>등록된 실천 항목이 없습니다.</p>
                      {!isViewingFutureInCalendar && (
                        <div className="preset-row">
                          {QUICK_ROUTINE_PRESETS.slice(0, 3).map((preset) => (
                            <button
                              key={preset.title}
                              type="button"
                              className="preset-chip"
                              onClick={() => addSingleAdhocTask(preset.title)}
                            >
                              + {preset.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  </ul>
                ) : todayViewMode === 'memo' ? (
                  <div className="sticker-board" role="region" aria-label="스티커 보드">
                    <div className="memo-sticky-grid">
                      {targetTasks.map((task, idx) => (
                        <div
                          key={task.id}
                          className={`memo-sticky-card memo-tone-${idx % 5} memo-tilt-${idx % 3} ${task.completed ? 'is-done' : ''}`}
                        >
                          {idx % 3 === 1 ? (
                            <span className={`sticker-pin pin-${idx % 2}`} aria-hidden="true" />
                          ) : (
                            <span className={`sticker-tape tape-${idx % 4}`} aria-hidden="true" />
                          )}
                          <button
                            type="button"
                            className="memo-sticky-body"
                            disabled={isViewingFutureInCalendar}
                            onClick={() => handleToggleTask(task.id)}
                          >
                            <div className="memo-sticky-top">
                              <span className={`check-icon ${justStampedTaskId === task.id ? 'is-pop' : ''}`}>
                                {task.completed ? (
                                  <CheckCircle2 size={18} strokeWidth={2.2} />
                                ) : (
                                  <Circle size={18} strokeWidth={1.7} />
                                )}
                              </span>
                              <span className="memo-sticky-kind">
                                {task.isAdhoc ? '오늘 할 일' : '루틴'}
                              </span>
                            </div>
                            <p className="memo-sticky-title task-title-text">
                              {task.titleSnapshot || task.title}
                            </p>
                            {task.completed && (
                              <span
                                className={`done-stamp memo-stamp ${justStampedTaskId === task.id ? 'is-stamping' : ''}`}
                                aria-label="완료 도장"
                              >
                                완료
                              </span>
                            )}
                          </button>
                          {!isViewingFutureInCalendar && (
                            <div className="memo-sticky-foot">
                              {activeTab === 'today' && !task.completed && (
                                <button
                                  type="button"
                                  className="ghost-action-btn"
                                  onClick={() => handleDeferTaskToTomorrow(task)}
                                  title="내일로 미루기"
                                  aria-label="내일로 미루기"
                                >
                                  <ArrowRight size={14} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="ghost-action-btn danger-hover"
                                onClick={() => handleDeleteTaskWithConfirm(task)}
                                title="삭제"
                                aria-label={`${task.titleSnapshot || task.title} 삭제`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : todayViewMode === 'bar' ? (
                  <div className="sticker-board" role="region" aria-label="바 보드">
                    <ul className="task-bar-list">
                    {targetTasks.map((task) => {
                      const stat = task.goalId ? goalRecentStats.get(task.goalId) : undefined;
                      const barPct = stat && stat.total > 0
                        ? Math.round((stat.done / stat.total) * 100)
                        : task.completed
                          ? 100
                          : 20;
                      const barMeta = stat && stat.total > 0
                        ? `최근 7일 ${stat.done}/${stat.total} (${barPct}%)`
                        : task.completed
                          ? '오늘 달성'
                          : '진행 전';
                      return (
                        <li
                          key={task.id}
                          className={`task-bar-item ${task.completed ? 'is-done' : ''}`}
                        >
                          <div className="task-bar-row">
                            <button
                              type="button"
                              className="task-toggle"
                              disabled={isViewingFutureInCalendar}
                              onClick={() => handleToggleTask(task.id)}
                            >
                              <span className={`check-icon ${justStampedTaskId === task.id ? 'is-pop' : ''}`}>
                                {task.completed ? (
                                  <CheckCircle2 size={20} strokeWidth={2.2} />
                                ) : (
                                  <Circle size={20} strokeWidth={1.7} />
                                )}
                              </span>
                              <span className="task-title-text">
                                {task.titleSnapshot || task.title}
                              </span>
                              {task.completed && (
                                <span
                                  className={`done-stamp ${justStampedTaskId === task.id ? 'is-stamping' : ''}`}
                                  aria-label="완료 도장"
                                >
                                  완료
                                </span>
                              )}
                            </button>
                            {!isViewingFutureInCalendar && (
                              <div className="task-item-actions">
                                {activeTab === 'today' && !task.completed && (
                                  <button
                                    type="button"
                                    className="ghost-action-btn"
                                    onClick={() => handleDeferTaskToTomorrow(task)}
                                    title="내일로 미루기"
                                    aria-label="내일로 미루기"
                                  >
                                    <ArrowRight size={15} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="ghost-action-btn danger-hover"
                                  onClick={() => handleDeleteTaskWithConfirm(task)}
                                  title="삭제"
                                  aria-label={`${task.titleSnapshot || task.title} 삭제`}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="task-gauge-wrap">
                            <div className="task-gauge-track" aria-hidden="true">
                              <div
                                className="task-gauge-fill"
                                style={{ width: `${task.completed && (!stat || stat.total === 0) ? 100 : barPct}%` }}
                              />
                            </div>
                            <span className="task-gauge-label tabular-nums">{barMeta}</span>
                          </div>
                        </li>
                      );
                    })}
                    </ul>
                  </div>
                ) : (
                  <div className="sticker-board" role="region" aria-label="리스트 보드">
                    <ul className="task-list">
                    {targetTasks.map((task) => (
                      <li
                        key={task.id}
                        className={`task-item ${task.completed ? 'is-done' : ''}`}
                      >
                        <button
                          type="button"
                          className="task-toggle"
                          disabled={isViewingFutureInCalendar}
                          onClick={() => handleToggleTask(task.id)}
                        >
                          <span className={`check-icon ${justStampedTaskId === task.id ? 'is-pop' : ''}`}>
                            {task.completed ? (
                              <CheckCircle2 size={20} strokeWidth={2.2} />
                            ) : (
                              <Circle size={20} strokeWidth={1.7} />
                            )}
                          </span>
                          <span className="task-title-text">
                            {task.titleSnapshot || task.title}
                          </span>
                          {task.completed && (
                            <span
                              className={`done-stamp ${justStampedTaskId === task.id ? 'is-stamping' : ''}`}
                              aria-label="완료 도장"
                            >
                              완료
                            </span>
                          )}
                        </button>
                        {!isViewingFutureInCalendar && (
                          <div className="task-item-actions">
                            {activeTab === 'today' && !task.completed && (
                              <button
                                type="button"
                                className="ghost-action-btn"
                                onClick={() => handleDeferTaskToTomorrow(task)}
                                title="내일로 미루기"
                                aria-label="내일로 미루기"
                              >
                                <ArrowRight size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="ghost-action-btn danger-hover"
                              onClick={() => handleDeleteTaskWithConfirm(task)}
                              title="삭제"
                              aria-label={`${task.titleSnapshot || task.title} 삭제`}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                    </ul>
                  </div>
                )}

                {!isViewingFutureInCalendar && (
                  <form className="inline-add-row" onSubmit={handleAddAdhocTask}>
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="할 일 입력..."
                      className="text-input"
                    />
                    <button type="submit" className="primary-btn add-compact-btn">
                      <Plus size={18} />
                    </button>
                  </form>
                )}
              </section>

              <section className="card">
                <div className="section-header">
                  <div>
                    <h3 className="card-heading">데일리 노트</h3>
                    <p className="muted">상태와 기록을 차분하게 남기세요</p>
                  </div>
                  <div className="period-toggle" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={noteTab === 'memo'}
                      className={`period-btn ${noteTab === 'memo' ? 'period-active' : ''}`}
                      onClick={() => setNoteTab('memo')}
                    >
                      단상
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={noteTab === 'plan'}
                      className={`period-btn ${noteTab === 'plan' ? 'period-active' : ''}`}
                      onClick={() => setNoteTab('plan')}
                    >
                      회고 · 계획
                    </button>
                  </div>
                </div>

                <div className="mood-pill-grid">
                  {(Object.keys(MOOD_META) as MoodType[]).map((moodKey) => {
                    const active = targetJournal?.mood === moodKey;
                    return (
                      <button
                        key={moodKey}
                        type="button"
                        disabled={isViewingFutureInCalendar}
                        className={`mood-card-btn ${active ? 'is-active' : ''}`}
                        onClick={() => handleUpdateJournal({ mood: moodKey })}
                      >
                        <span className="mood-glyph">{MOOD_META[moodKey].icon}</span>
                        <span>{MOOD_META[moodKey].label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="tag-chip-scroll">
                  {MOOD_QUICK_TAGS.map((tag) => {
                    const selected = (targetJournal?.moodTags ?? []).includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={isViewingFutureInCalendar}
                        className={`hash-chip ${selected ? 'is-selected' : ''}`}
                        onClick={() => handleToggleMoodTag(tag)}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                {noteTab === 'memo' ? (
                  <label className="field-label">
                    <textarea
                      rows={3}
                      disabled={isViewingFutureInCalendar}
                      value={targetJournal?.memo ?? ''}
                      onChange={(e) => handleUpdateJournal({ memo: e.target.value })}
                      placeholder="오늘 남기고 싶은 생각이나 메모를 입력하세요."
                      className="textarea-input"
                    />
                  </label>
                ) : (
                  <div className="note-split-fields">
                    <label className="field-label">
                      회고
                      <textarea
                        rows={2}
                        disabled={isViewingFutureInCalendar}
                        value={targetJournal?.reflection ?? ''}
                        onChange={(e) => handleUpdateJournal({ reflection: e.target.value })}
                        placeholder="오늘의 흐름과 판단을 짧게 정리해 보세요."
                        className="textarea-input"
                      />
                    </label>
                    <label className="field-label">
                      내일 계획
                      <textarea
                        rows={2}
                        disabled={isViewingFutureInCalendar}
                        value={targetJournal?.tomorrowPlan ?? ''}
                        onChange={(e) => handleUpdateJournal({ tomorrowPlan: e.target.value })}
                        placeholder="내일 우선순위를 적어두면 오늘 탭에서 바로 가져올 수 있습니다."
                        className="textarea-input"
                      />
                    </label>
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === 'calendar' && (
            <section className="card">
              <div className="section-header">
                <div>
                  <h3 className="card-heading">기록 검색</h3>
                  <p className="muted">할 일과 노트에서 키워드를 찾습니다</p>
                </div>
              </div>

              <div className="search-input-wrap">
                <Search size={16} className="search-icon" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="키워드 검색..."
                  className="text-input search-input"
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="clear-search-btn"
                    onClick={() => setSearchQuery('')}
                    aria-label="검색어 지우기"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              {searchQuery.trim() !== '' && (
                <ul className="search-result-list">
                  {searchResults.length === 0 ? (
                    <li className="empty-state">일치하는 기록이 없습니다.</li>
                  ) : (
                    searchResults.map((hit, idx) => (
                      <li key={`${hit.dateKey}-${idx}`}>
                        <button
                          type="button"
                          className="search-result-item"
                          onClick={() => handleSelectCalendarDate(hit.dateKey)}
                        >
                          <div className="search-result-top">
                            <span className="search-date">{hit.dateKey}</span>
                            <span className="tag-pill">{hit.sourceLabel}</span>
                          </div>
                          <p className="search-snippet">{hit.snippet}</p>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </section>
          )}

          {activeTab === 'goals' && (
            <section className="card">
              <div className="section-header">
                <div>
                  <h2 className="card-heading">반복 루틴</h2>
                  <p className="muted">진행 중인 루틴 {activeGoals.length}개</p>
                </div>
                <button
                  type="button"
                  className="primary-btn compact-btn"
                  onClick={() => setIsGoalComposerOpen((prev) => !prev)}
                >
                  {isGoalComposerOpen ? <ChevronDown size={16} /> : <Plus size={16} />}
                  <span>{isGoalComposerOpen ? '닫기' : '새 루틴'}</span>
                </button>
              </div>

              {isGoalComposerOpen && (
                <div className="composer-drawer">
                  <div className="preset-section">
                    <span className="field-caption">추천 루틴 빠른 추가</span>
                    <div className="preset-row">
                      {QUICK_ROUTINE_PRESETS.map((preset) => (
                        <button
                          key={preset.title}
                          type="button"
                          className="preset-chip"
                          onClick={() =>
                            createGoalRecord(preset.title, preset.repeatDays, [], preset.difficulty)
                          }
                        >
                          + {preset.title}
                        </button>
                      ))}
                    </div>
                  </div>

                  <form className="goal-form" onSubmit={handleAddGoal}>
                    <input
                      type="text"
                      value={newGoalTitle}
                      onChange={(e) => setNewGoalTitle(e.target.value)}
                      placeholder="직접 입력 (예: 아침 러닝 20분)"
                      className="text-input"
                    />

                    <div>
                      <span className="field-caption">반복 요일</span>
                      <div className="day-picker">
                        {WEEKDAY_LABELS.map((label, idx) => {
                          const active = newRepeatDays.includes(idx);
                          return (
                            <button
                              key={label}
                              type="button"
                              className={`day-btn ${active ? 'day-active' : ''}`}
                              onClick={() =>
                                setNewRepeatDays((prev) =>
                                  prev.includes(idx)
                                    ? prev.filter((d) => d !== idx)
                                    : [...prev, idx],
                                )
                              }
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="field-caption">쉬는 요일 (선택)</span>
                      <div className="day-picker">
                        {WEEKDAY_LABELS.map((label, idx) => {
                          const isRest = newRestDays.includes(idx);
                          return (
                            <button
                              key={`rest-${label}`}
                              type="button"
                              className={`day-btn ${isRest ? 'day-active' : ''}`}
                              onClick={() =>
                                setNewRestDays((prev) =>
                                  prev.includes(idx)
                                    ? prev.filter((d) => d !== idx)
                                    : [...prev, idx],
                                )
                              }
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="field-caption">실천 강도</span>
                      <div className="chip-row">
                        {(Object.keys(DIFFICULTY_LABELS) as GoalDifficulty[]).map((diffKey) => (
                          <button
                            key={diffKey}
                            type="button"
                            className={`chip ${newDifficulty === diffKey ? 'chip-active' : ''}`}
                            onClick={() => setNewDifficulty(diffKey)}
                          >
                            {DIFFICULTY_LABELS[diffKey]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button type="submit" className="primary-btn full-width">
                      <Check size={17} />
                      <span>루틴 저장</span>
                    </button>
                  </form>
                </div>
              )}

              <ul className="goal-list">
                {activeGoals.length === 0 ? (
                  <li className="empty-state">
                    <p>등록된 반복 루틴이 없습니다.</p>
                    <div className="preset-row">
                      {QUICK_ROUTINE_PRESETS.map((preset) => (
                        <button
                          key={preset.title}
                          type="button"
                          className="preset-chip"
                          onClick={() =>
                            createGoalRecord(preset.title, preset.repeatDays, [], preset.difficulty)
                          }
                        >
                          + {preset.title}
                        </button>
                      ))}
                    </div>
                  </li>
                ) : (
                  activeGoals.map((goal) => {
                    const isEditing = editingGoalId === goal.id;
                    if (isEditing) {
                      return (
                        <li key={goal.id} className="goal-edit-card">
                          <input
                            type="text"
                            value={editGoalTitle}
                            onChange={(e) => setEditGoalTitle(e.target.value)}
                            className="text-input"
                          />
                          <div>
                            <span className="field-caption">반복 요일</span>
                            <div className="day-picker">
                              {WEEKDAY_LABELS.map((label, idx) => (
                                <button
                                  key={`edit-rep-${label}`}
                                  type="button"
                                  className={`day-btn ${editRepeatDays.includes(idx) ? 'day-active' : ''}`}
                                  onClick={() =>
                                    setEditRepeatDays((prev) =>
                                      prev.includes(idx)
                                        ? prev.filter((d) => d !== idx)
                                        : [...prev, idx],
                                    )
                                  }
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <span className="field-caption">쉬는 요일</span>
                            <div className="day-picker">
                              {WEEKDAY_LABELS.map((label, idx) => (
                                <button
                                  key={`edit-rest-${label}`}
                                  type="button"
                                  className={`day-btn ${editRestDays.includes(idx) ? 'day-active' : ''}`}
                                  onClick={() =>
                                    setEditRestDays((prev) =>
                                      prev.includes(idx)
                                        ? prev.filter((d) => d !== idx)
                                        : [...prev, idx],
                                    )
                                  }
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <span className="field-caption">실천 강도</span>
                            <div className="chip-row">
                              {(Object.keys(DIFFICULTY_LABELS) as GoalDifficulty[]).map((dk) => (
                                <button
                                  key={`edit-diff-${dk}`}
                                  type="button"
                                  className={`chip ${editDifficulty === dk ? 'chip-active' : ''}`}
                                  onClick={() => setEditDifficulty(dk)}
                                >
                                  {DIFFICULTY_LABELS[dk]}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="action-row">
                            <button
                              type="button"
                              className="primary-btn compact-btn"
                              onClick={() => handleSaveEditedGoal(goal.id)}
                            >
                              <Check size={15} />
                              <span>저장</span>
                            </button>
                            <button
                              type="button"
                              className="secondary-btn compact-btn"
                              onClick={() => setEditingGoalId(null)}
                            >
                              취소
                            </button>
                          </div>
                        </li>
                      );
                    }

                    return (
                      <li key={goal.id} className="goal-item">
                        <div className="goal-info">
                          <strong className="goal-title">{goal.title}</strong>
                          <div className="tag-row">
                            <span className="tag-pill">
                              {goal.repeatDays.map((d) => WEEKDAY_LABELS[d]).join('·')}
                            </span>
                            {goal.restDays && goal.restDays.length > 0 && (
                              <span className="tag-pill tag-rest">
                                휴식 {goal.restDays.map((d) => WEEKDAY_LABELS[d]).join('·')}
                              </span>
                            )}
                            {goal.difficulty && (
                              <span className="tag-pill">{DIFFICULTY_LABELS[goal.difficulty]}</span>
                            )}
                          </div>
                        </div>
                        <div className="goal-item-actions">
                          <button
                            type="button"
                            className="ghost-action-btn"
                            onClick={() => startEditingGoal(goal)}
                            title="루틴 수정"
                            aria-label="루틴 수정"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            type="button"
                            className="ghost-action-btn"
                            onClick={() => handleArchiveGoal(goal)}
                            title="루틴 보관"
                            aria-label="루틴 보관"
                          >
                            <Archive size={15} />
                          </button>
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>

              {archivedGoals.length > 0 && (
                <div className="archived-wrap">
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => setShowArchivedGoals((prev) => !prev)}
                  >
                    {showArchivedGoals
                      ? `보관된 루틴 접기 (${archivedGoals.length})`
                      : `보관된 루틴 보기 (${archivedGoals.length})`}
                  </button>
                  {showArchivedGoals && (
                    <ul className="goal-list">
                      {archivedGoals.map((goal) => (
                        <li key={goal.id} className="goal-item is-archived">
                          <div className="goal-info">
                            <strong className="goal-title">{goal.title}</strong>
                            <p className="muted">보관됨 · 시작 {goal.createdAt.slice(0, 10)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}

          {activeTab === 'stats' && (
            <>
              <section className="card">
                <div className="section-header">
                  <div>
                    <h2 className="card-heading">실천 리포트</h2>
                    <p className="muted">기간별 달성률과 기록 추이</p>
                  </div>
                  <div className="period-toggle" role="group" aria-label="리포트 기간 선택">
                    <button
                      type="button"
                      className={`period-btn ${reportDays === 7 ? 'period-active' : ''}`}
                      onClick={() => setReportDays(7)}
                    >
                      7일
                    </button>
                    <button
                      type="button"
                      className={`period-btn ${reportDays === 30 ? 'period-active' : ''}`}
                      onClick={() => setReportDays(30)}
                    >
                      30일
                    </button>
                  </div>
                </div>

                <div className="stat-grid tabular-nums">
                  <div className="stat-box">
                    <span className="stat-value">{periodSummary.completionRate}%</span>
                    <span className="stat-label">달성률</span>
                  </div>
                  <div className="stat-box">
                    <span className="stat-value">
                      {periodSummary.completedTasks}/{periodSummary.totalTasks}
                    </span>
                    <span className="stat-label">완료 항목</span>
                  </div>
                  <div className="stat-box">
                    <span className="stat-value">{periodSummary.journalDays}일</span>
                    <span className="stat-label">노트 작성</span>
                  </div>
                </div>

                <div className="section-divider" />

                <div>
                  <span className="field-caption">최근 7일 흐름</span>
                  <div className="week-chart" aria-label="최근 7일 달성률 막대 그래프">
                    {sevenDaysChart.map((pt) => {
                      const isTodayBar = pt.dateKey === todayKey;
                      return (
                        <div key={pt.dateKey} className="week-bar-col">
                          <span className="week-bar-rate tabular-nums">
                            {pt.total > 0 ? `${pt.rate}%` : '-'}
                          </span>
                          <div className="week-bar-track">
                            <div
                              className={`week-bar-fill ${isTodayBar ? 'is-today-bar' : ''}`}
                              style={{ height: `${pt.total > 0 ? Math.max(pt.rate, 8) : 0}%` }}
                            />
                          </div>
                          <span
                            className={`week-bar-day ${isTodayBar ? 'is-today-label' : ''}`}
                          >
                            {pt.weekdayLabel}
                          </span>
                          <span className="week-bar-date tabular-nums">{pt.dayLabel}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section className="card">
                <div className="section-header">
                  <div>
                    <h3 className="card-heading">4주 히트맵 & 인사이트</h3>
                    <p className="muted">타일을 누르면 해당 날짜 기록으로 이동합니다</p>
                  </div>
                </div>

                <div className="heatmap-grid" aria-label="최근 28일 실천 밀도 히트맵">
                  {monthlyHeatmap.map((cell) => (
                    <button
                      key={cell.dateKey}
                      type="button"
                      title={`${cell.dateKey}: ${cell.completed}/${cell.total}건 (${cell.rate}%)`}
                      className={`heatmap-cell level-${cell.level} ${cell.dateKey === todayKey ? 'is-today-cell' : ''}`}
                      onClick={() => {
                        handleSelectCalendarDate(cell.dateKey);
                        setActiveTab('calendar');
                      }}
                    >
                      <span className="tabular-nums">{cell.dayLabel}</span>
                    </button>
                  ))}
                </div>

                <div className="heatmap-legend">
                  <span>적음</span>
                  <i className="heatmap-swatch level-0" />
                  <i className="heatmap-swatch level-1" />
                  <i className="heatmap-swatch level-2" />
                  <i className="heatmap-swatch level-3" />
                  <i className="heatmap-swatch level-4" />
                  <span>100%</span>
                </div>

                <div className="insight-box">
                  <div className="insight-head">
                    <Sparkles size={15} strokeWidth={1.8} />
                    <strong>패턴 요약</strong>
                  </div>
                  <ul className="insight-list">
                    <li>
                      연속 실천 흐름:{' '}
                      <strong>
                        {rhythmInsight.streakDays > 0
                          ? `${rhythmInsight.streakDays}일째`
                          : '기록 대기 중'}
                      </strong>
                    </li>
                    {rhythmInsight.bestWeekdayLabel && (
                      <li>
                        높은 달성 요일:{' '}
                        <strong>
                          {rhythmInsight.bestWeekdayLabel} ({rhythmInsight.bestWeekdayRate}%)
                        </strong>
                      </li>
                    )}
                    {rhythmInsight.topMood && (
                      <li>
                        주요 컨디션:{' '}
                        <strong>
                          {MOOD_META[rhythmInsight.topMood].symbol}{' '}
                          {MOOD_META[rhythmInsight.topMood].label} ({rhythmInsight.topMoodRate}%)
                        </strong>
                      </li>
                    )}
                  </ul>
                </div>
              </section>

              <section className="card">
                <div className="section-header">
                  <div>
                    <h3 className="card-heading">루틴별 누적 이력</h3>
                    <p className="muted">목표별 총 완료 횟수와 달성률입니다</p>
                  </div>
                </div>

                {goalHistoryList.length === 0 ? (
                  <p className="empty-state">등록된 반복 루틴이 없습니다.</p>
                ) : (
                  <ul className="goal-history-list">
                    {goalHistoryList.map((item) => (
                      <li key={item.goalId} className="goal-history-item">
                        <div className="goal-history-top">
                          <div className="goal-history-title-wrap">
                            <strong className="goal-title">{item.title}</strong>
                            {item.status === 'archived' && (
                              <span className="tag-pill">보관됨</span>
                            )}
                          </div>
                          <span className="goal-history-count tabular-nums">
                            {item.completedCount}회 완료
                          </span>
                        </div>

                        <div className="progress-track compact-track" aria-hidden="true">
                          <div
                            className="progress-fill"
                            style={{ width: `${item.completionRate}%` }}
                          />
                        </div>

                        <div className="goal-history-meta tabular-nums">
                          <span>
                            달성률 {item.completionRate}% ({item.completedCount}/{item.totalCount})
                          </span>
                          <span>
                            {item.lastCompletedDate
                              ? `최근 ${item.lastCompletedDate}`
                              : '완료 기록 없음'}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="card">
                <div className="section-header">
                  <div>
                    <h3 className="card-heading">데이터 및 백업</h3>
                    <p className="muted">
                      진행 루틴 {activeGoals.length}개 · 실천일 {totalTaskDateCount}일 · 노트{' '}
                      {totalJournalCount}건
                    </p>
                  </div>
                </div>

                <div className="backup-box">
                  <div className="backup-head">
                    <Sparkles size={16} strokeWidth={1.8} />
                    <strong>화면 테마 선택</strong>
                  </div>
                  <div className="chip-row theme-picker-row" role="group" aria-label="화면 테마 선택">
                    {THEME_ORDER.map((tKey) => (
                      <button
                        key={tKey}
                        type="button"
                        className={`chip theme-choice-chip ${themeMode === tKey ? 'chip-active' : ''}`}
                        onClick={() => handleSelectTheme(tKey)}
                      >
                        <span className={`theme-dot theme-dot-${tKey}`} aria-hidden="true" />
                        <span>{THEME_META[tKey].label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="backup-box">
                  <div className="backup-head">
                    <Share2 size={16} strokeWidth={1.8} />
                    <strong>기기 간 실시간 연동</strong>
                    <span className="tag-pill">
                      {syncStatus === 'connected'
                        ? '연동됨'
                        : syncStatus === 'syncing'
                          ? '동기화 중...'
                          : syncStatus === 'error'
                            ? '연결 확인 필요'
                            : '미연결'}
                    </span>
                  </div>
                  <p className="muted">
                    여러 iPhone에서 같은 동기화 키(영문·숫자 6자 이상)를 입력하면 목표·할 일·노트가 실시간으로 병합·동기화됩니다.
                  </p>
                  <div className="inline-add-row">
                    <input
                      type="text"
                      className="text-input"
                      placeholder="예: mydaily_2026_key"
                      value={syncInput}
                      onChange={(e) => setSyncInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="primary-btn compact-btn"
                      onClick={handleSaveSyncKey}
                    >
                      {syncKey ? '키 변경' : '연결'}
                    </button>
                  </div>
                </div>

                <div className="backup-box">
                  <div className="backup-head">
                    <BookOpen size={16} strokeWidth={1.8} />
                    <strong>로컬 백업 관리</strong>
                  </div>
                  {dataset.settings.lastBackupAt && (
                    <p className="muted">
                      마지막 백업: {dataset.settings.lastBackupAt.slice(0, 10)}
                    </p>
                  )}
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={useEncryptedBackup}
                      onChange={(e) => setUseEncryptedBackup(e.target.checked)}
                    />
                    <span>암호화된 백업 파일로 내보내기</span>
                  </label>

                  {useEncryptedBackup && (
                    <input
                      type="password"
                      value={backupPassphrase}
                      onChange={(e) => setBackupPassphrase(e.target.value)}
                      placeholder="암호화 비밀번호(4자 이상)"
                      className="text-input"
                    />
                  )}

                  <button
                    type="button"
                    className="primary-btn full-width"
                    onClick={handleExportBackup}
                  >
                    <Download size={17} />
                    <span>JSON 백업 내려받기</span>
                  </button>
                </div>
              </section>
            </>
          )}
        </main>
      )}

      <div className="floating-dock-wrap">
        <nav className="floating-dock" aria-label="주요 메뉴">
          <button
            type="button"
            className={`dock-btn ${activeTab === 'today' ? 'dock-active' : ''}`}
            onClick={handleSelectTodayTab}
          >
            <Sun size={18} strokeWidth={1.8} />
            <span>오늘</span>
          </button>
          <button
            type="button"
            className={`dock-btn ${activeTab === 'goals' ? 'dock-active' : ''}`}
            onClick={() => setActiveTab('goals')}
          >
            <Target size={18} strokeWidth={1.8} />
            <span>목표</span>
          </button>
          <button
            type="button"
            className={`dock-btn ${activeTab === 'calendar' ? 'dock-active' : ''}`}
            onClick={() => setActiveTab('calendar')}
          >
            <CalendarIcon size={18} strokeWidth={1.8} />
            <span>달력</span>
          </button>
          <button
            type="button"
            className={`dock-btn ${activeTab === 'stats' ? 'dock-active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            <BarChart3 size={18} strokeWidth={1.8} />
            <span>요약</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
