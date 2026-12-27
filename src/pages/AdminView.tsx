import { useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  CATEGORIES,
  CATEGORY_MAP,
  DIFFICULTY_LABELS,
  VERIFICATION_LABELS,
  type AdminQuestionRecord,
  type Difficulty,
  type VerificationStatus,
} from '../../shared/types';
import { formatIsraelShortDate, getIsraelDateString, shiftDateString } from '../../shared/israelTime';

type AdminTab = 'analytics' | 'overview' | 'questions' | 'planner' | 'duplicates' | 'reports' | 'import';

export function AdminView({ onExitAdmin }: { onExitAdmin: () => void }) {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [tab, setTab] = useState<AdminTab>('analytics');
  const [analytics, setAnalytics] = useState<Record<string, any> | null>(null);
  const [adminUsers, setAdminUsers] = useState<Array<{ id: string; nickname: string; auth_provider: string | null; is_excluded: number; answered_count: number; score: number }>>([]);
  const [excludingId, setExcludingId] = useState<string | null>(null);
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [questions, setQuestions] = useState<AdminQuestionRecord[]>([]);
  const [qTotal, setQTotal] = useState(0);
  const [qFilter, setQFilter] = useState({ category: '', difficulty: '', status: '', q: '', offset: 0 });
  const [editing, setEditing] = useState<Partial<AdminQuestionRecord> | null>(null);
  const [planDate, setPlanDate] = useState(() => shiftDateString(getIsraelDateString(), 1));
  const [planQuestions, setPlanQuestions] = useState<Array<Record<string, any>>>([]);
  const [duplicates, setDuplicates] = useState<
    Array<{ aId: string; aPrompt: string; bId: string; bPrompt: string; similarity: number }>
  >([]);
  const [reports, setReports] = useState<Array<Record<string, any>>>([]);
  const [importText, setImportText] = useState('');
  const [notice, setNotice] = useState('');

  const checkSession = async () => {
    const s = await api.adminSession();
    setAuthed(s.authenticated);
    setConfigured(s.configured);
  };

  useEffect(() => {
    checkSession().catch(() => setAuthed(false));
  }, []);

  const loadOverview = async () => {
    const data = await api.adminOverview();
    setOverview(data);
  };

  const loadQuestions = async () => {
    const res = await api.adminListQuestions({ ...qFilter, limit: 30 });
    setQuestions(res.items);
    setQTotal(res.total);
  };

  const loadPlanner = async (d: string) => {
    const res = await api.adminDailyPreview(d);
    setPlanQuestions(res.questions);
  };

  useEffect(() => {
    if (!authed) return;
    if (tab === 'analytics') {
      api.adminAnalytics().then(setAnalytics).catch(() => {});
      api.adminUsers().then((r) => setAdminUsers(r.users)).catch(() => {});
    }
    if (tab === 'overview') loadOverview().catch(() => {});
    if (tab === 'questions') loadQuestions().catch(() => {});
    if (tab === 'planner') loadPlanner(planDate).catch(() => {});
    if (tab === 'duplicates') api.adminDuplicates().then((r) => setDuplicates(r.pairs)).catch(() => {});
    if (tab === 'reports') api.adminReports().then((r) => setReports(r.reports)).catch(() => {});
  }, [authed, tab, qFilter, planDate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      await api.adminLogin(password);
      setAuthed(true);
      setPassword('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'שגיאה בהתחברות');
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setNotice('');
    try {
      const payload = {
        categoryId: editing.categoryId || 'general',
        difficulty: editing.difficulty || 'medium',
        prompt: editing.prompt || '',
        options: editing.options || ['', '', '', ''],
        correctIndex: editing.correctIndex ?? 0,
        explanation: editing.explanation || '',
        sourceName: editing.sourceName || '',
        sourceUrl: editing.sourceUrl || null,
        verificationStatus: editing.verificationStatus || 'verified',
      };
      if (editing.id) {
        await api.adminUpdateQuestion(editing.id, payload);
        setNotice('השאלה עודכנה בהצלחה');
      } else {
        await api.adminCreateQuestion(payload);
        setNotice('שאלה חדשה נוספה למאגר');
      }
      setEditing(null);
      loadQuestions();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'שגיאה בשמירת השאלה');
    }
  };

  const handleImportJson = async () => {
    setNotice('');
    try {
      const parsed = JSON.parse(importText);
      const items = Array.isArray(parsed) ? parsed : parsed.items;
      const res = await api.adminImport(items);
      setNotice(`ייבוא הושלם: נוספו ${res.inserted} שאלות, דולגו ${res.skipped}`);
      setImportText('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'שגיאה בפענוח קובץ JSON');
    }
  };

  if (authed === null) {
    return (
      <main className="container" style={{ paddingTop: 32 }}>
        <div className="panel">בודק הרשאות מנהל...</div>
      </main>
    );
  }

  if (!authed) {
    return (
      <main className="container" style={{ paddingTop: 32, maxWidth: 440 }}>
        <div className="panel">
          <h1 className="modal-title">כניסה למערכת הניהול</h1>
          {!configured && (
            <div className="alert-box error">
              משתנה הסוד ADMIN_PASSWORD לא הוגדר בשרת. יש להגדיר אותו באמצעות Wrangler Secret.
            </div>
          )}
          {loginError && <div className="alert-box error">{loginError}</div>}
          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="admin-pass">סיסמת מנהל</label>
              <input
                id="admin-pass"
                type="password"
                className="input"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              <button type="submit" className="btn btn-primary btn-block">
                התחבר לממשק הניהול
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={onExitAdmin}>
                חזרה למשחק
              </button>
            </div>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="container-wide" style={{ paddingTop: 16, paddingBottom: 40 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 16,
        }}
      >
        <h1 className="section-title" style={{ fontSize: '1.45rem' }}>
          מערכת ניהול - מאה ביום
        </h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a href="/api/admin/backup" className="btn btn-secondary btn-sm">
            גיבוי מלא (JSON)
          </a>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onExitAdmin}>
            חזרה למשחק
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              await api.adminLogout();
              setAuthed(false);
            }}
          >
            התנתק
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
        {(
          [
            ['analytics', 'אנליטיקה ושחקנים'],
            ['overview', 'סקירה ומשאבים'],
            ['questions', 'מאגר שאלות'],
            ['planner', 'תכנון ימים ותצוגה מקדימה'],
            ['duplicates', 'זיהוי כפילויות'],
            ['reports', 'דיווחי שחקנים'],
            ['import', 'ייבוא וייצוא'],
          ] as Array<[AdminTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn btn-sm ${tab === id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              setTab(id);
              setNotice('');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && <div className="alert-box info">{notice}</div>}

      {tab === 'analytics' && analytics && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
              נתונים חיים ממסד הנתונים להיום (<span dir="ltr">{formatIsraelShortDate(analytics.gameDate)}</span>)
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => api.adminAnalytics().then(setAnalytics).catch(() => {})}
              >
                רענן נתונים
              </button>
              <a
                href="https://analytics.google.com/analytics/web/#/a407638030p567741213/reports/intelligenthome"
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
              >
                פתח Google Analytics
              </a>
            </div>
          </div>

          <div className="admin-grid">
            <div className="metric-box">
              <span className="metric-value tabular">{analytics.summary.totalUsers}</span>
              <span className="metric-label">סה״כ שחקנים רשומים</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular" style={{ color: 'var(--accent-primary)' }}>
                {analytics.summary.playersToday}
              </span>
              <span className="metric-label">שיחקו היום</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular" style={{ color: 'var(--correct)' }}>
                {analytics.summary.completedToday}
              </span>
              <span className="metric-label">סיימו 20 שאלות היום</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{analytics.summary.answersToday}</span>
              <span className="metric-label">תשובות שנענו היום</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{analytics.summary.accuracyToday}%</span>
              <span className="metric-label">אחוז דיוק היום</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">
                {analytics.summary.linkedUsers} (אפל: {analytics.summary.appleUsers}, גוגל: {analytics.summary.googleUsers})
              </span>
              <span className="metric-label">חשבונות משויכים</span>
            </div>
          </div>

          <div className="section-head">
            <h2 className="section-title">שחקנים וסינון פרופילים מטבלת המובילים</h2>
            <span className="section-meta tabular">{adminUsers.length} פרופילים</span>
          </div>
          <div className="admin-table-wrap" style={{ marginBottom: 16 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>כינוי</th>
                  <th>סוג חשבון</th>
                  <th>נענו היום</th>
                  <th>ניקוד היום</th>
                  <th>מצב בטבלה</th>
                  <th>פעולה</th>
                </tr>
              </thead>
              <tbody>
                {adminUsers.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 700 }}>{u.nickname}</td>
                    <td>
                      {u.auth_provider === 'apple' ? 'אפל' : u.auth_provider === 'google' ? 'גוגל' : 'כינוי בלבד'}
                    </td>
                    <td className="tabular">{u.answered_count}/20</td>
                    <td className="tabular" style={{ fontWeight: 800 }}>{u.score}</td>
                    <td>{u.is_excluded ? 'בדיקה / פנימי (מוסתר)' : 'ציבורי'}</td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={excludingId === u.id}
                        onClick={async () => {
                          setExcludingId(u.id);
                          try {
                            const next = !u.is_excluded;
                            await api.adminSetUserExcluded(u.id, next);
                            setAdminUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_excluded: next ? 1 : 0 } : x)));
                            setNotice(next ? `הפרופיל ${u.nickname} סומן כבדיקה והוסר מהטבלה` : `הפרופיל ${u.nickname} הוחזר לטבלה`);
                          } catch (err) {
                            setNotice(err instanceof Error ? err.message : 'שגיאה בעדכון');
                          } finally {
                            setExcludingId(null);
                          }
                        }}
                      >
                        {u.is_excluded ? 'החזר לטבלה' : 'סמן כפרופיל בדיקה'}
                      </button>
                      {u.answered_count > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={excludingId === u.id}
                          onClick={async () => {
                            if (!window.confirm(`לאפס את המשחק של היום עבור ${u.nickname}?`)) return;
                            setExcludingId(u.id);
                            try {
                              await api.adminResetUserToday(u.id);
                              setAdminUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, answered_count: 0, score: 0 } : x)));
                              setNotice(`המשחק של היום אופס עבור ${u.nickname}`);
                            } catch (err) {
                              setNotice(err instanceof Error ? err.message : 'שגיאה באיפוס');
                            } finally {
                              setExcludingId(null);
                            }
                          }}
                        >
                          אפס היום
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-head">
            <h2 className="section-title">שחקנים ופעילות היום</h2>
            <span className="section-meta tabular">{analytics.players.length} שחקנים</span>
          </div>
          <div className="admin-table-wrap" style={{ marginBottom: 16 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>כינוי</th>
                  <th>סוג חשבון</th>
                  <th>נענו היום</th>
                  <th>נכונות</th>
                  <th>ניקוד היום</th>
                  <th>רצף שיא</th>
                </tr>
              </thead>
              <tbody>
                {analytics.players.map((p: any) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 700 }}>{p.nickname}</td>
                    <td>
                      {p.auth_provider === 'apple'
                        ? 'אפל'
                        : p.auth_provider === 'google'
                          ? 'גוגל'
                          : p.is_linked
                            ? 'מקושר'
                            : 'כינוי בלבד'}
                    </td>
                    <td className="tabular">{p.answered_count}/20</td>
                    <td className="tabular">{p.correct_count}</td>
                    <td className="tabular" style={{ fontWeight: 800 }}>{p.score}</td>
                    <td className="tabular">{p.best_streak}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-head">
            <h2 className="section-title">פעילות יומית (14 ימים אחרונים)</h2>
          </div>
          <div className="admin-table-wrap" style={{ marginBottom: 16 }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>תאריך</th>
                  <th>שחקנים</th>
                  <th>סיימו 20</th>
                  <th>סה״כ תשובות</th>
                  <th>ציון ממוצע</th>
                  <th>שיא יומי</th>
                </tr>
              </thead>
              <tbody>
                {analytics.dailyTrend.map((d: any) => (
                  <tr key={d.game_date}>
                    <td className="tabular" dir="ltr" style={{ fontWeight: 700 }}>
                      {formatIsraelShortDate(d.game_date)}
                    </td>
                    <td className="tabular">{d.players}</td>
                    <td className="tabular">{d.completed}</td>
                    <td className="tabular">{d.total_answers}</td>
                    <td className="tabular">{d.avg_score}</td>
                    <td className="tabular">{d.top_score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-head">
            <h2 className="section-title">ביצועי שחקנים לפי קטגוריה</h2>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>קטגוריה</th>
                  <th>תשובות</th>
                  <th>נכונות</th>
                  <th>נגמר הזמן</th>
                  <th>אחוז דיוק</th>
                </tr>
              </thead>
              <tbody>
                {analytics.categoryPerformance.map((c: any) => (
                  <tr key={c.categoryId}>
                    <td style={{ fontWeight: 700 }}>{c.nameHe}</td>
                    <td className="tabular">{c.answered}</td>
                    <td className="tabular">{c.correct}</td>
                    <td className="tabular">{c.timedOut}</td>
                    <td className="tabular">{c.answered > 0 ? `${c.accuracy}%` : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'overview' && overview && (
        <>
          <div className="admin-grid">
            <div className="metric-box">
              <span className="metric-value tabular">{overview.questions.total}</span>
              <span className="metric-label">סה״כ שאלות במאגר</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular" style={{ color: 'var(--correct)' }}>
                {overview.questions.verified}
              </span>
              <span className="metric-label">שאלות מאומתות</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{overview.questions.readyDaysEstimate}</span>
              <span className="metric-label">ימי משחק מוכנים</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{overview.users.active24h}</span>
              <span className="metric-label">שחקנים פעילים (24 שעות)</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{overview.today.avgScore}</span>
              <span className="metric-label">ציון ממוצע היום</span>
            </div>
            <div className="metric-box">
              <span className="metric-value tabular">{overview.openReports}</span>
              <span className="metric-label">דיווחים פתוחים</span>
            </div>
          </div>

          <section className="panel" style={{ marginBottom: 16 }}>
            <h2 className="section-title" style={{ marginBottom: 10 }}>
              מעקב צריכת משאבים במסלול החינמי של קלאודפלייר (הערכה יומית)
            </h2>
            <div className="admin-grid" style={{ marginBottom: 0 }}>
              <div className="metric-box">
                <span className="metric-value tabular" dir="ltr" style={{ fontSize: '1.15rem' }}>
                  {overview.cloudflareFreeTier.workersRequestsTodayEst.toLocaleString()} / 100,000
                </span>
                <span className="metric-label">בקשות Worker ביום</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular" dir="ltr" style={{ fontSize: '1.15rem' }}>
                  {overview.cloudflareFreeTier.d1ReadsTodayEst.toLocaleString()} / 5,000,000
                </span>
                <span className="metric-label">קריאות D1 ביום</span>
              </div>
              <div className="metric-box">
                <span className="metric-value tabular" dir="ltr" style={{ fontSize: '1.15rem' }}>
                  {overview.cloudflareFreeTier.d1WritesTodayEst.toLocaleString()} / 100,000
                </span>
                <span className="metric-label">כתיבות D1 ביום</span>
              </div>
            </div>
          </section>

          <section className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>קטגוריה</th>
                  <th>מכסה יומית</th>
                  <th>מאומתות</th>
                  <th>קל</th>
                  <th>בינוני</th>
                  <th>קשה</th>
                  <th>ימי כיסוי</th>
                </tr>
              </thead>
              <tbody>
                {overview.categories.map((cat: any) => (
                  <tr key={cat.id}>
                    <td style={{ fontWeight: 700 }}>{cat.nameHe}</td>
                    <td className="tabular">{cat.dailyQuota}</td>
                    <td className="tabular">{cat.verified}</td>
                    <td className="tabular">{cat.easy}</td>
                    <td className="tabular">{cat.medium}</td>
                    <td className="tabular">{cat.hard}</td>
                    <td className="tabular">
                      {cat.dailyQuota > 0 ? Math.floor(cat.verified / cat.dailyQuota) : 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {tab === 'questions' && (
        <>
          <div className="panel" style={{ marginBottom: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <input
                className="input"
                placeholder="חיפוש בשאלות או במקור..."
                value={qFilter.q}
                onChange={(e) => setQFilter((f) => ({ ...f, q: e.target.value, offset: 0 }))}
              />
              <select
                className="select"
                value={qFilter.category}
                onChange={(e) => setQFilter((f) => ({ ...f, category: e.target.value, offset: 0 }))}
              >
                <option value="">כל הקטגוריות</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameHe}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={qFilter.difficulty}
                onChange={(e) => setQFilter((f) => ({ ...f, difficulty: e.target.value, offset: 0 }))}
              >
                <option value="">כל הרמות</option>
                <option value="easy">קל</option>
                <option value="medium">בינוני</option>
                <option value="hard">קשה</option>
              </select>
              <select
                className="select"
                value={qFilter.status}
                onChange={(e) => setQFilter((f) => ({ ...f, status: e.target.value, offset: 0 }))}
              >
                <option value="">כל מצבי האימות</option>
                <option value="verified">מאומת</option>
                <option value="pending">ממתין לאימות</option>
                <option value="flagged">מסומן לבדיקה</option>
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  setEditing({
                    categoryId: 'general',
                    difficulty: 'medium',
                    prompt: '',
                    options: ['', '', '', ''],
                    correctIndex: 0,
                    explanation: '',
                    sourceName: '',
                    verificationStatus: 'verified',
                  })
                }
              >
                + הוסף שאלה
              </button>
            </div>
          </div>

          <div style={{ marginBottom: 8, fontSize: '0.88rem', fontWeight: 700 }} className="tabular">
            נמצאו {qTotal} שאלות (מציג {questions.length})
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>שאלה</th>
                  <th>קטגוריה</th>
                  <th>קושי</th>
                  <th>אימות</th>
                  <th>מקור</th>
                  <th>פעולות</th>
                </tr>
              </thead>
              <tbody>
                {questions.map((q) => (
                  <tr key={q.id}>
                    <td style={{ maxWidth: 360 }}>
                      <div style={{ fontWeight: 700 }}>{q.prompt}</div>
                      <small dir="ltr">{q.id}</small>
                      {q.usage && <div style={{fontSize:'.9rem'}}>
                        הופעות בסט היומי {q.usage.appearances} · תשובות שמורות {q.usage.samples} · נכונות {q.usage.accuracy == null ? 'אין נתונים' : q.usage.accuracy+'%'} · רמזים {q.usage.hints} · דיווחים {q.usage.reports}
                        <br/>זמן מענה ממוצע משוער {q.usage.seconds == null ? 'אין נתונים' : q.usage.seconds+' שניות'} (מדגם {q.usage.timed}, ללא פסקי זמן או השנייה האחרונה)
                        <br/><strong>{q.usage.reports > 0 && 'דווחה לבדיקה · '}
                        {q.usage.samples < 30 ? 'מדגם קטן מ-30, אין סיווג קושי' :
                          (q.usage.accuracy ?? 0) >= 90 ? 'חשד לשאלה קלה מדי' :
                          (q.usage.accuracy ?? 0) <= 25 ? 'חשד לשאלה קשה מדי' : ''}</strong>
                      </div>}
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                        תשובה: {q.options[q.correctIndex]}
                      </div>
                    </td>
                    <td>{CATEGORY_MAP[q.categoryId]?.nameHe ?? q.categoryId}</td>
                    <td>{DIFFICULTY_LABELS[q.difficulty]}</td>
                    <td>
                      <span className={`status-pill ${q.verificationStatus}`}>
                        {VERIFICATION_LABELS[q.verificationStatus]}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.82rem' }}>{q.sourceName}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditing(q)}
                        >
                          עריכה
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            await api.adminDeleteQuestion(q.id);
                            loadQuestions();
                          }}
                        >
                          מחיקה
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={qFilter.offset === 0}
              onClick={() => setQFilter((f) => ({ ...f, offset: Math.max(0, f.offset - 30) }))}
            >
              הקודם
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={qFilter.offset + 30 >= qTotal}
              onClick={() => setQFilter((f) => ({ ...f, offset: f.offset + 30 }))}
            >
              הבא
            </button>
          </div>
        </>
      )}

      {tab === 'planner' && (
        <section className="panel">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
            <label htmlFor="plan-date" style={{ fontWeight: 700 }}>
              בחר תאריך משחק:
            </label>
            <input
              id="plan-date"
              type="date"
              className="input"
              style={{ width: 'auto' }}
              value={planDate}
              onChange={(e) => setPlanDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                try {
                  await api.adminDailyRegenerate(planDate);
                  await loadPlanner(planDate);
                  setNotice(`נוצר סט חדש של 20 שאלות לתאריך ${planDate}`);
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : 'שגיאה');
                }
              }}
            >
              הגרל מחדש לתאריך עתידי
            </button>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>סבב</th>
                  <th>קטגוריה</th>
                  <th>קושי</th>
                  <th>שאלה</th>
                  <th>אימות</th>
                </tr>
              </thead>
              <tbody>
                {planQuestions.map((q: any) => (
                  <tr key={q.order}>
                    <td className="tabular">{q.order}</td>
                    <td className="tabular">{q.round}</td>
                    <td>{CATEGORY_MAP[q.categoryId]?.nameHe ?? q.categoryId}</td>
                    <td>{DIFFICULTY_LABELS[q.difficulty as Difficulty]}</td>
                    <td>{q.prompt}</td>
                    <td>
                      <span className={`status-pill ${q.verificationStatus}`}>
                        {VERIFICATION_LABELS[q.verificationStatus as VerificationStatus]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'duplicates' && (
        <section className="panel">
          <h2 className="section-title" style={{ marginBottom: 10 }}>
            סריקת שאלות דומות או כפולות
          </h2>
          {duplicates.length === 0 ? (
            <p style={{ color: 'var(--correct)', fontWeight: 700 }}>
              לא נמצאו שאלות כפולות או דומות מדי במאגר הפעיל.
            </p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>דמיון</th>
                    <th>שאלה א׳</th>
                    <th>שאלה ב׳</th>
                  </tr>
                </thead>
                <tbody>
                  {duplicates.map((p, idx) => (
                    <tr key={idx}>
                      <td className="tabular" style={{ fontWeight: 800 }}>{p.similarity}%</td>
                      <td>{p.aPrompt}</td>
                      <td>{p.bPrompt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'reports' && (
        <section className="panel">
          <h2 className="section-title" style={{ marginBottom: 10 }}>
            דיווחי שחקנים על שאלות
          </h2>
          {reports.length === 0 ? (
            <p style={{ color: 'var(--ink-secondary)' }}>אין דיווחים פתוחים כרגע.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>שאלה</th>
                    <th>סיבה</th>
                    <th>פירוט</th>
                    <th>סטטוס</th>
                    <th>טיפול</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r: any) => (
                    <tr key={r.id}>
                      <td>{r.prompt || r.question_id}</td>
                      <td>{r.reason}</td>
                      <td>{r.details || '-'}</td>
                      <td>{r.status}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              await api.adminUpdateReport(r.id, 'resolved');
                              api.adminReports().then((res) => setReports(res.reports));
                            }}
                          >
                            טופל
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              await api.adminUpdateReport(r.id, 'dismissed');
                              api.adminReports().then((res) => setReports(res.reports));
                            }}
                          >
                            דחה
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'import' && (
        <section className="panel">
          <h2 className="section-title" style={{ marginBottom: 10 }}>
            ייבוא וייצוא שאלות
          </h2>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            <a href="/api/admin/export?format=json" className="btn btn-secondary btn-sm">
              ייצוא כל השאלות (JSON)
            </a>
            <a href="/api/admin/export?format=csv" className="btn btn-secondary btn-sm">
              ייצוא כל השאלות (CSV)
            </a>
          </div>
          <div className="field">
            <label htmlFor="import-json">ייבוא שאלות מ-JSON (מערך של אובייקטי שאלות)</label>
            <textarea
              id="import-json"
              className="textarea"
              rows={8}
              style={{ direction: 'ltr', fontFamily: 'monospace', fontSize: '0.85rem' }}
              placeholder='[{"categoryId":"general","difficulty":"easy","prompt":"...","options":["א","ב","ג","ד"],"correctIndex":0,"explanation":"...","sourceName":"...","verificationStatus":"pending"}]'
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-primary" onClick={handleImportJson}>
            ייבא שאלות למאגר
          </button>
        </section>
      )}

      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="עריכת שאלה">
          <div className="modal-sheet" style={{ maxWidth: 540 }}>
            <h2 className="modal-title">{editing.id ? 'עריכת שאלה' : 'הוספת שאלה חדשה'}</h2>
            <form onSubmit={handleSaveQuestion}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <div className="field">
                  <label>קטגוריה</label>
                  <select
                    className="select"
                    value={editing.categoryId || 'general'}
                    onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameHe}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>קושי</label>
                  <select
                    className="select"
                    value={editing.difficulty || 'medium'}
                    onChange={(e) =>
                      setEditing({ ...editing, difficulty: e.target.value as Difficulty })
                    }
                  >
                    <option value="easy">קל</option>
                    <option value="medium">בינוני</option>
                    <option value="hard">קשה</option>
                  </select>
                </div>
                <div className="field">
                  <label>אימות</label>
                  <select
                    className="select"
                    value={editing.verificationStatus || 'verified'}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        verificationStatus: e.target.value as VerificationStatus,
                      })
                    }
                  >
                    <option value="verified">מאומת</option>
                    <option value="pending">ממתין לאימות</option>
                    <option value="flagged">מסומן לבדיקה</option>
                    <option value="unverified">לא מאומת</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label>נוסח השאלה</label>
                <input
                  className="input"
                  required
                  value={editing.prompt || ''}
                  onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                />
              </div>

              {[0, 1, 2, 3].map((idx) => (
                <div className="field" key={idx} style={{ marginBottom: 8 }}>
                  <label>
                    אפשרות {idx + 1} {editing.correctIndex === idx ? '(התשובה הנכונה)' : ''}
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      required
                      value={(editing.options || ['', '', '', ''])[idx] || ''}
                      onChange={(e) => {
                        const next = [...(editing.options || ['', '', '', ''])] as [
                          string,
                          string,
                          string,
                          string,
                        ];
                        next[idx] = e.target.value;
                        setEditing({ ...editing, options: next });
                      }}
                    />
                    <button
                      type="button"
                      className={`btn btn-sm ${editing.correctIndex === idx ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setEditing({ ...editing, correctIndex: idx })}
                    >
                      נכונה
                    </button>
                  </div>
                </div>
              ))}

              <div className="field">
                <label>הסבר קצר לאחר מענה</label>
                <textarea
                  className="textarea"
                  rows={2}
                  required
                  value={editing.explanation || ''}
                  onChange={(e) => setEditing({ ...editing, explanation: e.target.value })}
                />
              </div>

              <div className="field">
                <label>מקור עובדתי</label>
                <input
                  className="input"
                  required
                  value={editing.sourceName || ''}
                  onChange={(e) => setEditing({ ...editing, sourceName: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" className="btn btn-primary btn-block">
                  שמור שאלה
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditing(null)}
                >
                  ביטול
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
