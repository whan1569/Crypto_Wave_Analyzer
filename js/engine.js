(function(root){
"use strict";
const STEP=300000, finite=Number.isFinite, sum=x=>x.reduce((a,b)=>a+b,0), mean=x=>x.length?sum(x)/x.length:null, pct=(a,b)=>b?100*a/b:null, round=x=>Math.round(x*1e8)/1e8;
const stats=a=>a.length?{mean:mean(a),min:Math.min(...a),max:Math.max(...a),count:a.length}:{mean:null,min:null,max:null,count:0};
const atOrBefore=(rows,t)=>{let l=0,r=rows.length-1,b=-1;while(l<=r){let m=(l+r)>>1;if(rows[m][0]<=t){b=m;l=m+1}else r=m-1}return b<0?null:rows[b]};
function prepare(data){
 const markets={}; for(const m of data.markets){markets[m.id]={...m,map:new Map(m.rows.map(r=>[r[0],r]))}}
 return {...data,marketMap:markets,lsMap:new Map(data.ls.map(r=>[r[0],r])),times:markets.usdt.rows.filter(r=>finite(r[4])).map(r=>r[0])};
}
function weight(p,ref,lambda){return finite(p)&&finite(ref)&&ref>0?(lambda>0?Math.exp(-Math.abs(p-ref)/ref/(lambda/100)):1):null}
function force(v){return v[1]-v[3]-v[0]+v[2]}
function formatSide(v){return {long:v[0]-v[2],short:v[1]-v[3],force:force(v),gross:sum(v),bias:pct(force(v),sum(v))}}
function analyze(data,start,end,opts={}){
 if(end<=start)throw Error("End must be after start");
 const ref=finite(opts.ref)?opts.ref:data.marketMap.usdt.rows.filter(r=>finite(r[4])).at(-1)?.[4];
 const lambda=opts.lambda??.5, main=data.marketMap.usdt.map, expected=Math.round((end-start)/STEP);
 const prices={up:0,down:0,flat:0,pathUp:0,pathDown:0,high:null,low:null,runUp:0,runDown:0,count:0};
 const result={start,end,expected,ref,lambda,prices,markets:{},times:[],sentiment:null};
 for(const m of Object.values(data.marketMap)){
  result.markets[m.id]={meta:m,oi:{v:[0,0,0,0],w:[0,0,0,0],count:[0,0,0,0],streak:[0,0,0,0],maxStreak:[0,0,0,0],neutral:0,neutralW:0,neutralCount:0,zero:0,valid:0,missing:0,weightedMissing:0,observedNet:0,peak:null,peakTime:null,first:m.map.get(start)?.[7]??null,last:m.map.get(end)?.[7]??null,cumulative:[],forceSeries:[],maxOI:null,bins:Array.from({length:6},()=>[0,0])},flow:{buy:0,sell:0,up:0,down:0,flat:0,pos:0,neg:0,zero:0,same:0,opposed:0,absDelta:0,opposedDelta:0,missing:0,valid:0,cumulative:[]}};
  const r=result.markets[m.id]; if(finite(r.oi.first)){r.oi.peak=r.oi.first;r.oi.peakTime=start}
  r.oi.cumulative.push([start,0,0,0,0,0]);r.oi.forceSeries.push([start,0,0]);r.flow.cumulative.push([start,0]);
 }
 let prevSign=0,run=0;
 for(let t=start+STEP;t<=end;t+=STEP){
  const prev=main.get(t-STEP),cur=main.get(t), validPrice=finite(prev?.[4])&&finite(cur?.[4]);
  const dp=validPrice?cur[4]-prev[4]:null, sign=validPrice?Math.sign(dp):null;
  if(validPrice){
   prices.count++; if(dp>0){prices.up++;prices.pathUp+=dp}else if(dp<0){prices.down++;prices.pathDown-=dp}else prices.flat++;
   run=sign!==0&&sign===prevSign?run+1:sign?1:0;prevSign=sign;
   if(sign>0)prices.runUp=Math.max(prices.runUp,run);if(sign<0)prices.runDown=Math.max(prices.runDown,run);
   prices.high=prices.high===null?cur[2]:Math.max(prices.high,cur[2]);prices.low=prices.low===null?cur[3]:Math.min(prices.low,cur[3]);
  }else {run=0;prevSign=0}
  result.times.push(t);
  for(const r of Object.values(result.markets)){
   const m=r.meta, c=m.map.get(t), p=m.map.get(t-STEP), own=opts.ownDirection&&m.id!=='spot', sd=own?(finite(c?.[4])&&finite(p?.[4])?Math.sign(c[4]-p[4]):null):sign;
   let cv=null;
   if(finite(c?.[5])&&finite(c?.[6])&&c[5]>=0&&c[6]>=0&&c[6]<=c[5]+1e-8){
    const f=r.flow,b=c[6],s=Math.max(0,c[5]-b);cv=b-s;f.buy+=b;f.sell+=s;f.valid++;if(cv>0)f.pos++;else if(cv<0)f.neg++;else f.zero++;
    if(sd!==null){f[sd>0?'up':sd<0?'down':'flat']+=cv;f.absDelta+=Math.abs(cv);if(sd*cv>0)f.same++;if(sd*cv<0){f.opposed++;f.opposedDelta+=Math.abs(cv)}}
   }else r.flow.missing++;
   r.flow.cumulative.push([t,cv===null?null:r.flow.buy-r.flow.sell]);
   if(m.id==='spot')continue;
   const o=r.oi;
   if(finite(c?.[7])&&c[7]>0&&(o.peak===null||c[7]>o.peak)){o.peak=c[7];o.peakTime=t}
   if(sd===null||!finite(c?.[7])||!finite(p?.[7])||c[7]<=0||p[7]<=0){o.missing++;o.streak.fill(0);o.cumulative.push([t,null,null,null,null,null]);o.forceSeries.push([t,null,null]);continue}
   const d=c[7]-p[7];o.valid++;o.observedNet+=d;
   // All contracts are weighted by the common BTC price distance, not by basis.
   const w=weight(cur?.[4],ref,lambda);
   if(w===null)o.weightedMissing++;
   if(d===0){o.zero++;o.streak.fill(0)}
   else if(sd===0){o.neutral+=d;if(w!==null)o.neutralW+=d*w;o.neutralCount++;o.streak.fill(0)}
   else{const k=d>0?(sd>0?0:1):(sd>0?3:2);o.v[k]+=Math.abs(d);if(w!==null)o.w[k]+=Math.abs(d)*w;o.count[k]++;if(w!==null){const dist=Math.abs(cur[4]-ref)/ref*100;const bin=[.25,.5,1,2,5,Infinity].findIndex(x=>dist<x);const signed=(k===1||k===2?1:-1)*Math.abs(d);o.bins[bin][0]+=signed;o.bins[bin][1]+=signed*w}for(let j=0;j<4;j++){o.streak[j]=j===k?o.streak[j]+1:0;o.maxStreak[j]=Math.max(o.maxStreak[j],o.streak[j])}}
   o.cumulative.push([t,...o.v,o.observedNet]);o.forceSeries.push([t,force(o.v),w===null?null:force(o.w)]);
  }
 }
 prices.start=main.get(start)?.[4]??null;prices.end=main.get(end)?.[4]??null;prices.change=finite(prices.start)&&finite(prices.end)?prices.end-prices.start:null;prices.ret=finite(prices.change)?pct(prices.change,prices.start):null;prices.direct=pct(Math.abs(prices.pathUp-prices.pathDown),prices.pathUp+prices.pathDown);
 for(const r of Object.values(result.markets)){
  const f=r.flow;f.cvd=f.valid?f.buy-f.sell:null;f.buyPct=f.valid?pct(f.buy,f.buy+f.sell):null;f.align=pct(f.same,f.valid);f.opposedShare=pct(f.opposedDelta,f.absDelta);f.effUp=f.up?prices.pathUp/Math.abs(f.up)*1000:null;f.effDown=f.down?prices.pathDown/Math.abs(f.down)*1000:null;
  const o=r.oi;o.net=finite(o.first)&&finite(o.last)?o.last-o.first:null;o.check=round(o.v[0]+o.v[1]-o.v[2]-o.v[3]+o.neutral-o.observedNet);o.raw=formatSide(o.v);o.weighted=formatSide(o.w);o.complete=o.valid===expected;o.identity=o.complete&&finite(o.net)?round(o.net-o.observedNet):null;
 }
 const ls=[];for(let t=start;t<=end;t+=STEP)ls.push(data.lsMap.get(t)??[t,null,null,null,null]);
 const sentiment={series:ls,parts:[]};
 for(let k=1;k<=3;k++){
  const rows=ls.filter(r=>finite(r[k]));sentiment.parts.push({start:finite(ls[0]?.[k])?ls[0][k]*100:null,end:finite(ls.at(-1)?.[k])?ls.at(-1)[k]*100:null,...stats(rows.map(r=>r[k]*100))});
 }
 const composite=ls.map(r=>[r[0],r.slice(1,4).every(finite)?mean(r.slice(1,4))*100:null]);
 sentiment.composite={start:composite[0][1],end:composite.at(-1)[1],...stats(composite.map(r=>r[1]).filter(finite)),series:composite};
 sentiment.premium=stats(ls.slice(1).map(r=>r[4]).filter(finite).map(x=>100*x));
 sentiment.fearStart=atOrBefore(data.fear,start);sentiment.fearEnd=atOrBefore(data.fear,end);result.sentiment=sentiment;
 result.funding={};
 for(const id of ['usdt','coin']){
  const row=data.funding[id]??[], a=atOrBefore(row,start),b=atOrBefore(row,end),events=row.filter(r=>r[0]>start&&r[0]<=end);
  let numerator=0,seconds=0,wn=0,wd=0,positive=0,negative=0,zero=0;
  for(let t=start;t<end;t+=STEP){const r=atOrBefore(row,t);if(!r)continue;const dt=Math.min(STEP,end-t),fr=r[1],o=data.marketMap[id]?.map.get(t)?.[7];numerator+=fr*dt;seconds+=dt;if(fr>0)positive+=dt;else if(fr<0)negative+=dt;else zero+=dt;if(finite(o)&&o>0){wn+=fr*dt*o;wd+=dt*o}}
  const costs=events.map(e=>{const oi=data.marketMap[id]?.map.get(e[0])?.[7];return finite(oi)&&oi>0&&(id==='coin'||e[2]>0)?oi*(id==='coin'?data.marketMap[id].contractSize:e[2])*e[1]:null});
  result.funding[id]={start:a?.[1]??null,end:b?.[1]??null,events,stats:stats(events.map(r=>r[1])),cumulative:sum(events.map(r=>r[1])),carry:seconds?numerator/seconds:null,carryWeighted:wd?wn/wd:null,carryCoverage:seconds/(end-start),positive:pct(positive,seconds),negative:pct(negative,seconds),zero:pct(zero,seconds),costs};
 }
 return result;
}
const api={STEP,prepare,analyze,formatSide,weight,atOrBefore,pct,stats};if(typeof module!=='undefined')module.exports=api;else root.WaveEngine=api;
})(globalThis);
