#!/usr/bin/env node
// Offline test of the actual release-sync source + YAML retry contract.
// Explicit --in-memory permits an isolated candidate replay without writes;
// standard CI always reads the exact checked-out files.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const sources = process.argv.includes("--in-memory")
  ? JSON.parse(readFileSync(0, "utf8"))
  : {
    code: readFileSync(new URL("./astra-green-release-sync.mjs", import.meta.url), "utf8"),
    workflow: readFileSync(new URL("../.github/workflows/astra-release-gate.yml", import.meta.url), "utf8"),
    national: readFileSync(new URL("../.github/workflows/astra-national-breakout.yml", import.meta.url), "utf8"),
  };
const fixtures = [
 ["all_valid", 0, {}],
 ["public_health_402_canonical_404", 78, {health:402, canonical:404}],
 ["public_revision_402", 78, {public:402}],
 ["canonical_402", 78, {canonical:402}],
 ["canonical_404_only", 78, {canonical:404}],
 ["public_401", 78, {public:401}],
 ["public_403", 78, {public:403}],
 ["public_503", 75, {public:503}],
 ["public_429", 1, {public:429}],
 ["public_500", 1, {public:500}],
 ["marker_402_not_public", 1, {green:402}],
 ["manifest_invalid_json", 1, {manifest:"invalid"}],
 ["public_network_reject", 1, {public:"network"}],
 ["revision_mismatch", 1, {public:"mismatch"}],
 ["green_not_verified", 1, {green:"unverified"}],
 ["health_not_ok", 1, {health:"unhealthy"}],
];
const seed = `
const p=JSON.parse(process.argv[1]);
for (const k of ["ASTRA_SOURCE_REPO","ASTRA_WRAPPER_REPO","ASTRA_WRAPPER_BRANCH","ASTRA_WRAPPER_ROOT","ASTRA_PUBLIC_ORIGIN","ASTRA_CANONICAL_ORIGIN","ASTRA_REQUIRED_FIX_SHA"]) delete process.env[k];
const sha="a".repeat(40), repo="Dr-starck66/betgpt-railway";
globalThis.fetch=async (url) => {
 let kind=url.includes(".astra-green-release.json")?"green":url.includes("source-manifest.json")?"manifest":url.includes("/api/health")?"health":url.includes("up.railway.app")?"canonical":"public";
 let x=p[kind];
 await new Promise(r=>setTimeout(r,kind==="health"?15:kind==="canonical"?0:5));
 if(typeof x==="number") return new Response("{}",{status:x});
 if(x==="network") throw new Error("local fixture network rejection");
 if(x==="invalid") return new Response("not JSON");
 let data={sourceRepo:repo,sourceSha:sha};
 if(kind==="green") Object.assign(data,{schema:"astra-green-release/v1",greenVerified:x!=="unverified",promotionKey:repo+"@"+sha});
 if(kind==="health") data={status:x==="unhealthy"?"bad":"ok"};
 if(x==="mismatch") data.sourceSha="b".repeat(40);
 return new Response(JSON.stringify(data));
};
`;
for (const [name, expected, p] of fixtures) test("green sync "+name, () => {
 const script=sources.code.replace(/^#![^\n]*\n/,"");
 const child=spawnSync(process.execPath, ["--input-type=module","-e",seed+"\n"+script,JSON.stringify(p)], {encoding:"utf8",timeout:10000});
 assert.equal(child.status,expected,child.error?.message || child.stderr);
 const text=child.stdout+child.stderr;
 assert.match(text,expected===0?/"status":"PASS"/:/"status":"FAIL"/);
 if(expected===78) assert.match(text,/PRODUCTION_HTTP_402_NON_RETRYABLE|PRODUCTION_ENDPOINT_UNAVAILABLE_HOLD/);
 if(name==="public_health_402_canonical_404") assert.match(text,/"httpStatus":404/);
});
function getShell(src, start, end) {
 const from=src.indexOf(start), to=src.indexOf(end,from);
 assert.ok(from>=0&&to>from);
 const chunk=src.slice(from,to);
 const i=chunk.indexOf("run: |\n");
 assert.ok(i>=0);
 return chunk.slice(i+"run: |\n".length).split("\n").map(line=>line.replace(/^ {10}/,"")).join("\n");
}
const releaseShell=getShell(sources.workflow,"name: Verify GREEN release ↔ manifest ↔ public revision","      - name: Validate public/canonical convergence");
const loopCases=[
 ["permanent_402",78,78,1,false],
 ["pass",0,0,1,false],
 ["persistent_failure_no_retry",1,1,1,false],
 ["transient_limit_3",75,1,3,false],
 ["transient_then_success",75,0,2,true],
];
for (const [name, code, expected, calls, transient] of loopCases) test("release workflow "+name,()=>{
 const pre="calls=0\nnode(){ calls=$((calls+1)); echo \"TEST_NODE_CALL_$calls\"; "+
  (transient?'if [ "$calls" -eq 1 ]; then return 75; else return 0; fi':"return "+code)+"; }\nsleep(){ :; }\n";
 const child=spawnSync("bash",["-c",pre+releaseShell],{encoding:"utf8",timeout:10000});
 assert.equal(child.status,expected,child.stderr);
 assert.equal((child.stdout.match(/TEST_NODE_CALL_/g)||[]).length,calls);
});
const nationalShell=getShell(sources.national,"name: Read production growth scorecard","      - name: Upload growth evidence");
for (const [code, expected, validate] of [[402,1,false],[500,1,false],[200,0,true]]) test("national workflow HTTP "+code,()=>{
 const pre="mkdir(){ :; }\ncurl(){ echo "+code+"; }\npython3(){ cat >/dev/null; echo TEST_EXISTING_JSON_VALIDATOR_REACHED; }\n";
 const child=spawnSync("bash",["-c",pre+nationalShell],{encoding:"utf8",timeout:10000});
 assert.equal(child.status,expected,child.stderr);
 assert.equal(child.stdout.includes("TEST_EXISTING_JSON_VALIDATOR_REACHED"),validate);
 if(!validate) assert.match(child.stdout,new RegExp("ASTRA_NATIONAL_BREAKOUT_HTTP_"+code));
});
