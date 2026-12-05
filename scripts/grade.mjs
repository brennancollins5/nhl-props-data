// Grades finished NHL slates against the board's forecasts.
// For each dated pre-game file (data/YYYY-MM-DD.json) before today (Eastern) with no data/graded/<date>.json yet,
// pulls final box scores from the NHL, runs the board's model (scripts/model.mjs) on that file and records how the
// forecasts, Value tags and game-level forecasts (Box scores tab) did. Only games captured before puck drop are graded. Running totals go to data/track.json,
// which fetch.mjs copies into data.json so the board's Track record updates itself.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { model, VALUE } from './model.mjs';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const L = m => console.log(new Date().toISOString().slice(11, 19), m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = async u => { for (let t = 0; t < 4; t++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (nhl-props-board)' } }); if (r.ok) return r.json(); } catch (e) { } await sleep(1000 * (t + 1)); } throw new Error('nhl ' + u); };
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const dec = o => o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o);
const ll = (p, y) => { p = Math.min(.999, Math.max(.001, p)); return -Math.log(y ? p : 1 - p); };
const MARKETS = ['goal', 'point', 'assist', 'pp2', 'sog'];
const blank = () => ({ n: 0, hits: 0, sumB: 0, sumM: 0, sumF: 0, llB: 0, llM: 0, llF: 0, vn: 0, vh: 0, vp: 0 });
// game level: team goals/shots misses, favourite record, overtime forecast (same maths as the board's Box scores tab)
const blankT = () => ({ games: 0, gErr: 0, gBase: 0, sN: 0, sErr: 0, shPred: 0, shAct: 0, decided: 0, fav: 0, brW: 0, ot: 0, otPred: 0, brOT: 0 });
const pois = (l, k) => { let t = Math.exp(-l); for (let i = 1; i <= k; i++) t *= l / i; return t; };
const tieP = (la, lh) => { let z = 0, t = 0; for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { const p = pois(la * .95, i) * pois(lh * .95, j) * (i === j ? 1.35 : 1); z += p; if (i === j) t += p; } return t / z; };
const needsTeams = f => { try { const g = JSON.parse(readFileSync(f, 'utf8')); return g.games > 0 && !g.teams; } catch (e) { return true; } };

mkdirSync('data/graded', { recursive: true });
const dates = readdirSync('data').map(f => (f.match(/^(\d{4}-\d{2}-\d{2})\.json$/) || [])[1])
  .filter(d => d && d < today && (!existsSync('data/graded/' + d + '.json') || needsTeams('data/graded/' + d + '.json'))).sort().slice(-10);
if (!dates.length) L('nothing new to grade');

for (const D of dates) {
  try {
    const d = JSON.parse(readFileSync('data/' + D + '.json', 'utf8'));
    // games captured before puck drop: still scheduled when the file was written, or locked to an earlier pre-game snapshot
    const pre = (d.v === 2 && d.games ? d.games : []).filter(g => g.s === 'scheduled' || g.lk);
    if (!pre.length) { writeFileSync('data/graded/' + D + '.json', JSON.stringify({ date: D, games: 0, skipped: 'no pre-game games' })); continue; }
    const want = new Set(pre.map(g => g.a + '@' + g.h));
    const sc = await J('https://api-web.nhle.com/v1/score/' + D);
    const fin = (sc.games || []).filter(g => want.has(g.awayTeam.abbrev + '@' + g.homeTeam.abbrev) && ['OFF', 'FINAL'].includes(g.gameState));
    if (fin.length < want.size && Date.parse(today) - Date.parse(D) < 3 * 864e5) { L(D + ': ' + fin.length + '/' + want.size + ' games final, will try later'); continue; }
    // box scores: who played, with goals, assists and shots
    const box = {}, played = new Set();
    for (const g of fin) {
      const b = await J('https://api-web.nhle.com/v1/gamecenter/' + g.id + '/boxscore');
      for (const side of ['awayTeam', 'homeTeam']) {
        const ab = b[side].abbrev, st = (b.playerByGameStats || {})[side] || {}; played.add(ab);
        [...(st.forwards || []), ...(st.defense || [])].forEach(x => {
          const r = { g: x.goals || 0, a: x.assists || 0, s: x.sog ?? x.shots ?? 0 };
          box[ab + '|id|' + x.playerId] = r;
          const w = ((x.name && x.name.default) || '').split(' '), k = ab + '|nm|' + norm(w[0]).slice(0, 1) + '|' + norm(w.slice(1).join(' '));
          box[k] = box[k] ? 'dup' : r;
        });
      }
    }
    const P = model(d), iN = d.cols.split(',').indexOf('nid');
    const find = (p, i) => {
      const nid = iN >= 0 ? d.players[i][iN] : 0;
      if (nid && box[p.team + '|id|' + nid]) return box[p.team + '|id|' + nid];
      const w = p.name.split(' '), ini = norm(w[0]).slice(0, 1);
      for (const last of [norm(w.slice(1).join(' ')), norm(w[w.length - 1])]) { const r = box[p.team + '|nm|' + ini + '|' + last]; if (r && r !== 'dup') return r; }
      return null;
    };
    const M = {}; MARKETS.forEach(k => M[k] = blank());
    const rows = []; let notInBox = 0;
    P.forEach((p, i) => {
      if (!played.has(p.team)) return;
      const r = find(p, i); if (!r) { notInBox++; return; }   // scratched (books void those bets) or a name we couldn't match
      rows.push([p.name, p.team, r.g, r.a, r.s]);
      const sk = p.sgO ? Math.floor(p.sgL) + 1 : 0;
      const mk = {
        goal: [p.agO && !p.agX ? p.agO : 0, p.pG, p.bG, p.fG, r.g > 0],
        point: [p.ptO, p.pP, p.bP, p.fP, r.g + r.a > 0],
        assist: [p.asO, p.pA, p.bA, p.fA, r.a > 0],
        pp2: [p.p2O, p.p2, p.b2, p.f2, r.g + r.a >= 2],
        sog: [p.sgO, p.sL, p.bS, p.sL != null && p.bS != null ? .75 * p.sL + .25 * p.bS : null, sk > 0 && r.s >= sk]
      };
      for (const [k, [o, m, b, f, hit]] of Object.entries(mk)) {
        if (!o || m == null || b == null || f == null) continue;
        const t = M[k], y = hit ? 1 : 0;
        t.n++; t.hits += y; t.sumB += b; t.sumM += m; t.sumF += f; t.llB += ll(b, y); t.llM += ll(m, y); t.llF += ll(f, y);
        if (VALUE[k] != null && m - b >= VALUE[k] && m >= .1) { t.vn++; t.vh += y; t.vp += y ? dec(o) - 1 : -1; }
      }
    });
    MARKETS.forEach(k => Object.keys(M[k]).forEach(z => M[k][z] = +M[k][z].toFixed(4)));
    const TM = blankT(), lgg = (d.lg && d.lg.gpg) || 3;
    for (const ng of fin) {
      const g = d.games.find(x => x.a === ng.awayTeam.abbrev && x.h === ng.homeTeam.abbrev), as = ng.awayTeam.score, hs = ng.homeTeam.score;
      if (!g || as == null || hs == null) continue;
      TM.games++; TM.gErr += Math.abs(g.ax - as) + Math.abs(g.hx - hs); TM.gBase += Math.abs(lgg - as) + Math.abs(lgg - hs);
      if (ng.awayTeam.sog != null && ng.homeTeam.sog != null) { const xs = t => P.filter(p => p.team === t).reduce((s, p) => s + p.ls, 0), pa = xs(g.a), ph = xs(g.h);
        TM.sN += 2; TM.sErr += Math.abs(pa - ng.awayTeam.sog) + Math.abs(ph - ng.homeTeam.sog); TM.shPred += pa + ph; TM.shAct += ng.awayTeam.sog + ng.homeTeam.sog; }
      if (g.ph != null) { const hw = hs > as ? 1 : 0; TM.decided++; TM.fav += (g.ph >= .5) === (hw === 1) ? 1 : 0; TM.brW += (g.ph - hw) ** 2; }
      const ot = ng.gameOutcome && ng.gameOutcome.lastPeriodType && ng.gameOutcome.lastPeriodType !== 'REG' ? 1 : 0, tp = tieP(g.ax, g.hx);
      TM.ot += ot; TM.otPred += tp; TM.brOT += (tp - ot) ** 2;
    }
    Object.keys(TM).forEach(z => TM[z] = +TM[z].toFixed(4));
    writeFileSync('data/graded/' + D + '.json', JSON.stringify({ date: D, games: fin.length, skaters: rows.length, notInBox, markets: M, teams: TM, players: rows }));
    L(D + ': graded ' + fin.length + ' games, ' + rows.length + ' skaters (' + notInBox + ' not in box scores)');
  } catch (e) { L(D + ': grading failed, will retry next run: ' + e.message); }
}

// running totals for the board
const T = { updated: new Date().toISOString(), days: [], games: 0, skaters: 0, value: VALUE, markets: {}, teams: blankT() };
MARKETS.forEach(k => T.markets[k] = blank());
readdirSync('data/graded').filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().forEach(f => {
  const g = JSON.parse(readFileSync('data/graded/' + f, 'utf8')); if (!g.markets || !g.games) return;
  T.days.push(g.date); T.games += g.games; T.skaters += g.skaters;
  MARKETS.forEach(k => { const a = T.markets[k], b = g.markets[k] || {}; Object.keys(a).forEach(z => a[z] += b[z] || 0); });
  if (g.teams) Object.keys(T.teams).forEach(z => T.teams[z] += g.teams[z] || 0);
});
Object.keys(T.teams).forEach(z => T.teams[z] = +T.teams[z].toFixed(4));
MARKETS.forEach(k => Object.keys(T.markets[k]).forEach(z => T.markets[k][z] = +T.markets[k][z].toFixed(4)));
writeFileSync('data/track.json', JSON.stringify(T));
L('track: ' + T.days.length + ' days, ' + T.games + ' games, ' + T.skaters + ' skater-games');
