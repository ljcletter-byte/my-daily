import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_NAME,
  APP_VERSION,
  formatSeoulDisplayDate,
  getSeoulDateKey,
  getSeoulTimestamp,
} from './version';
import {
  createBackupEnvelope,
  createDefaultDataset,
  loadCloudConfig,
  loadDataset,
  saveCloudConfig,
  saveDataset,
  validateBackupEnvelope,
} from './storage';
import { syncWithFirebase } from './cloudSync';
import type {
  CloudConfig,
  DailyNote,
  GoalItem,
  MoodType,
  MyDailyDataset,
  RoutineItem,
  RoutineTone,
  TabKey,
} from './types';

const MOOD_OPTIONS: MoodType[] = ['명료함', '안정', '평온', '침잠', '소모'];
const TAG_OPTIONS = ['집중', '여유', '성취', '정리', '휴식', '회복'];
const TONE_CYCLE: RoutineTone[] = ['sand', 'mint', 'sky', 'lavender', 'ivory'];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => getSeoulDateKey());
  const [dataset, setDataset] = useState<MyDailyDataset>(() => createDefaultDataset());
  const [loaded, setLoaded] = useState(false);

  // Korean IME composition guard
  const isComposingRef = useRef(false);
  const [newRoutineText, setNewRoutineText] = useState('');
  const [noteMode, setNoteMode] = useState<'quick' | 'reflect'>('reflect');

  // Goal creation states
  const [goalCategory, setGoalCategory] = useState('학업 · 독서');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalStart, setGoalStart] = useState(() => getSeoulDateKey());
  const [goalEnd, setGoalEnd] = useState('2026-12-31');

  // Sync / Backup modal & status
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [cloudCfg, setCloudCfg] = useState<CloudConfig>(() => loadCloudConfig());
  const [statusBanner, setStatusBanner] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = useMemo(() => getSeoulDateKey(), []);

  useEffect(() => {
    let active = true;
    loadDataset().then(async ({ dataset: initial, recoveredFrom }) => {
      if (!active) return;
      setDataset(initial);
      setLoaded(true);
      if (recoveredFrom) {
        setStatusBanner(`기존 로컬 저장소(${recoveredFrom})에서 기록을 복구했습니다.`);
        await saveDataset(initial);
      }
      if (cloudCfg.autoSync && cloudCfg.databaseUrl.trim()) {
        try {
          const synced = await syncWithFirebase(cloudCfg, initial);
          if (active) {
            setDataset(synced.dataset);
            await saveDataset(synced.dataset);
            setStatusBanner(`${synced.status} (${APP_VERSION})`);
          }
        } catch (err) {
          if (active) {
            setStatusBanner(err instanceof Error ? err.message : '클라우드 동기화 오류');
          }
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

  // Active (non-deleted) routines
  const activeRoutines = useMemo(
    () =>
      dataset.routines
        .filter((r) => !r.deletedAt)
        .sort((a, b) => a.order - b.order),
    [dataset.routines]
  );

  const dayCompletions = dataset.completions[selectedDateKey] ?? {};
  const completedCount = activeRoutines.filter((r) => Boolean(dayCompletions[r.id])).length;
  const completionPct =
    activeRoutines.length > 0 ? Math.round((completedCount / activeRoutines.length) * 100) : 0;

  // Streak calculation (consecutive days with >= 1 completion ending today or yesterday)
  const streakDays = useMemo(() => {
    let count = 0;
    const cursor = new Date();
    for (let i = 0; i < 365; i++) {
      const key = getSeoulDateKey(cursor);
      const map = dataset.completions[key] ?? {};
      const anyDone = activeRoutines.some((r) => Boolean(map[r.id]));
      if (anyDone) {
        count++;
        cursor.setDate(cursor.getDate() - 1);
      } else if (i === 0) {
        // Allow today not finished yet if yesterday was active
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return count;
  }, [dataset.completions, activeRoutines]);

  const currentNote: DailyNote = useMemo(() => {
    return (
      dataset.notes[selectedDateKey] ?? {
        dateKey: selectedDateKey,
        mood: '안정',
        tags: ['여유'],
        quickNote: '',
        reflection: '',
        tomorrowPlan: '',
        updatedAt: Date.now(),
      }
    );
  }, [dataset.notes, selectedDateKey]);

  const toggleRoutineDone = async (routineId: string) => {
    const prevVal = Boolean(dayCompletions[routineId]);
    const nextCompletions = {
      ...dataset.completions,
      [selectedDateKey]: {
        ...dayCompletions,
        [routineId]: !prevVal,
      },
    };
    await commitDataset({ ...dataset, completions: nextCompletions });
  };

  const handleAddRoutine = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isComposingRef.current) return;
    const trimmed = newRoutineText.trim();
    if (!trimmed) return;

    const now = Date.now();
    const nextRoutine: RoutineItem = {
      id: `r-${now}`,
      title: trimmed,
      tone: TONE_CYCLE[activeRoutines.length % TONE_CYCLE.length],
      order: dataset.routines.length,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    setNewRoutineText('');
    await commitDataset({
      ...dataset,
      routines: [...dataset.routines, nextRoutine],
    });
  };

  const handleSoftDeleteRoutine = async (routineId: string) => {
    const now = Date.now();
    const nextRoutines = dataset.routines.map((r) =>
      r.id === routineId ? { ...r, deletedAt: now, updatedAt: now } : r
    );
    await commitDataset({ ...dataset, routines: nextRoutines });
  };

  const handleMoveRoutineDown = async (index: number) => {
    if (activeRoutines.length < 2) return;
    const targetIdx = (index + 1) % activeRoutines.length;
    const reordered = [...activeRoutines];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    const orderMap = new Map<string, number>();
    reordered.forEach((item, idx) => orderMap.set(item.id, idx));

    const nextRoutines = dataset.routines.map((r) =>
      orderMap.has(r.id) ? { ...r, order: orderMap.get(r.id)!, updatedAt: Date.now() } : r
    );
    await commitDataset({ ...dataset, routines: nextRoutines });
  };

  const updateNoteField = async (patch: Partial<DailyNote>) => {
    const updated: DailyNote = {
      ...currentNote,
      ...patch,
      dateKey: selectedDateKey,
      updatedAt: Date.now(),
    };
    await commitDataset({
      ...dataset,
      notes: {
        ...dataset.notes,
        [selectedDateKey]: updated,
      },
    });
  };

  const toggleNoteTag = async (tag: string) => {
    const exists = currentNote.tags.includes(tag);
    const nextTags = exists
      ? currentNote.tags.filter((t) => t !== tag)
      : [...currentNote.tags, tag];
    await updateNoteField({ tags: nextTags });
  };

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
      const parsed = JSON.parse(text);
      const checked = validateBackupEnvelope(parsed);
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
    saveCloudConfig(cloudCfg);
    if (!cloudCfg.databaseUrl.trim()) {
      setStatusBanner('Firebase Realtime Database URL을 입력해 주세요.');
      return;
    }
    try {
      setStatusBanner('클라우드와 병합 동기화 중...');
      const res = await syncWithFirebase(cloudCfg, dataset);
      await commitDataset(res.dataset);
      setStatusBanner(`${res.status} (${getSeoulTimestamp()})`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : '동기화 실패');
    }
  };

  const activeGoals = useMemo(
    () => dataset.goals.filter((g) => !g.deletedAt),
    [dataset.goals]
  );

  const groupedGoals = useMemo(() => {
    const map = new Map<string, GoalItem[]>();
    for (const g of activeGoals) {
      const cat = g.category || '일반 목표';
      const list = map.get(cat) ?? [];
      list.push(g);
      map.set(cat, list);
    }
    return Array.from(map.entries());
  }, [activeGoals]);

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    const now = Date.now();
    const newGoal: GoalItem = {
      id: `g-${now}`,
      category: goalCategory.trim() || '일반 목표',
      title: goalTitle.trim(),
      startDate: goalStart,
      endDate: goalEnd,
      progress: 0,
      updatedAt: now,
      deletedAt: null,
    };
    setGoalTitle('');
    await commitDataset({
      ...dataset,
      goals: [...dataset.goals, newGoal],
    });
  };

  const updateGoalProgress = async (id: string, delta: number) => {
    const nextGoals = dataset.goals.map((g) =>
      g.id === id
        ? { ...g, progress: Math.max(0, Math.min(100, g.progress + delta)), updatedAt: Date.now() }
        : g
    );
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const getGoalColorLevel = (progress: number) => {
    if (progress >= 80) return '#2f5233';
    if (progress >= 40) return '#6d597a';
    return '#c86446';
  };

  if (!loaded) {
    return (
      <div className="app-shell">
        <div className="card">My Daily {APP_VERSION} 데이터를 불러오는 중입니다...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <div className="title-row">
            <h1 className="app-title">{APP_NAME}</h1>
            <span className="pill-badge pill-version">{APP_VERSION}</span>
            <span className="pill-badge pill-streak">🔥 {streakDays}일</span>
            <button
              type="button"
              className="pill-badge pill-backup"
              onClick={handleExportBackup}
              title="JSON 백업 다운로드"
            >
              {dataset.lastBackupAt ? '백업 완료' : '백업 권장'}
            </button>
          </div>
          <div className="date-subtitle">{formatSeoulDisplayDate(selectedDateKey)}</div>
        </div>

        <div className="top-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowSyncModal(true)}
            title="클라우드 동기화 및 복원 설정"
          >
            ☁
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => fileInputRef.current?.click()}
            title="JSON 백업 불러오기"
          >
            ↓
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleExportBackup}
            title="JSON 백업 내보내기"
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
        <div
          className="card"
          style={{
            padding: '10px 14px',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#f3efe9',
          }}
        >
          <span>{statusBanner}</span>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => setStatusBanner('')}
          >
            닫기
          </button>
        </div>
      )}

      {activeTab === 'today' && (
        <>
          <section className="card">
            <div className="section-header">
              <div>
                <h2 className="section-title">오늘의 실천</h2>
                <div className="section-sub">
                  {activeRoutines.length}개 중 {completedCount}개 완료
                </div>
              </div>
              <span
                className="pill-badge pill-streak"
                style={{ fontSize: '13px' }}
              >
                {completionPct}%
              </span>
            </div>

            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${completionPct}%` }} />
            </div>

            <div className="routine-board">
              {activeRoutines.map((item, idx) => {
                const done = Boolean(dayCompletions[item.id]);
                return (
                  <div key={item.id} className={`routine-strip tone-${item.tone}`}>
                    <div
                      className="routine-left"
                      onClick={() => toggleRoutineDone(item.id)}
                    >
                      <span className={`check-circle ${done ? 'checked' : ''}`}>
                        {done ? '✓' : ''}
                      </span>
                      <span className={`routine-title ${done ? 'done' : ''}`}>
                        {item.title}
                      </span>
                    </div>
                    <div className="routine-actions">
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => handleMoveRoutineDown(idx)}
                        title="순서 이동"
                      >
                        →
                      </button>
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => handleSoftDeleteRoutine(item.id)}
                        title="삭제"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <form className="add-row" onSubmit={handleAddRoutine}>
              <input
                type="text"
                className="text-input"
                placeholder="할 일 입력..."
                value={newRoutineText}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  setNewRoutineText(e.currentTarget.value);
                }}
                onChange={(e) => setNewRoutineText(e.target.value)}
              />
              <button type="submit" className="add-submit-btn" aria-label="추가">
                +
              </button>
            </form>
          </section>

          <section className="card">
            <div className="section-header">
              <div>
                <h2 className="section-title">데일리 노트</h2>
                <div className="section-sub">상태와 기록을 차분하게 남기세요</div>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  type="button"
                  className={`tag-chip ${noteMode === 'quick' ? 'active' : ''}`}
                  onClick={() => setNoteMode('quick')}
                >
                  단상
                </button>
                <button
                  type="button"
                  className={`tag-chip ${noteMode === 'reflect' ? 'active' : ''}`}
                  onClick={() => setNoteMode('reflect')}
                >
                  회고 · 계획
                </button>
              </div>
            </div>

            <div className="mood-grid">
              {MOOD_OPTIONS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className={`mood-btn ${currentNote.mood === mood ? 'active' : ''}`}
                  onClick={() => updateNoteField({ mood })}
                >
                  {mood}
                </button>
              ))}
            </div>

            <div className="tag-row">
              {TAG_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`tag-chip ${currentNote.tags.includes(tag) ? 'active' : ''}`}
                  onClick={() => toggleNoteTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>

            {noteMode === 'quick' ? (
              <>
                <label className="field-label">오늘의 단상</label>
                <textarea
                  className="text-area"
                  rows={4}
                  placeholder="떠오르는 생각이나 짧은 메모를 남겨보세요."
                  value={currentNote.quickNote}
                  onChange={(e) => updateNoteField({ quickNote: e.target.value })}
                />
              </>
            ) : (
              <>
                <label className="field-label">회고</label>
                <textarea
                  className="text-area"
                  rows={3}
                  placeholder="오늘 하루를 차분히 돌아보며 적어보세요."
                  value={currentNote.reflection}
                  onChange={(e) => updateNoteField({ reflection: e.target.value })}
                />

                <label className="field-label">내일 계획</label>
                <textarea
                  className="text-area"
                  rows={3}
                  placeholder="내일 우선순위를 적어두면 오늘 탭에서 바로 가져올 수 있습니다."
                  value={currentNote.tomorrowPlan}
                  onChange={(e) => updateNoteField({ tomorrowPlan: e.target.value })}
                />
              </>
            )}
          </section>
        </>
      )}

      {activeTab === 'goals' && (
        <>
          <form className="card" onSubmit={handleAddGoal}>
            <h2 className="section-title" style={{ marginBottom: '10px' }}>
              기간별 목표 추가
            </h2>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
              <input
                type="text"
                className="text-input"
                placeholder="분류 (예: 학업 · 독서)"
                value={goalCategory}
                onChange={(e) => setGoalCategory(e.target.value)}
                style={{ flex: 1 }}
              />
              <input
                type="text"
                className="text-input"
                placeholder="목표 제목"
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                style={{ flex: 2 }}
              />
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <input
                type="date"
                className="text-input"
                value={goalStart}
                onChange={(e) => setGoalStart(e.target.value)}
              />
              <input
                type="date"
                className="text-input"
                value={goalEnd}
                onChange={(e) => setGoalEnd(e.target.value)}
              />
            </div>
            <button type="submit" className="primary-btn" style={{ width: '100%' }}>
              목표 등록
            </button>
          </form>

          {groupedGoals.map(([category, items]) => (
            <section key={category} className="card">
              <h3 className="section-title" style={{ marginBottom: '10px' }}>
                {category}
              </h3>
              {items.map((goal) => {
                const barColor = getGoalColorLevel(goal.progress);
                return (
                  <div
                    key={goal.id}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      border: '1px solid var(--border-subtle)',
                      marginBottom: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>{goal.title}</span>
                      <span style={{ color: barColor }}>{goal.progress}%</span>
                    </div>
                    <div className="section-sub">
                      기간: {goal.startDate} ~ {goal.endDate}
                    </div>
                    <div className="progress-track" style={{ margin: '8px 0' }}>
                      <div
                        className="progress-fill"
                        style={{ width: `${goal.progress}%`, background: barColor }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => updateGoalProgress(goal.id, -10)}
                      >
                        -10%
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => updateGoalProgress(goal.id, 10)}
                      >
                        +10%
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </>
      )}

      {activeTab === 'calendar' && (
        <section className="card">
          <div className="section-header">
            <div>
              <h2 className="section-title">날짜별 기록 조회</h2>
              <div className="section-sub">Asia/Seoul 기준 날짜 선택</div>
            </div>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setSelectedDateKey(todayKey)}
            >
              오늘로 이동
            </button>
          </div>
          <input
            type="date"
            className="text-input"
            value={selectedDateKey}
            onChange={(e) => {
              if (e.target.value) setSelectedDateKey(e.target.value);
            }}
            style={{ marginBottom: '12px' }}
          />
          <div className="section-sub">
            선택된 날짜({formatSeoulDisplayDate(selectedDateKey)})의 완료율: <strong>{completionPct}%</strong> ({completedCount}/{activeRoutines.length})
          </div>
          <div style={{ marginTop: '10px' }}>
            <button
              type="button"
              className="primary-btn"
              onClick={() => setActiveTab('today')}
            >
              선택한 날짜의 오늘 탭 열기
            </button>
          </div>
        </section>
      )}

      {activeTab === 'summary' && (
        <section className="card">
          <h2 className="section-title" style={{ marginBottom: '8px' }}>
            요약 및 데이터 안전 관리 ({APP_VERSION})
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginTop: 0 }}>
            활성 루틴 {activeRoutines.length}개 · 연속 실천 {streakDays}일 · 목표 {activeGoals.length}개
          </p>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
            최근 백업: {dataset.lastBackupAt ?? '아직 없음'} · 최근 동기화: {dataset.lastSyncedAt ?? '로컬 전용'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
            <button type="button" className="primary-btn" onClick={handleExportBackup}>
              JSON 백업 다운로드
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              JSON 백업 파일 복원
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setShowSyncModal(true)}
            >
              Firebase 클라우드 동기화
            </button>
          </div>
        </section>
      )}

      {showSyncModal && (
        <div className="modal-backdrop" onClick={() => setShowSyncModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="section-title" style={{ marginBottom: '8px' }}>
              클라우드 동기화 및 복원 ({APP_VERSION})
            </h3>
            <p className="section-sub" style={{ marginBottom: '12px' }}>
              기존 Firebase Realtime Database URL을 연결하면 이전 기기 데이터와 자동 병합됩니다.
            </p>
            <label className="field-label">Firebase Realtime Database URL</label>
            <input
              type="url"
              className="text-input"
              placeholder="https://my-team-chat-2712e-default-rtdb.firebaseio.com"
              value={cloudCfg.databaseUrl}
              onChange={(e) => setCloudCfg({ ...cloudCfg, databaseUrl: e.target.value })}
            />
            <label className="field-label">데이터 경로</label>
            <input
              type="text"
              className="text-input"
              placeholder="my-daily/primary"
              value={cloudCfg.syncPath}
              onChange={(e) => setCloudCfg({ ...cloudCfg, syncPath: e.target.value })}
            />
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                marginTop: '10px',
              }}
            >
              <input
                type="checkbox"
                checked={cloudCfg.autoSync}
                onChange={(e) => setCloudCfg({ ...cloudCfg, autoSync: e.target.checked })}
              />
              앱 시작 시 자동 동기화
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowSyncModal(false)}
              >
                닫기
              </button>
              <button type="button" className="primary-btn" onClick={handleManualCloudSync}>
                저장 및 지금 동기화
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="floating-dock" aria-label="하단 탭">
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
            className={`dock-btn ${activeTab === key ? 'active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
