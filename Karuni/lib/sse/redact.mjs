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
        const safe = this.consume(`choice:${choice.index}:${field}`, delta[field]);
        if (safe) delta[field] = safe; else delete delta[field];
      }
      for (const call of delta.tool_calls || []) if (call.function) for (const field of ['name', 'arguments']) if (typeof call.function[field] === 'string') {
        const safe = this.consume(`choice:${choice.index}:tool:${call.index}:${field}`, call.function[field]);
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
    const chunks = [], choices = new Map();
    for (const [channel, value] of this.holds) {
      const parts = channel.split(':'), choiceIndex = Number(parts[1]);
      let delta = choices.get(choiceIndex);
      if (!delta) { delta = {}; choices.set(choiceIndex, delta); }
      if (['content', 'reasoning_content', 'reasoning'].includes(parts[2])) delta[parts[2]] = value;
      else if (parts[2] === 'tool') {
        const rawIndex = parts[3], field = parts[4];
        const index = Number(rawIndex);
        let call = (delta.tool_calls ||= []).find(x => x.index === index);
        if (!call) { call = {index, function:{}}; delta.tool_calls.push(call); }
        call.function[field] = value;
      }
    }
    this.holds.clear();
    if (choices.size) chunks.push({...base, choices:[...choices].sort((a,b)=>a[0]-b[0]).map(([index,delta])=>({index,delta,finish_reason:null}))});
    chunks.push(...this.deferred); this.deferred = [];
    return chunks;
  }
}
