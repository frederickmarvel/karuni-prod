import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {store} from '../store.mjs';

const freePort = async () => {
  const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));return port;
};

test('chat endpoint accepts Cline reasoning effort and delivers before completion', async t => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'karuni-sse-')),db=path.join(directory,'test.sqlite');
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const fixture=store(db),uid=fixture.user('stream@example.invalid','password');fixture.adjust(uid,1_000_000,'credit');fixture.sync(['mock/source']);fixture.model({id:'stream-test',source:'mock/source',name:'Stream test',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:10000,maxOut:100,enabled:1});const key=fixture.key(uid,'stream');fixture.close();
  let requestBody,upstreamFinished=false;
  const upstream=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;requestBody=JSON.parse(raw);res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"Hello"},"finish_reason":null}]}\n\n');await new Promise(resolve=>setTimeout(resolve,150));res.write('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n');res.end('data: {"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}\n\ndata: [DONE]\n\n');upstreamFinished=true});
  await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));t.after(()=>upstream.close());
  const port=await freePort(),child=spawn(process.execPath,['server.mjs'],{cwd:path.resolve(import.meta.dirname,'..'),env:{...process.env,PORT:String(port),KARUNI_ORIGIN:`http://127.0.0.1:${port}`,KARUNI_DB:db,KARUNI_UPSTREAM_URL:`http://127.0.0.1:${upstream.address().port}`,KARUNI_UPSTREAM_KEY:'mock-key-value',KARUNI_ALLOW_INSECURE_UPSTREAM:'true',KARUNI_SSE_HEARTBEAT_MS:'1000'}});
  let stderr='';child.stderr.on('data',x=>stderr+=x);t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL')});
  for(let i=0;i<150;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`)).ok)break}catch{}await new Promise(resolve=>setTimeout(resolve,20));if(i===149)throw new Error('test server failed to start: '+stderr)}
  const invalid=await fetch(`http://127.0.0.1:${port}/v1/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':'integration-invalid-reasoning'},body:JSON.stringify({model:'kg/stream-test',messages:[{role:'user',content:'hello'}],stream:true,reasoning_effort:'turbo'})});
  assert.equal(invalid.status,400);assert.equal((await invalid.json()).error.message,'Invalid request.');
  const response=await fetch(`http://127.0.0.1:${port}/v1/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':'integration-stream'},body:JSON.stringify({model:'kg/stream-test',messages:[{role:'user',content:'hello'}],stream:true,stream_options:{include_usage:true},max_completion_tokens:50,reasoning_effort:'medium'})});
  assert.equal(response.status,200);const reader=response.body.getReader(),first=await reader.read();assert.match(Buffer.from(first.value).toString(),/Hello/);assert.equal(upstreamFinished,false);
  let rest='';while(true){const item=await reader.read();if(item.done)break;rest+=Buffer.from(item.value).toString()}assert.equal((rest.match(/data: \[DONE\]/g)||[]).length,1);
  assert.equal(requestBody.model,'mock/source');assert.equal(requestBody.stream,true);assert.equal(requestBody.max_tokens,50);assert.equal(requestBody.reasoning_effort,'medium');assert.deepEqual(requestBody.stream_options,{include_usage:true});
  child.kill('SIGTERM');await once(child,'exit');assert.equal(child.exitCode,0,stderr);
  const verified=store(db);assert.equal(verified.history(uid)[0].state,'settled');assert.equal(verified.history(uid)[0].model,'stream-test');verified.close();
});

test('non-streaming tool call preserves request fields, IDs, and multi-turn tool responses', async t => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'karuni-tool-')),db=path.join(directory,'test.sqlite');
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const fixture=store(db),uid=fixture.user('tools@example.invalid','password');fixture.adjust(uid,1_000_000,'credit');fixture.sync(['mock/tools']);fixture.model({id:'tool-test',source:'mock/tools',name:'Tool test',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:10000,maxOut:100,enabled:1});const key=fixture.key(uid,'tools');fixture.close();
  let requestBody;
  const upstream=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;requestBody=JSON.parse(raw);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'upstream',object:'chat.completion',model:'mock/tools',choices:[{index:0,message:{role:'assistant',content:null,tool_calls:[{id:'call_next',type:'function',function:{name:'run_commands',arguments:'{"command":"ls"}'}}]},finish_reason:'tool_calls'}],usage:{prompt_tokens:12,completion_tokens:5,total_tokens:17}}))});
  await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));t.after(()=>upstream.close());
  const port=await freePort(),child=spawn(process.execPath,['server.mjs'],{cwd:path.resolve(import.meta.dirname,'..'),env:{...process.env,PORT:String(port),KARUNI_ORIGIN:`http://127.0.0.1:${port}`,KARUNI_DB:db,KARUNI_UPSTREAM_URL:`http://127.0.0.1:${upstream.address().port}`,KARUNI_UPSTREAM_KEY:'mock-key-value',KARUNI_ALLOW_INSECURE_UPSTREAM:'true'}});
  let stderr='';child.stderr.on('data',x=>stderr+=x);t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL')});
  for(let i=0;i<150;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`)).ok)break}catch{}await new Promise(resolve=>setTimeout(resolve,20));if(i===149)throw new Error('test server failed to start: '+stderr)}
  const tools=[{type:'function',function:{name:'run_commands',description:'Run commands',parameters:{type:'object',properties:{command:{type:'string'}},required:['command']}}}];
  const messages=[{role:'user',content:'pwd'},{role:'assistant',content:null,reasoning_content:'I should run the command.',tool_calls:[{id:'call_prev',type:'function',function:{name:'run_commands',arguments:'{"command":"pwd"}'}}]},{role:'tool',tool_call_id:'call_prev',content:'/workspace'},{role:'user',content:'list files'}];
  const response=await fetch(`http://127.0.0.1:${port}/v1/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':'nonstream-tools'},body:JSON.stringify({model:'kg/tool-test',messages,tools,tool_choice:{type:'function',function:{name:'run_commands'}},parallel_tool_calls:false,stream:false,max_tokens:50})});
  assert.equal(response.status,200);const result=await response.json();assert.equal(result.choices[0].message.tool_calls[0].id,'call_next');assert.equal(result.choices[0].message.tool_calls[0].function.name,'run_commands');
  assert.deepEqual(requestBody.messages,messages);assert.deepEqual(requestBody.tools,tools);assert.deepEqual(requestBody.tool_choice,{type:'function',function:{name:'run_commands'}});assert.equal(requestBody.parallel_tool_calls,false);assert.equal(requestBody.stream,false);
  child.kill('SIGTERM');await once(child,'exit');assert.equal(child.exitCode,0,stderr);
  const verified=store(db);const history=verified.history(uid);assert.equal(history[0].state,'settled');assert.equal(history[0].input,12);assert.equal(history[0].output,5);verified.close();
});
