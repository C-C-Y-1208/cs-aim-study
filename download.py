"""Download public label tables only. Run from the repository root."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import requests, hashlib, json, time
REV='2118d56506e5382ca70604e3771ad183bb7ed35a'
BASE='https://huggingface.co/datasets/ArnieRamesh/CounterStrike-Dataset/resolve/'+REV+'/'
cache=Path('cache')
def fetch(key):
    p=cache/key
    if p.exists():return p
    p.parent.mkdir(parents=True,exist_ok=True)
    for i in range(4):
        try:
            r=requests.get(BASE+key,timeout=65)
            if r.status_code != 200: raise ValueError(r.status_code)
            if r.content[:4]!=b'PAR1' or r.content[-4:]!=b'PAR1':raise ValueError('invalid Parquet')
            p.write_bytes(r.content)
            return p
        except (requests.RequestException,ValueError) as exc:
            print(key,type(exc).__name__,str(exc)[:140],flush=True)
            if i==3:raise RuntimeError(key) from None
            time.sleep(2**i)
if __name__=='__main__':
    import duckdb
    index=fetch('releases/1k/matches.parquet')
    meta=fetch('metadata/matches.parquet')
    rows=duckdb.execute("""select map,match_id,demo_sha256,num_rounds from read_parquet(?)
        join read_parquet(?) as release using(match_id,demo_sha256)
        order by map,match_id""",[str(index),str(meta)]).fetchall()
    assert len(rows)==318 and len(set(r[2] for r in rows))==318
    assert sum(r[3] for r in rows)==6508
    def pull(row):
        m,i,sha,n=row
        item=dict(map=m,id=i,demo_sha256=sha,rounds=n)
        for key in ('events','states'):
            name=f'labels/map={m}/match={i}/{key}.parquet'
            item[key]=hashlib.sha256(fetch(name).read_bytes()).hexdigest()
        print(i,flush=True)
        return item
    with ThreadPoolExecutor(8) as pool:
        manifest=list(pool.map(pull,rows))
    dest=Path('data/sources.json')
    dest.parent.mkdir(exist_ok=True)
    if dest.exists():
        previous=json.loads(dest.read_text())
        assert all(row in manifest for row in previous)
    dest.write_text(json.dumps(manifest,indent=2)+'\n')
