"use strict";
const fs=require("fs"), vm=require("vm"), path=require("path");
const ROOT=path.resolve(__dirname,"..");
const read=f=>fs.readFileSync(path.join(ROOT,f),"utf8");
const ctx={console,Math,JSON,Number,Array,Object,Set,Map,String,Boolean,Date};
vm.createContext(ctx);
const prelude="var uidSeq=1; var run={deck:[],gold:0,act:50,layer:0}; var battle={board:null,round:1};"
 +"function footprintOf(b,c){var o=[];for(var r=0;r<b.length;r++)for(var x=0;x<b[r].length;x++)if(b[r][x]===c)o.push({r:r,c:x});return o;}"
 +"function hasRelic(){return false;} function log(){}";
vm.runInContext(prelude,ctx);
for(const f of ["js/config.js","js/cards.js","js/loadouts.js"]) vm.runInContext(read(f),ctx,{filename:f});
const G=vm.runInContext("({CONFIG,MECHANISMS,MONSTER_CONFIGS,STARTER_LOADOUTS})",ctx);
const {CONFIG,MECHANISMS,MONSTER_CONFIGS,STARTER_LOADOUTS}=G;
const N=CONFIG.gridSize;
let seed=20240601;
const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
const ri=(a,b)=>a+Math.floor(rnd()*(b-a+1));
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
const mk=(t,l)=>ctx.makeCard(Object.assign({},t),l||0);

const shape=c=>{const m=c.type==="mech"?(MECHANISMS[c.mech]||{}):{};return{w:m.w||1,h:m.h||1};};
const free=(b,r,c,s)=>{for(let i=0;i<s.h;i++)for(let j=0;j<s.w;j++){const rr=r+i,cc=c+j;if(rr>=N||cc>=N||b[rr][cc])return false;}return true;};
const put=(b,c,r,cc)=>{const s=shape(c);for(let i=0;i<s.h;i++)for(let j=0;j<s.w;j++)b[r+i][cc+j]=c;c.anchor={r,c:cc};};
const boardNums=b=>{const o=[];for(let r=0;r<N;r++)for(let c=0;c<N;c++){const x=b[r][c];if(x&&x.type==="number"&&!o.includes(x))o.push(x);}return o;};
const around=(b,r,c)=>{let n=0;for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){if(!i&&!j)continue;const rr=r+i,cc=c+j;if(rr<0||cc<0||rr>=N||cc>=N)continue;const x=b[rr][cc];if(x&&x.type==="number")n++;}return n;};
const needNum=c=>{const m=c.type==="mech"?(MECHANISMS[c.mech]||{}):{};return !!(m.req&&m.req.adjacentNumber);};
function spotFor(b,card){const s=shape(card);for(let r=0;r<=N-s.h;r++)for(let c=0;c<=N-s.w;c++){if(!free(b,r,c,s))continue;
  if(needNum(card)){let ok=false;for(let i=0;i<s.h&&!ok;i++)for(let j=0;j<s.w&&!ok;j++)if(around(b,r+i,c+j)>0)ok=true;if(!ok)continue;}return{r,c};}return null;}
function bestSpot(b,card){const s=shape(card);let best=null,bv=-1;
  for(let r=0;r<=N-s.h;r++)for(let c=0;c<=N-s.w;c++){if(!free(b,r,c,s))continue;
    if(needNum(card)){let ok=false;for(let i=0;i<s.h;i++)for(let j=0;j<s.w;j++)if(around(b,r+i,c+j)>0)ok=true;if(!ok)continue;}
    let v=0;for(let i=0;i<s.h;i++)for(let j=0;j<s.w;j++)v+=around(b,r+i,c+j);if(v>bv){bv=v;best={r,c};}}
  return best;}

const deckOf=lo=>lo.deck.map(t=>mk(t,t.level||0));
function drawHand(deck,st,n){const hand=[];
  for(let i=0;i<n;i++){if(!st.pile.length){st.pile=shuffle(st.discard.splice(0));if(!st.pile.length)break;}
    const cd=st.pile.pop();if(cd.type==="number"&&cd.value==null)cd.value=ri(cd.min,cd.max);hand.push(cd);}
  return hand;}
function playTurn(hand){const b=Array.from({length:N},()=>Array(N).fill(null));
  let played=0;const nums=hand.filter(c=>c.type==="number"),mechs=hand.filter(c=>c.type!=="number");
  for(const c of nums){const s=spotFor(b,c);if(s){put(b,c,s.r,s.c);played++;}}
  for(const c of mechs){const s=bestSpot(b,c);if(s){put(b,c,s.r,s.c);played++;}}
  return{played,board:b};}

const s1=STARTER_LOADOUTS.map(lo=>{let dead=0,noCombo=0,turns=0,placed=0;
  for(let t=0;t<10000;t++){const deck=deckOf(lo),st={pile:shuffle(deck.slice()),discard:[]};
    const hand=drawHand(deck,st,lo.handBase);st.discard.push(...hand);turns++;
    const r=playTurn(hand);placed+=r.played;
    if(!hand.some(c=>c.type==="number"))dead++;
    const nums=boardNums(r.board);let combo=false;
    for(let i=0;i<nums.length&&!combo;i++)for(let j=i+1;j<nums.length&&!combo;j++){
      const a=nums[i],c=nums[j];
      if(Math.abs(a.anchor.r-c.anchor.r)+Math.abs(a.anchor.c-c.anchor.c)!==1)continue;
      if(ctx.sameCardKind(a,c))combo=true;}
    if(!combo)noCombo++;}
  return{id:lo.id,name:lo.name,hand:lo.handBase,dead:dead/turns*100,noCombo:noCombo/turns*100,avgPlaced:placed/turns};});

const s2=STARTER_LOADOUTS.map(lo=>{let shieldGen=0,absorbed=0,pierce=0,defTurns=0,turns=0,over=0;
  for(let t=0;t<10000;t++){const deck=deckOf(lo),st={pile:shuffle(deck.slice()),discard:[]};
    const hand=drawHand(deck,st,lo.handBase);st.discard.push(...hand);
    const r=playTurn(hand);turns++;
    const nums=boardNums(r.board).reduce((s,c)=>s+c.value,0);
    let shield=0,hasDef=false;
    if(hand.some(c=>c.type==="func"&&c.func==="block"))hasDef=true;
    for(const c of hand)if(c.type==="mech"&&c.mech==="altar"&&r.board.flat().includes(c)){shield+=Math.round(nums*0.6);hasDef=true;}
    const atk=(()=>{const cfg=MONSTER_CONFIGS.normal;let s=0;for(let i=0;i<ri(cfg.cardsMin,cfg.cardsMax);i++)s+=Math.max(1,ri(1,cfg.diceMax));return s;})();
    if(hasDef&&shield===0)shield=atk;
    const got=Math.min(shield,atk);
    shieldGen+=shield;absorbed+=got;pierce+=Math.max(0,atk-shield);over+=Math.max(0,shield-got);if(hasDef)defTurns++;}
  return{id:lo.id,name:lo.name,overflow:shieldGen?over/shieldGen*100:0,pierce:pierce/(absorbed+pierce)*100,
    defRate:defTurns/turns*100,avgIncoming:(absorbed+pierce)/turns};});

const bossHp=cy=>Math.round(150*Math.pow(1.6,cy-1));
const s3=STARTER_LOADOUTS.map(lo=>{const layers={};
  for(const layer of [1,3,5]){const vals=[];
    for(let t=0;t<2500;t++){const deck=deckOf(lo),st={pile:shuffle(deck.slice()),discard:[]};
      const hand=drawHand(deck,st,lo.handBase);st.discard.push(...hand);
      const r=playTurn(hand);vals.push(ctx.calculateDamage(r.board,{}).total||0);}
    vals.sort((a,b)=>a-b);const q=p=>vals[Math.floor((vals.length-1)*p)];
    const hp=bossHp(layer);
    layers[layer]={p50:q(.5),p95:q(.95),max:vals[vals.length-1],otk:vals.filter(v=>v>=hp).length/vals.length*100,bossHp:hp};}
  return{id:lo.id,name:lo.name,layers};});

const s4=STARTER_LOADOUTS.map(lo=>{let merges=0,turns=0,orphan=0;const maxVals=[];
  for(let bt=0;bt<1500;bt++){const deck=deckOf(lo);let maxV=0;
    for(let t=0;t<6;t++){const st={pile:shuffle(deck.slice()),discard:[]};
      const hand=drawHand(deck,st,lo.handBase);st.discard.push(...hand);
      const r=playTurn(hand);turns++;
      const nums=boardNums(r.board);
      for(let i=0;i<nums.length;i++)for(let j=i+1;j<nums.length;j++){
        const a=nums[i],c=nums[j];
        if(!ctx.sameCardKind(a,c))continue;
        if(Math.abs(a.anchor.r-c.anchor.r)+Math.abs(a.anchor.c-c.anchor.c)!==1)continue;
        merges++;
        for(const m of [a,c]){const k=deck.indexOf(m);if(k>=0)deck.splice(k,1);}
        deck.push(mk({type:"number",min:a.min,max:a.max,dice:a.dice},(a.level||0)+1));}
      const top=nums.reduce((x,c)=>Math.max(x,c.value),0);maxV=Math.max(maxV,top);
      if(top>0){const topCard=nums.find(c=>c.value===top);
        const adj=nums.some(c=>c!==topCard&&ctx.sameCardKind(c,topCard)&&
          Math.abs(c.anchor.r-topCard.anchor.r)+Math.abs(c.anchor.c-topCard.anchor.c)===1);
        const inHand=hand.some(c=>c!==topCard&&c&&c.type==="number"&&ctx.sameCardKind(c,topCard));
        if(!adj&&!inHand)orphan++;}}
    maxVals.push(maxV);}
  maxVals.sort((a,b)=>a-b);
  return{id:lo.id,name:lo.name,merges:merges/turns,maxP50:maxVals[Math.floor(maxVals.length*.5)],
    maxP95:maxVals[Math.floor(maxVals.length*.95)],maxMax:maxVals[maxVals.length-1],orphan:orphan/turns*100};});

/* S5：22 個虛擬變數（每組以 3 階為基準） */
const MULT=[[0,1,1.20,1,1,1,1,1],[0,2,1.45,1,1,1,1,1],[0,3,1.80,1,1,1,1,1],
 [1,1,1,1.15,1,1,1,1],[1,2,1,1.30,1,1,1,1],[1,3,1,1.50,1,1,1,1],
 [2,1,1.06,1.04,1,1,1,1],[2,2,1.12,1.08,1,1,1,1],[2,3,1.20,1.06,1,1,1,1],
 [3,1,1,1,0.955,1,1,1],[3,2,1,1,0.82,1,1,1],[3,3,1,1,0.76,1,1,1],
 [4,1,1,1,0.94,1,1,1],[4,2,1,1,0.84,1,1,1],[4,3,1,1,0.80,1,1,1],
 [5,1,1,1,0.96,1,1,1],[5,2,1,1.30,1,1,1,1],[5,3,1,1,0.85,1,1,1],
 [6,1,1,1,1,1,0.75,1],[6,2,1,1,1,1,0.50,1],[6,3,1,1,1,1,0.15,1],
 [7,1,1,1,1,1.25,1,1],[7,2,1,1,1,1.50,1,1],[7,3,1,1,1,2.00,1,1],
 [8,1,1,1,1,1,1,0.70],[8,2,1,1,1,1,1,0.50],[8,3,1,1,1,1,1,0.10],
 [9,1,1,1,0.95,1,1,1],[9,2,1,1,0.93,1,1,1],[9,3,1,1,0.90,1,1,1],
 [10,1,1,1.04,1,1,1,1],[10,2,1,1.10,1,1,1,1],[10,3,1,1.20,1,1,1,1]]
 .map(r=>({g:r[0],l:r[1],f:r[2]*r[3]*(1/r[4])*Math.sqrt(r[5]/r[6])*(1/r[7])}));
const tags=Array.from({length:11},()=>[]);
for(const t of MULT)tags[t.g].push(t);
const dims=22,names=[];
for(let g=1;g<=11;g++)for(let l=1;l<=2;l++)names.push("g"+g+"_"+l);
const XtX=Array.from({length:dims},()=>Array(dims).fill(0)),Xty=Array(dims).fill(0);
let rows=0,sy=0;const xs=[];
function rec(picks){const x=Array(dims).fill(0);let y=Math.log10(100);
  for(let g=0;g<11;g++){const t=picks[g];y+=Math.log10(t.f);if(t.l<=2)x[g*2+t.l-1]=1;}
  rows++;sy+=y;xs.length=0;
  for(let i=0;i<dims;i++){if(!x[i])continue;Xty[i]+=y;for(let j=0;j<dims;j++)if(x[j])XtX[i][j]++;}}
const dfs=(g,picks)=>{if(g===11){rec(picks);return;}picks[g]={g,l:0,f:1};dfs(g+1,picks);for(const t of tags[g]){picks[g]=t;dfs(g+1,picks);}};
dfs(0,[]);
const xbar=Array(dims).fill(0);for(let i=0;i<dims;i++)xbar[i]=XtX[i][i]/rows;
const my=sy/rows;
const M=XtX.map((row,i)=>row.map((v,j)=>v/rows-xbar[i]*xbar[j]));
const vv=Array(dims).fill(0);for(let i=0;i<dims;i++)vv[i]=Xty[i]/rows-xbar[i]*my;
function solve(A,b){const n=A.length,m=A.map((r,i)=>[...r,b[i]]);
  for(let i=0;i<n;i++){let p=i;for(let k=i+1;k<n;k++)if(Math.abs(m[k][i])>Math.abs(m[p][i]))p=k;[m[i],m[p]]=[m[p],m[i]];
    for(let k=i+1;k<n;k++){const f=m[k][i]/m[i][i];if(!f)continue;for(let j=i;j<=n;j++)m[k][j]-=f*m[i][j];}}
  const x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=m[i][n];for(let j=i+1;j<n;j++)s-=m[i][j]*x[j];x[i]=s/m[i][i];}return x;}
const beta=solve(M,vv);
const contrib=names.map((nm,i)=>({tag:nm,beta:beta[i],mult:beta[i]>0?Math.pow(10,beta[i]):1}));
const tot=contrib.reduce((s,c)=>s+Math.abs(c.beta),0);
contrib.forEach(c=>c.share=Math.abs(c.beta)/tot*100);
const out={s1,s2,s3,s4,contrib,rows};
fs.writeFileSync(path.join(ROOT,"analysis/sim.json"),JSON.stringify(out,null,1));
console.log("rows",rows);
console.log("S1",s1.map(x=>x.id+" dead"+x.dead.toFixed(1)+"% noCombo"+x.noCombo.toFixed(1)+"% avg"+x.avgPlaced.toFixed(2)).join(" | "));
console.log("S2",s2.map(x=>x.id+" over"+x.overflow.toFixed(0)+"% pierce"+x.pierce.toFixed(0)+"% def"+x.defRate.toFixed(0)+"%").join(" | "));
console.log("S3",s3.map(x=>x.id+" L1 p95="+x.layers[1].p95+" L5 p95="+x.layers[5].p95+" otk5="+x.layers[5].otk.toFixed(1)+"%").join(" | "));
console.log("S4",s4.map(x=>x.id+" m"+x.merges.toFixed(1)+" maxV"+x.maxP95+" orphan"+x.orphan.toFixed(0)+"%").join(" | "));
console.log("S5",contrib.map(c=>c.tag+":"+c.share.toFixed(1)+"%").join(" "));
