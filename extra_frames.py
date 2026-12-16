"""Bundle additional POVs from the same rounds for offline viewing."""
import gzip, json
from serve import rows, extract
from pathlib import Path

cases = [(0,0,2368),(0,2,4356),(0,2,4528),(0,2,4883),(13,0,96074),
         (13,9,95471),(13,9,96469),(17,8,120494),(17,8,120617)]
clips = []
for rnd, player, tick in cases:
    row = rows[f'/clip/0312516b8d/{rnd}/P{player}/{tick}']
    data = extract(row)
    start = tick - round(float(row['ms'])*.064)
    i = max(j for j,cam in enumerate(data['track']) if cam[0]<=start)
    clips.append(dict(id=row['id'], player=row['player'], round=rnd, tick=tick,
                      track=data['track'][i:], frames=data['frames'][i:]))
Path('frames/extra.json.gz').write_bytes(gzip.compress(json.dumps(clips).encode(),mtime=0))
