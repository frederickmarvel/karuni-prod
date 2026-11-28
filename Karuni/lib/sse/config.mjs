function integer(name, fallback, min, max) {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function sseConfig() {
  const mode = process.env.KARUNI_SSE_MODE || 'upstream';
  if (!['upstream', 'buffered'].includes(mode)) throw new Error('KARUNI_SSE_MODE must be upstream or buffered');
  return Object.freeze({
    mode,
    headersTimeoutMs: integer('KARUNI_SSE_HEADERS_TIMEOUT_MS', 30_000, 1_000, 180_000),
    firstTokenTimeoutMs: integer('KARUNI_SSE_FIRST_TOKEN_TIMEOUT_MS', 120_000, 1_000, 600_000),
    idleTimeoutMs: integer('KARUNI_SSE_IDLE_TIMEOUT_MS', 90_000, 1_000, 600_000),
    backpressureTimeoutMs: integer('KARUNI_SSE_BACKPRESSURE_TIMEOUT_MS', 30_000, 1_000, 120_000),
    maxDurationMs: integer('KARUNI_SSE_MAX_DURATION_MS', 600_000, 1_000, 3_600_000),
    maxEventBytes: integer('KARUNI_SSE_MAX_EVENT_BYTES', 262_144, 1_024, 1_048_576),
    maxBufferBytes: integer('KARUNI_SSE_MAX_BUFFER_BYTES', 1_048_576, 4_096, 4_194_304),
    maxTotalBytes: integer('KARUNI_SSE_MAX_TOTAL_BYTES', 16_777_216, 4_096, 67_108_864),
    maxEvents: integer('KARUNI_SSE_MAX_EVENTS', 100_000, 1, 1_000_000),
    maxToolCallBytes: integer('KARUNI_SSE_MAX_TOOL_CALL_BYTES', 1_048_576, 1_024, 4_194_304),
    maxConcurrentGlobal: integer('KARUNI_SSE_MAX_CONCURRENT_GLOBAL', 50, 1, 10_000),
    heartbeatMs: integer('KARUNI_SSE_HEARTBEAT_MS', 15_000, 1_000, 120_000),
    shutdownGraceMs: integer('KARUNI_SHUTDOWN_GRACE_MS', 30_000, 1_000, 300_000)
  });
}
