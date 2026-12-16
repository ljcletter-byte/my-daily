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
  DEFAULT_DATABASE_URL,
  DEFAULT_SYNC_PATH,
  loadCloudConfig,
  loadDataset,
  normalizeTheme,
  saveCloudConfig,
  saveDataset,
  validateBackupEnvelope,
} from './storage';
import { syncWithFirebase, validateCloudConfig } from './cloudSync';
import type {
  CloudConfig,
  DailyNote,
  GoalItem,
  MoodType,
  MyDailyDataset,
  RoutineItem,
  RoutineTone,
  TabKey,
  ThemePreset,
} from './types';

const MOOD_OPTIONS: MoodType[] = ['명료함', '안정', '평온', '침잠', '소모'];
const TAG_OPTIONS = ['집중', '여유', '성취', '정리', '휴식', '회복'];
const TONE_CYCLE: RoutineTone[] = ['sand', 'mint', 'sky', 'lavender', 'ivory'];
const CATEGORY_PRESETS = ['학업 · 독서', '건강 루틴', '영어 · 어학', '개인 프로젝트', '일상 · 가족'];
const THEME_OPTIONS: { id: ThemePreset; label: string }[] = [
  { id: 'ivory-lavender', label: '아이보리 · 라벤더' },
  { id: 'forest-calm', label: '다크 그린 · 차분한 톤' },
  { id: 'warm-sand', label: '웜 샌드 · 노트 톤' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => getSeoulDateKey());
  const [dataset, setDataset] = useState<MyDailyDataset>(() => createDefaultDataset());
  const [loaded, setLoaded] = useState(false);

  // Korean IME composition guard
  const isRoutineComposingRef = useRef(false);
  const isGoalComposingRef = useRef(false);
  const [newRoutineText, setNewRoutineText] = useState('');
  const [noteMode, setNoteMode] = useState<'quick' | 'reflect'>('reflect');

  // Goal creation states
  const [goalCategory, setGoalCategory] = useState('학업 · 독서');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalStart, setGoalStart] = useState(() => getSeoulDateKey());
  const [goalEnd, setGoalEnd] = useState('2026-12-31');
  const [goalFeedback, setGoalFeedback] = useState<string>('');

  // Sync / Backup modal & status
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [cloudCfg, setCloudCfg] = useState<CloudConfig>(() => loadCloudConfig());
  const [syncing, setSyncing] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = useMemo(() => getSeoulDateKey(), []);
  const currentTheme = normalizeTheme(dataset.theme);

  useEffect(() => {
    document.body.setAttribute('data-theme', currentTheme);
  }, [currentTheme]);

  useEffect(() => {
    let active = true;
    loadDataset().then(async ({ dataset: initial, recoveredFrom }) => {
      if (!active) return;
      let working = initial;
      setDataset(working);
      setLoaded(true);

      if (recoveredFrom) {
        setStatusBanner(`기존 로컬 저장소(${recoveredFrom})에서 기록을 복구했습니다.`);
        await saveDataset(working);
      }

      const initialCfg = loadCloudConfig();
      setCloudCfg(initialCfg);

      if (initialCfg.autoSync && initialCfg.databaseUrl.trim()) {
        setSyncing(true);
        try {
          const synced = await syncWithFirebase(initialCfg, working);
          if (active) {
            working = synced.dataset;
            setDataset(working);
            setCloudCfg(synced.normalizedConfig);
            saveCloudConfig(synced.normalizedConfig);
            await saveDataset(working);
            setStatusBanner(`${synced.status} (${getSeoulTimestamp()})`);
          }
        } catch (err) {
          if (active) {
            setStatusBanner(err instanceof Error ? err.message : '클라우드 동기화 오류');
          }
        } finally {
          if (active) setSyncing(false);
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
    if (isRoutineComposingRef.current) return;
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
    if (isGoalComposingRef.current || isRoutineComposingRef.current) return;
    const checked = validateCloudConfig(cloudCfg);
    if (!checked.ok || !checked.normalized) {
      setStatusBanner(checked.message || 'Firebase URL을 확인해 주세요.');
      return;
    }

    const normCfg = checked.normalized;
    setCloudCfg(normCfg);
    saveCloudConfig(normCfg);
    setSyncing(true);
    try {
      setStatusBanner('클라우드와 병합 동기화 중...');
      const res = await syncWithFirebase(normCfg, dataset);
      await commitDataset(res.dataset);
      setShowSyncModal(false);
      setStatusBanner(`${res.status} (${getSeoulTimestamp()})`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : '동기화 실패');
    } finally {
      setSyncing(false);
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

  const submitGoalItem = async () => {
    if (isGoalComposingRef.current) return;
    const title = goalTitle.trim();
    if (!title) {
      setGoalFeedback('목표 제목을 입력해 주세요.');
      return;
    }
    const startVal = goalStart || todayKey;
    const endVal = goalEnd || startVal;
    if (endVal < startVal) {
      setGoalFeedback('종료일은 시작일 이후로 설정해 주세요.');
      return;
    }

    const now = Date.now();
    const categoryVal = goalCategory.trim() || '일반 목표';
    const newGoal: GoalItem = {
      id: `g-${now}`,
      category: categoryVal,
      title,
      startDate: startVal,
      endDate: endVal,
      progress: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    setGoalTitle('');
    setGoalFeedback(`"${title}" 목표가 [${categoryVal}]에 추가되었습니다.`);
    await commitDataset({
      ...dataset,
      goals: [...dataset.goals, newGoal],
    });
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitGoalItem();
  };

  const updateGoalProgress = async (id: string, delta: number) => {
    const nextGoals = dataset.goals.map((g) =>
      g.id === id
        ? { ...g, progress: Math.max(0, Math.min(100, g.progress + delta)), updatedAt: Date.now() }
        : g
    );
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const handleSoftDeleteGoal = async (id: string) => {
    const now = Date.now();
    const nextGoals = dataset.goals.map((g) =>
      g.id === id ? { ...g, deletedAt: now, updatedAt: now } : g
    );
    await commitDataset({ ...dataset, goals: nextGoals });
  };

  const handleChangeTheme = async (nextTheme: ThemePreset) => {
    await commitDataset({ ...dataset, theme: nextTheme });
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
            {syncing ? '↻' : '☁'}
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
        <div className="card status-banner">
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
              <span className="pill-badge pill-streak" style={{ fontSize: '13px' }}>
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
                  isRoutineComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isRoutineComposingRef.current = false;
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
            <div className="section-header">
              <div>
                <h2 className="section-title">기간별 목표 추가</h2>
                <div className="section-sub">카테고리를 고르거나 직접 입력해 목표를 등록하세요</div>
              </div>
            </div>

            <div className="tag-row" style={{ marginBottom: '10px' }}>
              {CATEGORY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`tag-chip ${goalCategory === preset ? 'active' : ''}`}
                  onClick={() => {
                    setGoalCategory(preset);
                    setGoalFeedback('');
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="goal-form-grid">
              <input
                type="text"
                className="text-input"
                placeholder="분류 (예: 학업 · 독서)"
                value={goalCategory}
                onCompositionStart={() => {
                  isGoalComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isGoalComposingRef.current = false;
                  setGoalCategory(e.currentTarget.value);
                }}
                onChange={(e) => {
                  setGoalCategory(e.target.value);
                  if (goalFeedback) setGoalFeedback('');
                }}
              />
              <input
                type="text"
                className="text-input"
                placeholder="목표 제목 (예: 상담기법 핵심 정리)"
                value={goalTitle}
                onCompositionStart={() => {
                  isGoalComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isGoalComposingRef.current = false;
                  setGoalTitle(e.currentTarget.value);
                }}
                onChange={(e) => {
                  setGoalTitle(e.target.value);
                  if (goalFeedback) setGoalFeedback('');
                }}
              />
            </div>

            <div className="goal-date-grid">
              <div>
                <label className="field-label" style={{ marginTop: 0 }}>시작일</label>
                <input
                  type="date"
                  className="text-input"
                  value={goalStart}
                  onChange={(e) => {
                    setGoalStart(e.target.value);
                    if (goalFeedback) setGoalFeedback('');
                  }}
                />
              </div>
              <div>
                <label className="field-label" style={{ marginTop: 0 }}>목표 종료일</label>
                <input
                  type="date"
                  className="text-input"
                  value={goalEnd}
                  onChange={(e) => {
                    setGoalEnd(e.target.value);
                    if (goalFeedback) setGoalFeedback('');
                  }}
                />
              </div>
            </div>

            {goalFeedback && (
              <div className="goal-feedback">{goalFeedback}</div>
            )}

            <button
              type="button"
              className="primary-btn"
              style={{ width: '100%', marginTop: '10px', padding: '11px 14px' }}
              onClick={() => {
                void submitGoalItem();
              }}
            >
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
                  <div key={goal.id} className="goal-item-card">
                    <div className="goal-item-top">
                      <span className="goal-item-title">{goal.title}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: barColor, fontWeight: 800 }}>{goal.progress}%</span>
                        <button
                          type="button"
                          className="mini-action-btn"
                          onClick={() => handleSoftDeleteGoal(goal.id)}
                          title="목표 삭제"
                        >
                          🗑
                        </button>
                      </div>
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
            선택된 날짜({formatSeoulDisplayDate(selectedDateKey)})의 완료율:{' '}
            <strong>{completionPct}%</strong> ({completedCount}/{activeRoutines.length})
          </div>
          {currentNote.reflection && (
            <div className="calendar-preview-box">
              <strong>회고:</strong> {currentNote.reflection}
            </div>
          )}
          <div style={{ marginTop: '12px' }}>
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
            최근 백업: {dataset.lastBackupAt ?? '아직 없음'} · 최근 동기화:{' '}
            {dataset.lastSyncedAt ?? '로컬 전용'}
          </p>

          <div style={{ marginTop: '14px' }}>
            <div className="field-label" style={{ marginTop: 0 }}>화면 테마 선택</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`tag-chip ${currentTheme === t.id ? 'active' : ''}`}
                  onClick={() => handleChangeTheme(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '16px' }}>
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
              iPhone · Android · PC에서 같은 Firebase URL과 데이터 경로를 사용하면 자동 병합됩니다.
            </p>
            <label className="field-label">Firebase Realtime Database URL</label>
            <input
              type="url"
              className="text-input"
              placeholder={DEFAULT_DATABASE_URL}
              value={cloudCfg.databaseUrl}
              onChange={(e) => setCloudCfg({ ...cloudCfg, databaseUrl: e.target.value })}
            />
            <label className="field-label">데이터 경로</label>
            <input
              type="text"
              className="text-input"
              placeholder={DEFAULT_SYNC_PATH}
              value={cloudCfg.syncPath}
              onChange={(e) => setCloudCfg({ ...cloudCfg, syncPath: e.target.value })}
            />
            <label className="sync-checkbox-row">
              <input
                type="checkbox"
                checked={cloudCfg.autoSync}
                onChange={(e) => setCloudCfg({ ...cloudCfg, autoSync: e.target.checked })}
              />
              앱 시작 시 자동 동기화
            </label>
            <div className="modal-footer-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  const resetCfg: CloudConfig = {
                    databaseUrl: DEFAULT_DATABASE_URL,
                    syncPath: DEFAULT_SYNC_PATH,
                    autoSync: true,
                  };
                  setCloudCfg(resetCfg);
                  saveCloudConfig(resetCfg);
                }}
              >
                기본값 복원
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowSyncModal(false)}
              >
                닫기
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={syncing}
                onClick={() => {
                  void handleManualCloudSync();
                }}
              >
                {syncing ? '동기화 중...' : '저장 및 지금 동기화'}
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
