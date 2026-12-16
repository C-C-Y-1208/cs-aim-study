"""Extract offline video frames from the selected OpenCS2 rounds."""
import base64, subprocess, tempfile
from open_pov import Path, json, gzip, base, ThreadPoolExecutor, download, hashlib

def frames(r):
    path=Path('cache/named')/(r['id']+'.mp4')
    download(base+r['file'],path)
    assert path.stat().st_size==r['bytes']
    a,b=r['track'][0][1],r['track'][-1][1]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-threads','2','-i',str(path),
            '-vf',f'trim=start_frame={a}:end_frame={b+1},setpts=PTS-STARTPTS,scale=768:432',
            '-frames:v',str(b-a+1),'-q:v','5','-start_number','0',str(Path(tmp)/'%02d.jpg')],check=True)
        images=['data:image/jpeg;base64,'+base64.b64encode((Path(tmp)/f'{i:02d}.jpg').read_bytes()).decode() for i in range(b-a+1)]
    print(r['player'],r['id'],len(images),flush=True)
    return dict(id=r['id'],tick=r['tick'],sha256=hashlib.sha256(path.read_bytes()).hexdigest(),frames=images)
if __name__=='__main__':
    subprocess.run(['node','open-pov.cjs'],check=True)
    with ThreadPoolExecutor(4) as pool:
        data=list(pool.map(frames,json.loads(Path('cache/selected-pov.json').read_text())))
    Path('frames/players.json.gz').write_bytes(gzip.compress(json.dumps(data).encode(),mtime=0))
