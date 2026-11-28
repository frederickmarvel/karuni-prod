const finishReasons = new Set(['stop', 'length', 'content_filter', 'tool_calls']);

export function usageFrom(value) {
  if (value == null) return null;
  const {prompt_tokens: prompt, completion_tokens: completion, total_tokens: total} = value;
  if (![prompt, completion, total].every(Number.isSafeInteger) || prompt < 0 || completion < 0 || total < 0 || total !== prompt + completion) {
    throw new Error('Invalid upstream usage');
  }
  const details = {};
  if (value.prompt_tokens_details && typeof value.prompt_tokens_details === 'object') details.prompt_tokens_details = value.prompt_tokens_details;
  if (value.completion_tokens_details && typeof value.completion_tokens_details === 'object') details.completion_tokens_details = value.completion_tokens_details;
  return {prompt_tokens: prompt, completion_tokens: completion, total_tokens: total, ...details};
}

export function normalizeChunk(value, base, {maxToolCallBytes = 1_048_576} = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.error) throw new Error('Invalid upstream event');
  const usage = usageFrom(value.usage);
  const choices = value.choices ?? [];
  if (!Array.isArray(choices) || choices.length > 4) throw new Error('Invalid upstream choices');
  const normalized = [];
  const indexes = new Set();
  for (const choice of choices) {
    if (!choice || !Number.isSafeInteger(choice.index) || choice.index < 0 || choice.index > 3 || indexes.has(choice.index) || !choice.delta || typeof choice.delta !== 'object' || Array.isArray(choice.delta)) throw new Error('Invalid upstream choice');
    indexes.add(choice.index);
    const delta = {}, source = choice.delta;
    if (source.role !== undefined) { if (source.role !== 'assistant') throw new Error('Invalid upstream role'); delta.role = 'assistant'; }
    if (source.content !== undefined) { if (source.content !== null && typeof source.content !== 'string') throw new Error('Invalid content delta'); delta.content = source.content; }
    for (const field of ['reasoning_content', 'reasoning']) if (source[field] !== undefined) {
      if (typeof source[field] !== 'string') throw new Error('Invalid reasoning delta'); delta[field] = source[field];
    }
    if (source.tool_calls !== undefined) {
      if (!Array.isArray(source.tool_calls)) throw new Error('Invalid tool-call delta');
      delta.tool_calls = source.tool_calls.map(call => {
        if (!call || !Number.isSafeInteger(call.index) || call.index < 0 || call.index > 63) throw new Error('Invalid tool-call index');
        const out = {index: call.index};
        if (call.id !== undefined) { if (typeof call.id !== 'string' || call.id.length > 256) throw new Error('Invalid tool-call ID'); out.id = call.id; }
        if (call.type !== undefined) { if (call.type !== 'function') throw new Error('Invalid tool-call type'); out.type = 'function'; }
        if (call.function !== undefined) {
          const fn = {};
          if (call.function.name !== undefined) { if (typeof call.function.name !== 'string' || !/^[A-Za-z0-9_-]{0,64}$/.test(call.function.name)) throw new Error('Invalid tool name'); fn.name = call.function.name; }
          if (call.function.arguments !== undefined) { if (typeof call.function.arguments !== 'string' || Buffer.byteLength(call.function.arguments) > maxToolCallBytes) throw new Error('Tool-call delta exceeded limit'); fn.arguments = call.function.arguments; }
          out.function = fn;
        }
        return out;
      });
    }
    const finish = choice.finish_reason;
    if (finish !== null && !finishReasons.has(finish)) throw new Error('Invalid finish reason');
    normalized.push({index: choice.index, delta, finish_reason: finish});
  }
  return {...base, choices: normalized, ...(usage ? {usage} : {})};
}

export function isMeaningful(chunk) {
  return !!chunk.choices?.some(choice => {
    const delta = choice.delta;
    return delta && ((typeof delta.content === 'string' && delta.content.length) || (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length) || (typeof delta.reasoning === 'string' && delta.reasoning.length) || delta.tool_calls?.some(x => x.function?.arguments || x.function?.name));
  });
}
