"""Read only, aggregated Hebrew Markdown. Run from repository root."""
import argparse
import json
import subprocess
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from statistics import mean, median
from zoneinfo import ZoneInfo

il = ZoneInfo('Asia/Jerusalem')
today = datetime.now(il).date()
parser = argparse.ArgumentParser()
parser.add_argument('--remote', action='store_true')
parser.add_argument('--days', type=int, choices=range(1, 367), default=7)
parser.add_argument('--end', type=date.fromisoformat, default=today - timedelta(days=1))
args = parser.parse_args()
if args.end > today:
    parser.error('אין נתוני עתיד')


def rows(sql):
    for page in range(10000):
        result = subprocess.check_output(['node_modules/.bin/wrangler', 'd1', 'execute', 'DB',
            '--remote' if args.remote else '--local', '--json', '--command',
            sql + f' LIMIT 2000 OFFSET {page*2000}'])
        data = json.loads(result)[0]['results']
        yield from data
        if len(data) < 2000:
            return
    raise RuntimeError('הדוח חורג ממגבלת הקריאה')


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
    x['done'] = x['q'] == 100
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
        rounds[0] += x['q']//10
        rounds[1] += (x['q']+9)//10
        if not x['done'] and x['day']<today:
            drops['יומי אחרי '+str(x['q'])+' תשובות'] += 1
    elif x['players']!=x['ended']:
        missing['משחקי רשת פתוחים או ללא סיום'] += 1
print('\nשיעור השלמת הסבבים היומיים שנפתחו במענה הוא',ratio(*rounds))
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
    ('התחברויות',counts['login']),('כניסות למסך משחק',counts['play_open']),('יציאות מהמסך',counts['play_exit'])]))
retention = []
for days in (1,7,30):
    eligible=[p for p in new if min(activity[p])+timedelta(days=days)<today
              and min(activity[p])+timedelta(days=days) in coverage]
    retention.append([days,len(eligible),ratio(sum(min(activity[p])+timedelta(days=days) in activity[p]
        for p in eligible),len(eligible))])
table(['יום מהמשחק הראשון','חשבונות שהגיעו למועד','שימור'],retention)
print('\nמשחק חוצה פלטפורמות נספר בכל פילוח רלוונטי ופעם אחת בסך הכל.')
table(['פלטפורמה','גרסה','חשבונות','משחקים'],([{"ios":"אייפון","web":"אתר"}.get(k[0],"חסר"),k[1],len(v),len(platform_games[k])] for k,v in platforms.items()))
if visits:
    table(['מקור','כניסות','המרה למשחק'],([{'direct':'ישיר','app':'יישום','campaign':'קמפיין','search':'חיפוש','social':'רשת חברתית',
        'referral':'הפניה','invite':'הזמנה'}.get(k,'חסר'),len(v),ratio(len(v&converted),len(v))] for k,v in visits.items()))
else:
    print('\nחסרים נתוני כניסות והמרה.')
