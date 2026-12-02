import {once} from 'node:events';
import {parseSSE} from './parser.mjs';
import {isMeaningful, normalizeChunk} from './normalize.mjs';
import {ExactSecretGuard} from './redact.mjs';
import {ToolCallStreamState} from './tool-calls.mjs';

const active = new Map();
let pendingSlots = 0;
let shuttingDown = false;

export function activeStreamCount() { return active.size; }
export function acquireStreamSlot(limit) {
  if (shuttingDown) throw Object.assign(new Error('Server is shutting down'), {code: 503, beforeUpstream: true});
  if (active.size + pendingSlots >= limit) throw Object.assign(new Error('Too many active streams'), {code: 429, beforeUpstream: true});
  pendingSlots++;
  let released = false;
  return () => { if (!released) { released = true; pendingSlots--; } };
}
export function stopAcceptingStreams() { shuttingDown = true; }
export async function abortActiveStreams(reason = 'shutdown') {
  for (const session of active.values()) session.abort(Object.assign(new Error(reason), {category: reason}));
  await Promise.allSettled([...active.values()].map(x => x.finished));
}

function timeout(controller, ms, category, timers) {
  const timer = setTimeout(() => controller.abort(Object.assign(new Error(category), {category})), ms);
  timer.unref(); timers.add(timer); return timer;
}

function safeJson(data) {
  try { return JSON.parse(data); } catch { throw new Error('Malformed upstream SSE JSON'); }
}

async function cancelUpstream(body, reason, timeoutMs = 1_000) {
  if (!body?.cancel) return;
  const cancellation = Promise.resolve().then(() => body.cancel(reason)).catch(() => {});
  await Promise.race([cancellation, new Promise(resolve => setTimeout(resolve, timeoutMs))]);
}

export async function streamSession(options) {
  const {requestId, billingRequestId = requestId, accountId, keyId, publicModel, response, downstream, store, config, exposeUsage, privateText, privateMarkers = [], tools = [], usageLogs} = options;
  if (shuttingDown) throw Object.assign(new Error('Server is shutting down'), {code: 503, beforeUpstream: true});
  options.releaseSlot?.();
  if (active.size >= config.maxConcurrentGlobal) throw Object.assign(new Error('Too many active streams'), {code: 429, beforeUpstream: true});
  const controller = options.controller;
  const timers = new Set();
  let usage = null, meaningful = false, completed = false, termination = 'unknown', downstreamGone = downstream.destroyed || downstream.writableEnded, writeChain = Promise.resolve(), resolveFinished;
  const finished = new Promise(resolve => { resolveFinished = resolve; });
  const session = {abort: reason => controller.abort(reason), finished};
  const secretGuard = new ExactSecretGuard(privateMarkers);
  const toolCalls = new ToolCallStreamState(tools, config.maxToolCallBytes);
  const startedAt = Date.now(); let firstMeaningfulAt = null;
  active.set(requestId, session);

  const clear = timer => { if (timer) { clearTimeout(timer); timers.delete(timer); } };
  let firstTimer = timeout(controller, config.firstTokenTimeoutMs, 'first_token_timeout', timers);
  let idleTimer = null;
  timeout(controller, config.maxDurationMs, 'max_duration_timeout', timers);

  const disconnected = () => { downstreamGone = true; };
  downstream.once('close', disconnected);

  const write = data => {
    writeChain = writeChain.then(async () => {
      if (controller.signal.aborted) throw controller.signal.reason || new Error('aborted');
      if (downstreamGone || downstream.destroyed || downstream.writableEnded) { downstreamGone = true; return; }
      let accepted;
      try { accepted = downstream.write(data); } catch (error) { if (downstream.destroyed || downstream.writableEnded) { downstreamGone = true; return; } throw error; }
      if (!accepted) {
        const deadline = AbortSignal.timeout(config.backpressureTimeoutMs);
        await Promise.race([
          once(downstream, 'drain'),
          once(downstream, 'close').then(() => { downstreamGone = true; }),
          once(deadline, 'abort').then(() => { throw Object.assign(new Error('backpressure_timeout'), {category: 'backpressure_timeout'}); }),
          once(controller.signal, 'abort').then(() => { throw controller.signal.reason || new Error('aborted'); })
        ]);
      }
    });
    return writeChain;
  };

  const heartbeat = setInterval(() => { write(': heartbeat\n\n').catch(() => {}); }, config.heartbeatMs);
  heartbeat.unref(); timers.add(heartbeat);

  try {
    if (!downstreamGone) {
      downstream.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      downstream.flushHeaders?.();
    }
    const base = {id: requestId, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: publicModel};
    await store.markUpstreamStarted(accountId, billingRequestId, config.maxDurationMs);
    for await (const event of parseSSE(response.body, config)) {
      if (event.data === '[DONE]') { completed = true; break; }
      const normalized = normalizeChunk(safeJson(event.data), base, config);
      if (normalized.usage) usage = normalized.usage;
      const chunk = secretGuard.transform(toolCalls.transform(normalized));
      if (!chunk) continue;
      if (isMeaningful(chunk)) {
        for (const choice of chunk.choices) {
          const text = [choice.delta.content, choice.delta.reasoning_content, choice.delta.reasoning].filter(x => typeof x === 'string').join('');
          if (text && privateText(text, privateMarkers)) throw new Error('Confidential upstream data detected');
        }
        meaningful = true; firstMeaningfulAt ??= Date.now(); clear(firstTimer); firstTimer = null; clear(idleTimer);
        idleTimer = timeout(controller, config.idleTimeoutMs, 'idle_timeout', timers);
      }
      const outward = exposeUsage ? chunk : (() => { const {usage: ignored, ...rest} = chunk; return rest; })();
      if (outward.choices.length || outward.usage) await write(`data: ${JSON.stringify(outward)}\n\n`);
    }
    if (!completed || !usage) throw new Error(!completed ? 'Unconfirmed stream completion' : 'Authoritative usage missing');
    for (const pending of secretGuard.flush(base)) {
      const outward = exposeUsage ? pending : (() => { const {usage: ignored, ...rest} = pending; return rest; })();
      await write(`data: ${JSON.stringify(outward)}\n\n`);
    }
    const settled = await store.settle(accountId, billingRequestId, usage.prompt_tokens, usage.completion_tokens);
    if (settled !== true) throw new Error('Settlement failed');
    await usageLogs.invalidate(accountId).catch(() => {});
    await write('data: [DONE]\n\n');
    await writeChain;
    termination = 'completed';
    if (!downstreamGone) downstream.end();
    console.info(JSON.stringify({event:'sse_complete',requestId,model:publicModel,accountId,keyId,activeStreams:active.size,termination,clientDisconnected:downstreamGone,usageSource:'authoritative',toolCallCount:toolCalls.count,finishReasons:[...toolCalls.finishReasons],firstTokenMs:firstMeaningfulAt===null?null:firstMeaningfulAt-startedAt,durationMs:Date.now()-startedAt}));
    return {usage, meaningful};
  } catch (error) {
    termination = error?.category || controller.signal.reason?.category || 'upstream_stream_error';
    controller.abort(error);
    // Some fetch implementations leave cancel() pending after a transport reset.
    // Billing review and downstream cleanup must not wait indefinitely on it.
    await cancelUpstream(response.body, error);
    if (usage) {
      const settled = await store.settle(accountId, billingRequestId, usage.prompt_tokens, usage.completion_tokens).catch(() => false);
      if (settled !== true) await store.review(accountId, billingRequestId, termination, usage).catch(() => {});
    } else {
      await store.review(accountId, billingRequestId, termination).catch(() => {});
    }
    await usageLogs.invalidate(accountId).catch(() => {});
    if (!downstream.destroyed) downstream.destroy();
    console.warn(JSON.stringify({event:'sse_terminated',requestId,model:publicModel,accountId,activeStreams:active.size,termination,authoritativeUsage:!!usage,toolCallCount:toolCalls.count,durationMs:Date.now()-startedAt}));
    return {usage, meaningful, error};
  } finally {
    completed = true;
    downstream.off('close', disconnected);
    for (const timer of timers) { clearTimeout(timer); clearInterval(timer); }
    active.delete(requestId);
    resolveFinished();
  }
}
