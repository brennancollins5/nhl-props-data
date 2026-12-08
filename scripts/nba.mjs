// Builds the NBA page data for the props board (format v:1, sport "nba").
// Runs on GitHub Actions (Node 20+). Needs env BDL_KEY. Optional SLATE_DATE=YYYY-MM-DD.
// Keeps a rolling cache of box-score rows in data/nba-logs.json so daily runs only fetch new dates.
// Writes data/nba-latest.json and data/nba-<date>.json.
// Starters: projected lineups for tonight (players[].ro = [1 in the projected five | 0 not, 'expected'|'confirmed']) and,
// for recent games, who actually started (box-score rows g[7] = 1 started / 0 bench / null unknown).
// NBA_REFRESH=1: evening run that only refreshes tonight's lineups and injuries in the existing day file (a few API calls);
// it first saves the midday version as data/nba-<date>-pre.json. Full runs also grade finished slates (scripts/grade-nba.mjs).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const K = process.env.BDL_KEY;
if (!K) { console.error('BDL_KEY secret is missing'); process.exit(1); }
const D = (process.env.SLATE_DATE || '').trim() ||
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const S = +D.slice(5, 7) >= 9 ? +D.slice(0, 4) : +D.slice(0, 4) - 1;
const B = 'https://api.balldontlie.io';
const L = m => console.log(new Date().toISOString().slice(11, 19), m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GAP = +(process.env.BDL_GAP_MS || 12600);
let n = 0, last = 0;
async function bdl(p) {
  for (let t = 0; t < 6; t++) {
    const w = last + GAP - Date.now(); if (w > 0) await sleep(w);
    last = Date.now(); n++;
    const r = await fetch(B + p, { headers: { Authorization: K } });
    if (r.status === 429) { await sleep(15000); continue; }
    if (!r.ok) throw new Error(p + ' ' + r.status);
    return r.json();
  }
  throw new Error('429 ' + p);
}
async function all(p) { let out = [], c = null; do { const j = await bdl(p + (c ? '&cursor=' + c : '')); out = out.concat(j.data); c = j.meta && j.meta.next_cursor; } while (c); return out; }
const impl = o => o > 0 ? 100 / (o + 100) : -o / (-o + 100);
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const mins = s => { if (s == null) return 0; s = String(s); if (s.includes(':')) { const [m, sec] = s.split(':'); return +m + (+sec || 0) / 60; } return +s || 0; };
const addDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);

// Projected starting fives for tonight, per team abbreviation: { st: 'expected'|'confirmed', ids: Set(player ids) }
async function getRO(games) {
  const RO = {};
  try {
    const tid = {}; games.forEach(g => { tid[g.home_team.id] = g.home_team.abbreviation; tid[g.visitor_team.id] = g.visitor_team.abbreviation; });
    const pl = await all('/v1/projected_lineups?dates[]=' + D + '&per_page=100');
    const best = {};
    pl.forEach(x => { const k = x.game_id + ':' + x.team_id, b = best[k];
      if (!b || (x.status === 'confirmed' && b.status !== 'confirmed') || (x.status === b.status && (x.updated_at || '') > (b.updated_at || ''))) best[k] = x; });
    Object.values(best).forEach(x => { const t = tid[x.team_id], ids = (x.lineup || []).map(e => e.player && e.player.id).filter(Boolean);
      if (t && ids.length >= 5) RO[t] = { st: x.status === 'confirmed' ? 'confirmed' : 'expected', ids: new Set(ids) }; });
  } catch (e) { L('projected lineups err ' + e); }
  L('projected lineups for ' + Object.keys(RO).length + ' teams');
  return RO;
}
async function getINJ() {
  try { const INJ = {}; (await all('/v1/player_injuries?per_page=100')).forEach(x => { INJ[x.player.id] = [x.status, (x.description || '').split('.')[0].slice(0, 140), x.return_date || '']; }); return INJ; }
  catch (e) { L('injuries err ' + e); return null; }
}

// Returning players: someone who hasn't played in the last WINDOW days (injury, rest) but is in tonight's projected lineup or
// has prop lines posted. Without this, the board left out Stephen Curry on Dec 7 (back from nine games out, scored 47) and
// handed his shots to Podziemski and Lendeborg, whose overs it then tagged as Value. rows = cached box-score rows, newest first.
function lateRows(cache, pid, teams) {
  const rows = cache.rows.filter(r => r[2] === pid).sort((a, b) => a[0] < b[0] ? 1 : -1);
  if (!rows.length || !teams.has(rows[0][3])) return null;
  return { pid, team: rows[0][3], rows: rows.filter(r => r[3] === rows[0][3]).slice(0, 10), ret: 1 };
}
async function seasonAvgs(ids) {
  const SA = {};
  for (let i = 0; i < ids.length; i += 25) {
    const q = ids.slice(i, i + 25).map(id => 'player_ids[]=' + id).join('&');
    try { (await all('/v1/season_averages/general?season=' + S + '&season_type=regular&type=base&' + q + '&per_page=100')).forEach(x => { SA[x.player.id] = x.stats; }); }
    catch (e) { L('season avg err ' + e); }
  }
  return SA;
}

// ---- 1. Today's games
const games = (await bdl('/v1/games?dates[]=' + D + '&per_page=100')).data;
L('games ' + games.length);

// ---- Evening refresh: update tonight's lineups and injuries in the existing day file, then stop
if (process.env.NBA_REFRESH === '1') {
  const f = 'data/nba-' + D + '.json';
  if (!existsSync(f)) { L('refresh: ' + f + ' not built yet, nothing to do'); process.exit(0); }
  const raw = readFileSync(f, 'utf8'), out = JSON.parse(raw);
  // keep the midday board as it was before this refresh, so games that tip before the refresh lands can be graded on it
  const pf = 'data/nba-' + D + '-pre.json'; if (!existsSync(pf)) writeFileSync(pf, raw);
  const RO = await getRO(games), INJ = await getINJ();
  out.players.forEach(p => { const r = RO[p.t]; if (r) p.ro = [r.ids.has(p.id) ? 1 : 0, r.st]; if (INJ) p.inj = INJ[p.id] || null; });
  // a projected starter who isn't in the midday file (back from a long absence): add him from the box-score cache
  try {
    const cache = JSON.parse(readFileSync('data/nba-logs.json', 'utf8')), have = new Set(out.players.map(p => p.id));
    const teams = new Set(games.flatMap(g => [g.home_team.abbreviation, g.visitor_team.abbreviation]));
    const add = Object.entries(RO).flatMap(([t, r]) => [...r.ids].filter(id => !have.has(id)).map(id => lateRows(cache, id, teams)).filter(x => x && x.team === t));
    if (add.length) {
      const SA = await seasonAvgs(add.map(x => x.pid)), sf = (gid, pid) => { const s = (cache.starters || {})[gid]; return s && s.length ? (s.includes(pid) ? 1 : 0) : null; };
      add.forEach(x => { const nm = cache.players[x.pid] || ['?', ''], sa = SA[x.pid], r = RO[x.team];
        out.players.push({ id: x.pid, n: nm[0], t: x.team, pos: nm[1], inj: INJ ? INJ[x.pid] || null : null, ro: [1, r.st], ret: 1,
          sa: sa ? [sa.gp || 0, +(sa.min || 0), +(sa.pts || 0), +(sa.reb || 0), +(sa.ast || 0)] : null,
          g: x.rows.map(q => [q[0], q[4], q[5], q[6], q[7], q[8], q[9], sf(q[1], x.pid)]), pr: {}, fd: {} }); });
      L('refresh: added returning starters ' + add.map(x => (cache.players[x.pid] || ['?'])[0]).join(', '));
    }
  } catch (e) { L('refresh: returning-player check failed ' + e.message); }
  out.lineupsAt = new Date().toISOString(); out.meta.calls = (out.meta.calls || 0) + n;
  const s = JSON.stringify(out); writeFileSync('data/nba-latest.json', s); writeFileSync(f, s); writeFileSync('data/.date', D);
  L(`refresh done: ${D} · lineups for ${Object.keys(RO).length} teams · ${n} API calls`);
  process.exit(0);
}

// ---- 2. Box-score cache: rows [date, gameId, playerId, team, opp, home, min, pts, reb, ast, fg3m]
mkdirSync('data', { recursive: true });
const CP = 'data/nba-logs.json';
let cache = existsSync(CP) ? JSON.parse(readFileSync(CP, 'utf8')) : null;
if (!cache || cache.season !== S) cache = { season: S, through: null, rows: [], players: {} };
const WINDOW = +(process.env.NBA_BACKFILL_DAYS || 21);
let from = cache.through ? addDays(cache.through, 1) : addDays(D, -WINDOW);
const to = addDays(D, -1);
for (let d = from; d <= to; d = addDays(d, 1)) {
  const st = await all('/v1/stats?dates[]=' + d + '&per_page=100');
  let k = 0;
  for (const s of st) {
    const g = s.game || {}; if (g.postseason) continue;
    const m = mins(s.min); if (!(m > 0)) continue;
    const tid = s.team && s.team.id, home = g.home_team_id === tid ? 1 : 0;
    cache.players[s.player.id] = [s.player.first_name + ' ' + s.player.last_name, s.player.position || ''];
    cache.rows.push([d, g.id, s.player.id, s.team.abbreviation, null, home, Math.round(m * 10) / 10, s.pts || 0, s.reb || 0, s.ast || 0, s.fg3m || 0, tid, home ? g.visitor_team_id : g.home_team_id]);
    k++;
  }
  cache.through = d;
  L('stats ' + d + ' rows ' + k);
}
// keep at most ~120 days of rows
const keepFrom = addDays(D, -120);
cache.rows = cache.rows.filter(r => r[0] >= keepFrom);
// dedupe by game+player
{ const seen = new Set(); cache.rows = cache.rows.filter(r => { const k = r[1] + ':' + r[2]; if (seen.has(k)) return false; seen.add(k); return true; }); }

// team id -> abbreviation map from games/stats
const tAbbr = {};
games.forEach(g => { tAbbr[g.home_team.id] = g.home_team.abbreviation; tAbbr[g.visitor_team.id] = g.visitor_team.abbreviation; });
cache.rows.forEach(r => { if (r[11]) tAbbr[r[11]] = r[3]; });
cache.rows.forEach(r => { r[4] = tAbbr[r[12]] || r[4]; });

// ---- 2b. Who started each recent game (Lineups endpoint, 2025-26 season on). cache.starters[gameId] = [player ids]; [] = no data
cache.starters = cache.starters || {};
{
  const recentIds = [...new Set(cache.rows.filter(r => r[0] >= addDays(D, -WINDOW) && r[0] < D).map(r => r[1]))];
  const need = recentIds.filter(id => !(id in cache.starters));
  const CAP = +(process.env.NBA_LINEUP_CALLS || 40), n0 = n;
  for (let i = 0; i < need.length && n - n0 < CAP; i += 3) {
    const ids = need.slice(i, i + 3);
    try {
      const ls = await all('/v1/lineups?' + ids.map(id => 'game_ids[]=' + id).join('&') + '&per_page=100');
      ids.forEach(id => { cache.starters[id] = []; });
      ls.forEach(x => { if (x.starter && x.player && cache.starters[x.game_id]) cache.starters[x.game_id].push(x.player.id); });
    } catch (e) { L('lineups err ' + e); break; }
  }
  const keep = new Set(cache.rows.map(r => String(r[1])));
  Object.keys(cache.starters).forEach(k => { if (!keep.has(k)) delete cache.starters[k]; });
  L('starter history: ' + recentIds.filter(id => (cache.starters[id] || []).length).length + '/' + recentIds.length + ' recent games, ' + (n - n0) + ' calls');
}
writeFileSync(CP, JSON.stringify(cache));

// ---- 2c. Grade finished slates against their box scores (scripts/grade-nba.mjs); the running record goes into today's file
let TRACK = null;
try { TRACK = (await import('./grade-nba.mjs')).gradeNBA(cache, D, L); }
catch (e) { L('NBA grading failed: ' + e.message); try { TRACK = JSON.parse(readFileSync('data/nba-track.json', 'utf8')); } catch (e2) { } }
const startFlag = (gid, pid) => { const s = cache.starters[gid]; return s && s.length ? (s.includes(pid) ? 1 : 0) : null; };

// ---- 3. Team context from the cached window: points scored/allowed and reb/ast allowed per game
const teamGames = {};
for (const r of cache.rows) {
  const k = r[1] + ':' + r[3];
  const t = teamGames[k] || (teamGames[k] = { team: r[3], opp: r[4], pts: 0, reb: 0, ast: 0, fg3m: 0 });
  t.pts += r[7]; t.reb += r[8]; t.ast += r[9]; t.fg3m += r[10];
}
const TS = {};
for (const t of Object.values(teamGames)) {
  const a = TS[t.team] || (TS[t.team] = { g: 0, pts: 0, reb: 0, ast: 0, ptsA: 0, rebA: 0, astA: 0, gA: 0 });
  a.g++; a.pts += t.pts; a.reb += t.reb; a.ast += t.ast;
  const o = TS[t.opp] || (TS[t.opp] = { g: 0, pts: 0, reb: 0, ast: 0, ptsA: 0, rebA: 0, astA: 0, gA: 0 });
  o.gA++; o.ptsA += t.pts; o.rebA += t.reb; o.astA += t.ast;
}
const lgT = { pts: 0, reb: 0, ast: 0, g: 0 };
Object.values(TS).forEach(a => { lgT.pts += a.pts; lgT.reb += a.reb; lgT.ast += a.ast; lgT.g += a.g; });
const lg = { pts: lgT.pts / lgT.g, reb: lgT.reb / lgT.g, ast: lgT.ast / lgT.g };

// ---- 4. Rosters for tonight: players who played for the team in the window (latest team wins)
const playing = new Set(games.flatMap(g => [g.home_team.abbreviation, g.visitor_team.abbreviation]));
const byP = {};
for (const r of cache.rows) (byP[r[2]] = byP[r[2]] || []).push(r);
const roster = [];
for (const [pid, rows] of Object.entries(byP)) {
  rows.sort((a, b) => a[0] < b[0] ? 1 : -1);
  const team = rows[0][3];
  if (!playing.has(team)) continue;
  const recent = rows.filter(r => r[0] >= addDays(D, -WINDOW));
  if (!recent.length) continue;
  roster.push({ pid: +pid, team, rows: rows.filter(r => r[3] === team).slice(0, 10) });
}
L('roster players ' + roster.length);

// ---- 4b. With/without minutes: for each regular (20+ min) on tonight's teams, how each teammate's minutes moved in team games
// he missed versus games he played (only games after he first played for the team; a teammate counts only in games he played).
function withWithout(rows, rosterTeam) {
  const tg = {};
  for (const r of rows) { const t = tg[r[3]] || (tg[r[3]] = {}); const g = t[r[1]] || (t[r[1]] = { d: r[0], m: {} }); if (r[6] > 0) g.m[r[2]] = r[6]; }
  const WW = {};
  for (const [team, gm] of Object.entries(tg)) {
    const gs = Object.values(gm).sort((a, b) => a.d < b.d ? -1 : 1);
    const pids = [...new Set(gs.flatMap(g => Object.keys(g.m)))];
    const res = {};
    for (const x of pids) {
      if (rosterTeam[x] !== team) continue;
      const first = gs.findIndex(g => g.m[x] != null), span = gs.slice(first);
      const withG = span.filter(g => g.m[x] != null), woG = span.filter(g => g.m[x] == null);
      if (withG.length < 3 || !woG.length) continue;
      if (withG.reduce((s, g) => s + g.m[x], 0) / withG.length < 20) continue;
      const d = {};
      for (const y of pids) {
        if (y === x || rosterTeam[y] !== team) continue;
        const a = withG.filter(g => g.m[y] != null), b = woG.filter(g => g.m[y] != null);
        if (a.length < 2 || !b.length) continue;
        const dl = b.reduce((s, g) => s + g.m[y], 0) / b.length - a.reduce((s, g) => s + g.m[y], 0) / a.length;
        if (Math.abs(dl) >= 1) d[y] = +dl.toFixed(1);
      }
      res[x] = [woG.length, withG.length, d];
    }
    if (Object.keys(res).length) WW[team] = res;
  }
  return WW;
}
const rosterTeam = {}; roster.forEach(p => { rosterTeam[p.pid] = p.team; });
const WW = withWithout(cache.rows.filter(r => r[0] < D), rosterTeam);
L('with/without entries ' + Object.values(WW).reduce((s, o) => s + Object.keys(o).length, 0));


// ---- 5. Season averages (base) for those players
const SA = {};
for (let i = 0; i < roster.length; i += 25) {
  const ids = roster.slice(i, i + 25).map(p => 'player_ids[]=' + p.pid).join('&');
  try { const j = await all('/v1/season_averages/general?season=' + S + '&season_type=regular&type=base&' + ids + '&per_page=100'); j.forEach(x => { SA[x.player.id] = x.stats; }); }
  catch (e) { L('season avg err ' + e); }
}
L('season averages ' + Object.keys(SA).length);

// ---- 6. Injuries and tonight's projected starters
const INJ = (await getINJ()) || {};
L('injuries ' + Object.keys(INJ).length);
const RO = await getRO(games);

// ---- 7. Game odds (consensus of pre-game prices)
let odds = [];
try { odds = await all('/v2/odds?dates[]=' + D + '&per_page=100'); } catch (e) { L('odds err ' + e); }
const G = games.map(g => {
  const st0 = Date.parse(g.datetime || g.status);
  const os = odds.filter(o => o.game_id === g.id && (!o.updated_at || !st0 || Date.parse(o.updated_at) < st0));
  const ph = [], tot = [], spr = [];
  os.forEach(o => {
    if (o.moneyline_home_odds && o.moneyline_away_odds) { const x = impl(o.moneyline_home_odds), y = impl(o.moneyline_away_odds); ph.push(x / (x + y)); }
    if (o.total_value) tot.push(+o.total_value);
    if (o.spread_home_value != null) spr.push(+o.spread_home_value);
  });
  return { id: g.id, t: g.datetime, s: g.status_state || '', h: g.home_team.abbreviation, a: g.visitor_team.abbreviation,
    hn: g.home_team.full_name, an: g.visitor_team.full_name, hs: g.home_team_score || 0, as: g.visitor_team_score || 0,
    ph: ph.length ? +med(ph).toFixed(3) : null, tot: tot.length ? med(tot) : null, spr: spr.length ? med(spr) : null, nb: os.length };
});
L('odds rows ' + odds.length);

// ---- 8. Player props: main over/under line per market, consensus no-margin chance, best prices
const PT = { points: 'pts', rebounds: 'reb', assists: 'ast', rebounds_assists: 'ra' };
const PR = {}, FD = {}; let liveDrop = 0, offDrop = 0;
// FanDuel's own line per market for the parlay builder: [line, over, under, no-margin over chance x1000], closest to even
const isFD = x => /fan\s*duel/i.test(String(x.vendor || x.sportsbook || ''));
for (const g of games) {
  const st0 = Date.parse(g.datetime || g.status);
  let pp = [];
  try { pp = (await bdl('/v2/odds/player_props?game_id=' + g.id)).data; } catch (e) { if (String(e).includes(' 401')) throw e; L('props err ' + g.id); }
  const pre = pp.filter(x => !x.updated_at || !st0 || Date.parse(x.updated_at) < st0); liveDrop += pp.length - pre.length;
  const by = {};
  pre.forEach(x => { const k = PT[x.prop_type]; if (!k || !x.market || x.market.type !== 'over_under' || x.market.over_odds == null || x.market.under_odds == null) return; ((by[x.player_id] = by[x.player_id] || {})[k] = by[x.player_id][k] || []).push(x); });
  for (const [pid, mk] of Object.entries(by)) {
    for (const [k, arr] of Object.entries(mk)) {
      const fx = arr.filter(isFD).map(x => { const a = impl(x.market.over_odds), b = impl(x.market.under_odds); return [+x.line_value, x.market.over_odds, x.market.under_odds, a / (a + b)]; })
        .sort((a, b) => Math.abs(a[3] - .5) - Math.abs(b[3] - .5));
      if (fx.length) (FD[pid] = FD[pid] || {})[k] = [fx[0][0], fx[0][1], fx[0][2], Math.round(fx[0][3] * 1000)];
      const lines = {};
      arr.forEach(x => { (lines[x.line_value] = lines[x.line_value] || []).push(x); });
      // main line: most books; ties -> closest to even
      let best = null;
      for (const [lv, xs] of Object.entries(lines)) {
        const fair = xs.map(x => { const a = impl(x.market.over_odds), b = impl(x.market.under_odds); return a / (a + b); });
        const m = med(fair); const kp = xs.filter((x, i) => Math.abs(fair[i] - m) <= .12); offDrop += xs.length - kp.length;
        const f = kp.map(x => { const a = impl(x.market.over_odds), b = impl(x.market.under_odds); return a / (a + b); });
        const sc = kp.length - Math.abs(m - .5);
        if (!best || sc > best.sc) best = { sc, line: +lv, p: f.reduce((s, v) => s + v, 0) / f.length, oO: Math.max(...kp.map(x => x.market.over_odds)), uO: Math.max(...kp.map(x => x.market.under_odds)), nb: kp.length };
      }
      if (best) (PR[pid] = PR[pid] || {})[k] = [best.line, best.oO, best.uO, Math.round(best.p * 1000), best.nb];
    }
  }
  L('props ' + g.id + ' ' + pp.length);
}
L('props dropped: live ' + liveDrop + ', off-market ' + offDrop);

// ---- 8b. Returning players (see lateRows): in tonight's projected lineup or with prop lines, but no game in the window
{
  const have = new Set(roster.map(p => p.pid)), want = new Set([...Object.keys(PR).map(Number), ...Object.values(RO).flatMap(r => [...r.ids])]);
  const add = [...want].filter(id => !have.has(id)).map(id => lateRows(cache, id, playing)).filter(Boolean);
  if (add.length) { Object.assign(SA, await seasonAvgs(add.map(x => x.pid))); roster.push(...add); }
  L('returning players added: ' + (add.map(x => (cache.players[x.pid] || ['?'])[0]).join(', ') || 'none'));
}

// ---- 9. Output
const players = roster.map(p => {
  const nm = cache.players[p.pid] || ['?', ''];
  const sa = SA[p.pid];
  return {
    id: p.pid, n: nm[0], t: p.team, pos: nm[1],
    inj: INJ[p.pid] || null,
    ro: RO[p.team] ? [RO[p.team].ids.has(p.pid) ? 1 : 0, RO[p.team].st] : null,
    sa: sa ? [sa.gp || 0, +(sa.min || 0), +(sa.pts || 0), +(sa.reb || 0), +(sa.ast || 0)] : null,
    g: p.rows.map(r => [r[0], r[4], r[5], r[6], r[7], r[8], r[9], startFlag(r[1], p.pid)]),
    pr: PR[p.pid] || {},
    fd: FD[p.pid] || {},
    ...(p.ret ? { ret: 1 } : {})
  };
}).filter(p => p.g.length);
const teams = {};
for (const t of playing) { const a = TS[t] || {}; teams[t] = { g: a.g || 0, pts: a.g ? +(a.pts / a.g).toFixed(1) : null, ptsA: a.gA ? +(a.ptsA / a.gA).toFixed(1) : null, rebA: a.gA ? +(a.rebA / a.gA).toFixed(1) : null, astA: a.gA ? +(a.astA / a.gA).toFixed(1) : null }; if (WW[t]) teams[t].ww = WW[t]; }
const out = { v: 1, sport: 'nba', date: D, gen: new Date().toISOString(), season: S, lg: { pts: +lg.pts.toFixed(1), reb: +lg.reb.toFixed(1), ast: +lg.ast.toFixed(1) },
  games: G, teams, players, track: TRACK, meta: { calls: n, liveDrop, offDrop, priced: players.filter(p => Object.keys(p.pr).length).length, fanduel: players.filter(p => Object.keys(p.fd).length).length, lineups: Object.keys(RO).length, window: [addDays(D, -WINDOW), to] } };
const s = JSON.stringify(out);
writeFileSync('data/nba-latest.json', s);
writeFileSync('data/nba-' + D + '.json', s);
L(`done: ${D} · ${G.length} games · ${players.length} players · ${out.meta.priced} with prop lines · ${n} API calls`);
