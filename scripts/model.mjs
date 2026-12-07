// Copy of the NHL Props Board's model() from the board page (index.html), used by grade.mjs to score past slates.
// Keep it in sync when the page's model changes (last synced Dec 7, 2026: team-total stretch, goals-only power play, D goal share, 1.7 assists a goal, no shots haircut, new blends).
const SR=7,sP=(m,k)=>{const p=SR/(SR+m);let t=Math.pow(p,SR),s=0;for(let i=0;i<k;i++){s+=t;t*=(i+SR)/(i+1)*(1-p)}return 1-s};
const pAtLeast=(l,k)=>{let s=0,t=Math.exp(-l);for(let i=0;i<k;i++){s+=t;t*=l/(i+1)}return 1-s};
const imp=o=>o>0?100/(o+100):-o/(-o+100),toA=q=>q>=.5?-Math.round(100*q/(1-q)):Math.round(100*(1-q)/q);
function model(d){
  const cols=d.cols.split(','),pri=d.lg.pri,lg=d.lg;const gm={};
  // Dec 7: the market's team goal totals ran compressed over Nov 28-Dec 6 (57 games): high-total teams scored 18% above them and
  // low-total teams 11% below, so each team's expected goals is pulled 15% further from the slate average (better on 7 of 9 nights)
  if(!d._st&&d.games.length){d._st=1;const m=d.games.reduce((t,g)=>t+g.hx+g.ax,0)/(2*d.games.length);d.games.forEach(g=>{g.hx=m+1.15*(g.hx-m);g.ax=m+1.15*(g.ax-m)})}
  const bb=t=>(d.teams[t]||{}).b2b?1:0;
  d.games.forEach(g=>{if(!g._b2b&&(g.ph==null||g.tot==null)){g._b2b=1;g.hx*=(bb(g.h)?.955:1)*(bb(g.a)?1.06:1);g.ax*=(bb(g.a)?.955:1)*(bb(g.h)?1.06:1)}
    gm[g.h]={g,opp:g.a,home:true,x:g.hx};gm[g.a]={g,opp:g.h,home:false,x:g.ax}});
  const cl=(x,a,b)=>Math.max(a,Math.min(b,x)),sh=(s,n,pr,k)=>(s+pr*k)/(n+k);
  const P=d.players.map((r,i)=>{const p=Object.fromEntries(cols.map((c,j)=>[c,r[j]]));const G=gm[p.team]||{};
    p.id=i;p.grp=p.pos==='D'?'D':'F';p.game=G.g?G.g.id:null;p.gst=G.g?G.g.s:null;p.gt=G.g?G.g.t:null;p.opp=G.opp;p.home=G.home;p.tx=G.x;
    p.m=p.gp*p.toi/60;p.m10=p.n10*p.toi10/60;p.xt0=(.6*p.toi10+.4*p.toi)/60;p.xt=p.xt0;return p});
  // ice time follows tonight's projected line slot: blend recent TOI 75/25 with the league-typical TOI for that slot, so a player
  // promoted to cover an injury gets more minutes (backtest over 5 nights: small gains on points, assists and shots, goals flat)
  {const SLW=.25,sl={};P.forEach(p=>{if(/^[LD][1-4]$/.test(p.line||'')&&p.n10>=3)(sl[p.line]=sl[p.line]||[]).push(p.xt0)});
   const med=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1]},SM={};Object.keys(sl).forEach(k=>{if(sl[k].length>=8)SM[k]=med(sl[k])});
   P.forEach(p=>{const s=SM[p.line];if(s&&p.xt0>0){p.xs=s;p.xt=(1-SLW)*p.xt0+SLW*s}})}
  const pm={};['F','D'].forEach(k=>{const a=P.filter(p=>p.grp===k),m=a.reduce((s,p)=>s+p.m,0)||1;pm[k]=[a.reduce((s,p)=>s+p.g,0)/m,a.reduce((s,p)=>s+p.a,0)/m,a.reduce((s,p)=>s+p.sog,0)/m]});
  const rt=(s,m,pr,K)=>(s+pr*K)/(m+K);
  P.forEach(p=>{const q=pm[p.grp],op=d.teams[p.opp]||{};const b=(k,K,s,s10)=>(.6*rt(s,p.m,q[k],K)+.4*rt(s10,p.m10,q[k],K))*p.xt;
    p.rg=b(0,250,p.g,p.g10);p.ra=b(1,170,p.a,p.a10);
    p.ls=b(2,150,p.sog,p.s10)*cl((op.sa||lg.spg)/lg.spg,.85,1.2)*(p.home?1.02:.98)*(bb(p.team)?.96:1)*(op.b2b?1.03:1)});
  // power play: players on a PP unit last game get 1.2x their share of the team's goals, everyone else 0.8x (Dec 7: goals only;
  // applied to assists it over-credited second-unit players by about a fifth), team totals unchanged. Fitted to Dec 2-5 results (21 games): PP players had outscored the forecasts by about a quarter;
  // it improved goal, assist and point accuracy and was better on 3 of 4 held-out days
  const PPW=[.8,1.2,1.2];
  Object.keys(gm).forEach(t=>{const pl=P.filter(p=>p.team===t);if(!pl.some(p=>p.pp))return;const w=p=>PPW[p.pp]||PPW[0];
    ['rg'].forEach(k=>{const a=pl.reduce((s,p)=>s+p[k],0),b=pl.reduce((s,p)=>s+p[k]*w(p),0);if(b>0)pl.forEach(p=>p[k]*=w(p)*a/b)})});
  // Dec 7: defencemen get 1.2x their goal share (they scored 61 against 50 forecast over Nov 28-Dec 6; fourth lines came in short)
  P.forEach(p=>{if(p.grp==='D')p.rg*=1.2});
  Object.keys(gm).forEach(t=>{const pl=P.filter(p=>p.team===t),x=gm[t].x,tm=d.teams[t];
    const sg=pl.reduce((s,p)=>s+p.rg,0)||1,sa=pl.reduce((s,p)=>s+p.ra,0)||1,f=x/((tm.gf/tm.gp)||lg.gpg);
    pl.forEach(p=>{if(pl.length>=16){p.lg=p.rg*x*1.0/sg;p.la=p.ra*x*1.0*1.7/sa}else{p.lg=p.rg*f;p.la=p.ra*f}})});
  P.forEach(p=>{p.agX=0;if(p.agO&&imp(p.agO)<.75*p.agF/1000){p.agX=1;p.agO=toA(Math.min(.95,p.agF/1000*1.07))}p.lg=p.lg||0;p.la=p.la||0;p.pG=pAtLeast(p.lg,1);p.pA=pAtLeast(p.la,1);p.pP=pAtLeast(p.lg+p.la,1);p.p2=pAtLeast(p.lg+p.la,2);
    p.bG=p.agO?Math.min(.95,p.agF/1000*1.07/1.15):null;p.bP=p.ptO?p.ptF/1000:null;p.bA=p.asO?p.asF/1000:null;p.b2=p.p2O?p.p2F/1000*.93:null;
    p.sL=p.sgO?sP(p.ls,Math.floor(p.sgL)+1):null;p.bS=p.sgO?p.sgF/1000:null;
    const bl=(m,b,w)=>b==null?m:w*m+(1-w)*b;p.fG=bl(p.pG,p.bG,.3);p.fP=bl(p.pP,p.bP,.5);p.fA=bl(p.pA,p.bA,.5);p.f2=bl(p.p2,p.b2,.75)});
  return P;
}
// Value-tag rules as on the board: model minus books, model chance 10%+, no off-market price
export const VALUE = { goal: .06, sog: .04 };
export { model, pAtLeast, sP };
