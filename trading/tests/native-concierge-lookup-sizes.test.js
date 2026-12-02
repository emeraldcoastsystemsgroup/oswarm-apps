/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7: ops/measure/concierge_lookup_sizes.py against a local server with made-up answers: it calls only the manifest's no-input GET tools (an optional query input left out as the kernel renders it; a path input or a required one means the tool needs input), measures each as the kernel's observation does ({"status":..,"body":..} in compact JSON), exits 1 over 60,000 bytes or when a tool cannot be reached, and never prints the token or a body or writes a file. It runs on the first python3 on PATH that has PyYAML.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{execFile,spawnSync}=require('node:child_process');

const SCRIPT=path.resolve(__dirname,'../ops/measure/concierge_lookup_sizes.py');
/** The first python3 on PATH that reads YAML (the script needs PyYAML; a gate may put a fixture Python without it first). */
function pythonWithYaml(){
 for(const dir of (process.env.PATH||'').split(path.delimiter).filter(Boolean)){
  const exe=path.join(dir,'python3');
  if(fs.existsSync(exe)&&spawnSync(exe,['-I','-c','import yaml'],{stdio:'ignore',timeout:30000}).status===0)return exe;
 }
 assert.fail('a python3 with PyYAML is required on PATH to run ops/measure/concierge_lookup_sizes.py');
}
const PYTHON=pythonWithYaml();
const TOKEN='synthetic-token-never-printed-7f3a';
const SECRET_MARK='synthetic-body-never-printed';
const answers={'/api/demo/small':{ok:true,note:SECRET_MARK,price:16.666666666666668,label:'café'},
 '/api/demo/large?view=brief':{rows:Array.from({length:600},(_,i)=>({i,note:SECRET_MARK+'-'+i,pad:'x'.repeat(60)}))}};
const manifest=`name: demo
tools:
  - name: demo_small
    executor: { executorType: api, apiEndpoint: "GET /api/demo/small" }
    inputSchema: { type: object, properties: {} }
  - name: demo_large
    executor: { executorType: api, apiEndpoint: "GET /api/demo/large?view=brief" }
    inputSchema: { type: object, properties: {} }
  - name: demo_one
    executor: { executorType: api, apiEndpoint: "GET /api/demo/item?id={input.id}" }
    inputSchema: { type: object, required: [id], properties: { id: { type: string } } }
  - name: demo_optional
    executor: { executorType: api, apiEndpoint: "GET /api/demo/small?filter={input.filter}" }
    inputSchema: { type: object, properties: { filter: { type: string } } }
  - name: demo_path
    executor: { executorType: api, apiEndpoint: "GET /api/demo/{input.symbol}" }
    inputSchema: { type: object, properties: { symbol: { type: string } } }
  - name: demo_period
    executor: { executorType: api, apiEndpoint: "GET /api/demo/period" }
    inputSchema: { type: object, required: [period], properties: { period: { type: string } } }
  - name: demo_write
    executor: { executorType: api, apiEndpoint: "POST /api/demo/small" }
    inputSchema: { type: object, properties: {} }
`;

/** A local server answering the made-up bodies, recording what it was asked. */
async function server(t){
 const asked=[];
 const s=http.createServer((req,res)=>{asked.push({url:req.url,method:req.method,auth:req.headers.authorization});
  const body=answers[req.url];res.writeHead(body?200:404,{'content-type':'application/json'});res.end(JSON.stringify(body??{error:'not_found'}));});
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>s.close(resolve)));
 return {base:'http://127.0.0.1:'+s.address().port,asked};
}

/** Run the script (asynchronously: the server answers from this process) in a scratch folder holding only the manifest and the token file. */
async function run(t,base,text=manifest){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lookup-sizes-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'oshal-app.yaml'),text);fs.writeFileSync(path.join(dir,'token'),TOKEN+'\n');
 const r=await new Promise(resolve=>execFile(PYTHON,['-I',SCRIPT,'--base',base,'--token-file',path.join(dir,'token'),'--manifest',path.join(dir,'oshal-app.yaml')],{cwd:dir,encoding:'utf8',timeout:60000},
  (error,stdout,stderr)=>resolve({status:error?(typeof error.code==='number'?error.code:-1):0,stdout,stderr,spawnError:typeof error?.code==='string'?error.code:undefined})));
 assert.equal(r.spawnError,undefined,'python3 runs');
 return {...r,files:fs.readdirSync(dir).sort()};
}

test('the measure script calls only no-input reads, measures them as the kernel does and refuses an answer over 60,000 bytes',async t=>{
 const {base,asked}=await server(t),r=await run(t,base);
 assert.equal(r.status,1,r.stderr);
 assert.deepEqual(asked.map(a=>a.method+' '+a.url).sort(),['GET /api/demo/large?view=brief','GET /api/demo/small','GET /api/demo/small'],'an absent optional query input is left out, as the kernel renders it');
 assert.ok(asked.every(a=>a.auth==='Bearer '+TOKEN),'calls as the person whose token it was given');
 for(const [name,url] of [['demo_small','/api/demo/small'],['demo_large','/api/demo/large?view=brief']]){
  const size=Buffer.byteLength(JSON.stringify({status:200,body:answers[url]}));
  assert.match(r.stdout,new RegExp(name+'\\s+200\\s+'+size.toLocaleString('en-US')+' bytes of 65,536'),name+' '+size);
 }
 assert.match(r.stdout,/demo_large .*OVER THE BOUND/);assert.match(r.stdout,/demo_small .* ok$/m);
 for(const text of [r.stdout,r.stderr]){assert.ok(!text.includes(TOKEN),'never prints the token');assert.ok(!text.includes(SECRET_MARK),'never prints a body');}
 assert.deepEqual(r.files,['oshal-app.yaml','token'],'writes no file');
});

test('the measure script passes when every no-input answer is within 60,000 bytes and fails when a tool cannot be reached',async t=>{
 const {base}=await server(t),small=manifest.split('  - name: demo_large')[0];
 const ok=await run(t,base,small);assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.match(ok.stdout,/1 no-input lookups measured; 0 over/);
 const closed=await run(t,'http://127.0.0.1:9',small);assert.equal(closed.status,1);assert.match(closed.stdout,/demo_small\s+unreachable/);
});
