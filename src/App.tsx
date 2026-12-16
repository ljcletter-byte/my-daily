import React, { useEffect, useMemo, useRef, useState } from 'react';
import { APP_NAME, APP_VERSION, getSeoulDateKey, getSeoulTimestamp } from './version';
import {
  createBackupEnvelope,
  loadStore,
  runGuardedSync,
  saveStore,
  validateBackupEnvelope,
} from './storage';
import type { DailyEntry, MyDailyStore, TabKey } from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [store, setStore] = useState<MyDailyStore>({ entries: [], goals: [] });
  const [syncStatus, setSyncStatus] = useState<string>('로컬 준비됨');
  const [titleInput, setTitleInput] = useState('');
  const [memoInput, setMemoInput] = useState('');
  const [pushupInput, setPushupInput] = useState('');
  const [hulaInput, setHulaInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = useMemo(() => getSeoulDateKey(), []);

  useEffect(() => {
    let mounted = true;
    loadStore().then((loaded) => {
      if (mounted) {
        setStore(loaded);
        setSyncStatus(loaded.lastSyncedAt ? `동기화: ${loaded.lastSyncedAt}` : '로컬 저장소 연결됨');
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const persistStore = async (next: MyDailyStore) => {
    setStore(next);
    await saveStore(next);
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) return;

    const newEntry: DailyEntry = {
      id: `${Date.now()}`,
      dateKey: todayKey,
      title: titleInput.trim(),
      memo: memoInput.trim(),
      completed: false,
      workout: {
        pushups: pushupInput ? Number(pushupInput) : undefined,
        hulaHoopMinutes: hulaInput ? Number(hulaInput) : undefined,
      },
      updatedAt: Date.now(),
    };

    const next: MyDailyStore = {
      ...store,
      entries: [newEntry, ...store.entries],
    };

    setTitleInput('');
    setMemoInput('');
    setPushupInput('');
    setHulaInput('');
    await persistStore(next);
  };

  const toggleComplete = async (id: string) => {
    const next: MyDailyStore = {
      ...store,
      entries: store.entries.map((item) =>
        item.id === id ? { ...item, completed: !item.completed, updatedAt: Date.now() } : item
      ),
    };
    await persistStore(next);
  };

  const handleExportJson = () => {
    const envelope = createBackupEnvelope(store);
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-daily-backup-${todayKey}-${APP_VERSION}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncStatus(`백업 완료 (${APP_VERSION})`);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const checked = validateBackupEnvelope(parsed);
      if (!checked.ok || !checked.data) {
        setSyncStatus(`복원 실패: ${checked.message}`);
        return;
      }
      await persistStore(checked.data);
      setSyncStatus(`복원 성공: ${checked.message}`);
    } catch {
      setSyncStatus('복원 실패: JSON 파일을 읽을 수 없습니다.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSyncCheck = async () => {
    await runGuardedSync(async () => {
      setSyncStatus('점검 중...');
      const stamp = getSeoulTimestamp();
      const next: MyDailyStore = { ...store, lastSyncedAt: stamp };
      await persistStore(next);
      setSyncStatus(`저장·시간대 검증 완료 (${stamp})`);
    });
  };

  const todayEntries = store.entries.filter((item) => item.dateKey === todayKey);
  const completedCount = store.entries.filter((item) => item.completed).length;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1 style={{ margin: 0, fontSize: '22px' }}>{APP_NAME}</h1>
          <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '2px' }}>
            기준 시간대: Asia/Seoul ({todayKey})
          </div>
        </div>

        <div className="version-pill" aria-label={`현재 버전 ${APP_VERSION}`}>
          <span>{APP_VERSION}</span>
          <span>·</span>
          <span>{syncStatus}</span>
        </div>
      </header>

      {activeTab === 'today' && (
        <>
          <form className="card" onSubmit={handleAddEntry}>
            <div style={{ fontWeight: 700, marginBottom: '10px' }}>오늘 기록 추가</div>
            <input
              type="text"
              placeholder="할 일 또는 오늘의 핵심 기록"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              style={{ width: '100%', padding: '10px', marginBottom: '8px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}
            />
            <textarea
              placeholder="회고 및 메모"
              rows={2}
              value={memoInput}
              onChange={(e) => setMemoInput(e.target.value)}
              style={{ width: '100%', padding: '10px', marginBottom: '8px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}
            />
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <input
                type="number"
                min={0}
                placeholder="푸시업(회)"
                value={pushupInput}
                onChange={(e) => setPushupInput(e.target.value)}
                style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}
              />
              <input
                type="number"
                min={0}
                placeholder="훌라후프(분)"
                value={hulaInput}
                onChange={(e) => setHulaInput(e.target.value)}
                style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}
              />
            </div>
            <button
              type="submit"
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                border: 'none',
                background: 'var(--accent-forest)',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              저장하기
            </button>
          </form>

          <div className="card">
            <div style={{ fontWeight: 700, marginBottom: '8px' }}>
              오늘 목록 ({todayEntries.length}건)
            </div>
            {todayEntries.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '14px' }}>등록된 오늘 기록이 없습니다.</div>
            ) : (
              todayEntries.map((item) => (
                <div
                  key={item.id}
                  onClick={() => toggleComplete(item.id)}
                  style={{
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: '8px',
                    cursor: 'pointer',
                    background: item.completed ? '#f2f7f3' : '#fff',
                  }}
                >
                  <div style={{ fontWeight: 600, textDecoration: item.completed ? 'line-through' : 'none' }}>
                    {item.completed ? '✓ ' : '○ '}
                    {item.title}
                  </div>
                  {item.memo && <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>{item.memo}</div>}
                  {(item.workout?.pushups || item.workout?.hulaHoopMinutes) && (
                    <div style={{ fontSize: '12px', color: 'var(--accent-forest)', marginTop: '4px' }}>
                      박동일지 연동: 푸시업 {item.workout?.pushups ?? 0}회 · 훌라후프 {item.workout?.hulaHoopMinutes ?? 0}분
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      {activeTab === 'goals' && (
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: '8px' }}>목표 관리</div>
          <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
            등록된 목표: {store.goals.length}건 · 현재 앱 버전: {APP_VERSION}
          </div>
        </div>
      )}

      {activeTab === 'calendar' && (
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: '8px' }}>달력 ({todayKey})</div>
          <div style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
            전체 기록 {store.entries.length}건이 Asia/Seoul 날짜 기준으로 정리됩니다.
          </div>
        </div>
      )}

      {activeTab === 'summary' && (
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: '8px' }}>요약 및 백업·안정화 관리</div>
          <p style={{ fontSize: '14px', marginTop: 0 }}>
            전체 기록 {store.entries.length}건 중 완료 {completedCount}건 · 빌드 버전 <strong>{APP_VERSION}</strong>
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button type="button" onClick={handleExportJson} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}>
              JSON 백업 내보내기
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}>
              JSON 백업 복원
            </button>
            <button type="button" onClick={handleSyncCheck} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer' }}>
              저장·동기화 상태 점검
            </button>
            <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportJson} style={{ display: 'none' }} />
          </div>
        </div>
      )}

      <nav className="floating-dock" aria-label="하단 내비게이션">
        {(
          [
            ['today', '오늘'],
            ['goals', '목표'],
            ['calendar', '달력'],
            ['summary', '요약'],
          ] as [TabKey, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`dock-btn ${activeTab === key ? 'dock-active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
