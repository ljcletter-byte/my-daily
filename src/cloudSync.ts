// Firebase Realtime Database REST + Server-Sent Events (SSE) 실시간 기기 연동 모듈
// 외부 무거운 SDK 없이 fetch + EventSource만으로 동작하며, 로컬 IndexedDB/localStorage를 최우선으로 보존합니다.
import type { MyDailyDataset } from './types';

export const FIREBASE_DB_URL =
  'https://my-daily-f9676-default-rtdb.asia-southeast1.firebasedatabase.app';

const SYNC_KEY_STORAGE = 'my-daily-cloud-sync-key-v1';
const DEVICE_ID_STORAGE = 'my-daily-device-id-v1';

export interface CloudSyncPayload {
  version: string;
  updatedAt: string;
  deviceId: string;
  dataset: MyDailyDataset;
}

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_STORAGE);
    if (!id) {
      id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_STORAGE, id);
    }
    return id;
  } catch {
    return 'dev_fallback';
  }
}

export function getSavedSyncKey(): string {
  try {
    return (localStorage.getItem(SYNC_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function sanitizeSyncKey(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

export function isValidSyncKey(raw: string): boolean {
  return sanitizeSyncKey(raw).length >= 6;
}

export function saveSyncKey(rawKey: string): string {
  const normalized = sanitizeSyncKey(rawKey);
  try {
    if (normalized) {
      localStorage.setItem(SYNC_KEY_STORAGE, normalized);
    } else {
      localStorage.removeItem(SYNC_KEY_STORAGE);
    }
  } catch {
    // 저장 공간 오류 무시
  }
  return normalized;
}

function buildEndpoint(syncKey: string): string {
  const cleanKey = sanitizeSyncKey(syncKey);
  return `${FIREBASE_DB_URL}/mydaily/${encodeURIComponent(cleanKey)}.json`;
}

export async function pullCloudSnapshot(syncKey: string): Promise<CloudSyncPayload | null> {
  if (!isValidSyncKey(syncKey)) {
    throw new Error('동기화 키는 영문/숫자 6자 이상이어야 합니다.');
  }
  const res = await fetch(buildEndpoint(syncKey), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`클라우드 불러오기 실패 (${res.status})`);
  }
  const data = (await res.json()) as CloudSyncPayload | null;
  if (!data || typeof data !== 'object' || !data.dataset) return null;
  return data;
}

export async function pushCloudSnapshot(
  syncKey: string,
  dataset: MyDailyDataset,
  version: string = '0.9.7',
): Promise<CloudSyncPayload> {
  if (!isValidSyncKey(syncKey)) {
    throw new Error('동기화 키는 영문/숫자 6자 이상이어야 합니다.');
  }
  const body: CloudSyncPayload = {
    version,
    updatedAt: new Date().toISOString(),
    deviceId: getDeviceId(),
    dataset,
  };
  const res = await fetch(buildEndpoint(syncKey), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`클라우드 저장 실패 (${res.status})`);
  }
  return body;
}

export function subscribeCloudSnapshot(
  syncKey: string,
  onRemoteUpdate: (payload: CloudSyncPayload) => void,
  onStatusChange?: (status: 'connected' | 'reconnecting' | 'error') => void,
): () => void {
  if (!isValidSyncKey(syncKey) || typeof EventSource === 'undefined') {
    return () => {};
  }

  const localDeviceId = getDeviceId();
  const es = new EventSource(buildEndpoint(syncKey));

  const handleEvent = (ev: MessageEvent) => {
    try {
      const parsed = JSON.parse(ev.data) as { path?: string; data?: CloudSyncPayload | null };
      if (!parsed || parsed.data === null || parsed.data === undefined) return;

      if (parsed.path === '/' && typeof parsed.data === 'object' && parsed.data.dataset) {
        const snapshot = parsed.data as CloudSyncPayload;
        if (snapshot.deviceId && snapshot.deviceId === localDeviceId) return;
        onRemoteUpdate(snapshot);
        return;
      }

      pullCloudSnapshot(syncKey)
        .then((full) => {
          if (full && full.deviceId !== localDeviceId) {
            onRemoteUpdate(full);
          }
        })
        .catch(() => {});
    } catch {
      // keep-alive 또는 부분 프레임 무시
    }
  };

  es.onopen = () => {
    onStatusChange?.('connected');
  };

  es.addEventListener('put', handleEvent as EventListener);
  es.addEventListener('patch', handleEvent as EventListener);

  es.onerror = () => {
    onStatusChange?.('reconnecting');
  };

  return () => {
    es.close();
  };
}
