from astra_chat_live_preflight import evaluate,required_check
import unittest
SHA='a'*40
ENV={'ASTRA_CHAT_ZERO_COST_CONFIRMED':'1','ASTRA_CHAT_VERIFIED_RELEASE_SHA':SHA}
HEALTH={'ok':True,'status':'ok','service':'betgpt','runtime':'server'}
REV={'schema':'astra-public-route-revision/v1','sourceSha':SHA}
class Gate(unittest.TestCase):
 def run_case(self,e,answers,expected):
  calls=[]
  def fetch(path):
   calls.append(path);return answers[len(calls)-1]
  self.assertEqual(evaluate(e,fetch),expected)
  self.assertEqual(len(calls),expected[2])
  self.assertTrue(all(x in ('/api/health','/api/astra-revision') for x in calls))
 def test_unverified_cost(self):self.run_case({},[],(78,'HOLD_ZERO_COST_ENTITLEMENT_UNVERIFIED',0))
 def test_unknown_release(self):self.run_case({'ASTRA_CHAT_ZERO_COST_CONFIRMED':'1'},[],(78,'HOLD_RELEASE_PROOF_MISSING',0))
 def test_http402_first(self):self.run_case(ENV,[(402,None)],(78,'HOLD_HTTP_402_NON_RETRYABLE',1))
 def test_http402_second(self):self.run_case(ENV,[(200,HEALTH),(402,None)],(78,'HOLD_HTTP_402_NON_RETRYABLE',2))
 def test_http_redirect(self):self.run_case(ENV,[(302,None)],(78,'HOLD_READINESS_HTTP_302',1))
 def test_http503(self):self.run_case(ENV,[(503,None)],(78,'HOLD_READINESS_HTTP_503',1))
 def test_network_failure(self):self.run_case(ENV,[(None,None)],(78,'HOLD_READINESS_HTTP_None',1))
 def test_bad_health(self):self.run_case(ENV,[(200,{'ok':True})],(78,'HOLD_READINESS_PROOF_INVALID',1))
 def test_wrong_release(self):self.run_case(ENV,[(200,HEALTH),(200,{**REV,'sourceSha':'b'*40})],(78,'HOLD_READINESS_PROOF_INVALID',2))
 def test_positive_readonly_not_functional(self):self.run_case(ENV,[(200,HEALTH),(200,REV)],(0,'PASS_READONLY_PRECHECK_NOT_FUNCTIONAL_PROOF',2))
 def test_aggregate(self):
  for offline in ('success','failure','cancelled','skipped',''):
   for live in ('success','failure','cancelled','skipped',''):
    self.assertEqual(required_check(offline,live),0 if offline==live=='success' else 1)
if __name__=='__main__':unittest.main()
