#!/usr/bin/env python3
"""Read-only entitlement preflight. Never calls application POST endpoints."""
import json,os,re,sys,urllib.request,urllib.error
BASE='https://betgpt.live'
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
def get(path):
 if path not in ('/api/health','/api/astra-revision'):raise ValueError('invalid probe')
 req=urllib.request.Request(BASE+path,method='GET',headers={'accept':'application/json','cache-control':'no-cache','user-agent':'ASTRA-Readiness-Gate/1.0'})
 try:
  with urllib.request.build_opener(NoRedirect()).open(req,timeout=8) as r:
   body=r.read(65537)
   if len(body)>65536:return r.status,None
   try:return r.status,json.loads(body)
   except (ValueError,UnicodeError):return r.status,None
 except urllib.error.HTTPError as e:return e.code,None
 except (TimeoutError,OSError,urllib.error.URLError):return None,None

def evaluate(env,fetch):
 # No implicit reactivation, charge or payment. Require out-of-band verified free entitlement.
 if env.get('ASTRA_CHAT_ZERO_COST_CONFIRMED')!='1':
  return 78,'HOLD_ZERO_COST_ENTITLEMENT_UNVERIFIED',0
 sha=env.get('ASTRA_CHAT_VERIFIED_RELEASE_SHA','')
 if not re.fullmatch('[a-f0-9]{40}',sha):return 78,'HOLD_RELEASE_PROOF_MISSING',0
 probes=(('/api/health',lambda x:isinstance(x,dict) and x.get('ok') is True and x.get('status')=='ok' and x.get('service')=='betgpt' and x.get('runtime')=='server'),
         ('/api/astra-revision',lambda x:isinstance(x,dict) and x.get('schema')=='astra-public-route-revision/v1' and x.get('sourceSha')==sha))
 for i,(path,valid) in enumerate(probes,1):
  status,body=fetch(path)
  if status==402:return 78,'HOLD_HTTP_402_NON_RETRYABLE',i
  if status!=200:return 78,'HOLD_READINESS_HTTP_'+str(status),i
  if not valid(body):return 78,'HOLD_READINESS_PROOF_INVALID',i
 return 0,'PASS_READONLY_PRECHECK_NOT_FUNCTIONAL_PROOF',len(probes)

def required_check(offline,live):
 return 0 if offline=='success' and live=='success' else 1

def main():
 code,reason,calls=evaluate(os.environ,get)
 msg=f'ASTRA_CHAT_LIVE_PRECHECK {reason} GET={calls} POST=0'
 print(msg)
 if os.environ.get('GITHUB_STEP_SUMMARY'):
  with open(os.environ['GITHUB_STEP_SUMMARY'],'a',encoding='utf-8') as f:f.write(msg+'\n')
 return code
if __name__=='__main__':sys.exit(main())
