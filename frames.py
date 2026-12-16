"""Fetch only indexed POV clips. Export short synchronized sequences and view directions."""
from download import BASE,fetch,cache
import subprocess,duckdb as db,requests,hashlib,json,math,csv
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
match='0312516b8d'
part=f'map=de_dust2/match={match}/'
output=Path('frames')
output.mkdir(exist_ok=True)
for base,name in [('indexes/members','members'),('labels','cameras'),('annotations','visibility')]:
    db.read_parquet(str(fetch(base+'/'+part+name+'.parquet'))).create_view(name)
cases=[3286,96082,93960,8277,95800,121109]
with open('segments.csv') as f:
    table={int(x['tick']):x for x in csv.DictReader(f) if x['id']==match and x['contact']=='true'}

def clip_info(t):
    r=table[t]
    key=f"match_{match}__r{int(r['round']):03d}_p{int(r['player'][1:]):02d}"
    path,start,n=db.execute("select shard_path,byte_offset,byte_length from members where member='rgb.mp4' and sample_key=?",[key]).fetchone()
    return key,path,start,n

def get_clip(info):
    key,path,start,n=info
    dest=cache/(key+'.mp4')
    if not dest.exists():
        headers={'Range':f'bytes={start}-{start+n-1}'}
        with requests.get(BASE+path,headers=headers,stream=True,timeout=100) as res:
            assert res.status_code==206 and res.headers['Content-Range'].startswith(f'bytes {start}-{start+n-1}/'),(res.status_code,res.headers.get('Content-Range'))
            assert len(res.content)==n and res.content[4:8]==b'ftyp'
            dest.write_bytes(res.content)
    assert dest.stat().st_size==n
    return dest

infos=[clip_info(t) for t in cases]
records=[]
with ThreadPoolExecutor(3) as pool:
    for t,info,clip in zip(cases,infos,pool.map(get_clip,infos)):
        row=table[t]
        samples=db.execute("""select c.tick,c.frame_idx,c.view_matrix,c.projection,
            len(list_filter(v.players,p->p.visible and p.relation='enemy'))
            from cameras c join visibility v using(round_idx,pov_idx,tick,frame_idx)
            where c.sample_key=? and c.camera_kind='pov' and c.tick between ? and ? order by c.tick""",[info[0],t-32,t]).fetchall()
        assert len(samples)==17 and samples[-1][4]>0
        assert all(s[0]==t-32+2*i and s[1]==samples[0][1]+i for i,s in enumerate(samples))
        track=[]
        for tick,frame,v,p,_ in samples:
            track.append([tick,frame,v[0:3],v[4:7],[-x for x in v[8:11]],p[0],p[5]])
        start=samples[0][1]
        subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(clip),'-vf',f'trim=start_frame={start}:end_frame={start+17},setpts=PTS-STARTPTS','-frames:v','17','-q:v','2','-start_number','0',str(output/f'{t}-%02d.jpg')],check=True)
        assert (output/f'{t}-16.jpg').exists()
        records.append(dict(tick=t,key=info[0],sha256=hashlib.sha256(clip.read_bytes()).hexdigest(),track=track))
        print(t,start,flush=True)
manifest=output/'camera.json'
if manifest.exists():
    assert json.loads(manifest.read_text())==records
else:
    manifest.write_text(json.dumps(records,indent=1)+'\n')
