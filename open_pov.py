"""Build a separate verified player POV library. Run from the study root."""
import csv, hashlib, json, gzip, requests, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import duckdb as db

video_rev = '8d7deddcd30c081fb197b75f58b4a0fba1117b9d'
demo_rev = '912a363098feec3f220e41d68634d2f71676c28b'
root='https://huggingface.co/datasets/blanchon/'
base=root+'opencs2_dataset/resolve/'+video_rev+'/'
def download(url, path, sha=None):
    if path.exists() and (not sha or hashlib.sha256(path.read_bytes()).hexdigest()==sha):
        return path
    path.parent.mkdir(exist_ok=True,parents=True)
    for i in range(3):
        try:
            r=requests.get(url,timeout=40)
            r.raise_for_status()
            if sha and hashlib.sha256(r.content).hexdigest()!=sha: raise ValueError('hash')
            if path.suffix=='.parquet' and r.content[-4:]!=b'PAR1': raise ValueError('format')
            path.write_bytes(r.content)
            return path
        except (requests.RequestException,ValueError):
            if i==2: raise
            time.sleep(2**i)

def sources():
    meta=requests.get('https://huggingface.co/api/datasets/blanchon/cs2_dataset_demo/tree/'+demo_rev+'/data',timeout=30).json()
    jobs=[(root+'cs2_dataset_demo/resolve/'+demo_rev+'/'+x['path'],Path('cache/open-meta')/Path(x['path']).name,x['lfs']['oid']) for x in meta]
    for part in ['index/pov_rounds.parquet','events/kills.parquet','index/matches.parquet']:
        jobs.append((base+part,Path('cache/open-'+Path(part).name)))
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda x:download(*x),jobs))

def select():
    names={r['選手'].lower():r['選手'] for r in csv.DictReader(open('players.csv',encoding='utf8'))}
    rows=db.sql("""with events as (
        select cast(match_id as int) mid,map_name,unnest(kills) e from read_parquet('cache/open-meta/*.parquet', union_by_name=true)
    ), paired as (
        select mid, k.map_name, o.round rnd, o.tick, o.attacker_player_slot a, o.victim_player_slot b,
            e.attacker_name player, e.victim_name victim
        from events k join 'cache/open-kills.parquet' o
        on mid=o.match_id and k.map_name=o.map_name and e.tick=o.tick and e.round_num=o.round and e.weapon=o.weapon
        and e.headshot=o.headshot
        qualify count(*) over(partition by mid,k.map_name,o.tick)=1
    ), identity_check as (
        select mid,map_name,slot,min(name) person from (
            select mid,map_name,a slot,player as name from paired
            union all select mid,map_name,b,victim from paired
        ) group by all having count(distinct name)=1 and count(*)>=3
    )
    select distinct p.media_id,p.match_id,p.map_name,p.round,p.player_slot,p.capture_start_tick,
    p.video_frames,p.media_bytes,i.person,k.tick,m.team1,m.team2
    from paired k join identity_check i on k.mid=i.mid and k.map_name=i.map_name and k.a=i.slot
    join 'cache/open-pov_rounds.parquet' p on p.match_id=k.mid and p.map_name=k.map_name and p.round=k.rnd and p.player_slot=k.a
    join 'cache/open-matches.parquet' m on p.match_id=m.match_id and p.map_name=m.map_name
    order by p.media_id,k.tick""").fetchall()
    grouped={}
    for key,mid,m,r,p,start,n,size,name,tick,a,b in rows:
        if name.lower() not in names: continue
        info=grouped.setdefault(key,dict(key=key,id=mid,map=m,round=r,slot=p,start=start,n=n,bytes=size,player=names[name.lower()],match=a+' vs '+b,events=[]))
        info['events'].append(tick)
    result=[]
    for person in sorted(set(x['player'] for x in grouped.values())):
        pool=[x for x in grouped.values() if x['player']==person]
        pool.sort(key=lambda x:(-len(x['events']),hashlib.sha256(x['key'].encode()).hexdigest()))
        result.extend(pool[:14])
    return result

def part(x):
    return f"rounds/match_id={x['id']}/map_name={x['map']}/round={x['round']:02d}/player={x['slot']:02d}/"

def run():
    sources()
    rows=select()
    print('candidates',len(rows),sorted(set(x['player'] for x in rows)),flush=True)
    def fetch(x):
        download(base+part(x)+'ticks.parquet',Path('cache/open-ticks')/(x['key']+'.parquet'))
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(fetch,rows))
    table=db.sql("""select split_part(parse_filename(filename,true),'.',1), tick,t,yaw,pitch,pressed,is_alive,input_weapon
        from read_parquet('cache/open-ticks/*.parquet',filename=true) order by filename,tick""").fetchall()
    ticks={}
    for key,t,s,y,p,pressed,alive,item in table:
        ticks.setdefault(key,{})[t]=(s,y,p,pressed,alive,item)
    output=[]
    for x in rows:
        a=ticks[x['key']]
        for t,(s,y,p,pressed,alive,item) in a.items():
            if not item or any(k in item for k in ["grenade","flashbang","molotov","knife","bayonet","c4explosive"]):continue
            if not alive or 'attack' not in (pressed or []) or s<.6 or s*32>=x['n']-1: continue
            if not all(i in a and a[i][4] and abs(a[i][0]-(i-x['start'])/64)<.001 for i in range(t-34,t+1)):continue
            output.append({**x,'tick':t,'angles':[[a[i][1],a[i][2]] for i in range(t-34,t+1)]})
    print('windows',len(output))
    Path('data/open-pov.json.gz').write_bytes(gzip.compress(json.dumps(output,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
