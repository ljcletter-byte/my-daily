import {
  DEFAULT_DATABASE_URL,
  DEFAULT_SYNC_PATH,
  mergeDatasets,
  normalizeDatabaseUrl,
  normalizeDataset,
  normalizeSyncPath,
} from './storage';
import type { CloudConfig, MyDailyDataset } from './types';

let inFlight = false;

export function validateCloudConfig(cfg: CloudConfig): {
  ok: boolean;
  message?: string;
  normalized?: CloudConfig;
} {
  const raw = cfg.databaseUrl.trim();
  if (!raw) {
    return { ok: false, message: 'Firebase Realtime Database URL을 입력해 주세요.' };
  }
  if (raw.includes('console.firebase.google.com')) {
    return {
      ok: false,
      message:
        'Firebase 콘솔 주소 대신 실제 데이터베이스 URL(https://...firebasedatabase.app 또는 firebaseio.com)을 입력해 주세요.',
    };
  }
  const cleanUrl = normalizeDatabaseUrl(raw);
  if (!/^https:\/\/[a-zA-Z0-9.-]+$/i.test(cleanUrl)) {
    return {
      ok: false,
      message: '올바른 https:// 데이터베이스 주소를 입력해 주세요.',
    };
  }

  return {
    ok: true,
    normalized: {
      databaseUrl: cleanUrl,
      syncPath: normalizeSyncPath(cfg.syncPath || DEFAULT_SYNC_PATH),
      autoSync: Boolean(cfg.autoSync),
    },
  };
}

function buildEndpoint(cfg: CloudConfig): string {
  const base = normalizeDatabaseUrl(cfg.databaseUrl) || DEFAULT_DATABASE_URL;
  const path = normalizeSyncPath(cfg.syncPath);
  return `${base}/${path}.json`;
}

export async function pullFromFirebase(cfg: CloudConfig): Promise<MyDailyDataset | null> {
  const checked = validateCloudConfig(cfg);
  if (!checked.ok || !checked.normalized) {
    throw new Error(checked.message || '잘못된 Firebase 설정입니다.');
  }
  const url = buildEndpoint(checked.normalized);
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Firebase 읽기 권한 오류 (${res.status}) — 데이터베이스 규칙(Rules)을 확인해 주세요.`);
    }
    if (res.status === 404) {
      throw new Error(`Firebase 경로를 찾을 수 없습니다 (${res.status}) — URL과 경로를 확인해 주세요.`);
    }
    throw new Error(`Firebase 조회 실패 (HTTP ${res.status})`);
  }
  const raw = await res.json();
  if (!raw || typeof raw !== 'object') return null;
  return normalizeDataset(raw);
}

export async function pushToFirebase(cfg: CloudConfig, dataset: MyDailyDataset): Promise<void> {
  const checked = validateCloudConfig(cfg);
  if (!checked.ok || !checked.normalized) {
    throw new Error(checked.message || '잘못된 Firebase 설정입니다.');
  }
  const url = buildEndpoint(checked.normalized);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dataset),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Firebase 쓰기 권한 오류 (${res.status}) — 데이터베이스 규칙(Rules)을 확인해 주세요.`);
    }
    throw new Error(`Firebase 저장 실패 (HTTP ${res.status})`);
  }
}

export async function syncWithFirebase(
  cfg: CloudConfig,
  localDataset: MyDailyDataset
): Promise<{ dataset: MyDailyDataset; status: string; normalizedConfig: CloudConfig }> {
  const checked = validateCloudConfig(cfg);
  if (!checked.ok || !checked.normalized) {
    throw new Error(checked.message || 'Firebase URL을 확인해 주세요.');
  }
  const normCfg = checked.normalized;
  if (inFlight) {
    return { dataset: localDataset, status: '동기화 진행 중...', normalizedConfig: normCfg };
  }
  inFlight = true;
  try {
    let remote: MyDailyDataset | null = null;
    try {
      remote = await pullFromFirebase(normCfg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('404')) {
        throw err;
      }
    }
    const merged = remote ? mergeDatasets(localDataset, remote) : { ...localDataset, updatedAt: Date.now() };
    await pushToFirebase(normCfg, merged);
    return {
      dataset: merged,
      status: '클라우드 동기화 완료',
      normalizedConfig: normCfg,
    };
  } finally {
    inFlight = false;
  }
}
