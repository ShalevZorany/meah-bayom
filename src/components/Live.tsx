import { useEffect, useRef, useState } from 'react';
import type { Duel, Rank } from '../../shared/duel';
import { AvatarIcon } from './Avatars';
import { DailyIcon, PlayersIcon, PlayIcon, LockIcon, TrophyIcon } from './UiIcons';
import './live.css';

type Row = { day: string; opponent: string; score: number; other: number; outcome: number };
export function Live({
  network,
  setNetwork,
  home,
  id,
  en,
  login,
}: {
  network: boolean;
  setNetwork: (value: boolean) => void;
  home: boolean;
  id: string | null;
  en: boolean;
  login: () => void;
}) {
  const t = (he: string, eng: string) => (en ? eng : he);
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
      const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live');
      socket.current = ws;
      ws.onopen = () => {
        fail('');
        ws.send(JSON.stringify({ action: 'lang', en }));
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
          set(data.duel);
          show('');
          copy(false);
        }
        if (data.error) fail(data.error);
      };
      ws.onclose = () => {
        if (socket.current !== ws) return;
        count(undefined);
        socket.current = null;
        set((d) => (d?.phase === 'done' ? d : null));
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
      send('leave', { match: duel.match });
    }
    privateWait.current = false;
    set(null);
    show('');
    fail('');
  }
  function table(period = 'all') {
    filter(period);
    set(null);
    show('table');
    send('table', { period });
  }
  const d = duel,
    done = d?.phase === 'done',
    review = d?.phase === 'review';
  const link = location.origin + '/?duel=' + d?.code;
  const outcome = (n: number) =>
    n > 0 ? t('ניצחת!', 'You won!') : n < 0 ? t('הפסדת', 'You lost') : t('תיקו', 'Draw');
  const message =
    error === 'code'
      ? t('הקוד שגוי או שהחדר נסגר', 'Invalid or expired code')
      : error === 'busy'
        ? t('החיפוש כבר פתוח במכשיר אחר', 'Already searching elsewhere')
        : error
          ? t('החיבור נכשל, נסו שוב', 'Connection failed, try again')
          : '';
  return (
    <>
      {home && (
        <div className="container modeArea">
          <div className="modeSwitch" role="group" aria-label={t('מצב משחק', 'Game mode')}>
            <button aria-pressed={!network} onClick={() => setNetwork(false)}>
              <DailyIcon />
              <span>
                {t('המשחק היומי', 'Daily game')}
                <small>{t('100 שאלות', '100 questions')}</small>
              </span>
            </button>
            <button data-testid="online-mode" aria-pressed={network} onClick={() => setNetwork(true)}>
              <PlayersIcon />
              <span>
                {t('משחק ברשת', 'Online play')}
                <small>
                  {online == null ? (
                    t('מתחבר...', 'Connecting...')
                  ) : (
                    <>
                      <i />
                      {t(online === 1 ? 'מחובר אחד' : online + ' מחוברים', online + ' online')}
                    </>
                  )}
                </small>
              </span>
            </button>
          </div>
          {network && (
            <main className="hero-board liveBar">
              <div className="duelMark">
                <PlayersIcon size={32} />
              </div>
              <h2>{t('ראש בראש', 'Head to head')}</h2>
              <p>
                {t(
                  'שחקו מול יריב אקראי או הזמינו חבר לחדר פרטי.',
                  'Find a random opponent or invite a friend to a private room.',
                )}
              </p>
              <div className="hero-metrics">
                {['10', '30', '400'].map((value, i) => (
                  <div key={value} className="metric-box">
                    <span className="metric-value">{value}</span>
                    <span className="metric-label">
                      {
                        (en
                          ? ['Questions', 'Seconds each', 'Max points']
                          : ['שאלות', 'שניות לשאלה', 'שיא אפשרי'])[i]
                      }
                    </span>
                  </div>
                ))}
              </div>
              <button className="btn btn-primary btn-block" disabled={!online} onClick={() => join()}>
                <PlayIcon />
                {t('שחק נגד חבר', 'Play a friend')}
              </button>
              <div className="home-secondary-actions">
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={!online}
                  onClick={() => show('invite')}
                >
                  <LockIcon />
                  {t('חדר פרטי', 'Private room')}
                </button>
                <button className="btn btn-secondary btn-sm" disabled={!online} onClick={() => table()}>
                  <TrophyIcon />
                  {t('דירוג רשת', 'Rankings')}
                </button>
              </div>
              {message && !page && <small role="alert">{message}</small>}
            </main>
          )}
          {network && (
            <p className="homeDisclosure">
              {t(
                'השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.',
                'The questions were written with the help of AI and may contain errors.',
              )}
            </p>
          )}
        </div>
      )}
      {(page || d) && (
        <div className="liveCover" role="dialog" aria-modal="true">
          <div className="livePanel">
            <div className="liveRow">
              <strong>{t('משחק ברשת', 'Online match')}</strong>
              <button className="btn btn-secondary btn-sm" onClick={close}>
                {d?.match && !done ? t('פרישה', 'Leave') : t('סגירה', 'Close')}
              </button>
            </div>
            {message && <p role="alert">{message}</p>}
            {page === 'invite' && (
              <>
                <h2>{t('משחק פרטי', 'Private match')}</h2>
                <button className="btn btn-primary" onClick={() => join({ private: true })}>
                  {t('יצירת חדר והזמנת חבר', 'Create a room')}
                </button>
                <input
                  aria-label={t('קוד חדר', 'Room code')}
                  placeholder={t('קוד חדר', 'Room code')}
                  value={code}
                  onChange={(e) => enter(e.target.value.trim().toLowerCase())}
                />
                <button className="btn btn-secondary" disabled={!code} onClick={() => join({ code })}>
                  {t('הצטרפות עם קוד', 'Join with code')}
                </button>
              </>
            )}
            {page === 'table' && (
              <>
                <h2>{t('מובילי הרשת', 'Online rankings')}</h2>
                <small>
                  {t(
                    'דירוג אישי לפי תוצאות מול יריבים אקראיים. מתחילים עם 1,000 נקודות.',
                    'Start at 1,000. Only random matches affect your rating.',
                  )}
                </small>
                <select
                  aria-label={t('תקופה', 'Period')}
                  value={period}
                  onChange={(e) => table(e.target.value)}
                >
                  {['all', 'day', 'week', 'month'].map((p, i) => (
                    <option key={p} value={p}>
                      {
                        (en
                          ? ['All time', 'Today', 'This week', 'This month']
                          : ['כל הזמנים', 'היום', 'השבוע', 'החודש'])[i]
                      }
                    </option>
                  ))}
                </select>
                <table>
                  <thead>
                    <tr>
                      {[
                        '#',
                        t('שחקן', 'Player'),
                        t('משחקים', 'Games'),
                        t('ניצחונות', 'Wins'),
                        period === 'all' ? t('דירוג', 'Rating') : t('נקודות', 'Points'),
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ranks.map((r, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{r.name}</td>
                        <td>{r.games}</td>
                        <td>{r.wins}</td>
                        <td>{r.rating}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!ranks.length && <p>{t('עדיין אין תוצאות', 'No results yet')}</p>}
                {!!history.length && <h3>{t('המשחקים האחרונים שלי', 'My recent matches')}</h3>}
                {history.map((r, i) => (
                  <div className="liveRow" key={i}>
                    <small>{r.day}</small>
                    <b>{r.opponent}</b>
                    <b dir="ltr">
                      {r.score} : {r.other}
                    </b>
                    {outcome(r.outcome)}
                  </div>
                ))}
              </>
            )}
            {d?.phase === 'waiting' && (
              <>
                <h2>
                  {d.code
                    ? t('ממתינים לחבר...', 'Waiting for a friend...')
                    : t('מחפש יריב...', 'Finding an opponent...')}
                </h2>
                {d.code && (
                  <>
                    <h2>{d.code}</h2>
                    <button
                      className="btn btn-secondary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link);
                          copy(true);
                        } catch {
                          prompt(t('העתקת קישור', 'Copy link'), link);
                        }
                      }}
                    >
                      {copied
                        ? t('הקישור הועתק', 'Copied')
                        : t('העתקת קישור להזמנה', 'Copy invite link')}
                    </button>
                  </>
                )}
                <p>
                  {t(
                    'במשחק 10 שאלות ו-30 שניות לכל שאלה. תשובה נכונה שווה 10 נקודות ועוד בונוס של 30 נקודות שיורד ב-5 כל חמש שניות.',
                    '10 questions, 30 seconds each. Earn 10 points plus a 30-point bonus that drops by 5 every five seconds.',
                  )}
                </p>
                <button className="btn btn-secondary" onClick={close}>
                  {t('ביטול חיפוש', 'Cancel')}
                </button>
              </>
            )}
            {d?.players && (
              <>
                <div className="liveRow">
                  {d.players.map((p, i) => (
                    <div className="livePlayer" key={i}>
                      <AvatarIcon avatarId={p.avatar} size={34} />
                      <b>
                        {p.name} {i === 0 && t('(אני)', '(me)')}
                      </b>
                      <strong>{p.score}</strong>
                      <small>
                        {done
                          ? p.hits + '/10'
                          : review
                            ? '+' + p.gain
                            : p.answered
                              ? t('ענה', 'Answered')
                              : ' '}
                      </small>
                    </div>
                  ))}
                </div>
                {done ? (
                  <>
                    <h2>{outcome(d.outcome!)}</h2>
                    {d.quit && <p>{t('המשחק הסתיים בפרישה', 'A player left')}</p>}
                    <button className="btn btn-primary" onClick={() => join({ again: true })}>
                      {t('משחק חוזר ללא דירוג', 'Unranked rematch')}
                    </button>
                    <button className="btn btn-secondary" onClick={() => join()}>
                      {t('חיפוש יריב חדש', 'Find another opponent')}
                    </button>
                    <button className="btn btn-secondary" onClick={() => table()}>
                      {t('דירוג רשת', 'Rankings')}
                    </button>
                  </>
                ) : d.phase === 'ready' ? (
                  <h2>
                    {t('מתחילים בעוד', 'Starting in')} {seconds}
                  </h2>
                ) : (
                  <>
                    <div className="liveRow">
                      <b>
                        {t('שאלה', 'Question')} {d.round}/10
                      </b>
                      <b>{review ? t('תוצאה', 'Result') : seconds + ' ' + t('שניות', 'sec')}</b>
                    </div>
                    <progress max="30" value={seconds} />
                    <h3>{d.prompt}</h3>
                    {d.options?.map((o, i) => (
                      <button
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
                        {o}
                      </button>
                    ))}
                    {d.selected != null && !review && (
                      <small>{t('ממתינים ליריב', 'Waiting for opponent')}</small>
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
