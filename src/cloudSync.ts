import { mergeDatasets, normalizeDataset } from './storage';
import type { CloudConfig, MyDailyDataset } from './types';

let inFlight = false;

function buildEndpoint(cfg: CloudConfig): string {
  const base = cfg.databaseUrl.trim().replace(/\/+$/, '');
  const path = cfg.syncPath.trim().replace(/^\/+|\/+$/g, '') || 'my-daily/primary';
  return `${base}/${path}.json`;
}

export async function pullFromFirebase(cfg: CloudConfig): Promise<MyDailyDataset | null> {
  if (!cfg.databaseUrl.trim()) return null;
  const url = buildEndpoint(cfg);
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Firebase 조회 실패 (${res.status})`);
  }
  const raw = await res.json();
  if (!raw || typeof raw !== 'object') return null;
  return normalizeDataset(raw);
}

export async function pushToFirebase(cfg: CloudConfig, dataset: MyDailyDataset): Promise<void> {
  if (!cfg.databaseUrl.trim()) return;
  const url = buildEndpoint(cfg);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dataset),
  });
  if (!res.ok) {
    throw new Error(`Firebase 저장 실패 (${res.status})`);
  }
}

export async function syncWithFirebase(
  cfg: CloudConfig,
  localDataset: MyDailyDataset
): Promise<{ dataset: MyDailyDataset; status: string }> {
  if (!cfg.databaseUrl.trim()) {
    return { dataset: localDataset, status: 'Firebase URL 미설정 (로컬 전용)' };
  }
  if (inFlight) {
    return { dataset: localDataset, status: '동기화 진행 중...' };
  }
  inFlight = true;
  try {
    const remote = await pullFromFirebase(cfg);
    const merged = remote ? mergeDatasets(localDataset, remote) : localDataset;
    await pushToFirebase(cfg, merged);
    return { dataset: merged, status: `클라우드 동기화 완료` };
  } finally {
    inFlight = false;
  }
}
