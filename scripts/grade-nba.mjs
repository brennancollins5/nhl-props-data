// Grades finished NBA slates against the board's forecasts. Called by nba.mjs after it updates the box-score cache.
// For each day file data/nba-YYYY-MM-DD.json before today with no data/graded/nba-<date>.json yet, and once the cache holds that
// date's box scores, runs the board's NBA model (scripts/nba-model.mjs, generated from the page) on the file and records how the
// forecasts, Value tags and minutes did. Players who didn't play are void, like the books. Games that tipped before the evening
// lineup refresh are graded from the midday copy (data/nba-<date>-pre.json) when there is one, so no game is graded on lineups
// posted after tip-off. Running totals go to data/nba-track.json, which nba.mjs copies into each day file as "track".
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { model } from './nba-model.mjs';

const MK = ['pts', 'reb', 'ast', 'ra'];
const ll = (p, y) => { p = Math.min(.995, Math.max(.005, p)); return -Math.log(y ? p : 1 - p); };
const dec = o => o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o);
const blank = () => ({ n: 0, hits: 0, sumB: 0, sumM: 0, sumF: 0, llB: 0, llM: 0, llF: 0, vn: 0, vh: 0, vp: 0 });
const val = (r, m) => m === 'pts' ? r[7] : m === 'reb' ? r[8] : m === 'ast' ? r[9] : r[8] + r[9];
// Value tag as on the board: forecast at least 4 points past the books, 2+ books, no injury tag, a starter tonight
const isVal = (x, p) => x.edge != null && x.edge >= .04 && x.nb >= 2 && !p.st && p.role === 'S';

function gradeFile(d, box, keep) {
  const M = {}; MK.forEach(k => M[k] = blank()); const mins = { n: 0, err: 0, bias: 0 }; const rows = [];
  const teamsPlayed = new Set(Object.values(box).map(r => r[3]));
  model(d).forEach(p => {
    if (!keep(p) || !teamsPlayed.has(p.t) || p.out) return;
    const r = box[p.id]; if (!r || !(r[6] > 0)) return;            // didn't play: void
    mins.n++; mins.err += Math.abs(r[6] - p.mExp); mins.bias += r[6] - p.mExp;
    rows.push([p.id, p.n, p.t, +p.mExp.toFixed(1), r[6], r[7], r[8], r[9]]);
    for (const k of MK) {
      const x = p.mk[k]; if (!x || x.line == null || x.bp == null || x.pm == null) continue;
      const v = val(r, k); if (v === x.line) continue;              // push
      const y = v > x.line ? 1 : 0, t = M[k];
      t.n++; t.hits += y; t.sumB += x.bp; t.sumM += x.pm; t.sumF += x.po; t.llB += ll(x.bp, y); t.llM += ll(x.pm, y); t.llF += ll(x.po, y);
      if (isVal(x, p)) { const win = x.side === 'O' ? y : 1 - y, o = x.side === 'O' ? x.oO : x.uO; if (o) { t.vn++; t.vh += win; t.vp += win ? dec(o) - 1 : -1; } }
    }
  });
  MK.forEach(k => Object.keys(M[k]).forEach(z => M[k][z] = +M[k][z].toFixed(4)));
  ['err', 'bias'].forEach(z => mins[z] = +mins[z].toFixed(2));
  return { markets: M, minutes: mins, players: rows };
}

export function gradeNBA(cache, today, log = console.log) {
  mkdirSync('data/graded', { recursive: true });
  const byDate = {};
  for (const r of cache.rows) (byDate[r[0]] = byDate[r[0]] || {})[r[2]] = r;
  const dates = readdirSync('data').map(f => (f.match(/^nba-(\d{4}-\d{2}-\d{2})\.json$/) || [])[1])
    .filter(D => D && D < today && cache.through && D <= cache.through && !existsSync('data/graded/nba-' + D + '.json')).sort();
  for (const D of dates) {
    try {
      const d = JSON.parse(readFileSync('data/nba-' + D + '.json', 'utf8')), box = byDate[D] || {};
      const pf = 'data/nba-' + D + '-pre.json', pre = existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')) : null;
      const at = d.lineupsAt ? Date.parse(d.lineupsAt) : Infinity, gt = {};
      d.games.forEach(g => gt[g.id] = g.t ? Date.parse(g.t) : 0);
      const lateIds = new Set(d.games.filter(g => d.lineupsAt && gt[g.id] && gt[g.id] <= at).map(g => g.id));
      const main = gradeFile(d, box, p => !lateIds.has(p.game));
      // games that tipped before the evening refresh: grade the midday copy instead (or skip them if there is none)
      let early = null;
      if (lateIds.size && pre) early = gradeFile(pre, box, p => lateIds.has(p.game));
      const res = { date: D, games: d.games.length, early: lateIds.size, earlyFrom: lateIds.size ? (pre ? 'midday copy' : 'skipped, no midday copy') : null, ...main };
      if (early) { MK.forEach(k => Object.keys(res.markets[k]).forEach(z => res.markets[k][z] = +(res.markets[k][z] + early.markets[k][z]).toFixed(4)));
        ['n', 'err', 'bias'].forEach(z => res.minutes[z] = +(res.minutes[z] + early.minutes[z]).toFixed(2)); res.players.push(...early.players); }
      // the midday board on its own, for comparing the 1:30 PM and evening versions
      if (pre && d.lineupsAt) res.midday = gradeFile(pre, box, () => true).markets;
      writeFileSync('data/graded/nba-' + D + '.json', JSON.stringify(res));
      log(D + ': graded ' + res.minutes.n + ' NBA players');
    } catch (e) { log(D + ': NBA grading failed, will retry next run: ' + e.message); }
  }
  // running totals for the board
  const T = { days: [], markets: {}, minutes: { n: 0, err: 0, bias: 0 }, midday: { days: 0, markets: {} } };
  MK.forEach(k => { T.markets[k] = blank(); T.midday.markets[k] = blank(); });
  readdirSync('data/graded').filter(f => /^nba-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().forEach(f => {
    const g = JSON.parse(readFileSync('data/graded/' + f, 'utf8')); if (!g.markets) return; T.days.push(g.date);
    MK.forEach(k => Object.keys(T.markets[k]).forEach(z => T.markets[k][z] += g.markets[k][z] || 0));
    ['n', 'err', 'bias'].forEach(z => T.minutes[z] += g.minutes[z] || 0);
    if (g.midday) { T.midday.days++; MK.forEach(k => Object.keys(T.midday.markets[k]).forEach(z => T.midday.markets[k][z] += g.midday[k][z] || 0)); }
  });
  const r4 = o => Object.keys(o).forEach(z => o[z] = +o[z].toFixed(4));
  MK.forEach(k => { r4(T.markets[k]); r4(T.midday.markets[k]); }); r4(T.minutes);
  writeFileSync('data/nba-track.json', JSON.stringify(T));
  return T;
}
