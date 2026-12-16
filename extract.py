"""Rebuild the anonymous, tick-level camera windows from pinned source tables."""
from pathlib import Path
import hashlib, json, gzip, duckdb
db=duckdb.connect(config={'threads':4})

def extract(item):
    folder=Path('cache')/'labels'/('map='+item['map'])/('match='+item['id'])
    for k in ('events','states'):
        p=folder/(k+'.parquet')
        assert hashlib.sha256(p.read_bytes()).hexdigest()==item[k]
        db.read_parquet(str(p)).create_view(k,replace=True)
    assert db.sql('select count(distinct round_idx) from states').fetchone()[0]==item['rounds']
    db.execute("""
    create or replace temp table starts as
    with bounds as (
        select round_idx,min(tick) filter(event='round_freeze_end') as lo,
               max(tick) filter(event='round_end') as hi from events group by 1
    ), shots as (
        select round_idx,player_id,tick,weapon_id,
          lag(tick) over(partition by round_idx,player_id order by tick) as prev
        from events where event='weapon_fire'
    )
    select * from shots join bounds using(round_idx)
    where tick between lo+34 and hi-1 and (prev is null or tick-prev>=34)
      and (weapon_id between 1 and 40 or weapon_id in (60,61,63,64))
    """)
    # Same tick and attacker, opposite team, one record per shooter.
    db.execute("""
    create or replace temp table contacts as
    select distinct e.round_idx,e.tick,e.attacker_id as player_id
    from events e join states a on a.round_idx=e.round_idx and a.tick=e.tick and a.player_id=e.attacker_id
    join states b on b.round_idx=e.round_idx and b.tick=e.tick and b.player_id=e.player_id
    where e.event in ('player_hurt','player_death') and a.team_num<>b.team_num
    """)
    rows=db.execute("""
    with grid as (
      select round_idx,player_id,tick as stop,tick-n as tick from starts cross join range(35) t(n)
    ), windows as (
      select g.round_idx,g.player_id,g.stop as tick,
        list(s.yaw order by g.tick) as y,list(s.pitch order by g.tick) as p
      from grid g join states s using(round_idx,player_id,tick)
      where s.player_alive and isfinite(s.yaw) and isfinite(s.pitch)
      group by 1,2,3 having count(distinct g.tick)=35 and count(*)=35
    )
    select w.round_idx,w.player_id,w.tick,c.tick is not null,y,p from windows w
    left join contacts c using(round_idx,player_id,tick)
    order by 1,2,3
    """).fetchall()
    counts=[db.sql("select count(*) from events where event='weapon_fire'").fetchone()[0],
            db.sql('select count(*) from starts').fetchone()[0],len(rows)]
    return counts,rows

def block(item):
    counts,rows=extract(item)
    print(item['id'],counts,flush=True)
    assert rows
    return (json.dumps(dict(id=item['id'],map=item['map'],counts=counts,rows=rows),
            separators=(',',':'),allow_nan=False)+'\n').encode()

if __name__=='__main__':
    manifest=json.loads(Path('data/sources.json').read_text())
    target=Path('data/hf.jsonl.gz')
    tmp=target.with_suffix('.tmp')
    with tmp.open('wb') as raw, gzip.GzipFile(filename='',fileobj=raw,mode='wb',mtime=0,compresslevel=6) as out:
        for item in manifest:
            out.write(block(item))
    tmp.replace(target)
