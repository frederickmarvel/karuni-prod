// The wallet ledger remains authoritative. Lots attribute promotional units within that balance.
export function promotionWallet({q, get, all, tx, lock}) {
  async function lots(uid) {
    return all(`SELECT quote_id,available FROM promotion_credit_lots WHERE uid=$1 AND available>0
      ORDER BY expires_at NULLS LAST,quote_id FOR UPDATE`, uid);
  }

  async function debitAvailable(uid, amount, requestRef = null) {
    if (amount <= 0) return;
    let position = 0;
    for (const lot of await lots(uid)) {
      const used = Math.min(amount, lot.available);
      await q('UPDATE promotion_credit_lots SET available=available-$1 WHERE quote_id=$2', used, lot.quote_id);
      if (requestRef !== null) {
        await q('INSERT INTO promotion_credit_holds VALUES($1,$2,$3,$4,$5)',
          uid, requestRef, lot.quote_id, ++position, used);
      }
      amount -= used;
      if (!amount) break;
    }
  }

  async function trim(uid, walletBalance) {
    const {total} = await get('SELECT coalesce(sum(available),0)::bigint total FROM promotion_credit_lots WHERE uid=$1 AND available>0', uid);
    await debitAvailable(uid, total-walletBalance);
  }

  // Cash from the original hold is released first. Promotional usage follows expiry order.
  async function release(uid, requestRef, amount) {
    const holds = await all(`SELECT h.quote_id,h.amount,l.reversed,
      l.expires_at<=clock_timestamp() AS expired FROM promotion_credit_holds h
      JOIN promotion_credit_lots l USING(quote_id)
      WHERE h.uid=$1 AND h.request_ref=$2 ORDER BY h.position DESC`, uid, requestRef);
    if (!holds.length) return 0;
    const {delta} = await get("SELECT delta FROM ledger WHERE uid=$1 AND kind='reserve' AND ref=$2", uid, requestRef);
    const heldPromo = holds.reduce((total, hold) => total+hold.amount, 0);
    let remaining = Math.max(amount - (-delta - heldPromo), 0);
    let expired = 0;
    for (const hold of holds) {
      const returned = Math.min(remaining, hold.amount);
      remaining -= returned;
      if (hold.expired && !hold.reversed) expired += returned;
      await q('UPDATE promotion_credit_lots SET available=available+$1,consumed=consumed+$2,expired=expired+$3 WHERE quote_id=$4',
        hold.expired || hold.reversed ? 0 : returned, hold.amount-returned,
        hold.expired && !hold.reversed ? returned : 0, hold.quote_id);
    }
    await q('DELETE FROM promotion_credit_holds WHERE uid=$1 AND request_ref=$2', uid, requestRef);
    return expired;
  }

  async function expire(uid, credit) {
    const stale = await all(`SELECT quote_id,available FROM promotion_credit_lots
      WHERE uid=$1 AND available>0 AND expires_at<=clock_timestamp() FOR UPDATE`, uid);
    for (const lot of stale) {
      await q('UPDATE promotion_credit_lots SET available=0,expired=expired+available WHERE quote_id=$1', lot.quote_id);
      await credit(uid, -lot.available, 'promotion_expiry', lot.quote_id);
    }
  }

  async function expireDue(credit) {
    const due = await all(`SELECT DISTINCT uid FROM promotion_credit_lots
      WHERE available>0 AND expires_at<=clock_timestamp() ORDER BY uid LIMIT 100`);
    for (const {uid} of due) {
      await tx(async () => {
        await lock(uid);
        await expire(uid, credit);
      });
    }
  }

  return {debitAvailable, trim, release, expire, expireDue};
}
