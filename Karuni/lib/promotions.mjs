import { fail } from '../store.mjs';

const require = (condition, message) => { if (!condition) fail(400, message); };
export const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
export const amountValid = value => integer(value, 1000, 100000000);
export const seed = {
  name: 'Inflora Launch Bonus', code: 'INFLORA_LAUNCH', type: 'TOPUP_BONUS', currency: 'IDR',
  description: 'More AI. More possibilities. Same deposit.', internalDescription: '',
  starts: null, ends: null, priority: 0, match: 'exact', cap: 200000,
  minimum: null, maximum: null, perUser: null, perUserBonus: null, totalLimit: null, budget: null, creditExpiryDays: null,
  audience: 'all', selectedUsers: [], methods: ['qris', 'crypto'],
  referralCompatible: false, visible: true, landing: true, pricing: true, topup: true,
  tiers: [[10000, 100], [25000, 300], [50000, 500], [100000, 1000],
    [250000, 1200], [500000, 1500], [1000000, 2000]]
    .map(([amount, bps]) => ({ amount, bps, fixed: null, featured: false }))
};

export function configuration(input) {
  require(input && typeof input === 'object', 'Campaign configuration is required');
  const c = Object.fromEntries(Object.keys(seed).map(key => [key, input[key] ?? (seed[key] === null ? null : undefined)]));
  require(typeof c.name === 'string' && c.name.trim() && c.name.length <= 80 &&
    typeof c.code === 'string' && /^[A-Z][A-Z0-9_]{1,59}$/.test(c.code), 'Invalid campaign name or code');
  c.pricing = input.pricing ?? input.landing;
  c.currency = input.currency ?? 'IDR';
  require(c.type === 'TOPUP_BONUS', 'Only top-up bonuses can be published');
  require(c.currency === 'IDR', 'Campaign currency must be IDR');
  for (const key of ['description', 'internalDescription']) {
    require(typeof c[key] === 'string' && c[key].length <= 1000, 'Invalid description');
  }
  for (const key of ['starts', 'ends']) {
    const value = c[key];
    require(value === null || (typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value))), 'Use a timestamp with a timezone');
    if (value) c[key] = new Date(value).toISOString();
  }
  require(!c.starts || !c.ends || c.starts < c.ends, 'End must follow start');
  require(integer(c.priority, -10000, 10000) && ['exact', 'threshold'].includes(c.match), 'Invalid priority or tier match');
  for (const key of ['cap', 'minimum', 'maximum', 'perUser', 'perUserBonus', 'totalLimit', 'budget']) {
    require(c[key] === null || integer(c[key], key === 'cap' ? 0 : 1, key === 'budget' ? 1e14 : 1e8), 'Invalid campaign limit');
  }
  require(c.creditExpiryDays === null || integer(c.creditExpiryDays, 1, 3650), 'Invalid promotional credit expiration');
  require(c.minimum === null || c.maximum === null || c.minimum <= c.maximum, 'Invalid deposit range');
  require(['all', 'first', 'returning', 'selected'].includes(c.audience) &&
    Array.isArray(c.selectedUsers) && c.selectedUsers.length <= 1000 &&
    c.selectedUsers.every(id => integer(id, 1, Number.MAX_SAFE_INTEGER)) &&
    (c.audience !== 'selected' || c.selectedUsers.length), 'Invalid audience');
  require(Array.isArray(c.methods) && c.methods.length && c.methods.every(method => ['qris', 'crypto'].includes(method)), 'Invalid payment methods');
  for (const key of ['visible', 'landing', 'pricing', 'topup', 'referralCompatible']) {
    require(typeof c[key] === 'boolean', 'Invalid campaign options');
  }
  require(Array.isArray(c.tiers) && c.tiers.length > 0 && c.tiers.length <= 50, 'Enter between 1 and 50 tiers');
  c.tiers = c.tiers.map(tier => {
    require(tier && amountValid(tier.amount) && typeof tier.featured === 'boolean' &&
      ((tier.fixed === null && integer(tier.bps, 0, 10000)) ||
       (tier.bps === null && integer(tier.fixed, 0, 1e8))), 'Invalid deposit tier');
    return { amount: tier.amount, bps: tier.bps, fixed: tier.fixed, featured: tier.featured };
  }).sort((a, b) => a.amount - b.amount);
  require(new Set(c.tiers.map(tier => tier.amount)).size === c.tiers.length, 'Duplicate deposit tiers');
  return c;
}

export function benefit(c, amount) {
  if (!amountValid(amount) || amount < (c.minimum ?? 0) || amount > (c.maximum ?? Infinity)) return null;
  const tier = c.tiers.findLast(t => c.match === 'exact' ? t.amount === amount : t.amount <= amount);
  if (!tier) return null;
  const raw = tier.fixed ?? Number(BigInt(amount) * BigInt(tier.bps) / 10000n);
  return { tier: tier.amount, bonusIdr: Math.min(raw, c.cap ?? raw) };
}

export function hasAward(c) {
  return c.tiers.some((tier, index) => {
    if (c.match === 'exact') return benefit(c, tier.amount)?.bonusIdr > 0;
    const upper = Math.min(c.maximum ?? 100000000, (c.tiers[index+1]?.amount ?? 100000001) - 1);
    return upper >= tier.amount && benefit(c, upper)?.bonusIdr > 0;
  });
}

export function effectiveStatus(row, now = Date.now()) {
  if (!['active', 'scheduled'].includes(row.status)) return row.status;
  if (row.config.ends && Date.parse(row.config.ends) <= now) return 'expired';
  if (row.config.starts && Date.parse(row.config.starts) > now) return 'scheduled';
  return 'active';
}

export function publicCampaign(row) {
  const {name, code, description, starts, ends, tiers, audience} = row.config;
  const packages = tiers.flatMap(t => {
    const award = benefit(row.config, t.amount);
    return award?.bonusIdr ? [{amount: t.amount, featured: t.featured, bonusIdr: award.bonusIdr,
      totalIdr: t.amount + award.bonusIdr}] : [];
  });
  return {name, code, description, starts, ends, currency:'IDR', audience, packages};
}

export function simulate(c, assumptions = {}) {
  const {hppBps = 291, feeBps = 100, fixedFee = 0, utilizationBps = 10000,
    targetBps = 3000, additionalCosts = 0, tokenCostIdrPerMillion = null, tokensPer100kCredit = 1000000} = assumptions;
  require([hppBps, feeBps, utilizationBps, targetBps].every(x => integer(x, 0, 10000)) &&
    [fixedFee, additionalCosts].every(x => integer(x, 0, 1e8)), 'Invalid simulation assumptions');
  require(tokenCostIdrPerMillion === null || integer(tokenCostIdrPerMillion, 0, 1e8),
    'Invalid cost per million tokens');
  require(integer(tokensPer100kCredit, 0, 1e12), 'Invalid expected token usage');
  const round = (n, d) => Number((n + d / 2n) / d);
  return c.tiers.map(({amount}) => {
    const bonusIdr = benefit(c, amount)?.bonusIdr ?? 0;
    const expectedCredit = BigInt(amount + bonusIdr) * BigInt(utilizationBps);
    const hpp = tokenCostIdrPerMillion === null
      ? round(expectedCredit * BigInt(hppBps), 100000000n)
      : round(expectedCredit * BigInt(tokenCostIdrPerMillion) * BigInt(tokensPer100kCredit), 1000000000000000n);
    const fee = round(BigInt(amount) * BigInt(feeBps), 10000n) + fixedFee;
    const contribution = amount - hpp - fee - additionalCosts;
    return {amount, bonusIdr, hpp, fee, contribution, margin: 100 * contribution / amount,
      belowTarget: contribution * 10000 < amount * targetBps};
  });
}
