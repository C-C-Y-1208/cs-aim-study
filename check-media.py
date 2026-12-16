"""Read only MP4 headers to check the media links. Run after building videos.csv."""
import csv, requests, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit
def probe(url):
    assert urlsplit(url).hostname=='huggingface.co'
    for i in range(3):
        try:
            with requests.get(url+'?probe=1', headers={'Range':'bytes=0-63'},stream=True,timeout=25) as r:
                if r.status_code==206 and r.headers.get('Content-Range','').startswith('bytes 0-63/') and r.content[4:8]==b'ftyp':
                    return True
        except requests.RequestException: pass
        time.sleep(2**i)
    print('failed',url,flush=True)
    return False
if __name__=='__main__':
    with open('videos.csv',encoding='utf-8') as f:
        urls=sorted(set(x['url'] for x in csv.DictReader(f)))
    with ThreadPoolExecutor(6) as pool:
        ok=sum(pool.map(probe,urls))
    print(ok,'/',len(urls),'MP4 headers')
    assert ok==len(urls)
