const toolNamePattern = /^[A-Za-z0-9_-]{1,64}$/;

function key(choiceIndex, toolIndex) { return `${choiceIndex}:${toolIndex}`; }

function protocolError(message) {
  return Object.assign(new Error(message), {category:'tool_call_protocol_error'});
}

export function declaredToolNames(tools) {
  return new Set((tools || []).map(tool => tool?.function?.name).filter(name => typeof name === 'string'));
}

export function validToolConversation(messages, tools, maxToolCallBytes = 1_048_576) {
  const names = declaredToolNames(tools), calls = new Map();
  for (const message of messages || []) {
    if (message.role === 'assistant' && message.tool_calls !== undefined) {
      if (!Array.isArray(message.tool_calls) || !message.tool_calls.length || message.tool_calls.length > 64) return false;
      for (const call of message.tool_calls) {
        if (!call || typeof call.id !== 'string' || !call.id || call.id.length > 256 || calls.has(call.id) || call.type !== 'function') return false;
        const name = call.function?.name, args = call.function?.arguments;
        if (!toolNamePattern.test(name || '') || !names.has(name) || typeof args !== 'string' || Buffer.byteLength(args) > maxToolCallBytes) return false;
        calls.set(call.id, name);
      }
    }
    if (message.role === 'tool' && (typeof message.tool_call_id !== 'string' || !calls.has(message.tool_call_id))) return false;
  }
  return true;
}

export function validToolChoice(choice, tools) {
  if (choice === undefined || choice === 'auto' || choice === 'none' || choice === 'required') return true;
  return !!(choice && typeof choice === 'object' && !Array.isArray(choice) && choice.type === 'function' &&
    typeof choice.function?.name === 'string' && declaredToolNames(tools).has(choice.function.name));
}

export function validCompletedToolCalls(calls, tools, maxToolCallBytes = 1_048_576) {
  if (!Array.isArray(calls) || !calls.length || calls.length > 64) return false;
  const names = declaredToolNames(tools), ids = new Set();
  return calls.every(call => {
    if (!call || typeof call.id !== 'string' || !call.id || call.id.length > 256 || ids.has(call.id) || call.type !== 'function') return false;
    ids.add(call.id);
    return toolNamePattern.test(call.function?.name || '') && names.has(call.function.name) &&
      typeof call.function.arguments === 'string' && Buffer.byteLength(call.function.arguments) <= maxToolCallBytes;
  });
}

export class ToolCallStreamState {
  constructor(tools = [], maxToolCallBytes = 1_048_576) {
    this.names = declaredToolNames(tools);
    this.maxToolCallBytes = maxToolCallBytes;
    this.calls = new Map();
    this.idOwners = new Map();
    this.finishReasons = new Set();
  }

  get count() { return this.calls.size; }

  transform(chunk) {
    const copy = structuredClone(chunk);
    for (const choice of copy.choices || []) {
      const calls = choice.delta?.tool_calls;
      if (Array.isArray(calls)) {
        const outward = [];
        for (const fragment of calls) {
          const callKey = key(choice.index, fragment.index);
          let state = this.calls.get(callKey);
          if (!state) {
            state = {choiceIndex:choice.index,index:fragment.index,id:null,type:null,name:'',arguments:'',nameResolved:false};
            this.calls.set(callKey, state);
          }
          if (fragment.id !== undefined) {
            if (state.id && state.id !== fragment.id) throw protocolError('Tool-call ID changed during stream');
            const owner = this.idOwners.get(fragment.id);
            if (owner && owner !== callKey) throw protocolError('Tool-call ID reused across indexes');
            state.id = fragment.id; this.idOwners.set(fragment.id, callKey);
          }
          if (fragment.type !== undefined) {
            if (state.type && state.type !== fragment.type) throw protocolError('Tool-call type changed during stream');
            state.type = fragment.type;
          }
          const namePart = fragment.function?.name;
          const argumentPart = fragment.function?.arguments;
          if (typeof argumentPart === 'string') {
            state.arguments += argumentPart;
            if (Buffer.byteLength(state.arguments) > this.maxToolCallBytes) throw protocolError('Tool-call arguments exceeded limit');
          }
          if (typeof namePart === 'string' && namePart) {
            if (state.nameResolved) throw protocolError('Tool-call name continued after completion');
            state.name += namePart;
            if (state.name.length > 64 || !/^[A-Za-z0-9_-]*$/.test(state.name)) throw protocolError('Invalid streamed tool name');
          }

          if (!state.nameResolved) {
            if (this.names.has(state.name) && state.id && state.type === 'function') {
              state.nameResolved = true;
              outward.push({index:state.index,id:state.id,type:'function',function:{name:state.name,arguments:state.arguments}});
            } else if (![...this.names].some(name => name.startsWith(state.name))) {
              throw protocolError('Streamed tool name is not declared');
            }
          } else {
            const out = {index:fragment.index};
            if (fragment.id !== undefined) out.id = fragment.id;
            if (fragment.type !== undefined) out.type = fragment.type;
            if (typeof argumentPart === 'string') out.function = {arguments:argumentPart};
            if (Object.keys(out).length > 1) outward.push(out);
          }
        }
        if (outward.length) choice.delta.tool_calls = outward; else delete choice.delta.tool_calls;
      }
      if (choice.finish_reason !== null) {
        this.finishReasons.add(choice.finish_reason);
        for (const state of this.calls.values()) if (state.choiceIndex === choice.index && !state.nameResolved) throw protocolError('Tool call finished with an incomplete name');
        if (choice.finish_reason === 'tool_calls' && ![...this.calls.values()].some(state => state.choiceIndex === choice.index && state.nameResolved)) throw protocolError('Tool-call finish reason without a tool call');
      }
    }
    return copy;
  }
}
