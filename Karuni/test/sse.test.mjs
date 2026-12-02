import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough, Writable} from 'node:stream';
import {parseSSE, SSEParseError} from '../lib/sse/parser.mjs';
import {streamSession} from '../lib/sse/session.mjs';
import {ExactSecretGuard} from '../lib/sse/redact.mjs';

async function events(chunks, options) {
  async function* source() { for (const chunk of chunks) yield Buffer.from(chunk); }
  const result = [];
  for await (const event of parseSSE(source(), options)) result.push(event.data);
  return result;
}

test('SSE parser handles UTF-8, JSON, framing, comments, and multiple events split arbitrarily', async () => {
  const encoded = Buffer.from(': ping\r\ndata: {"choices":[{"delta":{"content":"hé"}}]}\r\n\r\ndata: [DONE]\n\n');
  const chunks = [encoded.subarray(0, 17), encoded.subarray(17, 52), encoded.subarray(52, 55), encoded.subarray(55)];
  assert.deepEqual(await events(chunks), ['{"choices":[{"delta":{"content":"hé"}}]}', '[DONE]']);
  assert.deepEqual(await events(['data: first\ndata: second\n\ndata: [DONE]\n\n']), ['first\nsecond', '[DONE]']);
});

test('SSE parser rejects missing, duplicate, trailing, oversized, malformed framing and invalid UTF-8', async () => {
  await assert.rejects(events(['data: {}\n\n']), e => e instanceof SSEParseError && e.code === 'missing_done');
  await assert.rejects(events(['data: [DONE]\n\ndata: [DONE]\n\n']), e => e instanceof SSEParseError && e.code === 'data_after_done');
  await assert.rejects(events(['data: [DONE]\n\ndata: {}\n\n']), e => e instanceof SSEParseError && e.code === 'data_after_done');
  await assert.rejects(events(['data: 123456\n\ndata: [DONE]\n\n'], {maxEventBytes: 5}), e => e.code === 'event_too_large');
  await assert.rejects(events(['data: unfinished'], {maxBufferBytes: 1024}), e => e.code === 'premature_eof');
  async function* invalid() { yield Buffer.from([0x64,0x61,0x74,0x61,0x3a,0x20,0xc3,0x28,0x0a,0x0a]); }
  await assert.rejects(async () => { for await (const unused of parseSSE(invalid())) void unused; }, e => e.code === 'invalid_utf8');
});

test('exact configured secrets are blocked across delta boundaries without buffering unrelated text', () => {
  const guard = new ExactSecretGuard(['sk-supersecret']);
  const base = {id:'x',object:'chat.completion.chunk',created:1,model:'kg/test'};
  const first = guard.transform({...base,choices:[{index:0,delta:{content:'safe text sk-sup'},finish_reason:null}]});
  assert.equal(first.choices[0].delta.content, 'safe text ');
  assert.throws(() => guard.transform({...base,choices:[{index:0,delta:{content:'ersecret'},finish_reason:null}]}), /Configured secret/);
});

class Downstream extends Writable {
  constructor() { super(); this.headers = null; this.received = []; }
  writeHead(code, headers) { this.statusCode = code; this.headers = headers; }
  flushHeaders() {}
  _write(chunk, encoding, callback) { this.received.push({at: Date.now(), text: chunk.toString()}); callback(); }
}

test('stream session forwards first token before mock upstream completes and settles once', async () => {
  const upstream = new PassThrough(), downstream = new Downstream();
  let upstreamFinishedAt = 0, settlements = 0;
  const store = {
    markUpstreamStarted: async () => true,
    settle: async () => { settlements++; return true; },
    review: async () => { throw new Error('review should not run'); }
  };
  const config = {firstTokenTimeoutMs:1000,idleTimeoutMs:1000,maxDurationMs:3000,backpressureTimeoutMs:1000,heartbeatMs:1000,maxEventBytes:4096,maxBufferBytes:4096,maxTotalBytes:16384,maxEvents:100,maxToolCallBytes:4096,maxConcurrentGlobal:5};
  const running = streamSession({requestId:'chatcmpl_test',billingRequestId:'billing',accountId:1,keyId:2,publicModel:'kg/test',response:{body:upstream},downstream,store,config,controller:new AbortController(),exposeUsage:true,privateText:()=>false,usageLogs:{invalidate:async()=>{}}});
  upstream.write('data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"Hello"},"finish_reason":null}]}\n\n');
  await new Promise(resolve => setTimeout(resolve, 20));
  const first = downstream.received.find(x => x.text.includes('Hello'));
  assert.ok(first, 'first token was forwarded incrementally');
  upstream.write('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n');
  upstream.end('data: {"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}\n\ndata: [DONE]\n\n');
  upstreamFinishedAt = Date.now();
  await running;
  assert.ok(first.at <= upstreamFinishedAt);
  assert.equal(settlements, 1);
  assert.equal(downstream.received.filter(x => x.text.includes('[DONE]')).length, 1);
  assert.equal(downstream.headers['Content-Type'], 'text/event-stream; charset=utf-8');
});

test('stream session does not hang when upstream cancellation never settles', async () => {
  let reviewed = 0;
  const body = {
    async *[Symbol.asyncIterator]() { throw new Error('transport reset'); },
    cancel() { return new Promise(() => {}); }
  };
  const downstream = new Downstream();
  const store = {
    markUpstreamStarted: async () => true,
    settle: async () => { throw new Error('settle should not run'); },
    review: async () => { reviewed++; return true; }
  };
  const config = {firstTokenTimeoutMs:1000,idleTimeoutMs:1000,maxDurationMs:3000,backpressureTimeoutMs:1000,heartbeatMs:1000,maxEventBytes:4096,maxBufferBytes:4096,maxTotalBytes:16384,maxEvents:100,maxToolCallBytes:4096,maxConcurrentGlobal:5};
  const started = Date.now();
  await streamSession({requestId:'chatcmpl_cancel',billingRequestId:'billing-cancel',accountId:1,keyId:2,publicModel:'kg/test',response:{body},downstream,store,config,controller:new AbortController(),exposeUsage:true,privateText:()=>false,usageLogs:{invalidate:async()=>{}}});
  assert.ok(Date.now() - started < 2_000, 'cancellation cleanup was bounded');
  assert.equal(reviewed, 1);
});

test('client disconnect after submission still consumes usage and settles billing', async () => {
  const upstream = new PassThrough(), downstream = new Downstream();
  let settlements = 0, reviews = 0;
  const store = {
    markUpstreamStarted: async () => true,
    settle: async () => { settlements++; return true; },
    review: async () => { reviews++; return true; }
  };
  const config = {firstTokenTimeoutMs:1000,idleTimeoutMs:1000,maxDurationMs:3000,backpressureTimeoutMs:1000,heartbeatMs:1000,maxEventBytes:4096,maxBufferBytes:4096,maxTotalBytes:16384,maxEvents:100,maxToolCallBytes:4096,maxConcurrentGlobal:5};
  const running = streamSession({requestId:'chatcmpl_disconnected',billingRequestId:'billing-disconnected',accountId:1,keyId:2,publicModel:'kg/test',response:{body:upstream},downstream,store,config,controller:new AbortController(),exposeUsage:true,privateText:()=>false,usageLogs:{invalidate:async()=>{}}});
  upstream.write('data: {"choices":[{"index":0,"delta":{"content":"started"},"finish_reason":null}]}\n\n');
  await new Promise(resolve => setTimeout(resolve, 10));
  downstream.destroy();
  upstream.end('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\ndata: [DONE]\n\n');
  const result = await running;
  assert.deepEqual(result.usage,{prompt_tokens:5,completion_tokens:2,total_tokens:7});
  assert.equal(settlements,1);
  assert.equal(reviews,0);
});
