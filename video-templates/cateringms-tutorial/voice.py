"""Generate scene narration and timing. Keep work files outside the delivery folder."""
import argparse, asyncio, json, re
from pathlib import Path
import edge_tts

def stamp(sec):
    n=round(sec*1000); h,n=divmod(n,3600000); m,n=divmod(n,60000); s,n=divmod(n,1000)
    return f'{h:02}:{m:02}:{s:02},{n:03}'

async def main():
    p=argparse.ArgumentParser();p.add_argument('config');p.add_argument('--work',default='tmp/cateringms-video-work/guided-template');a=p.parse_args()
    defaults=json.loads((Path(__file__).parent/'brand-defaults.json').read_text(encoding='utf-8'))
    cfg={**defaults,**json.loads(Path(a.config).read_text(encoding='utf-8'))};work=Path(cfg.get('work',a.work));work.mkdir(parents=True,exist_ok=True)
    voice_settings={key:cfg[key] for key in ['voice','rate','pitch','volume']}
    timing=[]
    previous_path=work/'timing.json'
    previous={s['id']:s for s in json.loads(previous_path.read_text(encoding='utf-8'))} if previous_path.exists() else {}
    for i,s in enumerate(cfg['scenes']):
        cached=previous.get(s['id'])
        if cached and cached.get('narration')==s['narration'] and all(cached.get(k)==v for k,v in voice_settings.items()) and Path(cached['audio']).exists():
            timing.append(cached)
            print('VOICE_CACHED',s['id'],round(cached['duration'],1),flush=True)
            continue
        target=work/f'{i:02d}-{s["id"]}.mp3';bounds=[]
        c=edge_tts.Communicate(s['narration'],cfg['voice'],rate=cfg['rate'],pitch=cfg['pitch'],volume=cfg['volume'],boundary='WordBoundary')
        with target.open('wb') as f:
            async for chunk in c.stream():
                if chunk['type']=='audio':f.write(chunk['data'])
                elif chunk['type']=='WordBoundary':bounds.append((chunk['offset']/1e7,(chunk['offset']+chunk['duration'])/1e7,chunk['text']))
        if not bounds:raise RuntimeError('No narration timing: '+s['id'])
        duration=max(float(cfg.get('minimumSceneDuration',4)),bounds[-1][1]+float(cfg.get('audioPadding',0.65)))
        timing.append({'id':s['id'],'audio':str(target).replace('\\','/'),'duration':duration,'narration':s['narration'],'words':[{'start':b[0],'end':b[1],'text':b[2]} for b in bounds],**voice_settings})
        print('VOICE',s['id'],round(duration,1),flush=True)
    (work/'timing.json').write_text(json.dumps(timing,indent=2),encoding='utf-8')
asyncio.run(main())
