from pathlib import Path
import tempfile,yaml,subprocess
root=Path(__file__).parent
def step(name,job,idx):
 s=yaml.safe_load((root/'.github/workflows'/name).read_text())['jobs'][job]['steps'][idx]['run']
 subprocess.run(['bash','-n'],input=s,text=True,check=True)
 return s
c=step('chat-gate-fast.yml','chat',0)
n=step('astra-national-breakout.yml','growth-radar',0)
r=step('astra-release-gate.yml','drift-sentinel',1)
l=step('astra-learning-memory-checkpoint.yml','checkpoint',1).replace('/tmp/','./')
with tempfile.TemporaryDirectory() as d:
 def run(s,status,body,ok,marker):
  header="""export GITHUB_EVENT_NAME=schedule
sleep(){ :; }
node(){ echo verified-green; }
curl(){ if [[ "$*" == *scorecard.json* ]]; then f=artifacts/national-breakout/scorecard.json; else f=runtime-learning-checkpoint.json; fi; echo '%s' > "$f"; echo %s; }
"""%(body,status)
  p=subprocess.run(['bash'],cwd=d,input=header+s,capture_output=True,text=True,timeout=4)
  assert (p.returncode==0)==ok and marker in p.stdout+p.stderr,(p.stdout,p.stderr)
  print('PASS',marker,status)
 valid='{"schema":"astra-betgpt-runtime-checkpoint/v2","refresh":{"status":"PASS"},"tickets":[],"learning":{"schema":"astra-betgpt-learning-memory/v1"}}'
 run(l,503,valid,False,'RETRIES_EXHAUSTED')
 run(l,404,'missing',False,'HTTP_404')
 run(l,200,'{}',False,'SCHEMA_OR_REFRESH_FAILED')
 run(l,200,valid,True,'FETCH_PASS')
 run(n,404,'missing',False,'HTTP_404')
 run(n,200,'{"schema":"astra-national-breakout/v1","health":"PASS","status":"FIX","score":1}',True,'BREAKOUT_PASS')
 run(r,404,'',False,'RELEASE_ROUTE_UNAVAILABLE')
 run(r,200,'',True,'verified-green')
 run(c.replace('url="https://betgpt.live/api/chat"',"""def fake(*a,**kw): raise urllib.error.HTTPError('https://localhost',405,'Method',{},None)
urllib.request.urlopen=fake
url="https://localhost" """),405,'',False,'CHAT_POST_HTTP_405')
