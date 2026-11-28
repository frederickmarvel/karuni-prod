export class SSEParseError extends Error {
  constructor(code, message) { super(message); this.name = 'SSEParseError'; this.code = code; }
}

const fail = (code, message) => { throw new SSEParseError(code, message); };

export async function* parseSSE(body, options = {}) {
  const maxEventBytes = options.maxEventBytes ?? 262_144;
  const maxBufferBytes = options.maxBufferBytes ?? 1_048_576;
  const maxTotalBytes = options.maxTotalBytes ?? 16_777_216;
  const maxEvents = options.maxEvents ?? 100_000;
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let buffer = '', total = 0, events = 0, terminal = false;

  const extract = function* (eof = false) {
    while (true) {
      const match = /\r?\n\r?\n/.exec(buffer);
      if (!match) break;
      const raw = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (Buffer.byteLength(raw) > maxEventBytes) fail('event_too_large', 'SSE event exceeded limit');
      const data = [], event = {event: undefined, id: undefined, retry: undefined};
      for (const line of raw.split(/\r?\n/)) {
        if (!line || line.startsWith(':')) continue;
        const at = line.indexOf(':');
        const field = at < 0 ? line : line.slice(0, at);
        let value = at < 0 ? '' : line.slice(at + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'data') data.push(value);
        else if (field === 'event') event.event = value;
        else if (field === 'id' && !value.includes('\0')) event.id = value;
        else if (field === 'retry' && /^\d+$/.test(value)) event.retry = Number(value);
      }
      if (!data.length) continue;
      if (++events > maxEvents) fail('too_many_events', 'SSE event count exceeded limit');
      const value = data.join('\n');
      if (terminal) fail('data_after_done', 'SSE data followed terminal marker');
      if (value === '[DONE]') terminal = true;
      yield {...event, data: value};
    }
    if (Buffer.byteLength(buffer) > maxBufferBytes) fail('buffer_too_large', 'SSE parser buffer exceeded limit');
    if (eof && buffer.length) fail('premature_eof', 'SSE stream ended within an event');
  };

  try {
    for await (const chunk of body) {
      total += chunk.byteLength;
      if (total > maxTotalBytes) fail('stream_too_large', 'SSE stream exceeded limit');
      buffer += decoder.decode(chunk, {stream: true});
      yield* extract();
    }
    buffer += decoder.decode();
    yield* extract(true);
  } catch (error) {
    if (error instanceof SSEParseError) throw error;
    if (error instanceof TypeError && /encoded data/i.test(error.message)) fail('invalid_utf8', 'SSE stream contained invalid UTF-8');
    throw error;
  }
  if (!terminal) fail('missing_done', 'SSE stream ended without a terminal marker');
}
