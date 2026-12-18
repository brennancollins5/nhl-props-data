// Builds the NHL Props Board data file (format v:2) for one slate date.
// Runs on GitHub Actions (Node 20+). Needs env BDL_KEY (Balldontlie API key).
// Optional env SLATE_DATE=YYYY-MM-DD (default: today in America/New_York).
// Writes data/latest.json and data/<date>.json. Games that have started keep today's earlier pre-game snapshot (see below).
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';

const K = process.env.BDL_KEY;
if (!K) { console.error('BDL_KEY secret is missing'); process.exit(1); }
const D = (process.env.SLATE_DATE || '').trim() ||
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const B = 'https://api.balldontlie.io/nhl/v1';
const L = m => console.log(new Date().toISOString().slice(11, 19), m);

const S = (+D.slice(5, 7) >= 9 ? +D.slice(0, 4) : +D.slice(0, 4) - 1), SS = '' + S + (S + 1);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GAP = +(process.env.BDL_GAP_MS || 12600); // 5 requests/min on the trial plan; lower on full GOAT
let n = 0, lastCall = 0;
async function bdl(p) {
  for (let t = 0; t < 6; t++) {
    const w = lastCall + GAP - Date.now(); if (w > 0) await sleep(w);
    lastCall = Date.now(); n++;
    const r = await fetch(B + p, { headers: { Authorization: K } });
    if (r.status === 429) { await sleep(15000); continue; }
    if (!r.ok) throw new Error(p + ' ' + r.status);
    return r.json();
  }
  throw new Error('429 ' + p);
}
async function bdlAll(p) { let out = [], c = null; do { const j = await bdl(p + (c ? '&cursor=' + c : '')); out = out.concat(j.data); c = j.meta && j.meta.next_cursor; } while (c); return out; }
const J = async u => { for (let t = 0; t < 4; t++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (nhl-props-board)' } }); if (r.ok) return r.json(); } catch (e) { } await sleep(1000 * (t + 1)); } throw new Error('nhl ' + u); };
async function pool(items, k, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: k }, async () => { while (i < items.length) { const j = i++; try { out[j] = await fn(items[j]); } catch (e) { out[j] = null; } } })); return out; }
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const impl = o => o > 0 ? 100 / (o + 100) : -o / (-o + 100);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const games = (await bdl('/games?dates[]=' + D + '&per_page=100')).data; L('games ' + games.length);
const abs = [...new Set(games.flatMap(g => [g.home_team.tricode, g.away_team.tricode]))];
const stand = (await J('https://api-web.nhle.com/v1/standings/now')).standings;
// Dec 18: the NHL stats API now rejects 'seasonId=X'; it wants the range form plus the same paging and sort settings NHL.com sends
const summ = (await J('https://api.nhle.com/stats/rest/en/team/summary?isAggregate=false&isGame=false&sort=' + encodeURIComponent('[{"property":"teamId","direction":"ASC"}]') + '&start=0&limit=50&cayenneExp=' + encodeURIComponent('gameTypeId=2 and seasonId<=' + SS + ' and seasonId>=' + SS))).data;
const T = {}; let lgG = 0, lgGP = 0, lgS = 0, lgSN = 0;
summ.forEach(s => { lgG += s.goalsFor; lgGP += s.gamesPlayed; lgS += s.shotsForPerGame * s.gamesPlayed; lgSN += s.gamesPlayed; });
const lg = { gpg: lgG / lgGP, spg: lgS / lgSN };
stand.forEach(s => {
  const ab = s.teamAbbrev.default; const su = summ.find(x => norm(x.teamFullName) === norm(s.teamName.default)) || {};
  T[ab] = { nm: s.teamName.default, gp: s.gamesPlayed, gf: s.goalFor, ga: s.goalAgainst, rec: s.wins + '-' + s.losses + '-' + s.otLosses, stk: (s.streakCode || '') + (s.streakCount || ''), sf: +(su.shotsForPerGame || lg.spg).toFixed(1), sa: +(su.shotsAgainstPerGame || lg.spg).toFixed(1) };
});
const CS = {}; await pool(abs, 6, async ab => { CS[ab] = await J('https://api-web.nhle.com/v1/club-stats/' + ab + '/now'); });
let svS = 0, svA = 0; Object.values(CS).forEach(c => c && c.goalies.forEach(g => { svS += g.saves; svA += g.shotsAgainst; })); lg.sv = svA ? svS / svA : 0.9;
L('club stats');
const lus = await bdlAll('/projected_lineups?dates[]=' + D + '&per_page=100'); L('lineups ' + lus.length);
const odds = await bdlAll('/odds?dates[]=' + D + '&per_page=100'); L('odds ' + odds.length);
// Props: drop prices updated at/after puck drop (live), then ignore off-market books (see one()).
const props = {}; let liveDrop = 0, offDrop = 0;
for (const g of games) {
  const st0 = Date.parse(g.start_time_utc);
  try { const all = (await bdl('/odds/player_props?game_id=' + g.id)).data; props[g.id] = all.filter(x => !x.updated_at || !st0 || Date.parse(x.updated_at) < st0); liveDrop += all.length - props[g.id].length; }
  catch (e) { if (String(e).includes(' 401')) throw e; props[g.id] = []; }
  L('props ' + g.id);
}
const tAb = {}; games.forEach(g => { tAb[g.home_team.id] = g.home_team.tricode; tAb[g.away_team.id] = g.away_team.tricode; });
const LU = {}; lus.forEach(l => { const ab = tAb[l.team_id]; if (!ab) return; if (!LU[ab] || l.updated_at > LU[ab].updated_at) LU[ab] = l; });
const P = [], bdlToIdx = {}, teamPl = {};
for (const ab of abs) {
  const c = CS[ab]; if (!c || !T[ab]) continue; const byN = {}, byL = {};
  c.skaters.forEach(p => { const fn = p.firstName.default + ' ' + p.lastName.default; byN[norm(fn)] = p; const l = norm(p.lastName.default); (byL[l] = byL[l] || []).push(p); });
  const find = name => { const k = norm(name); if (byN[k]) return byN[k]; const last = norm(String(name).split(' ').slice(1).join(' ')); return (byL[last] || []).length === 1 ? byL[last][0] : null; };
  const lu = LU[ab]; let slots = [];
  if (lu) { (lu.forwards || []).slice(0, 4).forEach((ln, i) => ln.forEach(x => slots.push([x, 'L' + (i + 1)]))); (lu.defense || []).slice(0, 3).forEach((ln, i) => ln.forEach(x => slots.push([x, 'D' + (i + 1)]))); }
  else {
    // no projected lineup yet: take a wider pool by ice time; after the game logs load, keep the skaters who dressed in the team's
    // most recent game (see below). Season ice-time leaders alone kept injured players: about 1 in 5 of those 18 sat (Nov 28-Dec 6)
    const sk = c.skaters.filter(p => p.gamesPlayed >= 3).sort((a, b) => b.avgTimeOnIcePerGame - a.avgTimeOnIcePerGame);
    sk.filter(p => p.positionCode !== 'D').slice(0, 18).forEach(p => slots.push([{ id: null, full_name: p.firstName.default + ' ' + p.lastName.default }, '']));
    sk.filter(p => p.positionCode === 'D').slice(0, 9).forEach(p => slots.push([{ id: null, full_name: p.firstName.default + ' ' + p.lastName.default }, '']));
  }
  teamPl[ab] = [];
  for (const [x, tag] of slots) {
    const s = find(x.full_name); if (!s) continue;
    const o = { ab, name: s.firstName.default + ' ' + s.lastName.default, nid: s.playerId, bid: x.id, pos: s.positionCode, line: tag, gp: s.gamesPlayed, g: s.goals, a: s.assists, sog: s.shots, toi: Math.round(s.avgTimeOnIcePerGame) };
    teamPl[ab].push(o); P.push(o); if (x.id) bdlToIdx[x.id] = o;
  }
  T[ab].out = lu ? (lu.injured || []).map(x => x.full_name).slice(0, 8) : [];
  T[ab].scr = lu ? (lu.scratched || []).map(x => x.full_name).slice(0, 5) : [];
  const gl = lu && lu.goalies && lu.goalies[0];
  if (gl) {
    const gs = c.goalies.find(g => norm(g.firstName.default + ' ' + g.lastName.default) === norm(gl.full_name)) || c.goalies.find(g => norm(g.lastName.default) === norm(gl.full_name.split(' ').slice(-1)[0]));
    T[ab].gl = [gl.full_name, gs ? +gs.savePercentage.toFixed(3) : 0, gs ? gs.gamesPlayed : 0, gs ? +gs.goalsAgainstAverage.toFixed(2) : 0];
  }
  T[ab].lu = lu ? 1 : 0;
}
L('players ' + P.length);
await pool(P, 8, async p => {
  const j = await J('https://api-web.nhle.com/v1/player/' + p.nid + '/game-log/' + SS + '/2'); const gl = (j.gameLog || []); const l = gl.slice(0, 10);
  p.n10 = l.length; p.g10 = l.reduce((s, x) => s + x.goals, 0); p.a10 = l.reduce((s, x) => s + x.assists, 0); p.s10 = l.reduce((s, x) => s + x.shots, 0);
  p.toi10 = l.length ? Math.round(l.reduce((s, x) => { const q = x.toi.split(':'); return s + (+q[0]) * 60 + (+q[1]); }, 0) / l.length) : p.toi;
  p.f = l.slice().reverse().map(x => (x.goals > 0 ? 'g' : x.assists > 0 ? 'a' : '-')).join(''); p.lastGame = gl[0] && gl[0].gameId; p.lastDate = gl[0] && gl[0].gameDate;
  const pv = gl.find(x => x.gameDate < D); p.prev = pv ? pv.gameDate : null;
});
L('logs');
// Teams without a projected lineup: 12 forwards and 6 defencemen from those who dressed in the team's latest game (by ice time),
// topped up by ice time only if that game has fewer. Skaters who missed it (usually injured or scratched) drop off the board.
for (const ab of abs) {
  if (!T[ab] || T[ab].lu || !teamPl[ab] || !teamPl[ab].length) continue;
  const pl = teamPl[ab], last = pl.reduce((m, p) => p.lastDate && p.lastDate < D && p.lastDate > m ? p.lastDate : m, '');
  const pick = (grp, n) => { const a = pl.filter(p => (p.pos === 'D') === (grp === 'D')), byT = (x, y) => y.toi - x.toi;
    const dressed = a.filter(p => last && p.lastDate === last).sort(byT), rest = a.filter(p => !dressed.includes(p)).sort(byT);
    return [...dressed, ...rest].slice(0, n); };
  const keep = new Set([...pick('F', 12), ...pick('D', 6)]), drop = pl.filter(p => !keep.has(p));
  drop.forEach(p => { P.splice(P.indexOf(p), 1); if (p.bid) delete bdlToIdx[p.bid]; });
  teamPl[ab] = pl.filter(p => keep.has(p));
  if (drop.some(p => p.lastDate !== last)) L(ab + ': no lineup, dropped ' + drop.filter(p => p.lastDate !== last).map(p => p.name).join(', ') + ' (not in last game)');
}
// Back-to-back: most of a team's listed skaters played yesterday.
const Y = new Date(Date.parse(D + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
abs.forEach(ab => { const pl = teamPl[ab] || []; if (T[ab]) T[ab].b2b = pl.length && pl.filter(p => p.prev === Y).length * 2 > pl.length ? 1 : 0; });
L('b2b ' + (abs.filter(ab => T[ab] && T[ab].b2b).join(',') || 'none'));
const shiftCache = {};
for (const ab of abs) {
  const pl = teamPl[ab] || []; const gid = pl.map(p => p.lastGame).filter(Boolean).sort().pop(); if (!gid) continue;
  try {
    const sh = shiftCache[gid] || (shiftCache[gid] = (await J('https://api.nhle.com/stats/rest/en/shiftcharts?cayenneExp=gameId=' + gid)).data.filter(s => s.typeCode === 517 && s.startTime && s.endTime));
    const sec = s => { const q = s.split(':'); return +q[0] * 60 + +q[1]; }; const byNid = {}; pl.forEach(p => byNid[p.nid] = p);
    const them = {}, allUs = {};
    sh.forEach(s => {
      const a = (s.period - 1) * 1200 + sec(s.startTime), b = (s.period - 1) * 1200 + sec(s.endTime);
      if (s.teamAbbrev === ab) { for (let x = a; x < b; x++) (allUs[x] = allUs[x] || new Set()).add(s.playerId); } else { for (let x = a; x < b; x++) them[x] = (them[x] || 0) + 1; }
    });
    const ppT = {}, pp = {};
    Object.entries(allUs).forEach(([x, set]) => {
      const o = (them[x] || 0) - 1; const u = [...set]; const sk = u.length - 1;
      if (!(sk === 5 && o === 4)) return; const mine = u.filter(i => byNid[i]); mine.forEach(i => ppT[i] = (ppT[i] || 0) + 1);
      for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) { pp[mine[i] + '-' + mine[j]] = (pp[mine[i] + '-' + mine[j]] || 0) + 1; pp[mine[j] + '-' + mine[i]] = (pp[mine[j] + '-' + mine[i]] || 0) + 1; }
    });
    const ids = Object.keys(ppT).map(Number).sort((a, b) => ppT[b] - ppT[a]); let u = 0;
    while (ids.length >= 5 && u < 2) {
      u++; const g = [ids.shift()];
      while (g.length < 5 && ids.length) { ids.sort((x, y) => g.reduce((t, m) => t + (pp[m + '-' + y] || 0), 0) - g.reduce((t, m) => t + (pp[m + '-' + x] || 0), 0)); g.push(ids.shift()); }
      g.forEach(i => { if (byNid[i] && ppT[i] >= 30) byNid[i].pp = u; }); ids.sort((a, b) => ppT[b] - ppT[a]);
    }
    pl.forEach(p => p.ppt = Math.round(ppT[p.nid] || 0));
  } catch (e) { L('pp err ' + ab); }
}
const G = [];
for (const g of games) {
  const h = g.home_team.tricode, a = g.away_team.tricode; const os = odds.filter(o => o.game_id === g.id);
  let ph = [], tot = [];
  os.forEach(o => {
    if (o.moneyline_home_odds && o.moneyline_away_odds) { const x = impl(o.moneyline_home_odds), y = impl(o.moneyline_away_odds); ph.push(x / (x + y)); }
    if (o.total_value && o.total_over_odds && o.total_under_odds) { const x = impl(o.total_over_odds), y = impl(o.total_under_odds); tot.push(+o.total_value + (x / (x + y) - .5) * 2.5); }
  });
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; const pH = avg(ph), E = avg(tot);
  let hx, ax;
  if (pH != null && E != null) { const sh = .5 + (pH - .5) * .55; hx = E * sh; ax = E * (1 - sh); }
  else { hx = (T[h].gf / T[h].gp) * clamp((T[a].ga / T[a].gp) / lg.gpg, .8, 1.25) * 1.03; ax = (T[a].gf / T[a].gp) * clamp((T[h].ga / T[h].gp) / lg.gpg, .8, 1.25) * .97; }
  G.push({ id: g.id, t: g.start_time_utc, s: g.status_state, h, a, hs: g.home_score, as: g.away_score, ph: pH != null ? +pH.toFixed(3) : null, tot: E != null ? +E.toFixed(2) : null, hx: +hx.toFixed(2), ax: +ax.toFixed(2), nb: os.length });
}
// Best price + books' chance for one player/market. A book whose no-margin chance is more than
// 25% off the consensus (median of 3+ books, or the higher of 2) is ignored for both.
const one = (list) => {
  const v = [];
  list.forEach(x => {
    const m = x.market || {};
    if (m.type === 'milestone' && m.odds != null) v.push([m.odds, impl(m.odds) / 1.07]);
    else if (m.type === 'over_under' && m.over_odds != null) {
      if (m.under_odds != null) { const a = impl(m.over_odds), b = impl(m.under_odds); v.push([m.over_odds, a / (a + b)]); }
      else v.push([m.over_odds, impl(m.over_odds) / 1.07]);
    }
  });
  if (!v.length) return null;
  const fsS = v.map(z => z[1]).sort((a, b) => a - b); const ref = v.length >= 3 ? fsS[Math.floor(fsS.length / 2)] : fsS[fsS.length - 1];
  const kp = v.filter(z => z[1] >= .75 * ref && z[1] <= ref / .75); offDrop += v.length - kp.length;
  return [Math.max(...kp.map(z => z[0])), Math.round(1000 * kp.reduce((s, z) => s + z[1], 0) / kp.length), kp.length];
};
// FanDuel's own prices for the parlay builder (vendor "fanduel"): N+ threshold, its price, and its chance
// (two-way: margin removed; one-way: price chance / 1.07, as for the consensus)
const isFD = x => /fan\s*duel/i.test(String(x.vendor || x.sportsbook || ''));
const fdO = x => { const m = x.market || {}; return m.type === 'milestone' ? m.odds : m.over_odds; };
const fdF = x => { const m = x.market || {}; if (m.type === 'over_under' && m.over_odds != null && m.under_odds != null) { const a = impl(m.over_odds), b = impl(m.under_odds); return a / (a + b); } const o = fdO(x); return o != null ? impl(o) / 1.07 : null; };
const thr = x => (x.market && x.market.type === 'milestone') ? Math.round(+x.line_value) : Math.floor(+x.line_value) + 1;
let fdN = 0;
for (const g of games) {
  const pr = props[g.id] || []; const by = {};
  pr.forEach(x => { const o = bdlToIdx[x.player_id]; if (!o) return; (by[x.player_id + '|' + x.prop_type] = by[x.player_id + '|' + x.prop_type] || []).push(x); });
  Object.entries(by).forEach(([k, arr]) => {
    const o = bdlToIdx[k.split('|')[0]], t = k.split('|')[1];
    const fd = arr.filter(x => isFD(x) && fdO(x) != null), at = n => { const f = fd.find(x => thr(x) === n); return f ? fdO(f) : 0; };
    if (fd.length) fdN++;
    if (t === 'anytime_goal') { if (fd[0]) o.fdG = fdO(fd[0]); }
    else if (t === 'points') { o.fdP = at(1); o.fd2 = at(2); }
    else if (t === 'assists') o.fdA = at(1);
    else if (t === 'shots_on_goal') { let b = null; fd.forEach(x => { const f = fdF(x); if (f != null && (!b || Math.abs(f - .5) < Math.abs(b[2] - .5))) b = [thr(x), fdO(x), f]; }); if (b) o.fdS = [b[0], b[1], Math.round(b[2] * 1000)]; }
    if (t === 'anytime_goal') { const r = one(arr); if (r) o.agB = r; }
    else if (t === 'points' || t === 'assists') {
      const r = one(arr.filter(x => +x.line_value === 0.5 || (x.market && x.market.type === 'milestone' && +x.line_value <= 1))); if (r) o[t === 'points' ? 'ptB' : 'asB'] = r;
      if (t === 'points') { const r2 = one(arr.filter(x => (x.market && x.market.type === 'over_under' && +x.line_value === 1.5) || (x.market && x.market.type === 'milestone' && +x.line_value > 1 && +x.line_value <= 2))); if (r2) o.p2B = r2; }
    }
    else if (t === 'shots_on_goal') {
      const lines = [...new Set(arr.map(x => +x.line_value))]; let bestL = null, bd = 9;
      lines.forEach(Lv => { const r = one(arr.filter(x => +x.line_value === Lv)); if (!r) return; const d = Math.abs(r[1] / 1000 - .5) - r[2] * 0.01; if (d < bd) { bd = d; bestL = [Lv, ...r]; } });
      if (bestL) o.sgB = bestL;
    }
  });
}
L('props parsed; props dropped: live ' + liveDrop + ', off-market ' + offDrop + '; FanDuel player-markets ' + fdN);
const cols = 'name,team,pos,line,pp,gp,g,a,sog,toi,n10,g10,a10,s10,toi10,form,agO,agF,ptO,ptF,asO,asF,sgL,sgO,sgF,ppt,p2O,p2F,fdG,fdP,fdA,fd2,fdSK,fdSO,fdSF,nid';
const rows = P.map(p => [p.name, p.ab, p.pos, p.line, p.pp || 0, p.gp, p.g, p.a, p.sog, p.toi, p.n10 || 0, p.g10 || 0, p.a10 || 0, p.s10 || 0, p.toi10 || p.toi, p.f || '',
  p.agB ? p.agB[0] : 0, p.agB ? p.agB[1] : 0, p.ptB ? p.ptB[0] : 0, p.ptB ? p.ptB[1] : 0, p.asB ? p.asB[0] : 0, p.asB ? p.asB[1] : 0, p.sgB ? p.sgB[0] : 0, p.sgB ? p.sgB[1] : 0, p.sgB ? p.sgB[2] : 0, p.ppt || 0, p.p2B ? p.p2B[0] : 0, p.p2B ? p.p2B[1] : 0,
  p.fdG || 0, p.fdP || 0, p.fdA || 0, p.fd2 || 0, p.fdS ? p.fdS[0] : 0, p.fdS ? p.fdS[1] : 0, p.fdS ? p.fdS[2] : 0, p.nid || 0]);
const pri = {};
['F', 'D'].forEach(k => { const a = P.filter(p => (p.pos === 'D') === (k === 'D')), gp = a.reduce((s, p) => s + p.gp, 0) || 1; pri[k] = [+(a.reduce((s, p) => s + p.g, 0) / gp).toFixed(4), +(a.reduce((s, p) => s + p.a, 0) / gp).toFixed(4), +(a.reduce((s, p) => s + p.sog, 0) / gp).toFixed(3)]; });
const tOut = {}; abs.forEach(ab => { if (T[ab]) tOut[ab] = T[ab]; });
const out = { v: 2, date: D, gen: new Date().toISOString(), lg: { gpg: +lg.gpg.toFixed(3), spg: +lg.spg.toFixed(2), sv: +lg.sv.toFixed(3), pri }, games: G, teams: tOut, cols, players: rows,
  meta: { calls: n, liveDrop, offDrop, priced: P.filter(p => p.agB || p.ptB || p.sgB).length, fanduel: P.filter(p => p.fdG || p.fdP || p.fdA || p.fd2 || p.fdS).length } };
// Lock games that have started to today's earlier pre-game snapshot: after puck drop the game odds turn live while prop
// prices stop at puck drop, which fakes big edges, and the board's order would reshuffle mid-game. Score and status still update;
// lk = 1 marks a snapshot taken before puck drop (grade.mjs only grades those).
try {
  const prev = JSON.parse(readFileSync('data/' + D + '.json', 'utf8'));
  if (prev.v === 2 && prev.date === D) {
    const pc = prev.cols.split(','), nc = cols.split(','), pT = pc.indexOf('team'), locked = [];
    const remap = r => nc.map(c => { const j = pc.indexOf(c); return j < 0 ? 0 : r[j]; });
    out.games = out.games.map(g => {
      const o = prev.games.find(x => x.id === g.id);
      if (!o || (g.s === 'scheduled' && Date.parse(g.t) > Date.now())) return g;
      locked.push(g.a + '@' + g.h); const tm = [g.h, g.a];
      out.players = out.players.filter(r => !tm.includes(r[1])).concat(prev.players.filter(r => tm.includes(r[pT])).map(remap));
      tm.forEach(t => { if (prev.teams[t]) out.teams[t] = prev.teams[t]; });
      return { ...o, s: g.s, hs: g.hs, as: g.as, lk: o.s === 'scheduled' || o.lk ? 1 : 0 };
    });
    if (locked.length) { out.meta.locked = locked; L('kept the pre-game snapshot for started games: ' + locked.join(', ')); }
  }
} catch (e) { /* first run of the day */ }
// running grading totals from grade.mjs, shown in the board's Track record
try { out.track = JSON.parse(readFileSync('data/track.json', 'utf8')); } catch (e) { }
mkdirSync('data', { recursive: true });
const s = JSON.stringify(out);
writeFileSync('data/latest.json', s);
writeFileSync('data/' + D + '.json', s);
writeFileSync('data/.date', D);
L(`done: ${D} · ${G.length} games · ${P.length} skaters · ${out.meta.priced} with book prices · ${n} API calls`);
