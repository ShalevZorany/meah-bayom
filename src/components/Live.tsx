import { useEffect, useRef, useState } from 'react';
import type { Duel, Rank } from '../../shared/duel';
import { formatIsraelShortDate } from '../../shared/israelTime';
import { AvatarIcon } from './Avatars';
import { CheckIcon, CopyIcon, PlayersIcon, PlayIcon, LockIcon, TrophyIcon } from './UiIcons';
import './live.css';
import { liveMetric,liveQuery,trackEvent } from '../lib/analytics';

const OPTION_LETTERS_HE = ['א', 'ב', 'ג', 'ד'] as const;
const OPTION_LETTERS_EN = ['A', 'B', 'C', 'D'] as const;

type Row = { day: string; opponent: string; score: number; other: number; outcome: number };
export function Live({
  home,
  id,
  en,
  login,
}: {
  home: boolean;
  id: string | null;
  en: boolean;
  login: () => void;
}) {
  const t = (he: string, eng: string) => (en ? eng : he);
  const letters = en ? OPTION_LETTERS_EN : OPTION_LETTERS_HE;
  const socket = useRef<WebSocket | null>(null);
  const [online, count] = useState<number>();
  const [duel, set] = useState<Duel | null>(null);
  const [period, filter] = useState('all');
  const [page, show] = useState('');
  const [error, fail] = useState('');
  const [ranks, rank] = useState<Rank[]>([]);
  const [history, log] = useState<Row[]>([]);
  const [code, enter] = useState(() => new URLSearchParams(location.search).get('duel') || '');
  const [seconds, tick] = useState(0);
  const [copied, copy] = useState(false);
  const privateWait = useRef(false);
  const roomCode = useRef('');
  const deadline = useRef(0);
  const send = (action: string, extra = {}) => {
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify({ action, ...extra }));
    else fail('offline');
  };
  useEffect(() => {
    let stopped = false,
      retry = 0;
    function open() {
      if (stopped || document.hidden || socket.current) return;
      const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live?'+liveQuery);
      socket.current = ws;
      ws.onopen = () => {
        fail('');
        ws.send(JSON.stringify({ action: 'lang', en }));
        if (roomCode.current) ws.send(JSON.stringify({ action: 'join', code: roomCode.current, resume: true }));
      };
      ws.onmessage = (e) => {
        if (socket.current !== ws) return;
        const data = JSON.parse(e.data);
        if (data.online != null) count(data.online);
        if (data.ranks) {
          rank(data.ranks);
          log(data.history);
        }
        if ('duel' in data) {
          deadline.current = performance.now() + (data.duel?.remaining ?? 0);
          tick(Math.ceil((data.duel?.remaining ?? 0) / 1000));
          privateWait.current = !!data.duel?.code;
          roomCode.current = data.duel?.phase === 'waiting' ? data.duel.code || '' : '';
          liveMetric(data.duel);
          set(data.duel);
          show('');
          copy(false);
        }
        if (data.error === 'code' && roomCode.current) {
          roomCode.current = '';
          privateWait.current = false;
          set(null);
        }
        if (data.error) fail(data.error);
      };
      ws.onclose = () => {
        if (socket.current !== ws) return;
        count(undefined);
        socket.current = null;
        set((d) => (d?.phase === 'done' || (d?.phase === 'waiting' && roomCode.current) ? d : null));
        if (!stopped) retry = window.setTimeout(open, 1800);
      };
    }
    const heartbeat = setInterval(() => {
      if (socket.current?.readyState === 1) send('ping');
    }, 15000);
    function visibility() {
      if (document.hidden && !privateWait.current) socket.current?.close();
      else open();
    }
    document.addEventListener('visibilitychange', visibility);
    open();
    return () => {
      stopped = true;
      clearInterval(heartbeat);
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', visibility);
      socket.current?.close();
      socket.current = null;
    };
  }, [id, en]);
  useEffect(() => {
    set(null);
    log([]);
    show('');
    count(undefined);
  }, [id]);
  useEffect(() => {
    if (!duel?.remaining) return;
    const timer = setInterval(
      () => tick(Math.max(0, Math.ceil((deadline.current - performance.now()) / 1000))),
      100,
    );
    return () => clearInterval(timer);
  }, [duel]);
  useEffect(() => {
    if (code && location.search.includes('duel=')) show('invite');
  }, [id]);
  function join(extra = {}) {
    if (!id) {
      show('');
      login();
      return;
    }
    fail('');
    send('join', extra);
  }
  function close() {
    if (duel && duel.phase !== 'done') {
      if (duel.match && !confirm(t('פרישה תיחשב להפסד. לפרוש?', 'Leaving counts as a loss. Leave?')))
        return;
      liveMetric(null);
      send('leave', { match: duel.match });
    }
    privateWait.current = false;
    roomCode.current = '';
    set(null);
    show('');
    fail('');
  }
  function table(nextPeriod = 'all') {
    filter(nextPeriod);
    set(null);
    show('table');
    send('table', { period: nextPeriod });
  }
  const d = duel,
    done = d?.phase === 'done',
    review = d?.phase === 'review';
  const link = location.origin + '/?duel=' + d?.code;
  const outcome = (n: number) =>
    n > 0 ? t('ניצחת!', 'You won!') : n < 0 ? t('הפסדת', 'You lost') : t('תיקו', 'Draw');
  const outcomeCls = (n: number) => (n > 0 ? 'win' : n < 0 ? 'loss' : 'draw');
  const message =
    error === 'code'
      ? t('הקוד שגוי או שהחדר נסגר', 'Invalid or expired code')
      : error === 'full'
        ? t('החדר מלא (עד 4 שחקנים)', 'Room is full (up to 4 players)')
        : error === 'busy'
          ? t('החיפוש כבר פתוח במכשיר אחר', 'Already searching elsewhere')
          : error
            ? t('החיבור נכשל, נסו שוב', 'Connection failed, try again')
            : '';
  return (
    <>
      {home && (
        <section className="container modeArea" aria-label={t('משחק ברשת', 'Online play')}>
          <div className="multiplayerBar">
            <div className="multiplayerHead">
              <span className="multiplayerTitle">
                <PlayersIcon size={17} />
                {t('משחק ברשת', 'Online play')}
              </span>
              <span className="multiplayerPresence" role="status">
                <i aria-hidden="true" />
                {online == null
                  ? t('מתחבר...', 'Connecting...')
                  : t(
                      online === 1 ? 'מחובר אחד כעת' : online + ' מחוברים כעת',
                      online === 1 ? '1 online now' : online + ' online now',
                    )}
              </span>
            </div>
            <div className="multiplayerActions">
              <button type="button" className="multiplayerAction primary" disabled={!online} onClick={() => join()}>
                <PlayIcon size={17} />
                <span>{t('שחק נגד חבר', 'Play a friend')}</span>
              </button>
              <button type="button" className="multiplayerAction" disabled={!online} onClick={() => show('invite')}>
                <LockIcon size={16} />
                <span>{t('חדר פרטי', 'Private room')}</span>
              </button>
              <button type="button" className="multiplayerAction" disabled={!online} onClick={() => table()}>
                <TrophyIcon size={16} />
                <span>{t('דירוג רשת', 'Rankings')}</span>
              </button>
            </div>
            {message && !page && <small className="multiplayerError" role="alert">{message}</small>}
          </div>
        </section>
      )}
      {(page || d) && (
        <div className="liveCover" role="dialog" aria-modal="true">
          <div className="liveTopBar">
            <div className="liveTopBarInner">
              <span className="liveTopTitle">
                <PlayersIcon size={19} />
                <span>
                  {page === 'invite'
                    ? t('חדר פרטי', 'Private room')
                    : page === 'table'
                      ? t('מובילי הרשת', 'Online rankings')
                      : t('משחק ברשת', 'Online match')}
                </span>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={close}>
                {d?.match && !done ? t('פרישה', 'Leave') : t('סגירה', 'Close')}
              </button>
            </div>
          </div>

          <div className="livePanel">
            {message && (
              <div className="alert-box error" role="alert" style={{ marginBottom: 0 }}>
                {message}
              </div>
            )}

            {page === 'invite' && (
              <>
                <div className="liveCard">
                  <div className="liveIconCircle">
                    <LockIcon size={24} />
                  </div>
                  <h2 className="liveCardTitle">{t('חדר פרטי ל-2 עד 4 שחקנים', 'Private room for 2-4 players')}</h2>
                  <p className="liveCardSub">
                    {t(
                      'צרו חדר פרטי ושתפו את הקוד עם חברים. כשכולם לוחצים "מוכן" המשחק מתחיל יחד.',
                      'Create a private room and share the code. Once everyone taps Ready, the match starts together.',
                    )}
                  </p>
                  <button type="button" className="btn btn-primary btn-block" onClick={() => join({ private: true })}>
                    <PlayIcon size={17} />
                    <span>{t('יצירת חדר והזמנת חברים', 'Create a room')}</span>
                  </button>
                </div>

                <div className="liveCard">
                  <div className="auth-divider" style={{ margin: 0 }}>
                    <span>{t('או הצטרפות עם קוד', 'or join with a code')}</span>
                  </div>
                  <input
                    className="liveCodeInput"
                    aria-label={t('קוד חדר', 'Room code')}
                    placeholder={t('הזינו קוד חדר', 'Enter room code')}
                    value={code}
                    onChange={(e) => enter(e.target.value.trim().toLowerCase())}
                  />
                  <button type="button" className="btn btn-secondary btn-block" disabled={!code} onClick={() => join({ code })}>
                    {t('הצטרפות לחדר', 'Join room')}
                  </button>
                </div>
              </>
            )}

            {page === 'table' && (
              <>
                <div className="liveCard" style={{ padding: 14, gap: 10 }}>
                  <p className="liveCardSub">
                    {t(
                      'דירוג אישי לפי תוצאות מול יריבים אקראיים. מתחילים עם 1,000 נקודות.',
                      'Start at 1,000. Only random matches affect your rating.',
                    )}
                  </p>
                  <div className="tabs-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }} role="tablist">
                    {[
                      { id: 'all', he: 'כללי', eng: 'All' },
                      { id: 'day', he: 'היום', eng: 'Today' },
                      { id: 'week', he: 'השבוע', eng: 'Week' },
                      { id: 'month', he: 'החודש', eng: 'Month' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={period === opt.id}
                        className={`tab-btn ${period === opt.id ? 'active' : ''}`}
                        style={{ fontSize: '0.84rem', minHeight: 36 }}
                        onClick={() => table(opt.id)}
                      >
                        {en ? opt.eng : opt.he}
                      </button>
                    ))}
                  </div>
                </div>

                {ranks.length > 0 ? (
                  <div className="liveRankList" role="list" aria-label={t('מובילי הרשת', 'Online rankings')}>
                    {ranks.map((r, i) => {
                      const rankCls = i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '';
                      return (
                        <div className="lb-row" role="listitem" key={i} style={{ marginBottom: 0 }}>
                          <span className={`lb-rank tabular ${rankCls}`}>{i + 1}</span>
                          <div className="lb-info">
                            <div className="lb-name">{r.name}</div>
                            <div className="lb-sub tabular">
                              {t(`${r.wins}/${r.games} ניצחונות`, `${r.wins}/${r.games} wins`)}
                            </div>
                          </div>
                          <div className="lb-score tabular">{r.rating}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="liveCard">
                    <p className="liveCardSub">{t('עדיין אין תוצאות לתקופה זו.', 'No results for this period yet.')}</p>
                  </div>
                )}

                {!!history.length && (
                  <>
                    <h3 className="liveSectionTitle">{t('המשחקים האחרונים שלי', 'My recent matches')}</h3>
                    <div className="liveRankList">
                      {history.map((r, i) => (
                        <div className="liveHistoryRow" key={i}>
                          <div className="liveHistoryInfo">
                            <span className="liveHistoryName">{r.opponent}</span>
                            <span className="liveHistoryDate tabular" dir="ltr">
                              {formatIsraelShortDate(r.day)}
                            </span>
                          </div>
                          <span className="liveHistoryScore" dir="ltr">
                            {r.score} : {r.other}
                          </span>
                          <span className={`liveOutcomePill ${outcomeCls(r.outcome)}`}>
                            {outcome(r.outcome)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}

            {d?.phase === 'waiting' && (() => {
              const members = d.lobby ?? [];
              const maxP = d.maxPlayers ?? 4;
              const minP = d.minPlayers ?? 2;
              const readyCount = members.filter((m) => m.ready).length;
              const selfReady = Boolean(d.selfReady);
              const slotCount = Math.max(maxP, members.length);
              return (
                <div className="liveCard">
                  <div className="livePulseDot" aria-hidden="true" />
                  <h2 className="liveCardTitle">
                    {d.code
                      ? t('לובי החדר הפרטי', 'Private room lobby')
                      : t('מחפש יריב...', 'Finding an opponent...')}
                  </h2>
                  {d.code && (
                    <>
                      <div className="liveCodeBox" data-testid="private-room-code">{d.code}</div>
                      <button
                        type="button"
                        className={`btn ${copied ? 'btn-warm' : 'btn-secondary'} btn-block`}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(link);
                            trackEvent('share',{mode:'private'});
                            copy(true);
                          } catch {
                            prompt(t('העתקת קישור', 'Copy link'), link);
                          }
                        }}
                      >
                        {copied ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
                        <span>
                          {copied
                            ? t('הקישור הועתק ללוח!', 'Invite link copied!')
                            : t('העתקת קישור להזמנה', 'Copy invite link')}
                        </span>
                      </button>

                      <div className="liveLobbyMeta">
                        <span>{t(`${members.length}/${maxP} שחקנים בחדר`, `${members.length}/${maxP} players joined`)}</span>
                        <span className="tabular">{t(`${readyCount}/${members.length} מוכנים`, `${readyCount}/${members.length} ready`)}</span>
                      </div>

                      <div className="liveLobbyGrid">
                        {Array.from({ length: slotCount }, (_, i) => {
                          const m = members[i];
                          return m ? (
                            <div className={`liveLobbySlot ${m.ready ? 'ready' : ''}`} key={i}>
                              <AvatarIcon avatarId={m.avatar} size={34} />
                              <span className="liveLobbyName">
                                {m.name} {m.isHost ? t('(מארח)', '(Host)') : ''}
                              </span>
                              <span className={`liveReadyBadge ${m.ready ? 'ok' : ''}`}>
                                {m.ready ? t('מוכן!', 'Ready!') : t('ממתין', 'Waiting')}
                              </span>
                            </div>
                          ) : (
                            <div className="liveLobbySlot empty" key={i}>
                              <span>{t('מקום פנוי', 'Open slot')}</span>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        className={`btn ${selfReady ? 'btn-secondary' : 'btn-ready'} btn-block`}
                        data-testid="live-ready-btn"
                        onClick={() => send('ready', { ready: !selfReady })}
                      >
                        <CheckIcon size={17} />
                        <span>
                          {selfReady
                            ? t('ביטול מוכנות', 'Cancel ready')
                            : t('מוכן!', 'Ready!')}
                        </span>
                      </button>
                      {members.length < minP && (
                        <p className="liveCardSub" style={{ fontSize: '0.8rem' }}>
                          {t('צריך לפחות 2 שחקנים בחדר. המשחק יתחיל אוטומטית כשכולם ילחצו "מוכן".', 'Need at least 2 players. The game starts automatically once everyone taps Ready.')}
                        </p>
                      )}
                    </>
                  )}
                  <p className="liveRulesBox">
                    {t(
                      'במשחק 10 שאלות ו-30 שניות לכל שאלה. תשובה נכונה שווה 10 נקודות ועוד בונוס מהירות של עד 30 נקודות.',
                      '10 questions, 30 seconds each. Correct answers earn 10 points plus up to 30 speed bonus points.',
                    )}
                  </p>
                  <button type="button" className="btn btn-secondary btn-block" onClick={close}>
                    {d.code ? t('יציאה מהחדר', 'Leave room') : t('ביטול חיפוש', 'Cancel')}
                  </button>
                </div>
              );
            })()}

            {d?.players && (
              <>
                <div className="livePlayersGrid">
                  {d.players.map((p, i) => (
                    <div className={`livePlayer ${i === 0 ? 'self' : ''} ${p.left ? 'left' : ''}`} key={i}>
                      <AvatarIcon avatarId={p.avatar} size={34} />
                      <span className="livePlayerName">
                        {p.name} {i === 0 && t('(אני)', '(me)')}
                      </span>
                      <span className="livePlayerScore">{p.score}</span>
                      <span className={`livePlayerMeta ${p.answered && !done && !review && !p.left ? 'done' : ''}`}>
                        {p.left
                          ? t('פרש', 'Left')
                          : done
                            ? `${p.place ? `#${p.place} · ` : ''}${p.hits}/10`
                            : review
                              ? `+${p.gain ?? 0}`
                              : p.answered
                                ? t('ענה', 'Answered')
                                : t('חושב...', 'Thinking...')}
                      </span>
                    </div>
                  ))}
                </div>

                {done ? (
                  <div className="liveCard">
                    <div className={`liveIconCircle ${d.outcome! > 0 ? 'ok' : d.outcome! < 0 ? 'bad' : 'warm'}`}>
                      <TrophyIcon size={24} />
                    </div>
                    <h2 className="liveCardTitle">
                      {d.players.length > 2 && d.place
                        ? d.outcome! > 0
                          ? t('ניצחת! מקום 1', 'You won! #1')
                          : d.outcome === 0
                            ? t('תיקו במקום הראשון!', 'Tied for 1st!')
                            : t(`סיימת במקום ${d.place}`, `Finished #${d.place}`)
                        : outcome(d.outcome!)}
                    </h2>
                    {d.quit && (
                      <p className="liveCardSub">{t('שחקן עזב את המשחק', 'A player left the match')}</p>
                    )}
                    <div style={{ display: 'grid', gap: 8 }}>
                      {d.players.length === 2 && (
                        <button type="button" className="btn btn-primary btn-block" onClick={() => join({ again: true })}>
                          {t('משחק חוזר ללא דירוג', 'Unranked rematch')}
                        </button>
                      )}
                      <button type="button" className={`btn ${d.players.length === 2 ? 'btn-secondary' : 'btn-primary'} btn-block`} onClick={() => show('invite')}>
                        {t('חדר פרטי חדש (2-4)', 'New private room (2-4)')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-block" onClick={() => join()}>
                        {t('חיפוש יריב אקראי', 'Find random opponent')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-block" onClick={() => table()}>
                        {t('דירוג רשת', 'Rankings')}
                      </button>
                    </div>
                  </div>
                ) : d.phase === 'ready' ? (
                  <div className="liveCard">
                    <div className="livePulseDot" aria-hidden="true" />
                    <h2 className="liveCardTitle tabular">
                      {t('מתחילים בעוד', 'Starting in')} {seconds}
                    </h2>
                  </div>
                ) : (
                  <>
                    <div className="liveQuestionStage">
                      <div
                        className="q-timer-track"
                        aria-hidden="true"
                        style={{ visibility: review ? 'hidden' : 'visible' }}
                      >
                        <div
                          className={`q-timer-fill ${seconds <= 7 ? 'danger' : seconds <= 15 ? 'warn' : ''}`}
                          style={{ width: `${Math.max(0, Math.min(100, (seconds / 30) * 100))}%` }}
                        />
                      </div>
                      <div className="liveRow">
                        <span className="difficulty-tag tabular">
                          {t('שאלה', 'Question')} {d.round}/10
                        </span>
                        <span className={`q-timer-pill tabular ${!review && seconds <= 7 ? 'danger' : !review && seconds <= 15 ? 'warn' : ''}`}>
                          {review ? t('תוצאה', 'Result') : `${seconds} ${t('שנ׳', 's')}`}
                        </span>
                      </div>
                      <h3 className="livePromptText">{d.prompt}</h3>
                    </div>

                    <div className="liveAnswersList">
                      {d.options?.map((o, i) => (
                        <button
                          type="button"
                          className="liveAnswer"
                          key={i}
                          data-state={
                            i === d.correct
                              ? 'right'
                              : i === d.selected
                                ? review
                                  ? 'wrong'
                                  : 'chosen'
                                : ''
                          }
                          disabled={review || d.selected != null || !seconds}
                          onClick={() => send('answer', { match: d.match, round: d.round, choice: i })}
                        >
                          <span className="answer-letter">{letters[i]}</span>
                          <span className="answer-text">{o}</span>
                        </button>
                      ))}
                    </div>

                    {d.selected != null && !review && (
                      <div className="alert-box info" role="status" style={{ textAlign: 'center', marginBottom: 0 }}>
                        {t('התשובה נשמרה. ממתינים ליריב...', 'Answer saved. Waiting for opponent...')}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
