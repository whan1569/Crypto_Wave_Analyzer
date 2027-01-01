"use strict";
const E=globalThis.WaveEngine, $=id=>document.getElementById(id);
const colors={green:"#40d49b",red:"#ff7885",blue:"#78aaff",amber:"#e8b75c",purple:"#b29af7",gray:"#91a5bf",grid:"#29374a",muted:"#96a6b9",text:"#e6edf5"};
const KST=9*3600000, step=E.STEP, nfmt=(v,d=2)=>Number.isFinite(v)?v.toLocaleString("en-US",{maximumFractionDigits:d}):"—", sfmt=(v,d=2)=>Number.isFinite(v)?(v>0?"+":"")+nfmt(v,d):"—", pfmt=(v,d=2)=>Number.isFinite(v)?nfmt(v,d)+"%":"—", frfmt=v=>Number.isFinite(v)?(v>0?"+":"")+(v*100).toFixed(6)+"%":"—", clr=v=>v>0?"positive":v<0?"negative":"neutral", esc=s=>String(s??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
const dateInput=t=>new Date(t+KST).toISOString().slice(0,16), dateLabel=t=>Number.isFinite(t)?dateInput(t).replace("T"," "):"—", tickLabel=t=>dateLabel(t).slice(5), parseKST=s=>Date.parse(s+"+09:00"), snap=t=>Math.round(t/step)*step;
const waves={A:["급등 A","2026-12-31T06:05","2026-12-31T10:05"],B:["횡보 B","2026-12-31T10:05","2026-12-31T23:40"],B1:["횡보 전반","2026-12-31T10:05","2026-12-31T17:05"],B2:["횡보 후반","2026-12-31T17:05","2026-12-31T23:40"],C:["급락 C","2026-12-31T23:40","2027-01-01T01:55"]};
let data,state={start:0,end:0,viewStart:0,viewEnd:0,contract:"usdt",saved:[],drag:null,hover:null}, result, refreshFrame;
const finite=Number.isFinite, set=(id,html)=>$(id).innerHTML=html, text=(id,v)=>$(id).textContent=v;
const metric=(label,value,detail="",cls="")=>`<div class="metric"><div class="label">${esc(label)}</div><div class="value ${cls}">${value}</div><div class="detail">${esc(detail)}</div></div>`;
const row=(label,value,cls="")=>`<div class="data-row"><span class="muted">${esc(label)}</span><strong class="${cls}">${value}</strong></div>`;
const note=s=>`<p class="note">${esc(s)}</p>`;
const ratio=(l,r,ln,rn,lc="r",rc="g")=>{const tot=l+r;if(!finite(tot)||tot<=0)return '<div class="ratio"><span class="n" style="width:100%">데이터 없음</span></div>';return `<div class="ratio"><span class="${lc}" style="width:${100*l/tot}%">${100*l/tot>13?esc(ln)+" "+(100*l/tot).toFixed(1)+"%":""}</span><span class="${rc}" style="width:${100*r/tot}%">${100*r/tot>13?esc(rn)+" "+(100*r/tot).toFixed(1)+"%":""}</span></div>`};
function duration(ms){let m=Math.round(ms/60000);return [Math.floor(m/1440)?Math.floor(m/1440)+"일":"",Math.floor(m%1440/60)?Math.floor(m%1440/60)+"시간":"",m%60?m%60+"분":""].filter(Boolean).join(" ")||"0분"}
function table(headers,rows){return "<table><thead><tr>"+headers.map(x=>"<th>"+esc(x)+"</th>").join("")+"</tr></thead><tbody>"+rows.map(r=>"<tr>"+r.map(x=>"<td>"+x+"</td>").join("")+"</tr>").join("")+"</tbody></table>"}
function marked(v,d=2){return `<span class="${clr(v)}">${sfmt(v,d)}</span>`}
function validate(raw){
 if(raw.version!==1||raw.step!==step||!Array.isArray(raw.markets)||!Array.isArray(raw.ls)||!Array.isArray(raw.fear)||!raw.funding)throw Error("지원하지 않는 데이터 형식");
 if(raw.markets.length>25||!raw.markets.some(m=>m.id==="usdt")||!raw.markets.some(m=>m.id==="spot"))throw Error("BTCUSDT 현물/선물 데이터 필요");
 for(const m of raw.markets){if(typeof m.id!=="string"||!Array.isArray(m.rows)||m.rows.length>100000)throw Error("계약 데이터 형식 오류");let last=0;for(const r of m.rows){if(!Array.isArray(r)||r.length!==8||!finite(r[0])||r[0]<=last||r[0]%step!==0||r.slice(1).some(v=>v!==null&&!finite(v)))throw Error("관측치 형식/시간 오류");last=r[0]}}
 return raw;
}
async function loadOffline(){
 const manifest=globalThis.WAVE_MANIFEST;if(!manifest||!Number.isInteger(manifest.chunks)||manifest.chunks<1||manifest.chunks>100)throw Error("데이터 manifest 누락");
 await Promise.all(Array.from({length:manifest.chunks},(_,i)=>new Promise((resolve,reject)=>{const s=document.createElement("script");s.src="data/sample-"+String(i).padStart(2,"0")+".js";s.onload=resolve;s.onerror=()=>reject(Error("데이터 파일 누락: "+s.src));document.head.append(s)})));
 const base64=globalThis.WAVE_DATA_CHUNKS.join(""),bytes=Uint8Array.from(atob(base64),x=>x.charCodeAt(0));
 const decoded=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
 return JSON.parse(decoded);
}
function init(raw){
 data=E.prepare(validate(raw));const times=data.times;
 if(times.length<2)throw Error("가격 관측치 부족");
 state.min=times[0];state.max=times.at(-1);state.contract="usdt";state.saved=[];
 $("contract").replaceChildren(...Object.values(data.marketMap).filter(m=>m.id!=="spot").map(m=>{let o=document.createElement("option");o.value=m.id;o.textContent=m.name+" · "+m.symbol;return o}));
 $("contract").value="usdt";$("refMode").value="latest";text("datasetStatus","실제 시장 스냅샷");$("datasetStatus").classList.remove("error");
 text("coverage",dateLabel(state.min)+" → "+dateLabel(state.max)+"  ·  "+nfmt(times.length,0)+"개 가격 관측치");
 text("footerSnapshot","Snapshot "+dateLabel(data.snapshot)+" KST");
 for(const b of document.querySelectorAll("[data-wave]")){const w=waves[b.dataset.wave];b.disabled=parseKST(w[1])<state.min||parseKST(w[2])>state.max}
 const selected=waves.B;
 if(parseKST(selected[1])>=state.min&&parseKST(selected[2])<=state.max){
  state.start=parseKST(selected[1]);state.end=parseKST(selected[2]);state.viewStart=Math.max(state.min,parseKST(waves.A[1])-3600000);state.viewEnd=Math.min(state.max,parseKST(waves.C[2])+3600000);
  state.saved=["A","B","B1","B2","C"].filter(k=>parseKST(waves[k][1])>=state.min&&parseKST(waves[k][2])<=state.max).map(k=>({name:waves[k][0],start:parseKST(waves[k][1]),end:parseKST(waves[k][2])}));
 }else{state.start=Math.max(state.min,state.max-86400000);state.end=state.max;state.viewStart=state.start;state.viewEnd=state.end}
 update();
}
function choose(start,end,focus=false){start=Math.max(state.min,Math.min(state.max-step,snap(start)));end=Math.max(start+step,Math.min(state.max,snap(end)));state.start=start;state.end=end;if(focus||start<state.viewStart||end>state.viewEnd){let margin=Math.max(step*2,(end-start)*.1);setView(start-margin,end+margin)}update()}
function setView(a,b){let width=Math.min(state.max-state.min,Math.max(12*step,b-a));a=snap(a);a=Math.max(state.min,Math.min(state.max-width,a));state.viewStart=a;state.viewEnd=snap(a+width);if(state.viewEnd>state.max)state.viewEnd=state.max}
function options(){const mode=$("refMode").value;let ref=mode==="end"?data.marketMap.usdt.map.get(state.end)?.[4]:mode==="manual"?Number($("refPrice").value):data.marketMap.usdt.map.get(state.max)?.[4];if(!finite(ref)||ref<=0)ref=data.marketMap.usdt.map.get(state.max)?.[4];if(mode!=="manual")$("refPrice").value=ref;$("refPrice").disabled=mode!=="manual";return {ref,lambda:$("decayOn").checked?Number($("decay").value):0,ownDirection:$("directionMode").value==="own"}}
function update(){
 if(!data)return;
 const opts=options();result=E.analyze(data,state.start,state.end,opts);const p=result.prices,r=result.markets[state.contract]||result.markets.usdt,o=r.oi,f=r.flow;
 $("startTime").value=dateInput(state.start);$("endTime").value=dateInput(state.end);
 for(const b of document.querySelectorAll("[data-wave]")){const w=waves[b.dataset.wave];b.classList.toggle("active",parseKST(w[1])===state.start&&parseKST(w[2])===state.end)}
 text("selectionStatus",dateLabel(state.start)+"  →  "+dateLabel(state.end)+" · "+duration(state.end-state.start)+" · "+p.count+"/"+result.expected+"개 가격 변화");
 text("oiUnit",r.meta.unit==="contracts"?"계약 수 · $"+r.meta.contractSize:"BTC");text("flowContract",r.meta.name);
 text("decayLabel",opts.lambda?opts.lambda.toFixed(1)+"%":"OFF");$("decay").disabled=!$("decayOn").checked;
 set("summary",[
 metric("가격 변화",marked(p.ret,3)+"%","$"+nfmt(p.start,1)+" → $"+nfmt(p.end,1)),metric("USDT OI 순변화",marked(result.markets.usdt.oi.net,2),"BTC · 관측 순변화"),metric("가격 직진성",pfmt(p.direct,1),p.up+" 상승 · "+p.down+" 하락"),metric("현물 CVD",marked(result.markets.spot.flow.cvd), "BTC"),metric("USDT 무기한 CVD",marked(result.markets.usdt.flow.cvd),"BTC"),metric("구간 길이",esc(duration(state.end-state.start)),result.expected+" × 5분")].join(""));
 renderOI(r);renderPath(r);renderFlow("spotPanel",result.markets.spot);renderFlow("futuresPanel",r);renderContracts();renderSentiment();renderFunding();renderForce(r);renderComparison();renderQuality(r);drawMain();
 drawLine("cumChart",[{name:"롱 축적",color:colors.red,rows:o.cumulative.map(x=>[x[0],x[1]])},{name:"숏 축적",color:colors.green,rows:o.cumulative.map(x=>[x[0],x[2]])},{name:"롱 해소",color:colors.amber,rows:o.cumulative.map(x=>[x[0],finite(x[3])?-x[3]:null])},{name:"숏 해소",color:colors.blue,rows:o.cumulative.map(x=>[x[0],finite(x[4])?-x[4]:null])}],"cumLegend",true);
 drawLine("flowChart",[{name:"현물",color:colors.green,rows:result.markets.spot.flow.cumulative},{name:r.meta.name,color:colors.blue,rows:r.flow.cumulative}],"flowLegend",true);
 drawLine("lsChart",["전체 계정","상위 계정","상위 포지션"].map((name,i)=>({name,color:[colors.blue,colors.amber,colors.green][i],rows:result.sentiment.series.map(x=>[x[0],finite(x[i+1])?x[i+1]*100:null])})),null,false);
 drawLine("premiumChart",[{name:"Premium %",color:colors.purple,rows:result.sentiment.series.map(x=>[x[0],finite(x[4])?x[4]*100:null])}],null,true);
}
function renderOI(r){const o=r.oi,v=o.v;let max=Math.max(1,...v);
 const split=(name,b,u)=>`<div class="split-row"><span class="negative">−${nfmt(u)}</span><strong>${name}</strong><span class="positive">+${nfmt(b)}</span></div><div class="splitbar"><div class="left"><i style="width:${100*u/max}%"></i></div><div class="center"></div><div class="right"><i style="width:${100*b/max}%"></i></div></div>${row("순축적 추정",marked(b-u))}`;
 set("oiPanel",split("롱",v[0],v[2])+split("숏",v[1],v[3])+'<div class="metric-grid">'+metric("총 축적","+"+nfmt(v[0]+v[1]))+metric("총 해소","−"+nfmt(v[2]+v[3]))+metric("관측 OI 순변화",marked(o.observedNet))+metric("최고 OI",nfmt(o.peak),dateLabel(o.peakTime))+"</div>"+row("시작 → 종료 OI",nfmt(o.first)+" → "+nfmt(o.last))+row("중립 가격 구간 OI",marked(o.neutral))+(o.complete?"":note("누락된 구간은 연결하지 않음. 관측된 변화만 집계; 기간 전체 순변화와 다를 수 있음.")));
}
function renderPath(r){const p=result.prices,o=r.oi,c=o.count;
 set("pathPanel",row("가격 고가 / 저가","$"+nfmt(p.high,1)+" / $"+nfmt(p.low,1))+row("상승 · 하락 5분 구간",p.up+" / "+p.down)+ratio(p.down,p.up,"하락","상승")+row("누적 상승 · 하락 이동폭","$"+nfmt(p.pathUp,1)+" / $"+nfmt(p.pathDown,1))+ratio(p.pathDown,p.pathUp,"하락","상승")+row("상승 시 OI 변동 빈도",nfmt(c[0],0)+" 축적 / "+nfmt(c[3],0)+" 해소")+ratio(c[3],c[0],"해소","축적","gray","b")+row("하락 시 OI 변동 빈도",nfmt(c[1],0)+" 축적 / "+nfmt(c[2],0)+" 해소")+ratio(c[2],c[1],"해소","축적","gray","b")+table(["최장 연속","상승 방향","하락 방향"],[["가격",duration(p.runUp*step),duration(p.runDown*step)],["OI 축적",duration(o.maxStreak[0]*step),duration(o.maxStreak[1]*step)],["OI 해소",duration(o.maxStreak[3]*step),duration(o.maxStreak[2]*step)]])+row("정체 / OI 동일 / 누락",o.neutralCount+" / "+o.zero+" / "+o.missing)+note("빈도는 OI 변화가 있는 해당 방향 구간 기준. 가격 직진성은 |순 이동| ÷ 전체 이동 거리."));
}
function renderFlow(id,r){const f=r.flow;set(id,'<div class="metric-grid">'+metric("CVD",marked(f.cvd),"BTC")+metric("공격적 매수 비중",pfmt(f.buyPct,2))+"</div>"+ratio(f.sell,f.buy,"매도","매수")+row("공격적 매수 / 매도",nfmt(f.buy)+" / "+nfmt(f.sell))+row("상승 시 CVD",marked(f.up))+row("하락 시 CVD",marked(f.down))+row("횡보 시 CVD",marked(f.flat))+row("가격 방향과 CVD 일치",pfmt(f.align,1)+" · "+f.same+"/"+f.valid)+row("반대 방향 CVD 비중",pfmt(f.opposedShare,2))+row("CVD 양 / 음 / 0 빈도",f.pos+" / "+f.neg+" / "+f.zero)+row("관측 / 누락",f.valid+" / "+f.missing))}
function renderContracts(){
 const all=Object.values(result.markets);set("flowDetails",table(["시장","상승 시 CVD","하락 시 CVD","상승 반응 $/1k BTC","하락 반응 $/1k BTC","반대 CVD 비중"],all.map(r=>[esc(r.meta.name),marked(r.flow.up),marked(r.flow.down),nfmt(r.flow.effUp,1),nfmt(r.flow.effDown,1),pfmt(r.flow.opposedShare,1)]))+note("반응 효율 = 공통 가격 누적 이동폭 ÷ 해당 방향의 순 CVD 절댓값 × 1,000. 계약 자체 방향 모드의 경우 공통 가격 대비 반응값은 해석에 주의. 흡수율 대용치는 반대 방향 5분 순체결 절댓값의 비중이며 실제 호가 흡수율은 아님."));
 set("contractTable",table(["시장 / 심볼","OI 단위","OI 순변화","롱 축적","롱 해소","숏 축적","숏 해소","CVD BTC","OI 관측"],all.map(r=>{let o=r.oi,v=o.v,s=r.meta.id==="spot";return [esc(r.meta.name)+"<br><small class='muted'>"+esc(r.meta.symbol)+"</small>",s?"—":esc(r.meta.unit),s?"—":marked(o.observedNet),s?"—":nfmt(v[0]),s?"—":"−"+nfmt(v[2]),s?"—":nfmt(v[1]),s?"—":"−"+nfmt(v[3]),marked(r.flow.cvd),s?"—":`<span class="${o.complete?"positive":"warn"}">${o.valid}/${result.expected}</span>`]})));
}
function renderSentiment(){const s=result.sentiment, labels=["전체 계정 LS","상위 계정 ACCO","상위 포지션 POSIT"];set("sentimentPanel",table(["롱 비중","시작","종료","변화 pp","평균","최저 / 최고"],s.parts.map((x,i)=>[labels[i],pfmt(x.start),pfmt(x.end),finite(x.start)&&finite(x.end)?marked(x.end-x.start):"—",pfmt(x.mean),pfmt(x.min)+" / "+pfmt(x.max)]))+row("상위 POSIT – 전체 LS 괴리",finite(s.parts[2].end)&&finite(s.parts[0].end)?marked(s.parts[2].end-s.parts[0].end)+" pp":"—")+row("GMT 롱 편향 참고 (0–100)",nfmt(s.composite.start)+" → "+nfmt(s.composite.end))+note("참고 점수 = LS 3종 롱 비중 단순평균, 미검증 모델. 실제 롱·숏 보유량 및 공포·탐욕 지수가 아님."));
 let a=s.fearStart,b=s.fearEnd;
 set("fearPanel",'<div class="metric-grid">'+metric("시작",a?'<span class="fear-value">'+a[1]+'</span>':"—",a?dateLabel(a[0]):"")+metric("종료",b?'<span class="fear-value">'+b[1]+'</span>':"—",b?dateLabel(b[0]):"")+'</div>'+(b?`<div class="gauge"><i style="left:${Math.max(0,Math.min(100,b[1]))}%"></i></div>`:"")+row("변화",a&&b?marked(b[1]-a[1],0):"—")+row("종료 상태",b?esc(b[2]):"—")+note("Alternative.me 일별 지수 · 해당 시각 이전 공개된 최근 일별 값만 사용."));
 set("premiumPanel",'<div class="metric-grid">'+metric("평균 프리미엄",pfmt(s.premium.mean,5))+metric("관측치",nfmt(s.premium.count,0))+'</div>'+row("최저 / 최고",pfmt(s.premium.min,5)+" / "+pfmt(s.premium.max,5))+note("USDT 무기한 5분 프리미엄 지수 종가. 실제 정산 펀딩비와 별도의 원천 지표."));
}
function renderFunding(){if(!result)return;const id=$("fundSelect").value,f=result.funding[id];let cost=f.costs.filter(finite).reduce((a,b)=>a+b,0);
 set("fundPanel",'<div class="metric-grid">'+metric("실제 정산 평균",frfmt(f.stats.mean),f.events.length+"회 정산")+metric("구간 누적 정산",frfmt(f.cumulative),f.events.length?"단순 합계":"정산 없음")+metric("시간 가중 참고값",frfmt(f.carry),"직전 정산값 유지 가정")+metric("OI 가중 참고값",frfmt(f.carryWeighted),"직전 정산값 × OI")+'</div>'+row("시작 → 종료 최신 정산",frfmt(f.start)+" → "+frfmt(f.end))+row("정산 최저 / 최고",frfmt(f.stats.min)+" / "+frfmt(f.stats.max))+row("양수 / 음수 시간 비중 (참고)",pfmt(f.positive,1)+" / "+pfmt(f.negative,1))+row("정산 이체 규모 추정",f.costs.some(finite)?"$"+sfmt(cost):"—")+table(["정산시각 KST","확정 비율","롱 → 숏 USD 추정"],f.events.map((r,i)=>[dateLabel(r[0]),frfmt(r[1]),finite(f.costs[i])?"$"+sfmt(f.costs[i],0):"—"]))+note("양수는 롱이 숏에 지급. 음수는 반대. 시간/OI 가중 참고값은 과거 예상 펀딩비의 실측 평균이 아님. 이체 규모는 OI 명목가치 × 정산율."));
 drawLine("fundChart",[{name:"최근 정산값",color:colors.amber,rows:[ [state.start,finite(f.start)?f.start*100:null],...f.events.flatMap((x,i)=>[[x[0]-1,finite(i?f.events[i-1][1]:f.start)?(i?f.events[i-1][1]:f.start)*100:null],[x[0],x[1]*100]]),[state.end,finite(f.end)?f.end*100:null]]}],null,true);
}
function renderForce(r){const o=r.oi,raw=o.raw,w=o.weighted, label=r.meta.unit||"", last=o.forceSeries.at(-1),prev=o.forceSeries.at(-2),delta=finite(last?.[2])&&finite(prev?.[2])?last[2]-prev[2]:null;
 set("forcePanel",'<div class="metric-grid">'+metric("Global Force",marked(raw.force),label+" · 거리 미적용")+metric("Local Force",marked(w.force),label+" 가중값")+metric("Global Bias",pfmt(raw.bias,2),"총 방향 변동량 대비")+metric("Local Bias",pfmt(w.bias,2),"총 거리 가중 변동량 대비")+'</div>'+table(["분류","원본","거리 가중"],[["롱 주도 축적",nfmt(o.v[0]),nfmt(o.w[0])],["롱 주도 해소","−"+nfmt(o.v[2]),"−"+nfmt(o.w[2])],["숏 주도 축적",nfmt(o.v[1]),nfmt(o.w[1])],["숏 주도 해소","−"+nfmt(o.v[3]),"−"+nfmt(o.w[3])],["롱 순축적 추정",marked(raw.long),marked(w.long)],["숏 순축적 추정",marked(raw.short),marked(w.short)],["총 변동량",nfmt(raw.gross),nfmt(w.gross)]])+row("최근 5분 가중 편향 변화",marked(delta))+note("누적 추이와 최근 변화량은 고정 기준가로 계산하며 과거 당시의 기준가를 재구성한 것이 아님.")+note("모형: (숏 축적 − 숏 해소) − (롱 축적 − 롱 해소). 가중치 exp(−거리%/λ). 해소가 기존 구간 이전 포지션일 수 있어 실제 잔존 포지션·물리적 합력·청산량으로 해석하지 않음. 현재 기준가 $"+nfmt(result.ref,1)+"."));
 drawLine("forceTrend",[{name:"원본 누적 편향",color:colors.gray,rows:o.forceSeries.map(x=>[x[0],x[1]])},{name:"고정 기준가 누적 편향",color:colors.blue,rows:o.forceSeries.map(x=>[x[0],x[2]])}],"forceLegend",true);drawBins(o.bins);
}
function renderComparison(){let opts=options();set("comparison",state.saved.length?table(["구간","가격 변화","OI 순변화 BTC","현물 CVD","선물 CVD","직진성","순편향","거리 가중",""],state.saved.map((x,i)=>{let z=E.analyze(data,x.start,x.end,opts),o=z.markets.usdt.oi;return ["<strong>"+esc(x.name)+"</strong><br><small class='muted'>"+dateLabel(x.start)+" → "+dateLabel(x.end)+"</small>",marked(z.prices.ret,3)+"%",marked(o.observedNet),marked(z.markets.spot.flow.cvd),marked(z.markets.usdt.flow.cvd),pfmt(z.prices.direct,1),marked(o.raw.force),marked(o.weighted.force),`<button class="remove" data-open="${i}">보기</button> <button class="remove" data-remove="${i}">삭제</button>`]})):note("구간 저장 버튼을 눌러 비교할 파동을 추가하세요."))}
function renderQuality(r){const o=r.oi,p=result.prices,bad=!o.complete||p.count!==result.expected||Math.abs(o.check)>1e-6||finite(o.identity)&&Math.abs(o.identity)>1e-6||o.weightedMissing>0;
 text("qualityBadge",bad?"일부 관측 누락 / 확인 필요":"산술 검증 일치");$("qualityBadge").className="chip "+(bad?"warn":"positive");
 set("qualityPanel",row("가격 관측",p.count+"/"+result.expected)+row("선택 계약 OI 변화",o.valid+"/"+result.expected)+row("OI 분류 잔차",nfmt(o.check,8))+row("구간 끝점-관측 변화 잔차",finite(o.identity)?nfmt(o.identity,8):"누락 구간으로 검증 불가")+row("거리 가중 제외",nfmt(o.weightedMissing,0))+row("LS 관측 LS/ACCO/POSIT",result.sentiment.parts.map(x=>x.count).join(" / "))+row("데이터 수집 요청 오류",nfmt(data.errors?.length??0,0))+note("가격·OI 타임스탬프를 5분 경계로 맞춰 계산. 누락/0 OI는 연결하지 않으며 가격 보합 OI는 중립으로 분류. COIN 분기물은 현재 만기 주기 이전 OI 미표시."));
}
function fit(canvas){const dpr=Math.min(devicePixelRatio||1,2),w=Math.max(canvas.clientWidth,100),h=Math.max(canvas.clientHeight,100);if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}const c=canvas.getContext("2d");c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);c.font="11px system-ui";c.lineWidth=1;return {c,w,h}}
function axis(c,x,y,txt,align="left"){c.textAlign=align;c.fillStyle=colors.muted;c.fillText(txt,x,y)}
function drawMain(){if(!data)return;
 const canvas=$("mainChart"),{c,w,h}=fit(canvas),L=12,R=w-68,W=R-L,top=15,bot=h*.67,oiTop=h*.73,oiBot=h-27,Vs=state.viewStart,Ve=state.viewEnd;
 const rows=data.marketMap.usdt.rows.filter(r=>r[0]>=Vs&&r[0]<=Ve&&finite(r[4]));if(!rows.length)return;
 const x=t=>L+(t-Vs)/(Ve-Vs)*W,pxs=rows.flatMap(r=>[r[2],r[3]]),min=Math.min(...pxs),max=Math.max(...pxs),pad=Math.max(1,(max-min)*.06),lo=min-pad,hi=max+pad,y=p=>bot-(p-lo)/(hi-lo)*(bot-top);
 for(let i=0;i<=4;i++){let p=lo+(hi-lo)*i/4,yy=y(p);c.strokeStyle=colors.grid;c.beginPath();c.moveTo(L,yy);c.lineTo(R,yy);c.stroke();axis(c,R+5,yy+4,nfmt(p,0))}
 let n=Math.min(7,Math.max(2,Math.floor(W/100)));for(let i=0;i<=n;i++){let t=Vs+(Ve-Vs)*i/n,xx=x(t);c.strokeStyle=colors.grid;c.beginPath();c.moveTo(xx,top);c.lineTo(xx,oiBot);c.stroke();axis(c,xx,h-9,tickLabel(snap(t)),i===0?"left":i===n?"right":"center")}
 const groupSize=Math.max(1,Math.ceil(rows.length/Math.max(60,Math.floor(W/4)))),bw=Math.max(1.2,Math.min(12,W/(rows.length/groupSize)*.66));
 for(let i=0;i<rows.length;i+=groupSize){let g=rows.slice(i,i+groupSize),o=g[0][1],cl=g.at(-1)[4],hh=Math.max(...g.map(r=>r[2])),ll=Math.min(...g.map(r=>r[3])),xx=x((g[0][0]+g.at(-1)[0])/2);c.strokeStyle=c.fillStyle=cl>=o?colors.green:colors.red;c.beginPath();c.moveTo(xx,y(hh));c.lineTo(xx,y(ll));c.stroke();c.fillRect(xx-bw/2,Math.min(y(o),y(cl)),bw,Math.max(1,Math.abs(y(o)-y(cl))))}
 const ois=rows.map(r=>r[7]).filter(v=>finite(v)&&v>0);if(ois.length){let a=Math.min(...ois),b=Math.max(...ois),yy=v=>oiBot-(v-a)/(b-a||1)*(oiBot-oiTop);c.strokeStyle=colors.amber;c.lineWidth=1.5;c.beginPath();let started=false;for(const r of rows){if(!finite(r[7])||r[7]<=0){started=false;continue}if(started)c.lineTo(x(r[0]),yy(r[7]));else{c.moveTo(x(r[0]),yy(r[7]));started=true}}c.stroke();axis(c,R+4,oiTop+3,nfmt(b,0));axis(c,R+4,oiBot,nfmt(a,0));axis(c,L,oiTop-5,"OI · BTC");}
 let start=state.drag?.a??state.start,end=state.drag?.b??state.end;if(start>end)[start,end]=[end,start];const sx=Math.max(L,Math.min(R,x(start))),ex=Math.max(L,Math.min(R,x(end)));
 if(end>=Vs&&start<=Ve){c.fillStyle="#497fdc28";c.fillRect(sx,top,Math.max(1,ex-sx),oiBot-top);for(const xx of [sx,ex]){c.strokeStyle="#81adff";c.lineWidth=1.4;c.beginPath();c.moveTo(xx,top);c.lineTo(xx,oiBot);c.stroke();c.fillStyle="#81adff";c.fillRect(xx-3,(top+bot)/2-12,6,24)}}
 if(finite(state.hover)&&state.hover>=Vs&&state.hover<=Ve){const xx=x(state.hover);c.strokeStyle="#a5b4c6";c.setLineDash([3,4]);c.beginPath();c.moveTo(xx,top);c.lineTo(xx,oiBot);c.stroke();c.setLineDash([])}
 canvas.dataset.left=L;canvas.dataset.right=R;
}
function drawLine(id,series,legend,zero){const canvas=$(id),{c,w,h}=fit(canvas),L=12,R=w-62,T=14,B=h-23, all=series.flatMap(s=>s.rows.map(r=>r[1]).filter(finite));if(legend)set(legend,series.map(s=>`<span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span>`).join(""));if(!all.length){axis(c,L,T+8,"구간 데이터 없음");return}
 let lo=Math.min(...all),hi=Math.max(...all);if(zero){lo=Math.min(lo,0);hi=Math.max(hi,0)}if(lo===hi){const p=Math.max(.001,Math.abs(lo)*.02);lo-=p;hi+=p}const x=t=>L+(t-state.start)/(state.end-state.start)*(R-L),y=v=>B-(v-lo)/(hi-lo)*(B-T);
 for(let k=0;k<4;k++){let v=lo+(hi-lo)*k/3,yy=y(v);c.strokeStyle=colors.grid;c.beginPath();c.moveTo(L,yy);c.lineTo(R,yy);c.stroke();axis(c,R+4,yy+4,nfmt(v,Math.abs(hi-lo)<1?4:1))}
 for(const s of series){c.strokeStyle=s.color;c.lineWidth=1.8;c.beginPath();let started=false;for(const v of s.rows){if(!finite(v[1])){started=false;continue}const xx=x(v[0]),yy=y(v[1]);if(started)c.lineTo(xx,yy);else{c.moveTo(xx,yy);started=true}}c.stroke()}
 for(let k=0;k<4;k++){let t=state.start+(state.end-state.start)*k/3;axis(c,x(t),h-5,tickLabel(snap(t)),k===0?"left":k===3?"right":"center")}
}
function drawBins(bins){const canvas=$("forceChart"),{c,w,h}=fit(canvas);const labels=["0–.25%",".25–.5%","0.5–1%","1–2%","2–5%",">5%"],max=Math.max(1,...bins.flat().map(Math.abs)),mid=h/2,bw=(w-22)/6;axis(c,10,12,"거리별 원본 / 가중 기여");c.strokeStyle=colors.grid;c.beginPath();c.moveTo(10,mid);c.lineTo(w-10,mid);c.stroke();bins.forEach((b,i)=>{let x=10+i*bw;for(let j=0;j<2;j++){let v=b[j],height=Math.abs(v)/max*(mid-23);c.fillStyle=j?colors.blue:"#60748e";c.fillRect(x+bw*.15+j*bw*.32,v>=0?mid-height:mid,bw*.26,height)}axis(c,x+bw/2,h-6,labels[i],"center")})}
function dragTime(e){let c=$("mainChart"),rect=c.getBoundingClientRect(),l=+c.dataset.left,r=+c.dataset.right;return Math.max(state.viewStart,Math.min(state.viewEnd,snap(state.viewStart+(e.clientX-rect.left-l)/(r-l)*(state.viewEnd-state.viewStart))))}
function pointerMove(e){if(!data)return;let t=dragTime(e);state.hover=t;if(state.drag){if(state.drag.mode==="start")state.drag.a=Math.min(t,state.drag.b-step);else if(state.drag.mode==="end")state.drag.b=Math.max(t,state.drag.a+step);else state.drag.b=t;drawMain();return}
 const r=data.marketMap.usdt.map.get(t),box=$("chartTooltip");if(!r){box.hidden=true;drawMain();return}box.hidden=false;box.textContent=dateLabel(t)+"  |  Close $"+nfmt(r[4],1)+"  |  OI "+nfmt(r[7]);let rect=$("chartBox").getBoundingClientRect();box.style.left=Math.max(3,Math.min(rect.width-box.offsetWidth-4,e.clientX-rect.left+12))+"px";box.style.top="15px";drawMain()
}
function wire(){
 $("mainChart").addEventListener("pointerdown",e=>{if(!data||e.button!==0)return;let t=dragTime(e),tol=(state.viewEnd-state.viewStart)*10/$("mainChart").clientWidth,mode=Math.abs(t-state.start)<=tol?"start":Math.abs(t-state.end)<=tol?"end":"new";state.drag=mode==="new"?{a:t,b:t,mode}:{a:state.start,b:state.end,mode};$("mainChart").setPointerCapture(e.pointerId);$("chartTooltip").hidden=true;drawMain()});
 $("mainChart").addEventListener("pointermove",pointerMove);
 $("mainChart").addEventListener("pointerup",e=>{if(!state.drag)return;let {a,b,mode}=state.drag;if(mode==="new")b=dragTime(e);state.drag=null;if(Math.abs(a-b)<step){b=Math.min(state.max,a+step);a=Math.min(a,b-step)}choose(Math.min(a,b),Math.max(a,b));});
 $("mainChart").addEventListener("pointercancel",()=>{state.drag=null;drawMain()});
 $("mainChart").addEventListener("pointerleave",()=>{state.hover=null;$("chartTooltip").hidden=true;drawMain()});
 $("mainChart").addEventListener("wheel",e=>{if(!data)return;e.preventDefault();let at=dragTime(e),width=state.viewEnd-state.viewStart,newWidth=Math.max(step*12,Math.min(state.max-state.min,width*Math.exp(e.deltaY*.0015))),rel=(at-state.viewStart)/width;setView(at-newWidth*rel,at+newWidth*(1-rel));drawMain()},{passive:false});
 $("presets").addEventListener("click",e=>{let k=e.target.dataset.wave;if(k&&data){let w=waves[k];choose(parseKST(w[1]),parseKST(w[2]),true)}});
 $("periods").addEventListener("click",e=>{if(!data)return;let h=Number(e.target.dataset.period);if(!h)return;document.querySelectorAll("[data-period]").forEach(b=>b.classList.toggle("active",b===e.target));let a=Math.max(state.min,state.max-h*3600000);setView(a,state.max);choose(a,state.max)});
 $("allView").onclick=()=>{if(data){setView(state.min,state.max);choose(state.min,state.max)}};
 $("panLeft").onclick=()=>{if(data){let k=(state.viewEnd-state.viewStart)*.6;setView(state.viewStart-k,state.viewEnd-k);drawMain()}};
 $("panRight").onclick=()=>{if(data){let k=(state.viewEnd-state.viewStart)*.6;setView(state.viewStart+k,state.viewEnd+k);drawMain()}};
 $("focusSelection").onclick=()=>{if(data)choose(state.start,state.end,true)};
 $("applyRange").onclick=()=>{if(!data)return;let a=parseKST($("startTime").value),b=parseKST($("endTime").value);if(!finite(a)||!finite(b)||a>=b||a<state.min||b>state.max){text("selectionStatus","유효한 KST 시작/종료 시간을 입력하세요 (데이터 범위 안).");return}choose(a,b,true)};
 $("contract").onchange=()=>{state.contract=$("contract").value;update()};
 for(const id of ["directionMode","refMode","refPrice","decayOn"])$(id).onchange=update;
 $("decay").oninput=()=>{cancelAnimationFrame(refreshFrame);refreshFrame=requestAnimationFrame(update)};
 $("fundSelect").onchange=renderFunding;
 $("saveRange").onclick=()=>{if(!data)return;if(state.saved.length>=20){text("selectionStatus","비교 구간은 최대 20개까지 저장할 수 있습니다.");return}state.saved.push({name:"선택 "+(state.saved.length+1),start:state.start,end:state.end});renderComparison()};
 $("clearRanges").onclick=()=>{state.saved=[];renderComparison()};
 $("comparison").onclick=e=>{const k=e.target.dataset;if(k.open!==undefined){let s=state.saved[+k.open];if(s)choose(s.start,s.end,true)}if(k.remove!==undefined){state.saved.splice(+k.remove,1);renderComparison()}};
 $("importBtn").onclick=()=>$("importFile").click();
 $("importFile").onchange=async e=>{try{let f=e.target.files[0];if(f)init(JSON.parse(await f.text()))}catch(err){text("datasetStatus","가져오기 실패: "+err.message);$("datasetStatus").classList.add("error")}finally{e.target.value=""}};
 $("exportBtn").onclick=()=>{if(!result)return;let out={source:data.source,snapshot:data.snapshot,start:result.start,end:result.end,settings:options(),prices:result.prices,markets:Object.fromEntries(Object.entries(result.markets).map(([k,v])=>[k,{symbol:v.meta.symbol,unit:v.meta.unit,oi:v.oi,flow:v.flow}])),sentiment:result.sentiment,funding:result.funding};let url=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="wave-"+dateInput(state.start).replace(/:/g,"")+"-analysis.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
 new ResizeObserver(()=>{if(data){cancelAnimationFrame(refreshFrame);refreshFrame=requestAnimationFrame(update)}}).observe($("chartBox"));
}
wire();loadOffline().then(init).catch(e=>{text("datasetStatus","로드 실패");$("datasetStatus").classList.add("error");set("selectionStatus",'<div class="failure">'+esc(e.message)+' · scripts/collect.py로 데이터 재생성하거나 snapshot.json을 가져오세요.</div>')});
