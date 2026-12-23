export type TabKey = 'today' | 'goals' | 'calendar' | 'summary' | 'settings';

export type RoutineTone = 'ivory' | 'mint' | 'sky' | 'lavender' | 'sand';

export type ThemePreset = 'ivory-lavender' | 'forest-calm' | 'warm-sand';

export type RoutineUnit = '분' | '회' | '완료';

export type DailyGoalStatus = 'todo' | 'doing' | 'done';

export interface RoutineRecordEntry {
  value: number;
  done: boolean;
  updatedAt?: number;
}

export interface RoutineItem {
  id: string;
  title: string;
  area?: string;
  unit?: RoutineUnit;
  target?: number | null;
  daysOfWeek?: number[]; // 0 (일) ~ 6 (토)
  tone: RoutineTone;
  order: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface DailyCompletionMap {
  [dateKey: string]: {
    [routineId: string]: boolean;
  };
}

export interface DailyRoutineRecordMap {
  [dateKey: string]: {
    [routineId: string]: RoutineRecordEntry;
  };
}

export interface DailyGoalItem {
  id: string;
  dateKey: string; // YYYY-MM-DD
  title: string;
  area: string;
  status: DailyGoalStatus;
  completedAt?: string; // 예: "07:40" (신규 완료 항목부터 기록, 기존 항목은 '-')
  carriedFrom?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface GoalSubtask {
  id: string;
  title: string;
  done: boolean;
}

export type MoodType = '명료함' | '안정' | '평온' | '침잠' | '소모';

export interface DailyNote {
  dateKey: string;
  mood: MoodType;
  tags: string[];
  quickNote: string;
  reflection: string;
  tomorrowPlan: string;
  updatedAt: number;
}

export interface GoalItem {
  id: string;
  category: string;
  title: string;
  description?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  progress: number;  // 0 ~ 100
  subtasks?: GoalSubtask[];
  completed?: boolean;
  completedAt?: string;
  createdAt?: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface CloudConfig {
  databaseUrl: string;
  syncPath: string;
  autoSync: boolean;
}

export interface MyDailyDataset {
  areas?: string[];
  routines: RoutineItem[];
  completions: DailyCompletionMap;
  routineRecords?: DailyRoutineRecordMap;
  dailyGoals?: DailyGoalItem[];
  notes: Record<string, DailyNote>;
  goals: GoalItem[];
  theme?: ThemePreset;
  lastBackupAt?: string;
  lastSyncedAt?: string;
  updatedAt: number;
}

export type MyDailyStore = MyDailyDataset;

export interface BackupEnvelope {
  app: string;
  version: string;
  exportedAtSeoul: string;
  data: MyDailyDataset;
}