export class ExactSecretGuard {
  constructor(markers = []) {
    this.markers = markers.filter(x => typeof x === 'string' && x.length >= 4).map(x => x.toLowerCase());
    this.holds = new Map();
    this.deferred = [];
  }

  consume(channel, value) {
    if (typeof value !== 'string' || !this.markers.length) return value;
    const combined = (this.holds.get(channel) || '') + value;
    const lower = combined.toLowerCase();
    if (this.markers.some(secret => lower.includes(secret))) throw new Error('Configured secret detected in upstream content');
    let length = 0;
    for (const secret of this.markers) {
      const maximum = Math.min(secret.length - 1, lower.length);
      for (let n = maximum; n > length; n--) if (lower.endsWith(secret.slice(0, n))) { length = n; break; }
    }
    const safe = length ? combined.slice(0, -length) : combined;
    if (length) this.holds.set(channel, combined.slice(-length)); else this.holds.delete(channel);
    return safe;
  }

  transform(chunk) {
    const copy = structuredClone(chunk);
    for (const choice of copy.choices || []) {
      const delta = choice.delta || {};
      for (const field of ['content', 'reasoning_content', 'reasoning']) if (typeof delta[field] === 'string') {
        const safe = this.consume(field, delta[field]);
        if (safe) delta[field] = safe; else delete delta[field];
      }
      for (const call of delta.tool_calls || []) if (call.function) for (const field of ['name', 'arguments']) if (typeof call.function[field] === 'string') {
        const safe = this.consume(`tool:${call.index}:${field}`, call.function[field]);
        if (safe) call.function[field] = safe; else delete call.function[field];
      }
      if (choice.finish_reason !== null && this.holds.size) {
        this.deferred.push(copy);
        return null;
      }
    }
    return copy;
  }

  flush(base) {
    const choices = [];
    const delta = {};
    for (const [channel, value] of this.holds) {
      if (channel === 'content' || channel === 'reasoning_content' || channel === 'reasoning') delta[channel] = value;
      else if (channel.startsWith('tool:')) {
        const [, rawIndex, field] = channel.split(':');
        const index = Number(rawIndex);
        let call = (delta.tool_calls ||= []).find(x => x.index === index);
        if (!call) { call = {index, function:{}}; delta.tool_calls.push(call); }
        call.function[field] = value;
      }
    }
    this.holds.clear();
    if (Object.keys(delta).length) choices.push({...base, choices:[{index:0,delta,finish_reason:null}]});
    choices.push(...this.deferred); this.deferred = [];
    return choices;
  }
}
