// Generated from the NBA model in the props board page (index.html) so grade-nba.mjs scores past slates exactly as the board did.
// Regenerate whenever the page's NBA model changes (last generated Dec 7, 2026).
let NC={};const BL=.5;
const cl=(x,a,b)=>Math.max(a,Math.min(b,x));
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const DISP={pts:[3.75,-.0605],reb:[1.48,-.0417],ast:[1.27,-.0308],ra:[1.86,-.057]};
const BLM={pts:.25,reb:.5,ast:.5,ra:.25};
const MK={pts:{h:'Points',s:'points'},ast:{h:'Assists',s:'assists'},reb:{h:'Rebounds',s:'rebounds'},ra:{h:'Rebounds + Assists',s:'reb + ast'}};
const gv=(g,m)=>m==='pts'?g[4]:m==='reb'?g[5]:m==='ast'?g[6]:g[5]+g[6];
const sv_=(sa,m)=>m==='pts'?sa[2]:m==='reb'?sa[3]:m==='ast'?sa[4]:sa[3]+sa[4];
function cdf(mu,v,x){if(x<0)return 0;let s=0,t;
  if(v<=mu*1.0001){t=Math.exp(-mu);for(let i=0;i<=x;i++){s+=t;t*=mu/(i+1)}return Math.min(1,s)}
  const r=mu*mu/(v-mu),p=r/(r+mu);t=Math.pow(p,r);for(let i=0;i<=x;i++){s+=t;t*=(i+r)/(i+1)*(1-p)}return Math.min(1,s)}
function pOver(mu,v,L){if(L==null||!(mu>0))return null;const f=Math.floor(L);
  if(Math.abs(L-f)<1e-9){const pe=cdf(mu,v,f)-cdf(mu,v,f-1),po=1-cdf(mu,v,f);return pe<1?po/(1-pe):.5}
  return 1-cdf(mu,v,f)}
const varOf=(m,mu)=>Math.max(mu,DISP[m][0]*mu+DISP[m][1]*mu*mu);

function model(d){
  const gm={};d.games.forEach(g=>{gm[g.h]={g,opp:g.a,home:true};gm[g.a]={g,opp:g.h,home:false}});
  const lr={pts:[0,0],reb:[0,0],ast:[0,0]};
  d.players.forEach(p=>{if(p.sa&&p.sa[0]>0&&p.sa[1]>0){const M=p.sa[0]*p.sa[1];lr.pts[0]+=p.sa[2]*p.sa[0];lr.reb[0]+=p.sa[3]*p.sa[0];lr.ast[0]+=p.sa[4]*p.sa[0];['pts','reb','ast'].forEach(k=>lr[k][1]+=M)}});
  const prior={};['pts','reb','ast'].forEach(k=>prior[k]=lr[k][1]?lr[k][0]/lr[k][1]:({pts:.45,reb:.18,ast:.1})[k]);
  const lg=d.lg;
  // team game dates (most recent first) from the box scores we have
  const tdates={};d.players.forEach(p=>(p.g||[]).forEach(g=>{(tdates[p.t]=tdates[p.t]||new Set()).add(g[0])}));
  Object.keys(tdates).forEach(t=>tdates[t]=[...tdates[t]].sort().reverse());
  const W=st=>/^(Out|Suspension)$/i.test(st)?0:/^Doubtful/i.test(st)?.2:/^Questionable/i.test(st)?.55:/^Day-To-Day/i.test(st)?.75:/^Probable/i.test(st)?.95:1;
  // pass 1: individual rates and minutes
  const P=d.players.map(p=>{const G=gm[p.t]||{},g=G.g||{},tm=d.teams[p.t]||{},to=d.teams[G.opp]||{};
    const gs=p.g||[],L5=gs.slice(0,5),sa=p.sa&&p.sa[0]>0&&p.sa[1]>0?p.sa:null;
    const mL5=avg(L5.map(x=>x[3])),mL10=avg(gs.map(x=>x[3])),mS=sa?sa[1]:mL10;
    let mExp=sa&&sa[0]>=5?.45*mL5+.25*mL10+.30*mS:.6*mL5+.4*mL10;
    let st=p.inj?p.inj[0]:'';if(/^Available/i.test(st))st='';
    const out=/^(Out|Suspension)$/i.test(st),w=W(st);
    const td=tdates[p.t]||[],lastG=gs.length?gs[0][0]:'';
    const back=p.ret||(p.ro&&p.ro[0]===1)||Object.keys(p.pr||{}).length>0; // in tonight's lineup or priced: he plays
    // back from a long absence (Curry, Dec 7: one 6-minute game in the window): minutes and rates from his season instead
    const ret=back&&!!sa&&sa[0]>=5&&!!(p.ret||(td.length>4&&lastG<td[4]));if(ret)mExp=.9*sa[1];
    const act=!gs.length?0:(st||back?1:(td.length>4&&lastG<td[4])?.1:(td.length>1&&lastG<td[1])?.35:1);
    const minL10=gs.reduce((s,x)=>s+x[3],0);
    const rate={};['pts','reb','ast'].forEach(k=>{const idx={pts:4,reb:5,ast:6}[k];
      const rr=minL10?gs.reduce((s,x)=>s+x[idx],0)/minL10:prior[k];
      let r=ret?sv_(sa,k)/sa[1]:sa?(sa[0]>=5?.65*(sv_(sa,k)/sa[1])+.35*rr:.4*(sv_(sa,k)/sa[1])+.6*rr):rr;
      const Mt=(sa?sa[0]*sa[1]:0)+minL10,K=80;rate[k]=(r*Mt+prior[k]*K)/(Mt+K)});
    return {p,G,g,tm,to,gs,L5,sa,mL5,mS,mExp,st,out,w,act,ret,rate}});
  // ---- Role tonight (starter / bench). Lineup data (players[].ro = [1|0, 'confirmed'|'expected']) wins; otherwise each
  // team's top five by expected minutes. Starts history: box-score rows carry g[7] = 1 started / 0 bench when the data has it.
  const prev=new Date(Date.parse(d.date+'T12:00:00Z')-864e5).toISOString().slice(0,10),B2B={},byT={};
  d.players.forEach(p=>{const g0=(p.g||[])[0];if(g0&&g0[0]===prev)B2B[p.t]=1});
  P.forEach(o=>{o.b2b=!!B2B[o.p.t];if(o.b2b&&/^Questionable/i.test(o.st))o.w=.3; // Dec 2: questionable starters on a back-to-back all sat
    const h=o.gs.filter(x=>x[7]===0||x[7]===1);o.sN=h.length;o.sS=h.filter(x=>x[7]===1).length;o.sL5=o.gs.slice(0,5).filter(x=>x[7]===1).length;
    (byT[o.p.t]=byT[o.p.t]||[]).push(o)});
  Object.values(byT).forEach(ps=>{const wl=ps.find(o=>o.p.ro);
    if(wl){const src=wl.p.ro[1]||'expected';ps.forEach(o=>{o.role=o.p.ro&&o.p.ro[0]?'S':'B';o.rsrc=src})}
    else{ps.filter(o=>!o.out&&o.act>=1&&o.w>=.5).sort((a,b)=>b.mExp-a.mExp).forEach((o,i)=>{o.role=i<5?'S':'B'});ps.forEach(o=>{o.role=o.role||'B';o.rsrc='est'})}});
  P.forEach(o=>{const lu=o.rsrc!=='est',hist=o.sN>=3;
    o.newS=lu&&o.role==='S'&&(hist?o.sL5<=1:o.mL5<22);
    o.toB=lu&&o.role==='B'&&!o.out&&(hist?o.sL5>=3:o.mL5>=26)});
  // role-aware minutes, only when the role comes from lineup data (fitted to Dec 2 box scores; leave-one-game-out minutes miss 4.45 -> 3.89)
  const RM={sm:28,ws:.3,bm:18,wb:.5};
  P.forEach(o=>{o.mBase=o.mExp;if(o.rsrc==='est'||o.out)return;
    const hist=o.gs.filter(x=>x[7]===(o.role==='S'?1:0));
    if(hist.length>=3)o.mExp=(hist.length*avg(hist.map(x=>x[3]))+3*o.mExp)/(hist.length+3);
    else if(o.role==='S'&&o.mExp<RM.sm)o.mExp=RM.ws*o.mExp+(1-RM.ws)*RM.sm;
    else if(o.role==='B'&&o.mExp>RM.bm)o.mExp=RM.wb*o.mExp+(1-RM.wb)*RM.bm;
    // Dec 7: a regular starter moved to the bench lost about 5 minutes here but only about 1.5 in the games (Dec 2-6), so take half the cut
    if(o.toB&&o.mExp<o.mBase)o.mExp=o.mBase-.5*(o.mBase-o.mExp)});
  // pass 2: team minutes. A missing regular's minutes go to the teammates who absorbed them in games he missed this season
  // (weighted n/(n+3) by how many such games), otherwise 45% to the top same-position bench player and the rest across the rotation.
  const T={};const posS=s=>(s||'').replace(/SG|PG/,'G').replace(/SF|PF/,'F').split('-');
  P.forEach(o=>{const t=T[o.p.t]||(T[o.p.t]={L:[],mB:0,b:{pts:0,reb:0,ast:0}});t.L.push(o);t.mB+=o.act*o.mExp;['pts','reb','ast'].forEach(k=>t.b[k]+=o.act*o.rate[k]*o.mExp);o.add=0;o.src=[]});
  Object.entries(T).forEach(([tn,t])=>{t.sB=t.mB?240/t.mB:1;t.av={pts:0,reb:0,ast:0};
    const ww=(d.teams[tn]||{}).ww||{},healthy=t.L.filter(o=>o.w>=.95&&o.act>=1);
    // with tonight's lineup in the data, the starter/bench role step above already moved minutes (it scored better on Dec 2 than
    // stacking this on top), so keep the earlier spread and just name the new starter who covers each missing regular
    if(t.L.some(o=>o.rsrc!=='est')){const free=240-t.L.reduce((s,o)=>s+o.act*o.w*o.mExp,0),dn=free<0?Math.max(.94,240/(240-free)):1,
        rot=healthy.filter(o=>o.mExp>=15),mR=rot.reduce((s,o)=>s+o.mExp,0);
      t.L.forEach(o=>{let m=o.mExp<24?o.mExp*dn:o.mExp;if(free>0&&rot.includes(o)&&mR)m=Math.min(o.mExp+free*o.mExp/mR,o.mExp+8,Math.max(36,o.mExp));o.mAdj=m});
      const used=new Set();t.L.filter(x=>x.mBase>=18&&x.w*x.act<.95).sort((a,b)=>b.mBase-a.mBase).forEach(x=>{
        const c=t.L.filter(o=>o.newS&&!used.has(o)).sort((a,b)=>(posS(b.p.pos).some(z=>posS(x.p.pos).includes(z))-posS(a.p.pos).some(z=>posS(x.p.pos).includes(z)))||b.mAdj-a.mAdj)[0];
        if(!c)return;used.add(c);const gain=c.mAdj-c.mBase;if(gain<3)return;c.fill={n:x.p.n,st:x.st||'not in the lineup',add:gain,start:true,hist:0,lu:1};x.repl={n:c.p.n,add:gain,hist:0}});
      t.L.forEach(o=>['pts','reb','ast'].forEach(k=>t.av[k]+=o.act*o.w*o.rate[k]*o.mAdj));return}
    const base5=new Set(t.L.filter(o=>o.act>=.35&&o.gs.length).sort((a,b)=>b.mExp-a.mExp).slice(0,5));
    // only absences the recent minutes don't already reflect: weight by how many of the team's last 5 games he played,
    // and never hand out more than the team's 240 minutes leave over
    const td5=(tdates[tn]||[]).slice(0,5),mis=t.L.filter(o=>o.mExp>=12&&o.w*o.act<.95).map(x=>{const pl=td5.length?td5.filter(dt=>x.gs.some(g=>g[0]===dt)).length/td5.length:1;return [x,x.mExp*(1-x.w*x.act)*pl]}).filter(z=>z[1]>=2);
    const need=mis.reduce((s,z)=>s+z[1],0),budget=Math.max(0,240-t.L.reduce((s,o)=>s+o.act*o.w*o.mExp,0)),kB=need?Math.min(1,budget/need):0;
    mis.sort((a,b)=>b[1]-a[1]).forEach(([x,fr])=>{const freed=fr*kB;if(freed<1.5)return;
      const cand=healthy.filter(o=>o.mExp>=3);if(!cand.length)return;
      const bench=cand.filter(o=>!base5.has(o)),same=bench.filter(o=>posS(o.p.pos).some(z=>posS(x.p.pos).includes(z)));
      const R=(same.length?same:bench).sort((a,b)=>b.mExp-a.mExp)[0];
      const rot=cand.filter(o=>o.mExp>=12&&o!==R),rs=rot.reduce((s,o)=>s+o.mExp,0),h=new Map();
      if(R)h.set(R,rs?.45:1);rot.forEach(o=>h.set(o,(R?.55:1)*o.mExp/rs));
      const hw=ww[x.p.id];let u=new Map(),s=0;
      if(hw){const pz=cand.map(o=>[o,Math.max(0,hw[2][o.p.id]||0)]).filter(z=>z[1]>0),su=pz.reduce((a,z)=>a+z[1],0);if(su>0){pz.forEach(z=>u.set(z[0],z[1]/su));s=hw[0]/(hw[0]+3)}}
      let best=null;cand.forEach(o=>{const v=(1-s)*(h.get(o)||0)+s*(u.get(o)||0);if(v>0){o.add+=freed*v;if(!best||v>best[1])best=[o,v]}});
      if(best&&freed*best[1]>=3&&x.mExp>=18){best[0].src.push([x,freed*best[1]]);x.repl={n:best[0].p.n,o:best[0],hist:hw?hw[0]:0}}});
    // a lineup-confirmed starter already had his minutes moved up for the role; don't count that bump twice
    t.L.forEach(o=>{const add=Math.max(0,o.add-Math.max(0,o.mExp-o.mBase));o.mAdj=Math.min(o.mExp+Math.min(add,o.mExp>=24?8:20),Math.max(40,o.mExp))});
    // over 240: trim deep-bench players who gained nothing
    const tot=t.L.reduce((s,o)=>s+o.act*o.w*o.mAdj,0);
    if(tot>240){const bn=t.L.filter(o=>o.mExp<24&&o.add<1),bs=bn.reduce((s,o)=>s+o.act*o.w*o.mAdj,0);if(bs){const f=Math.max(.85,1-(tot-240)/bs);bn.forEach(o=>o.mAdj*=f)}}
    t.L.forEach(o=>{['pts','reb','ast'].forEach(k=>t.av[k]+=o.act*o.w*o.rate[k]*o.mAdj);
      const top=o.src.sort((a,b)=>b[1]-a[1])[0],gain=o.mAdj-o.mBase;
      if(top&&gain>=3)o.fill={n:top[0].p.n,st:top[0].st||'missed recent games',add:gain,start:o.role==='S'&&!base5.has(o),hist:top[0].repl.hist}});
    t.L.forEach(x=>{if(x.repl)x.repl={n:x.repl.n,add:x.repl.o.mAdj-x.repl.o.mBase,hist:x.repl.hist}})});
  const Q=P.map(o=>{const {p,G,g,tm,to,gs,L5,sa}=o,t=T[p.t];
    let env=null,tP;
    if(g.tot!=null&&g.spr!=null){env=G.home?g.tot/2-g.spr/2:g.tot/2+g.spr/2;tP=env}
    else tP=t.b.pts*t.sB*(to.ptsA?cl(1+.5*(to.ptsA/lg.pts-1),.92,1.08):1);
    const pace=g.tot!=null&&tm.pts&&to.pts?cl(1+.4*(g.tot/(tm.pts+to.pts)-1),.94,1.06):1;
    const oR=to.rebA?cl(1+.5*(to.rebA/lg.reb-1),.93,1.07):1,oA=to.astA?cl(1+.5*(to.astA/lg.ast-1),.93,1.07):1;
    const fP=t.av.pts?cl(tP/t.av.pts,.9,1.15):1,fR=t.av.reb?cl(t.b.reb*Math.min(t.sB,1.1)*oR*pace/t.av.reb,.9,1.15):1,fA=t.av.ast?cl(t.b.ast*Math.min(t.sB,1.1)*oA*pace/t.av.ast,.9,1.15):1;
    const m=o.mAdj,mu={pts:o.rate.pts*m*fP,reb:o.rate.reb*m*fR,ast:o.rate.ast*m*fA};
    return {...p,opp:G.opp,home:G.home,game:g.id,gt:g.t,mExp:m,mRaw:o.mExp,fill:o.fill||null,repl:o.repl||null,mL5:o.mL5,mS:o.mS,out:o.out,st:o.st,act:o.act,role:o.role,rsrc:o.rsrc,b2b:o.b2b,sS:o.sS,sN:o.sN,newS:o.newS,toB:o.toB,mBase:o.mBase,ret:o.ret,fP,fR,fA,pace,env,tP,mu0:mu,_gs:gs,_L5:L5,_sa:sa}});
  // per-stat calibration: scale projections so the average model over-chance matches the books' across tonight's lines
  const C={};
  ['pts','reb','ast','ra'].forEach(k=>{const a=Q.filter(q=>!q.out&&q.pr&&q.pr[k]);if(a.length<15){C[k]=1;return}
    const bk=avg(a.map(q=>q.pr[k][3]/1000)),f=c=>avg(a.map(q=>{const mu=c*(k==='ra'?q.mu0.reb+q.mu0.ast:q.mu0[k]);return pOver(mu,varOf(k,mu),q.pr[k][0])}));
    let lo=.85,hi=1.2;for(let i=0;i<30;i++){const mid=(lo+hi)/2;if(f(mid)<bk)lo=mid;else hi=mid}C[k]=(lo+hi)/2});
  NC=C;
  return Q.map(q=>{const mu={pts:q.mu0.pts*C.pts,reb:q.mu0.reb*C.reb,ast:q.mu0.ast*C.ast};mu.ra=(q.mu0.reb+q.mu0.ast)*C.ra;
    const mk={};Object.keys(MK).forEach(k=>{const b=q.pr&&q.pr[k],line=b?b[0]:null,v=varOf(k,mu[k]);
      const pm=line!=null?pOver(mu[k],v,line):null,bp=b?b[3]/1000:null,po=pm!=null&&bp!=null?BLM[k]*pm+(1-BLM[k])*bp:pm,eo=po!=null&&bp!=null?po-bp:null;
      mk[k]={mu:mu[k],v,line,pm,po,bp,eo,side:eo==null?null:eo>=0?'O':'U',edge:eo==null?null:Math.abs(eo),oO:b?b[1]:null,uO:b?b[2]:null,nb:b?b[4]:0,
        l5:q._L5.map(x=>gv(x,k)).reverse(),l10:avg(q._gs.map(x=>gv(x,k))),sea:q._sa?sv_(q._sa,k):null}});
    return {...q,mk}});
}

export { model, pOver, varOf };
