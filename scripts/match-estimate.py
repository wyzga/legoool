#!/usr/bin/env python3
# Estimate of the matches played before server/matchStats.js counted them (its HISTORY_ESTIMATE).
# Run on the VPS: sudo python3 match-estimate.py  (reads the nginx logs, prints per-day aggregates only).
#   - from the presence beats (7 Dec 2026 on): a page id going into 'match' = an offline match begun,
#     into 'online_match' = one player of an online match (a match = two of them)
#   - before them: real page loads (a navigation from a client that also fetched game assets that day)
#     times the matches per page load seen in the beat days
#   - early online matches: WebSocket sessions with megabytes of traffic (the per-day 'ws' numbers)
import glob, gzip, re, sys, json
from collections import defaultdict
from datetime import datetime, timezone

LINE = re.compile(r'^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) (\S+) [^"]*" (\d{3}) (\d+) "[^"]*" "([^"]*)"')
MON = {m: i for i, m in enumerate('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(), 1)}

def ts(s):
    # 08/Dec/2026:13:13:38 +0000
    d, mo, rest = s.split('/', 2)
    y, hh, mm, ss = rest[:4], rest[5:7], rest[8:10], rest[11:13]
    return datetime(int(y), MON[mo], int(d), int(hh), int(mm), int(ss), tzinfo=timezone.utc).timestamp()

def day(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime('%m-%d')

files = []
for pre in ('gol-wislakrakow', 'web-wyzga', 'hejwislagoool-pl'):
    files += glob.glob(f'/var/log/nginx/{pre}.access.log*')

nav_ips = defaultdict(set)      # (day) -> set of ip+ua keys with a navigation
asset_ips = defaultdict(set)    # day -> ip+ua keys that fetched game assets
navs = defaultdict(list)        # day -> list of keys (each navigation)
beats = []                      # (t, id, mode, bye)
ws = defaultdict(lambda: [0, 0, 0, 0])  # day -> [n, n>0.5MB, n>2MB, sumMB]
ws_sizes = []

for f in files:
    op = gzip.open if f.endswith('.gz') else open
    with op(f, 'rt', errors='replace') as fh:
        for ln in fh:
            m = LINE.match(ln)
            if not m:
                continue
            ip, t, meth, path, st, by, ua = m.groups()
            if '-test' in path:
                continue
            t = ts(t)
            d = day(t)
            key = ip + '|' + ua
            p0 = path.split('?', 1)[0]
            if p0.endswith('/ws-health') and '?p=' in path:
                q = dict(kv.split('=', 1) if '=' in kv else (kv, '') for kv in path.split('?', 1)[1].split('&'))
                beats.append((t, q.get('p', ''), q.get('m', ''), 'bye' in q))
                continue
            if p0.endswith('/ws') and st == '101':
                b = int(by)
                w = ws[d]
                w[0] += 1
                if b > 500_000: w[1] += 1
                if b > 2_000_000: w[2] += 1
                w[3] += b / 1e6
                ws_sizes.append((t, b))
                continue
            if meth == 'GET' and st in ('200', '304') and p0 in ('/', '/hejwislagoool/', '/hejwislagoool/index.html'):
                navs[d].append(key)
                continue
            if '/assets/' in p0 and st in ('200', '304', '206'):
                asset_ips[d].add(key)

out = {'days': {}}
for d in sorted(set(navs) | set(ws)):
    real = [k for k in navs[d] if k in asset_ips[d]]
    out['days'][d] = {'nav': len(navs[d]), 'navReal': len(real), 'uniqReal': len(set(real)), 'ws': ws[d][:3] + [round(ws[d][3], 1)]}

# presence: per id, count entries into match / online_match / fortress
beats.sort()
last = {}
first_seen = {}
starts = defaultdict(lambda: defaultdict(int))
ids_day = defaultdict(set)
match_beats = defaultdict(lambda: defaultdict(int))
for t, pid, mode, bye in beats:
    d = day(t)
    if bye:
        continue
    ids_day[d].add(pid)
    match_beats[d][mode] += 1
    prev = last.get(pid)
    if mode in ('match', 'online_match', 'fortress', 'intro') and prev != mode:
        starts[d][mode] += 1
    last[pid] = mode
for d in sorted(ids_day):
    out['days'].setdefault(d, {})['presence'] = {'ids': len(ids_day[d]), 'enter': dict(starts[d]), 'beats': dict(match_beats[d])}
out['firstBeat'] = datetime.fromtimestamp(beats[0][0], timezone.utc).isoformat() if beats else None
out['lastBeat'] = datetime.fromtimestamp(beats[-1][0], timezone.utc).isoformat() if beats else None
# ws size histogram (MB buckets)
hist = defaultdict(int)
for _, b in ws_sizes:
    hist[min(20, int(b / 1e6))] += 1
out['wsHistMB'] = dict(sorted(hist.items()))
print(json.dumps(out, indent=1))
