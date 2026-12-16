"""Serve the study and extract only requested CS2 points of view."""
import base64, csv, json, subprocess, tempfile, shutil, os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
import duckdb
from download import fetch
from media import get_clip

os.chdir(Path(__file__).resolve().parent)
with open('segments.csv', encoding='utf8') as f:
    rows = {'/clip/'+'/'.join(r[k] for k in ('id','round','player','tick')): r
            for r in csv.DictReader(f) if r['source']=='hf'}

def extract(r):
    part = f"map=de_{r['map']}/match={r['id']}/"
    key = f"match_{r['id']}__r{int(r['round']):03d}_p{int(r['player'][1:]):02d}"
    t = int(r['tick'])
    members = fetch('indexes/members/'+part+'members.parquet')
    info = duckdb.execute("""select shard_path,byte_offset,byte_length from read_parquet(?)
        where member='rgb.mp4' and sample_key=?""", [str(members), key]).fetchone()
    if not info:
        raise LookupError(key)
    cameras = fetch('labels/'+part+'cameras.parquet')
    frames = duckdb.execute("""select tick,frame_idx,view_matrix,projection from read_parquet(?)
        where sample_key=? and camera_kind='pov' and tick between ? and ? order by tick""",
        [str(cameras),key,t-33,t]).fetchall()
    if not frames or t-frames[-1][0]>1 or frames[0][0]>t-round(float(r['ms'])*.064):
        raise LookupError(key)
    first = frames[0][1]
    track = []
    for i,(tick,idx,v,p) in enumerate(frames):
        if idx != first+i or tick != frames[0][0]+2*i:
            raise LookupError(key)
        track.append([tick,idx,v[:3],v[4:7],[-x for x in v[8:11]],p[0],p[5]])
    video = get_clip((key,*info))
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-i',str(video),
            '-vf',f'trim=start_frame={first}:end_frame={first+len(track)},setpts=PTS-STARTPTS',
            '-frames:v',str(len(track)),'-q:v','2','-start_number','0',str(Path(tmp)/'%02d.jpg')],
            check=True,timeout=120)
        images = ['data:image/jpeg;base64,'+base64.b64encode(
            (Path(tmp)/f'{i:02d}.jpg').read_bytes()).decode() for i in range(len(track))]
    return dict(tick=t,track=track,frames=images)

class Study(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') not in ('127.0.0.1:8732','localhost:8732'):
            return self.send_error(403)
        if self.path in ('/','/index.html'):
            data = Path('index.html').read_bytes()
            mime = 'text/html; charset=utf-8'
        elif self.path in rows and self.headers.get('X-Study')=='pov':
            try:
                data = json.dumps(extract(rows[self.path])).encode()
            except LookupError:
                return self.send_error(404)
            except Exception as exc:
                self.log_error('%s',type(exc).__name__)
                return self.send_error(502)
            mime = 'application/json'
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

if __name__=='__main__':
    print('http://127.0.0.1:8732',flush=True)
    HTTPServer(('127.0.0.1',8732), Study).serve_forever()
