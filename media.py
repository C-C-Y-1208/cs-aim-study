from download import BASE,cache
import requests

def get_clip(info):
    key,path,start,n=info
    dest=cache/(key+'.mp4')
    if not dest.exists():
        headers={'Range':f'bytes={start}-{start+n-1}'}
        with requests.get(BASE+path+'?offset='+str(start),headers=headers,stream=True,timeout=100) as res:
            assert res.status_code==206 and res.headers['Content-Range'].startswith(f'bytes {start}-{start+n-1}/'),(res.status_code,res.headers.get('Content-Range'))
            assert len(res.content)==n and res.content[4:8]==b'ftyp'
            dest.write_bytes(res.content)
    assert dest.stat().st_size==n
    return dest
