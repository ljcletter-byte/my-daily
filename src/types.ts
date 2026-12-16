export type TabKey = 'today' | 'goals' | 'calendar' | 'summary';

export type RoutineTone = 'ivory' | 'mint' | 'sky' | 'lavender' | 'sand';

export interface RoutineItem {
  id: string;
  title: string;
  tone: RoutineTone;
  order: number;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null; // Soft-delete tombstone to prevent revival on sync/restore
}

export interface DailyCompletionMap {
  [dateKey: string]: {
    [routineId: string]: boolean;
  };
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
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  progress: number;  // 0 ~ 100
  updatedAt: number;
  deletedAt?: number | null;
}

export interface CloudConfig {
  databaseUrl: string;
  syncPath: string;
  autoSync: boolean;
}

export interface MyDailyDataset {
  routines: RoutineItem[];
  completions: DailyCompletionMap;
  notes: Record<string, DailyNote>;
  goals: GoalItem[];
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
