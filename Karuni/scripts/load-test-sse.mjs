import http from 'node:http';
import {performance} from 'node:perf_hooks';

const concurrency = Number(process.argv[2] || 10);
if (![10,25,50,51].includes(concurrency)) throw new Error('Concurrency must be 10, 25, 50, or 51');
const target = process.env.KARUNI_LOAD_TARGET;
const keys = JSON.parse(process.env.KARUNI_LOAD_API_KEYS || '[]');
const model = process.env.KARUNI_LOAD_MODEL || 'kg/load-test';
const number = (name, fallback, min, max) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return value;
};
const upstreamFailureRate = number('KARUNI_LOAD_UPSTREAM_FAILURE_RATE', 0, 0, 1);
const missingUsageRate = number('KARUNI_LOAD_MISSING_USAGE_RATE', 0, 0, 1);
const clientDisconnectRate = number('KARUNI_LOAD_CLIENT_DISCONNECT_RATE', 0, 0, 1);
const clientTimeoutMs = number('KARUNI_LOAD_CLIENT_TIMEOUT_MS', 30_000, 1_000, 300_000);
if (!target || keys.length < concurrency || !keys.every(x => /^kr_live_[a-f0-9]{64}$/.test(x))) {
  throw new Error('Set KARUNI_LOAD_TARGET and KARUNI_LOAD_API_KEYS with distinct non-production test accounts');
}

const mockPort = Number(process.env.KARUNI_MOCK_UPSTREAM_PORT || 29090);
const mock = http.createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
  let raw=''; for await (const chunk of req) raw += chunk;
  const body=JSON.parse(raw); if (body.stream !== true) { res.writeHead(400).end(); return; }
  res.writeHead(200, {'Content-Type':'text/event-stream'});
  res.write(`data: ${JSON.stringify({choices:[{index:0,delta:{role:'assistant',content:'one '},finish_reason:null}]})}\n\n`);
  await new Promise(resolve=>setTimeout(resolve,20+Math.random()*80));
  if (Math.random()<upstreamFailureRate) { res.destroy(); return; }
  res.write(`data: ${JSON.stringify({choices:[{index:0,delta:{content:'two'},finish_reason:null}]})}\n\n`);
  res.write(`data: ${JSON.stringify({choices:[{index:0,delta:{},finish_reason:'stop'}]})}\n\n`);
  if (Math.random()>=missingUsageRate) res.write(`data: ${JSON.stringify({choices:[],usage:{prompt_tokens:3,completion_tokens:2,total_tokens:5}})}\n\n`);
  res.end('data: [DONE]\n\n');
});
await new Promise(resolve=>mock.listen(mockPort,'127.0.0.1',resolve));

const run = async (key, index) => {
  const started=performance.now(); let first=null, bytes=0, text='', status=0;
  try {
    const response=await fetch(new URL('/v1/chat/completions',target),{method:'POST',signal:AbortSignal.timeout(clientTimeoutMs),headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':`load-${Date.now()}-${index}`},body:JSON.stringify({model,messages:[{role:'user',content:'load test'}],stream:true,stream_options:{include_usage:true}})});
    status=response.status;
    for await (const chunk of response.body) { if(first===null) first=performance.now();bytes+=chunk.length;text+=Buffer.from(chunk).toString('utf8');if(Math.random()<clientDisconnectRate)break; }
    const done=(text.match(/data: \[DONE\]/g)||[]).length;
    return {ok:response.ok&&done===1,status,first:first===null?null:first-started,total:performance.now()-started,bytes};
  } catch (error) { return {ok:false,status,error:error.name,total:performance.now()-started,bytes}; }
};

const before=process.memoryUsage(), results=await Promise.all(keys.slice(0,concurrency).map(run)), after=process.memoryUsage();
const values=name=>results.map(x=>x[name]).filter(Number.isFinite).sort((a,b)=>a-b);
const percentile=(xs,p)=>xs.length?xs[Math.min(xs.length-1,Math.floor(xs.length*p))]:null;
const successes=results.filter(x=>x.ok).length;
const statuses=Object.fromEntries(Object.entries(Object.groupBy(results,x=>String(x.status))).map(([status,rows])=>[status,rows.length]));
console.log(JSON.stringify({concurrency,requests:results.length,successes,statuses,firstTokenMs:{p50:percentile(values('first'),.5),p95:percentile(values('first'),.95)},completionMs:{p50:percentile(values('total'),.5),p95:percentile(values('total'),.95)},rssDelta:after.rss-before.rss},null,2));
if (upstreamFailureRate===0 && missingUsageRate===0 && clientDisconnectRate===0 && successes!==results.length) process.exitCode=1;
const closed = new Promise(resolve=>mock.close(resolve));
mock.closeAllConnections();
await closed;
