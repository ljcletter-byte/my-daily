export type MoodType = 'great' | 'good' | 'okay' | 'low' | 'tired';
export type GoalDifficulty = 'light' | 'normal' | 'challenge';
export type GoalStatus = 'active' | 'archived';
export type SyncStatus = 'local' | 'synced' | 'pending';
export type RestoreMode = 'merge' | 'replace';
export type ThemeMode = 'light' | 'dark' | 'forest' | 'violet';
export type TodayViewMode = 'list' | 'bar' | 'memo';

export interface GoalRecord {
  id: string;
  title: string;
  repeatDays: number[];
  restDays?: number[];
  difficulty?: GoalDifficulty;
  status: GoalStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  syncStatus?: SyncStatus;
}

export interface TaskRecord {
  id: string;
  goalId?: string;
  dateKey: string;
  title: string;
  titleSnapshot: string;
  completed: boolean;
  isAdhoc?: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  syncStatus?: SyncStatus;
}

export interface JournalRecord {
  id: string;
  dateKey: string;
  memo: string;
  reflection?: string;
  mood?: MoodType;
  moodTags?: string[];
  tomorrowPlan: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  syncStatus?: SyncStatus;
}

export interface UserSettings {
  lastBackupAt?: string;
  defaultRestoreMode: RestoreMode;
  theme?: ThemeMode;
  todayViewMode?: TodayViewMode;
}

export interface MyDailyDataset {
  schemaVersion: number;
  goals: GoalRecord[];
  tasksByDate: Record<string, TaskRecord[]>;
  journalsByDate: Record<string, JournalRecord>;
  settings: UserSettings;
}

export interface RestorePreview {
  schemaVersion: number;
  goalCount: number;
  taskCount: number;
  journalCount: number;
  overlappingDateCount: number;
  newGoalCount: number;
  newDateCount: number;
  dateRangeStart?: string;
  dateRangeEnd?: string;
  isEncrypted: boolean;
}

export interface PeriodSummary {
  days: number;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
  activeDays: number;
  journalDays: number;
}

export interface DailyBarPoint {
  dateKey: string;
  dayLabel: string;
  weekdayLabel: string;
  total: number;
  completed: number;
  rate: number;
}

export interface GoalHistorySummary {
  goalId: string;
  title: string;
  status: GoalStatus;
  totalCount: number;
  completedCount: number;
  completionRate: number;
  lastCompletedDate?: string;
}

export interface HeatmapCell {
  dateKey: string;
  dayLabel: string;
  total: number;
  completed: number;
  rate: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface RhythmInsight {
  bestWeekdayLabel?: string;
  bestWeekdayRate?: number;
  topMood?: MoodType;
  topMoodRate?: number;
  streakDays: number;
}
