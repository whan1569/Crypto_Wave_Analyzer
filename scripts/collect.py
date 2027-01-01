#!/usr/bin/env python3
"""Collect public Binance 5m BTC data and Alternative.me daily sentiment. No keys."""
import argparse, base64, concurrent.futures, datetime as dt, gzip, json, pathlib, time, urllib.parse, urllib.request
STEP=300000
F='https://fapi.binance.com'; S='https://api.binance.com'; C='https://dapi.binance.com'
ROOT=pathlib.Path(__file__).resolve().parents[1]
def request(base,path,**q):
    url=base+path+('?' + urllib.parse.urlencode(q) if q else '')
    for retry in range(3):
        try:
            with urllib.request.urlopen(url,timeout=20) as r:
                d=json.load(r)
            if isinstance(d,dict) and 'code' in d and d['code']<0: raise ValueError(str(d))
            return d
        except Exception as e:
            if retry==2: raise RuntimeError(f'{url}: {e}') from e
            time.sleep(.5*(retry+1))
def ranges(a,b):
    while a<=b:
        z=min(b,a+499*STEP)
        yield a,z
        a=z+STEP
def date(x):return dt.datetime.fromtimestamp(x/1000,dt.timezone.utc).isoformat()
def collect(days):
    end=int(time.time()*1000)//STEP*STEP
    start=end-days*86400000
    fi=request(F,'/fapi/v1/exchangeInfo')['symbols']; ci=request(C,'/dapi/v1/exchangeInfo')['symbols']
    contracts=[dict(id='spot',symbol='BTCUSDT',name='Spot',base=S,kind='spot',unit=None),dict(id='usdt',symbol='BTCUSDT',name='USDT-M PERP',base=F,kind='usdt',unit='BTC'),dict(id='coin',symbol='BTCUSD_PERP',name='COIN-M PERP',base=C,kind='coin',unit='contracts',contractSize=100)]
    # COIN-M OI is keyed by contract type, not symbol. Restrict to the time
    # after the current quarterly cycle began, to avoid false roll deltas.
    active_c=[x for x in ci if x.get('pair')=='BTCUSD' and x.get('contractType') in ('CURRENT_QUARTER','NEXT_QUARTER')]
    cycle=max((x.get('onboardDate',start) for x in active_c if x['contractType']=='NEXT_QUARTER'),default=start)
    for prefix,items,base,kind in [('u',fi,F,'usdt'),('c',ci,C,'coin')]:
        for x in items:
            ct=x.get('contractType')
            if ct not in ('CURRENT_QUARTER','NEXT_QUARTER') or x.get('pair')!=('BTCUSDT' if prefix=='u' else 'BTCUSD'):continue
            contracts.append(dict(id=prefix+('q1' if ct=='CURRENT_QUARTER' else 'q2'),symbol=x['symbol'],name=('USDT-M ' if prefix=='u' else 'COIN-M ')+x['symbol'].split('_')[-1],base=base,kind=kind,unit='BTC' if prefix=='u' else 'contracts',contractSize=x.get('contractSize'),contractType=ct,fromTime=max(start,x.get('onboardDate',start),cycle if kind=='coin' else start)))
    jobs=[]
    def add(tag,base,path,params,a,b):
        for x,y in ranges(a,b):jobs.append((tag,base,path,{**params,'startTime':x,'endTime':y,'limit':500}))
    for m in contracts:
        a=m.get('fromTime',start)
        add(m['id']+'K',m['base'],{'spot':'/api/v3/klines','usdt':'/fapi/v1/klines','coin':'/dapi/v1/klines'}[m['kind']],{'symbol':m['symbol'],'interval':'5m'},max(start-STEP,a-STEP),end-STEP)
        if m['kind']!='spot':
            p={'symbol':m['symbol']} if m['kind']=='usdt' else {'pair':'BTCUSD','contractType':m.get('contractType','PERPETUAL')}
            add(m['id']+'O',m['base'],'/futures/data/openInterestHist',{**p,'period':'5m'},a,end)
    for tag,path in [('global','globalLongShortAccountRatio'),('acco','topLongShortAccountRatio'),('posit','topLongShortPositionRatio')]:
        add(tag,F,'/futures/data/'+path,{'symbol':'BTCUSDT','period':'5m'},start,end)
    add('premium',F,'/fapi/v1/premiumIndexKlines',{'symbol':'BTCUSDT','interval':'5m'},start-STEP,end-STEP)
    for tag,base,path,sym in [('fundU',F,'/fapi/v1/fundingRate','BTCUSDT'),('fundC',C,'/dapi/v1/fundingRate','BTCUSD_PERP')]:
        jobs.append((tag,base,path,dict(symbol=sym,startTime=start-86400000,endTime=end,limit=1000)))
    jobs.append(('fg','https://api.alternative.me','/fng/',dict(limit=days+4,format='json')))
    raw={}; errors=[]
    def work(job):
        tag,base,path,q=job
        try:return tag,request(base,path,**q),None
        except Exception as e:return tag,[],str(e)
    print(f'Collecting {len(jobs)} pages: {date(start)} to {date(end)}',flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        for i,(tag,result,error) in enumerate(ex.map(work,jobs)):
            if error:errors.append(error)
            if tag=='fg' and isinstance(result,dict):result=result.get('data',[])
            raw.setdefault(tag,[]).extend(result)
            if (i+1)%30==0:print(f'{i+1}/{len(jobs)} pages; {len(errors)} errors',flush=True)
    def vals(tag,field):return {int(x['timestamp']):float(x[field]) for x in raw.get(tag,[])}
    def klines(tag):return {int(x[0])+STEP:x for x in raw.get(tag,[])}
    markets=[]
    for m in contracts:
        km=klines(m['id']+'K'); oi=vals(m['id']+'O','sumOpenInterest')
        rows=[]
        for t,x in sorted(km.items()):
            if t<start or t>end:continue
            cm=m['kind']=='coin'
            rows.append([t,*map(float,x[1:5]),float(x[7 if cm else 5]),float(x[10 if cm else 9]),oi.get(t)])
        # Preserve OI-only timestamps as missing-price records (no fake bars).
        known={r[0] for r in rows}
        rows+= [[t,None,None,None,None,None,None,v] for t,v in oi.items() if t not in known and start<=t<=end]
        rows.sort(key=lambda x:x[0])
        markets.append({**{k:v for k,v in m.items() if k!='base'},'rows':rows})
    l=[vals(k,'longAccount') for k in ('global','acco','posit')]; pm=klines('premium')
    ls=[[t,*[h.get(t) for h in l],float(pm[t][4]) if t in pm else None] for t in sorted(set().union(*[set(h) for h in l],set(pm))) if start<=t<=end]
    funding={k:[list(x) for x in sorted(set((int(round(x['fundingTime']/1000)*1000),float(x['fundingRate']),float(x.get('markPrice') or 0)) for x in raw.get(tag,[])))] for k,tag in [('usdt','fundU'),('coin','fundC')]}
    fg=sorted([int(x['timestamp'])*1000,int(x['value']),x['value_classification']] for x in raw.get('fg',[]))
    return dict(version=1,source='Binance public market data / Alternative.me',snapshot=end,requestedStart=start,step=STEP,markets=markets,ls=ls,funding=funding,fear=fg,errors=errors)
def write(data,out):
    out.parent.mkdir(parents=True,exist_ok=True)
    raw=json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    encoded=base64.b64encode(gzip.compress(raw,mtime=0)).decode()
    # Separate scripts allow file:// offline usage and bounded Git blobs.
    prefix=out.stem
    for x in out.parent.glob(prefix+'-*.js'):x.unlink()
    chunks=[encoded[i:i+160000] for i in range(0,len(encoded),160000)]
    for i,chunk in enumerate(chunks):
        (out.parent/f'{prefix}-{i:02d}.js').write_text(f'globalThis.WAVE_DATA_CHUNKS = globalThis.WAVE_DATA_CHUNKS || [];\nglobalThis.WAVE_DATA_CHUNKS[{i}] = "{chunk}";\n',encoding='utf-8')
    out.write_text(json.dumps({'chunks':len(chunks),'snapshot':data['snapshot'],'markets':[(m['id'],len(m['rows'])) for m in data['markets']],'errors':len(data['errors'])},indent=2))
    (out.parent/'manifest.js').write_text('globalThis.WAVE_MANIFEST = '+json.dumps({'chunks':len(chunks),'snapshot':data['snapshot']})+';\n',encoding='utf-8')
    (out.parent/'snapshot.json').write_bytes(raw)
    print(f'{len(raw):,} JSON bytes, {len(encoded):,} encoded characters, {len(chunks)} chunks',flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--days',type=int,default=30);a=p.parse_args()
    if not 1<=a.days<=30:p.error('days must be 1–30')
    write(collect(a.days),ROOT/'data'/'sample.json')
