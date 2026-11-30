import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough, Writable} from 'node:stream';
import {normalizeChunk} from '../lib/sse/normalize.mjs';
import {streamSession} from '../lib/sse/session.mjs';
import {ToolCallStreamState, validCompletedToolCalls, validToolChoice, validToolConversation} from '../lib/sse/tool-calls.mjs';

const base={id:'chatcmpl_tools',object:'chat.completion.chunk',created:1,model:'kg/test'};
const tools=[
  {type:'function',function:{name:'run_commands',description:'Run commands',parameters:{type:'object',properties:{command:{type:'string'}},required:['command']}}},
  {type:'function',function:{name:'read_files',description:'Read files',parameters:{type:'object',properties:{paths:{type:'array'}}}}}
];
const choice=(index,delta,finish_reason=null)=>({...base,choices:[{index,delta,finish_reason}]});

function collectCalls(chunks) {
  const calls=new Map();
  for(const chunk of chunks)for(const c of chunk.choices||[])for(const part of c.delta?.tool_calls||[]){
    const key=`${c.index}:${part.index}`;let call=calls.get(key);if(!call){call={id:'',type:'',name:'',arguments:''};calls.set(key,call)}
    if(part.id)call.id=part.id;if(part.type)call.type=part.type;if(part.function?.name)call.name+=part.function.name;if(part.function?.arguments)call.arguments+=part.function.arguments;
  }
  return calls;
}

test('reported run_command + s fragments become one declared run_commands call',()=>{
  const state=new ToolCallStreamState(tools,4096);
  const first=state.transform(choice(0,{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'run_command',arguments:'{"command":"'}}]}));
  assert.equal(first.choices[0].delta.tool_calls,undefined,'ambiguous prefix must not be finalized');
  const second=state.transform(choice(0,{tool_calls:[{index:0,function:{name:'s',arguments:'pwd"}'}}]}));
  const [call]=collectCalls([first,second]).values();
  assert.deepEqual(call,{id:'call_1',type:'function',name:'run_commands',arguments:'{"command":"pwd"}'});
  state.transform(choice(0,{},'tool_calls'));
  assert.equal(state.count,1);
});

test('unrelated indexes are never concatenated and undeclared names are rejected',()=>{
  const state=new ToolCallStreamState(tools,4096);
  state.transform(choice(0,{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'run_command',arguments:''}}]}));
  assert.throws(
    ()=>state.transform(choice(0,{tool_calls:[{index:1,id:'call_2',type:'function',function:{name:'s',arguments:'{}'}}]})),
    error=>error.category==='tool_call_protocol_error'&&/not declared/.test(error.message)
  );
});

test('parallel calls, fragmented arguments, multiple choices, and interleaved text remain isolated',()=>{
  const state=new ToolCallStreamState(tools,4096),out=[];
  out.push(state.transform({...base,choices:[
    {index:0,delta:{content:'working',tool_calls:[{index:0,id:'call_a',type:'function',function:{name:'run_commands',arguments:'{"command":'}}]},finish_reason:null},
    {index:1,delta:{reasoning:'check',tool_calls:[{index:0,id:'call_b',type:'function',function:{name:'read_',arguments:'{"paths":'}}]},finish_reason:null}
  ]}));
  out.push(state.transform({...base,choices:[
    {index:0,delta:{tool_calls:[{index:0,function:{arguments:'"pwd"}'}}]},finish_reason:'tool_calls'},
    {index:1,delta:{tool_calls:[{index:0,function:{name:'files',arguments:'["a"]}'}}]},finish_reason:'tool_calls'}
  ]}));
  const calls=collectCalls(out);
  assert.deepEqual(calls.get('0:0'),{id:'call_a',type:'function',name:'run_commands',arguments:'{"command":"pwd"}'});
  assert.deepEqual(calls.get('1:0'),{id:'call_b',type:'function',name:'read_files',arguments:'{"paths":["a"]}'});
  assert.equal(out[0].choices[0].delta.content,'working');assert.equal(out[0].choices[1].delta.reasoning,'check');
});

test('tool-call IDs stay stable and state is isolated across concurrent requests',()=>{
  const a=new ToolCallStreamState(tools),b=new ToolCallStreamState(tools);
  a.transform(choice(0,{tool_calls:[{index:0,id:'a',type:'function',function:{name:'run_commands',arguments:''}}]}));
  b.transform(choice(0,{tool_calls:[{index:0,id:'b',type:'function',function:{name:'read_files',arguments:'{}'}}]}));
  assert.throws(()=>a.transform(choice(0,{tool_calls:[{index:0,id:'changed',function:{arguments:'{}'}}]})),/ID changed/);
  assert.equal(a.count,1);assert.equal(b.count,1);
});

test('tool name may arrive before its stable ID and type metadata',()=>{
  const state=new ToolCallStreamState(tools),out=[];
  out.push(state.transform(choice(0,{tool_calls:[{index:0,function:{name:'run_commands',arguments:'{"command":"pwd"}'}}]})));
  assert.equal(out[0].choices[0].delta.tool_calls,undefined);
  out.push(state.transform(choice(0,{tool_calls:[{index:0,id:'late_id',type:'function'}]})));
  const [call]=collectCalls(out).values();
  assert.deepEqual(call,{id:'late_id',type:'function',name:'run_commands',arguments:'{"command":"pwd"}'});
});

test('request and completed-call validation preserves multi-turn tool IDs',()=>{
  const messages=[
    {role:'user',content:'run pwd'},
    {role:'assistant',content:null,tool_calls:[{id:'call_prev',type:'function',function:{name:'run_commands',arguments:'{"command":"pwd"}'}}]},
    {role:'tool',tool_call_id:'call_prev',content:'/workspace'},
    {role:'user',content:'read package.json'}
  ];
  assert.equal(validToolConversation(messages,tools),true);
  assert.equal(validToolConversation([...messages,{role:'tool',tool_call_id:'wrong',content:'x'}],tools),false);
  assert.equal(validToolChoice({type:'function',function:{name:'run_commands'}},tools),true);
  assert.equal(validToolChoice({type:'function',function:{name:'run_command'}},tools),false);
  assert.equal(validCompletedToolCalls([{id:'next',type:'function',function:{name:'read_files',arguments:'{"paths":["package.json"]}'}}],tools),true);
});

test('normalizer preserves multiple choice and tool-call indexes',()=>{
  const normalized=normalizeChunk({choices:[
    {index:1,delta:{content:'second'},finish_reason:null},
    {index:0,delta:{tool_calls:[{index:2,id:'call_x',type:'function',function:{name:'run_commands',arguments:'{}'}}]},finish_reason:'tool_calls'}
  ]},base,{maxToolCallBytes:4096});
  assert.deepEqual(normalized.choices.map(x=>x.index),[1,0]);
  assert.equal(normalized.choices[1].delta.tool_calls[0].index,2);
});

class Downstream extends Writable{
  constructor(){super();this.received=[]}writeHead(code,headers){this.statusCode=code;this.headers=headers}flushHeaders(){}_write(chunk,encoding,callback){this.received.push(chunk.toString());callback()}
}

test('full stream reconstructs fragmented name and JSON across arbitrary transport chunks',async()=>{
  const events=[
    {choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call_run',type:'function',function:{name:'run_command',arguments:'{"command":"echo '}}]},finish_reason:null}]},
    {choices:[{index:0,delta:{tool_calls:[{index:0,function:{name:'s',arguments:'hé"}'}}]},finish_reason:null}]},
    {choices:[{index:0,delta:{},finish_reason:'tool_calls'}]},
    {choices:[],usage:{prompt_tokens:8,completion_tokens:4,total_tokens:12}}
  ];
  const wire=Buffer.from(events.map(x=>`data: ${JSON.stringify(x)}\r\n\r\n`).join('')+'data: [DONE]\r\n\r\n');
  const upstream=new PassThrough(),downstream=new Downstream();let settlements=0;
  const store={markUpstreamStarted:async()=>true,settle:async()=>{settlements++;return true},review:async()=>{throw Error('review should not run')}};
  const config={firstTokenTimeoutMs:1000,idleTimeoutMs:1000,maxDurationMs:3000,backpressureTimeoutMs:1000,heartbeatMs:1000,maxEventBytes:4096,maxBufferBytes:4096,maxTotalBytes:16384,maxEvents:100,maxToolCallBytes:4096,maxConcurrentGlobal:5};
  const running=streamSession({requestId:'tool_stream',billingRequestId:'billing',accountId:1,keyId:1,publicModel:'kg/test',response:{body:upstream},downstream,store,config,controller:new AbortController(),exposeUsage:true,privateText:()=>false,privateMarkers:['secret-upstream-marker'],tools,usageLogs:{invalidate:async()=>{}}});
  let offset=0,seed=17;while(offset<wire.length){seed=(seed*1103515245+12345)&0x7fffffff;const size=1+(seed%13);upstream.write(wire.subarray(offset,offset+size));offset+=size}upstream.end();
  await running;
  const chunks=downstream.received.join('').split(/\r?\n\r?\n/).filter(x=>x.startsWith('data: {')).map(x=>JSON.parse(x.slice(6)));
  const [call]=collectCalls(chunks).values();
  assert.deepEqual(call,{id:'call_run',type:'function',name:'run_commands',arguments:'{"command":"echo hé"}'});
  assert.equal(downstream.received.join('').includes('"name":"run_command"'),false);
  assert.equal(settlements,1);assert.equal((downstream.received.join('').match(/data: \[DONE\]/g)||[]).length,1);
});
