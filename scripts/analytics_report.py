"""Read only, aggregated Hebrew Markdown. Run from repository root."""
import argparse
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import mean, median
from zoneinfo import ZoneInfo

CF_ACCOUNT_ID = os.environ.get('CF_ACCOUNT_ID', '1c562fb01d03130fa8063c044d8283c8')
CF_DATABASE_ID = os.environ.get('CF_DATABASE_ID', 'e9a177c9-4a19-4a61-9077-a74a7bbc768d')
CF_TOKEN_FILE = Path(os.environ.get('CF_D1_READ_TOKEN_FILE', Path.home() / '.config/meah-analytics/cloudflare-d1-read.token'))
GA4_PROPERTY_ID = os.environ.get('GA4_PROPERTY_ID', '567741213')
GA4_READER_SA = os.environ.get('GA4_READER_SA', 'reports@meah-bayom-read-567741213.iam.gserviceaccount.com')
GA4_GCP_PROJECT = os.environ.get('GA4_GCP_PROJECT', 'meah-bayom-read-567741213')

il = ZoneInfo('Asia/Jerusalem')
today = datetime.now(il).date()
parser = argparse.ArgumentParser()
parser.add_argument('--remote', action='store_true')
parser.add_argument('--days', type=int, choices=range(1, 367), default=7)
parser.add_argument('--end', type=date.fromisoformat, default=today - timedelta(days=1))
parser.add_argument('--check-access', action='store_true', help='Check read-only GA4 and D1 access')
args = parser.parse_args()
if args.end > today:
    parser.error('אין נתוני עתיד')


def load_cf_read_token():
    token = os.environ.get('CF_D1_READ_TOKEN', '').strip()
    if token:
        return token
    if CF_TOKEN_FILE.is_file():
        return CF_TOKEN_FILE.read_text(encoding='utf-8').strip()
    return ''


def assert_read_only_sql(sql):
    if not re.match(r'^\s*(SELECT|WITH)\b', sql, re.IGNORECASE) or ';' in sql:
        raise ValueError('מותרות שאילתות קריאה בלבד (SELECT/WITH)')


def d1_query_rest(sql, token):
    assert_read_only_sql(sql)
    url = f'https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/d1/database/{CF_DATABASE_ID}/query'
    req = urllib.request.Request(
        url,
        data=json.dumps({'sql': sql}).encode('utf-8'),
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode('utf-8'))
    if not payload.get('success'):
        raise RuntimeError(f"שגיאת Cloudflare D1: {payload.get('errors')}")
    return payload['result'][0]['results']


def rows(sql):
    assert_read_only_sql(sql)
    token = load_cf_read_token() if args.remote else ''
    for page in range(10000):
        paged_sql = sql + f' LIMIT 2000 OFFSET {page*2000}'
        if token:
            data = d1_query_rest(paged_sql, token)
        else:
            result = subprocess.check_output(['node_modules/.bin/wrangler', 'd1', 'execute', 'DB',
                '--remote' if args.remote else '--local', '--json', '--command', paged_sql])
            data = json.loads(result)[0]['results']
        yield from data
        if len(data) < 2000:
            return
    raise RuntimeError('הדוח חורג ממגבלת הקריאה')


def fetch_ga4_summary(start_date, end_date):
    token = ''
    try:
        token = subprocess.check_output(
            ['gcloud', 'auth', 'application-default', 'print-access-token', '--quiet'],
            stderr=subprocess.DEVNULL,
        ).decode('utf-8').strip()
    except Exception:
        pass
    if not token:
        try:
            user_token = subprocess.check_output(
                ['gcloud', 'auth', 'print-access-token', '--quiet'],
                stderr=subprocess.DEVNULL,
            ).decode('utf-8').strip()
            iam_url = (
                f'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'
                f'{GA4_READER_SA}:generateAccessToken'
            )
            iam_req = urllib.request.Request(
                iam_url,
                data=json.dumps({
                    'scope': ['https://www.googleapis.com/auth/analytics.readonly'],
                    'lifetime': '300s',
                }).encode('utf-8'),
                headers={
                    'Authorization': f'Bearer {user_token}',
                    'Content-Type': 'application/json',
                    'x-goog-user-project': GA4_GCP_PROJECT,
                },
                method='POST',
            )
            with urllib.request.urlopen(iam_req, timeout=15) as resp:
                token = json.loads(resp.read().decode('utf-8'))['accessToken']
        except Exception as exc:
            return {'ok': False, 'error': f'לא ניתן להפיק אסימון קריאה ל-Google Analytics ({exc})'}
    url = f'https://analyticsdata.googleapis.com/v1beta/properties/{GA4_PROPERTY_ID}:runReport'
    body = json.dumps({
        'dateRanges': [{'startDate': start_date.isoformat(), 'endDate': end_date.isoformat()}],
        'dimensions': [{'name': 'sessionDefaultChannelGroup'}],
        'metrics': [{'name': 'sessions'}, {'name': 'activeUsers'}, {'name': 'eventCount'}],
    }).encode('utf-8')
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json',
            'x-goog-user-project': GA4_GCP_PROJECT,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        channels = []
        for row in data.get('rows', []):
            ch = row['dimensionValues'][0]['value']
            sess, users, evts = [v['value'] for v in row['metricValues']]
            channels.append((ch, sess, users, evts))
        return {'ok': True, 'channels': channels}
    except urllib.error.HTTPError as exc:
        msg = exc.read().decode('utf-8', errors='replace')
        try:
            err_msg = json.loads(msg)['error']['message']
        except Exception:
            err_msg = f'HTTP {exc.code}'
        return {'ok': False, 'code': exc.code, 'error': err_msg}
    except Exception as exc:
        return {'ok': False, 'error': str(exc)}


if args.check_access:
    print('# בדיקת גישת קריאה בלבד - מאה ביום\n')
    cf_token = load_cf_read_token()
    if cf_token:
        try:
            cnt = d1_query_rest('SELECT COUNT(*) AS n FROM questions', cf_token)[0]['n']
            print(f'- Cloudflare D1 (API token קריאה בלבד): פעיל ({cnt} שאלות)')
        except Exception as exc:
            print(f'- Cloudflare D1 (API token קריאה בלבד): נכשל ({exc})')
    else:
        print(f'- Cloudflare D1 (API token קריאה בלבד): חסר קובץ אסימון ב-{CF_TOKEN_FILE} (נעשה שימוש חלופי ב-wrangler)')
    ga = fetch_ga4_summary(today - timedelta(days=7), today - timedelta(days=1))
    if ga['ok']:
        print(f'- Google Analytics 4 ({GA4_PROPERTY_ID}): פעיל ({len(ga["channels"])} ערוצים)')
    else:
        print(f'- Google Analytics 4 ({GA4_PROPERTY_ID}): חסום ({ga.get("code", "")} {ga["error"]})')
    raise SystemExit(0)


def ratio(a, b):
    return f'{100*a/b:.1f}%' if b else 'חסר'


def day(value):
    return date.fromisoformat(value)


def table(columns, data):
    print('\n| ' + ' | '.join(columns) + ' |')
    print('|' + '---|'*len(columns))
    for row in data:
        print('| ' + ' | '.join(map(str, row)) + ' |')


start = args.end - timedelta(days=args.days-1)
previous = start - timedelta(days=args.days)
installed = next(rows('SELECT day FROM mb_start'))['day']
first = datetime.fromisoformat(installed+'+00:00').astimezone(il).date()
coverage = {day(a['game_date']) for a in rows("SELECT game_date FROM daily_games ORDER BY game_date")}
games = {}
activity = defaultdict(set)
platforms = defaultdict(set)
platform_games = defaultdict(set)
visits = defaultdict(set)
converted = set()
counts = Counter()
rooms = Counter()
seconds = []
missing = Counter()
drops = Counter()
rematches = set()
answers = Counter()
rounds = [0, 0]


def record(g, d, mode, player):
    item = games.setdefault(g, dict(day=d, mode=mode, players=set(), q=0, done=False, ended=set()))
    item['players'].add(player)
    activity[player].add(d)
    return item


def segment(g, p, platform, version, visit):
    key = (platform or 'חסר', version or 'חסר')
    platforms[key].add(p)
    platform_games[key].add(g)
    if visit:
        converted.add(visit)


# Existing D1 answers are authoritative, including before instrumentation.
for a in rows("""SELECT game_date,user_id,platform,version,visit,count(*) q,sum(is_correct) hits,
              sum(timed_out) late FROM mb_answers GROUP BY 1,2,3,4,5 ORDER BY 1,2,3,4,5"""):
    d, p = day(a['game_date']), a['user_id']
    g = a['game_date']+':'+p
    x = record(g, d, 'daily', p)
    x['q'] += a['q']
    x['done'] = x['q'] == 20
    if start <= d <= args.end:
        segment(g,p,a['platform'],a['version'],a['visit'])
        answers['נכונות'] += a['hits']
        answers['חריגות זמן'] += a['late']
        answers['שגויות'] += a['q']-a['hits']-a['late']
        if not a['platform']:
            missing['תשובות יומיות ללא פלטפורמה'] += a['q']

events = list(rows("""SELECT day,event,mode,game,player,platform,version,source,visit,n,correct,seconds
    FROM mb_clean WHERE event!='question_answered' OR mode!='daily' ORDER BY recorded_at,id"""))
for a in events:
    if a['event']=='game_start':
        record(a['game'],day(a['day']),a['mode'],a['player'])
for a in events:
    g, p, e = a['game'], a['player'], a['event']
    x = games.get(g)
    d = x['day'] if x and e in ('game_completed','game_abandoned','question_answered','rematch') else day(a['day'])
    if e in ('game_completed','game_abandoned') and x:
        x['ended'].add(p)
        x['done'] |= e=='game_completed'
    if e=='question_answered' and x:
        x['q'] = max(x['q'], a['n'])
    if not start <= d <= args.end:
        continue
    counts[e] += 1
    if e=='game_start' and not a['platform']:
        missing['השתתפויות רשת ללא פלטפורמה'] += 1
    if e=='game_start':
        segment(g,p,a['platform'],a['version'],a['visit'])
    if e=='visit' and a['visit']:
        visits[a['source'] or 'חסר'].add(a['visit'])
    if e=='active_time' and a['seconds'] is not None:
        seconds.append(a['seconds'])
    if e=='room_created':
        rooms['נוצרו'] += 1
    if e=='room_joined':
        rooms['הצטרפויות'] += 1
    if e=='rematch':
        rematches.add(g)
    if e=='game_abandoned':
        drops['רשת בשאלה '+str(a['n'])] += 1
    if e=='question_answered':
        answers[{None:'חריגות זמן',0:'שגויות',1:'נכונות'}[a['correct']]] += 1
    if e in ('game_completed','game_abandoned','question_answered') and not x:
        missing['אירועי רשת ללא התחלה'] += 1


def select(a,b):
    return [x for x in games.values() if a<=x['day']<=b]


def stats(items):
    players = set().union(*(x['players'] for x in items))
    return [len(items),sum(len(x['players']) for x in items),len(players),
            ratio(sum(x['done'] for x in items),len(items))]


now = select(start,args.end)
before = select(previous,start-timedelta(days=1))
people = {p for p,ds in activity.items() if any(start<=d<=args.end for d in ds)}
new = {p for p in people if min(activity[p])>=start}
print(f'# דוח מאה ביום מיום {start} עד {args.end} לפי שעון ישראל')
print(f'\nהמדידה החדשה החלה ביום {first}. ביום ההתקנה הכיסוי חלקי. לפניו זמינים משחקים יומיים בלבד.')
if args.end == today:
    print('היום הנוכחי טרם הסתיים.')
print('הנתונים מבוססים על השרת. משחק יומי נספר מהתשובה השמורה הראשונה. משחק רשת נספר בהזנקה לפי יום ההתחלה.')
print('מספר החשבונות החדשים מבוסס על יום המשחק הראשון שנצפה. משחקי רשת מלפני ההתקנה אינם ידועים.')
period = [start+timedelta(days=i) for i in range(args.days)]
complete = all(d in coverage for d in period)
prior_complete = all(d-timedelta(days=args.days) in coverage for d in period)
average = f'{len(now)/args.days:.2f}' if complete else 'חסר'
print(f'\nמספר המשחקים שנצפו הוא {len(now)}. הממוצע היומי הוא {average}.')
print(f'מספר החשבונות החדשים הוא {len(new)} ומספר החוזרים הוא {len(people-new)}.')
print('מספר המשחקים בתקופה הקודמת הוא', len(before) if prior_complete else 'חסר')
print('שיעור השינוי במספר המשחקים הוא',
      ratio(len(now)-len(before),len(before)) if complete and prior_complete and (previous>first or args.end<first) else 'חסר עקב שינוי בכיסוי')
current_daily = sum(x['mode']=='daily' for x in now)
past_daily = sum(x['mode']=='daily' for x in before)
print('שיעור השינוי במשחקים יומיים בלבד הוא',
      ratio(current_daily-past_daily,past_daily) if complete and prior_complete else 'חסר')
cols=['משחקים שנצפו','השתתפויות','חשבונות','השלמה']
def daily_row(d):
    observed = select(d,d)
    daily = stats(observed)+[sum(min(ds)==d for ds in activity.values()),
                             sum(d in ds and min(ds)<d for ds in activity.values())]
    return [d]+(daily if d in coverage or observed else ['חסר']*6)+[
        'חסר' if d<first else 'חלקי' if d==first else 'פעיל']
table(['תאריך']+cols+['חדשים','חוזרים','כיסוי רשת'],map(daily_row,period))
table(['מצב']+cols+['ממוצע שאלות','חציון שאלות'],(
    [label]+(stats(group) if group or (mode=='daily' and complete) or (mode!='daily' and start>first) else ['חסר']*4)+
    ([round(mean(q),2),median(q)] if q else ['חסר']*2)
    for mode,label in [('daily','יומי'),('private','חברים'),('random','אקראי'),('unknown','חסר')]
    for group in [[x for x in now if x['mode']==mode]] for q in [[x['q'] for x in group]] if group or mode!='unknown'))
for x in now:
    if x['mode']=='daily':
        rounds[0] += x['q']//20
        rounds[1] += (x['q']+19)//20
        if not x['done'] and x['day']<today:
            drops['יומי אחרי '+str(x['q'])+' תשובות'] += 1
    elif x['players']!=x['ended']:
        missing['משחקי רשת פתוחים או ללא סיום'] += 1
print('\nשיעור השלמת המשחקים היומיים שנפתחו במענה הוא',ratio(*rounds))
print('זמן משחק נמדד בחזית בשניות במצטבר',round(sum(seconds),1) if seconds else 'חסר')
def details(counter):
    return ', '.join(f'{k} ({v})' for k,v in counter.items()) or 'חסר'


print('חלוקת התשובות לפי תוצאה',details(answers))
print('נקודות נטישה לפי השתתפויות',details(drops) if drops else 'אין נטישה מתועדת')
print('פעילות בחדרים',details(rooms))
print('חלוקת משחקי הרשת לפי מספר המשתתפים שנכללו',details(Counter(
      str(len(x['players']))+' משתתפים' for x in now if x['mode']!='daily')))
print('חריגות',details(missing) if missing else 'לא זוהו חריגות ברשומות הזמינות')
table(['מדד','כמות'],([label,value if value or start>first else 'חסר'] for label,value in [
    ('משחקים חוזרים',len(rematches)),('שיתופים',counts['share']),('הרשמות',counts['sign_up']),
    ('התחברויות',counts['login']),('כניסות למסך משחק',counts['play_open']),('יציאות מהמסך',counts['play_exit']),
    ('תקלות לקוח',counts['client_error']),('תקלות שרת',counts['server_error'])]))
retention = []
for days in (1,7,30):
    eligible=[p for p in new if min(activity[p])+timedelta(days=days)<today
              and min(activity[p])+timedelta(days=days) in coverage]
    retention.append([days,len(eligible),ratio(sum(min(activity[p])+timedelta(days=days) in activity[p]
        for p in eligible),len(eligible))])
table(['יום מהמשחק הראשון','חשבונות שהגיעו למועד','שימור'],retention)
print('\nמשחק חוצה פלטפורמות נספר בכל פילוח רלוונטי ופעם אחת בסך הכל.')
table(['פלטפורמה','גרסה','חשבונות','משחקים'],([{"ios":"אייפון","web":"אתר","android":"אנדרואיד"}.get(k[0],"חסר"),k[1],len(v),len(platform_games[k])] for k,v in platforms.items()))
if visits:
    table(['מקור','כניסות','המרה למשחק'],([{'direct':'ישיר','app':'יישום','campaign':'קמפיין','search':'חיפוש','social':'רשת חברתית',
        'referral':'הפניה','invite':'הזמנה'}.get(k,'חסר'),len(v),ratio(len(v&converted),len(v))] for k,v in visits.items()))
else:
    print('\nחסרים נתוני כניסות והמרה.')

if args.remote:
    print('\n## נתוני ערוצים מ-Google Analytics 4\n')
    ga = fetch_ga4_summary(start, args.end)
    if ga['ok']:
        if ga['channels']:
            table(['ערוץ', 'הפעלות', 'משתמשים פעילים', 'אירועים'], ga['channels'])
        else:
            print('אין שורות נתונים בטווח התאריכים שנבחר.')
    else:
        print(f'הגישה ל-Google Analytics 4 ({GA4_PROPERTY_ID}) אינה זמינה כרגע: {ga["error"]}')
