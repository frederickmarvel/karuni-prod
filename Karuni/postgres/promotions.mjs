import { randomUUID } from 'node:crypto';
import { amountValid, benefit, configuration, effectiveStatus, hasAward, publicCampaign, seed, simulate } from '../lib/promotions.mjs';
import { idrToMicroCredits } from '../lib/payments/money.mjs';

export async function promotionStore({q, get, all, tx, lock, ok, credit, audit}) {
  const snapshot = (row, actor, reason) => q(
    'INSERT INTO promotion_revisions(promotion_id,version,status,config,actor,reason) VALUES($1,$2,$3,$4,$5,$6)',
    row.id, row.version, row.status, row.config, actor, reason);
  await tx(async () => {
    await q('SELECT pg_advisory_xact_lock(761903021)');
    const seeded = await get("SELECT 1 FROM promotion_revisions WHERE actor IS NULL AND reason='Initial Inflora configuration' AND config->>'code'=$1", seed.code);
    if (seeded) return;
    const row = await get("INSERT INTO promotions(code,status,config) VALUES($1,'draft',$2) ON CONFLICT(code) DO NOTHING RETURNING *", seed.code, seed);
    if (row) await snapshot(row, null, 'Initial Inflora configuration');
  });

  const list = async () => (await all('SELECT * FROM promotions ORDER BY id DESC'))
    .map(row => ({...row, effectiveStatus: effectiveStatus(row)}));
  async function publicList(page = 'landing') {
    const rows = (await candidates()).filter(row => effectiveStatus(row) === 'active' &&
      row.config.visible && (page === 'pricing' ? row.config.pricing ?? row.config.landing : row.config.landing) && row.config.audience !== 'selected');
    const result = [];
    for (const row of rows) {
      const used = await usage(row.id, 0);
      if (used.total >= (row.config.totalLimit ?? Infinity)) continue;
      const campaign = publicCampaign(row);
      campaign.packages = campaign.packages.filter(tier => tier.bonusIdr <= (row.config.budget ?? Infinity) - used.bonus);
      if (campaign.packages.length) result.push(campaign);
    }
    return result;
  }

  const mutate = (id, action, payload, actor) => tx(async () => {
    await q('SELECT pg_advisory_xact_lock(761903021)');
    const old = id === null ? null : await get('SELECT * FROM promotions WHERE id=$1 FOR UPDATE', id);
    ok(id === null || old, 404, 'Campaign not found');
    const reason = payload.reason.trim().slice(0, 500);
    let row;
    if (action === 'create' || action === 'duplicate') {
      const c = configuration(action === 'duplicate' ? {...old.config, code: payload.config?.code,
        name: payload.config?.name, starts: null, ends: null} : payload.config);
      row = await get("INSERT INTO promotions(code,status,config) VALUES($1,'draft',$2) ON CONFLICT(code) DO NOTHING RETURNING *", c.code, c);
      ok(row, 409, 'Campaign code already exists');
    } else {
      ok(old.version === payload.version, 409, 'Campaign changed. Reload before saving.');
      ok(old.status !== 'archived', 409, 'Campaign is archived');
      const c = configuration(action === 'edit' ? payload.config : old.config);
      if(c.code!==old.code){
        ok(!(await get('SELECT 1 FROM promotions WHERE code=$1',c.code)),409,'Campaign code already exists');
      }
      let status = old.status;
      if (action === 'activate' || action === 'schedule') {
        ok(!c.ends || Date.parse(c.ends) > Date.now(), 400, 'Campaign has already ended');
        const future = c.starts && Date.parse(c.starts) > Date.now();
        ok(action !== 'schedule' || future, 400, 'Scheduling requires a future start');
        status = future ? 'scheduled' : 'active';
      }
      if (action === 'pause') status = 'paused';
      if (action === 'archive') status = 'archived';
      if (['active','scheduled'].includes(status)) ok(hasAward(c),400,'Campaign must offer a positive bonus');
      row = await get('UPDATE promotions SET config=$1,status=$2,version=version+1,code=$4 WHERE id=$3 RETURNING *', c, status, id, c.code);
    }
    await snapshot(row, actor, reason);
    await audit(actor, 'promotion_' + action, {id: row.id, version: row.version, reason});
    return row;
  });

  const candidates = () => all("SELECT * FROM promotions WHERE status IN ('active','scheduled') ORDER BY (config->>'priority')::int DESC,id");
  const firstDeposit = async uid => !(await get('SELECT 1 FROM deposits WHERE uid=$1 LIMIT 1', uid));
  const usage = (id, uid) => get(`SELECT count(*)::bigint total, count(*) FILTER (WHERE p.uid=$2)::bigint personal,
    coalesce(sum(p.bonus_idr),0)::bigint bonus,
    coalesce(sum(p.bonus_idr) FILTER (WHERE p.uid=$2),0)::bigint AS personal_bonus
    FROM promotion_quotes p LEFT JOIN promotion_redemptions r ON r.quote_id=p.id
    WHERE p.promotion_id=$1 AND ((r.quote_id IS NOT NULL AND r.reversed_at IS NULL) OR
      (r.quote_id IS NULL AND p.reserved_until>clock_timestamp()))`, id, uid);
  async function eligibleCampaign(row, uid, method, first) {
    const c = row.config;
    if (effectiveStatus(row) !== 'active' || !c.visible || !c.methods.includes(method) ||
      (c.audience === 'first' && !first) ||
      (c.audience === 'returning' && first) || (c.audience === 'selected' && !c.selectedUsers.includes(uid))) return null;
    if (c.audience === 'first' && await get(`SELECT 1 FROM promotion_quotes p JOIN promotion_revisions r
      ON (r.promotion_id,r.version)=(p.promotion_id,p.version)
      WHERE p.uid=$1 AND p.reserved_until>clock_timestamp() AND r.config->>'audience'='first' LIMIT 1`, uid)) return null;
    const used = await usage(row.id, uid);
    if (used.personal >= (c.perUser ?? Infinity) || used.total >= (c.totalLimit ?? Infinity)) return null;
    return {config: c, remaining: Math.min((c.budget ?? Infinity)-used.bonus, (c.perUserBonus ?? Infinity)-used.personal_bonus)};
  }

  function qualifyingAward(campaign, amount) {
    if (!campaign) return null;
    const award = benefit(campaign.config, amount);
    return award?.bonusIdr && award.bonusIdr <= campaign.remaining ? award : null;
  }

  async function packages(uid) {
    const [first, rows] = await Promise.all([firstDeposit(uid), candidates()]);
    const result = {};
    for (const method of ['qris','crypto']) {
      const eligible = [];
      for (const row of rows) {
        const campaign = await eligibleCampaign(row, uid, method, first);
        if (campaign) eligible.push(campaign);
      }
      const amounts = new Set(eligible.filter(campaign => campaign.config.topup)
        .flatMap(campaign => campaign.config.tiers.map(tier => tier.amount)));
      result[method] = [...amounts].sort((a,b) => a-b).flatMap(amount => {
        let award;
        for (const campaign of eligible) {
          award = qualifyingAward(campaign, amount);
          if (award) break;
        }
        return award ? [{amount, bonusIdr: award.bonusIdr}] : [];
      });
    }
    return result;
  }

  const quote = (uid, amount, method, rate) => tx(async () => {
    ok(amountValid(amount) && ['qris','crypto'].includes(method), 400, 'Invalid deposit or method');
    await q('DELETE FROM promotion_quotes WHERE reference IS NULL AND expires_at < clock_timestamp()');
    const first = await firstDeposit(uid), rows = await candidates();
    let campaign, award, credits = 0;
    for (const row of rows) {
      award = qualifyingAward(await eligibleCampaign(row, uid, method, first), amount);
      if (award) {
        campaign = row;
        try { credits = idrToMicroCredits(award.bonusIdr, rate); }
        catch { ok(false, 503, 'Credit conversion unavailable'); }
        break;
      }
    }
    const bonus = award?.bonusIdr ?? 0;
    const id = randomUUID();
    const {expires_at} = await get(`INSERT INTO promotion_quotes
      (id,uid,amount_idr,method,promotion_id,version,bonus_idr,bonus_credits,tier,first_deposit,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp()+interval '3 minutes') RETURNING expires_at`,
      id, uid, amount, method, campaign?.id ?? null, campaign?.version ?? null, bonus, credits, award?.tier ?? null, first);
    return {id, method, amountIdr: amount, payableIdr: amount, bonusIdr: bonus, totalIdr: amount + bonus,
      expiresAt: expires_at, version: campaign?.version ?? null,
      campaign: campaign ? {name: campaign.config.name, code: campaign.code, description: campaign.config.description} : null};
  });

  // Called inside payment order creation, after locking the account and before contacting the provider.
  async function reserve(id, uid, amount, method, reference, rate) {
    if (id === undefined) return;
    ok(typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id), 400, 'Invalid quote');
    const quoted = await get('SELECT * FROM promotion_quotes WHERE id=$1 AND uid=$2 AND expires_at>clock_timestamp() FOR UPDATE', id, uid);
    ok(quoted && !quoted.reference && quoted.method === method && quoted.amount_idr === amount, 409, 'Refresh your promotion quote');
    if (quoted.promotion_id) {
      const row = await get('SELECT * FROM promotions WHERE id=$1 FOR UPDATE', quoted.promotion_id);
      const first = await firstDeposit(uid);
      const award = row.version === quoted.version && qualifyingAward(await eligibleCampaign(row, uid, method, first), amount);
      ok(award?.bonusIdr === quoted.bonus_idr &&
        idrToMicroCredits(award.bonusIdr, rate) === quoted.bonus_credits, 409, 'Refresh your promotion quote');
      await q(`UPDATE promotion_quotes SET reference=$1,
        reserved_until=clock_timestamp()+CASE WHEN method='qris' THEN interval '30 minutes' ELSE interval '24 hours' END WHERE id=$2`, reference, id);
    } else {
      await q('UPDATE promotion_quotes SET reference=$1 WHERE id=$2', reference, id);
    }
  }

  // Provider order rows are already locked by settlement. The campaign lock serializes budget checks.
  async function settling(order) {
    const quoted = await get(`SELECT p.*,r.config FROM promotion_quotes p JOIN promotion_revisions r
      ON (r.promotion_id,r.version)=(p.promotion_id,p.version) WHERE p.reference=$1`, order.reference);
    if (!quoted) return null;
    await get('SELECT id FROM promotions WHERE id=$1 FOR UPDATE', quoted.promotion_id);
    const {valid} = await get(`SELECT coalesce(reserved_until>clock_timestamp() AND
      ($2::bigint IS NULL OR to_timestamp($2)>clock_timestamp()),false) valid FROM promotion_quotes WHERE id=$1`, quoted.id, order.expired_at);
    if (!valid) return null;
    return {...quoted, firstAtSettlement:await firstDeposit(order.uid)};
  }

  async function redeem(quoted, depositId) {
    if (!quoted) return;
    const before = await get('SELECT balance FROM users WHERE id=$1', quoted.uid);
    await credit(quoted.uid, quoted.bonus_credits, 'promotion_bonus', quoted.reference);
    const after = await get('SELECT balance FROM users WHERE id=$1', quoted.uid);
    await q('INSERT INTO promotion_redemptions(quote_id,deposit_id,first_deposit) VALUES($1,$2,$3)', quoted.id, depositId, quoted.firstAtSettlement);
    await q(`INSERT INTO promotion_credit_lots(quote_id,uid,available,expires_at)
      VALUES($1,$2,$3,clock_timestamp()+make_interval(days=>$4::int))`, quoted.id, quoted.uid,
      after.balance-before.balance, quoted.config.creditExpiryDays ?? null);
  }

  async function reverse(order, actor = null, reason = 'Provider-confirmed refund') {
    await lock(order.uid);
    const row = await get(`SELECT p.bonus_credits,r.quote_id,r.reversed_at,coalesce(l.expired,0)::bigint expired
      FROM promotion_redemptions r JOIN promotion_quotes p ON p.id=r.quote_id
      LEFT JOIN promotion_credit_lots l ON l.quote_id=p.id
      WHERE p.reference=$1 FOR UPDATE OF r`, order.reference);
    if (!row || row.reversed_at) return false;
    const recover = async (uid, amount, kind) => {
      const {balance} = await get('SELECT balance FROM users WHERE id=$1', uid);
      const collected = Math.min(balance, amount);
      if (collected) await credit(uid, -collected, kind, order.reference);
      if (amount > collected) await q(`INSERT INTO promotion_refund_debts(uid,amount) VALUES($1,$2)
        ON CONFLICT(uid) DO UPDATE SET amount=promotion_refund_debts.amount+excluded.amount`, uid, amount-collected);
    };
    await q('UPDATE promotion_credit_lots SET available=0,reversed=true WHERE quote_id=$1', row.quote_id);
    await recover(order.uid, row.bonus_credits-row.expired, 'promotion_reversal');
    await recover(order.uid, order.credits, 'deposit_reversal');
    const commission = await get(`SELECT e.id,e.inviter_uid,e.paid_amount FROM referral_earnings e
      JOIN promotion_redemptions r ON r.deposit_id=e.deposit_id WHERE r.quote_id=$1`, row.quote_id);
    if (commission) {
      await lock(commission.inviter_uid);
      const locked = await get('SELECT paid_amount FROM referral_earnings WHERE id=$1 FOR UPDATE', commission.id);
      if (locked.paid_amount) await recover(commission.inviter_uid, locked.paid_amount, 'referral_reversal');
      await q("UPDATE referral_earnings SET state='rejected' WHERE id=$1", commission.id);
    }
    await q('UPDATE promotion_redemptions SET reversed_at=clock_timestamp() WHERE quote_id=$1', row.quote_id);
    await audit(actor, 'promotion_refund', {reference:order.reference, reason});
    return true;
  }

  const limitReservation = (reference, expiry) => Number.isSafeInteger(expiry) && expiry > 0 ?
    q('UPDATE promotion_quotes SET reserved_until=least(reserved_until,to_timestamp($2)) WHERE reference=$1 AND reserved_until IS NOT NULL', reference, expiry) : null;
  const release = reference => q('UPDATE promotion_quotes SET reserved_until=NULL WHERE reference=$1', reference);
  const analytics = async (id, from, to) => {
    const campaign = await get('SELECT * FROM promotions WHERE id=$1', id);
    ok(campaign, 404, 'Campaign not found');
    const rows = await all(`SELECT p.tier,p.method,p.amount_idr,p.bonus_idr,r.first_deposit,r.settled_at,p.uid,
      CASE WHEN l.expires_at IS NULL OR l.expires_at>clock_timestamp() THEN l.available ELSE 0 END::bigint AS outstanding,
      l.consumed,
      coalesce((SELECT sum(amount) FROM promotion_credit_holds h WHERE h.quote_id=p.id),0)::bigint AS held
      FROM promotion_redemptions r JOIN promotion_quotes p ON p.id=r.quote_id
      LEFT JOIN promotion_credit_lots l ON l.quote_id=p.id
      WHERE p.promotion_id=$1 AND r.reversed_at IS NULL
      AND ($2::timestamptz IS NULL OR r.settled_at >= $2)
      AND ($3::timestamptz IS NULL OR r.settled_at < $3) ORDER BY r.settled_at`, id, from, to);
    const sum = key => rows.reduce((total, row) => total + row[key], 0);
    const distribution = key => {
      const counts = new Map();
      for (const row of rows) counts.set(row[key], (counts.get(row[key]) || 0)+1);
      return [...counts].map(([value, count]) => ({value, count}));
    };
    const depositIdr = sum('amount_idr');
    const estimatedContributionIdr = rows.reduce((total, row) => {
      const planned = simulate({tiers:[{amount:row.amount_idr,bps:null,fixed:row.bonus_idr}],match:'exact'});
      return total + planned[0].contribution;
    }, 0);
    const used = await usage(id, 0);
    return {redemptions: rows.length, uniqueUsers: new Set(rows.map(row => row.uid)).size,
      firstDeposits: rows.filter(row => row.first_deposit).length,
      returning: rows.filter(row => !row.first_deposit).length,
      depositIdr, bonusIdr: sum('bonus_idr'),
      outstandingMicrocredits: sum('outstanding'), consumedMicrocredits: sum('consumed'), heldMicrocredits: sum('held'),
      estimatedContributionIdr, estimatedMargin: depositIdr ? estimatedContributionIdr / depositIdr * 100 : null,
      byTier: distribution('tier'), byMethod: distribution('method'),
      averageDepositIdr: rows.length ? sum('amount_idr') / rows.length : 0,
      remainingBudgetIdr: campaign.config.budget === null ? null : Math.max(0, campaign.config.budget - used.bonus),
      rows: rows.map(({uid, ...row}) => row)};
  };
  return {list, publicList, packages, mutate, quote, reserve, settling, redeem, reverse, limitReservation, release, analytics,
    history: id => all('SELECT version,status,actor,reason,created_at FROM promotion_revisions WHERE promotion_id=$1 ORDER BY version DESC', id)};
}
