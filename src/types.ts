export type TabKey = 'today' | 'goals' | 'calendar' | 'summary';

export interface DailyEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD (Asia/Seoul)
  title: string;
  memo: string;
  completed: boolean;
  workout?: {
    pushups?: number;
    hulaHoopMinutes?: number;
  };
  updatedAt: number;
}

export interface GoalItem {
  id: string;
  title: string;
  progress: number; // 0 ~ 100
  updatedAt: number;
}

export interface MyDailyStore {
  entries: DailyEntry[];
  goals: GoalItem[];
  lastSyncedAt?: string;
}

export interface BackupEnvelope<T = MyDailyStore> {
  app: string;
  version: string;
  exportedAtSeoul: string;
  data: T;
}

export type MyDailyDataset = MyDailyStore;