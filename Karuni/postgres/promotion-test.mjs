import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {store} from './store.mjs';
import {idrToMicroCredits} from '../lib/payments/money.mjs';

const s = await store(process.env.KARUNI_POSTGRES_URL);
const {promotions} = s;
const rate = '2.5';
const customer = () => s.user(randomUUID()+'@example.invalid','test-password');
const award = uid => promotions.quote(uid,10000,'qris',rate);
const order = (uid, quote, expiredAt=Math.floor(Date.now()/1000)+120) => {
  const reference = 'qr-test-'+randomUUID();
  const transactionId = randomUUID();
  const create = async () => {
    await s.createPaymentOrder({reference,uid,amountIdr:10000,credits:idrToMicroCredits(10000,rate),
      promotionQuoteId:quote.id,rateMajorPerCredit:rate});
    await s.activatePaymentOrder({reference,transactionId,qrUrl:'',expiredAt});
  };
  const settle = (status='paid', amountIdr=10000) =>
    s.settlePayment({reference,transactionId,amountIdr,status,rateMajorPerCredit:rate});
  return {reference,create,settle};
};
const modify = (campaign, action, config) => promotions.mutate(campaign.id,action,{version:campaign.version,config,reason:'integration test'},null);
try {
  let campaign = (await promotions.list()).find(x => x.code==='INFLORA_LAUNCH');
  assert.equal(campaign.status,'draft');
  assert.deepEqual(await promotions.publicList(),[]);
  const [a,b] = await Promise.all([customer(),customer()]);
  assert.equal((await award(a)).bonusIdr,0);
  campaign = await modify(campaign,'edit',{...campaign.config,budget:100,perUser:1});
  campaign = await modify(campaign,'activate');
  campaign = await modify(campaign,'edit',{...campaign.config,visible:false});
  assert.deepEqual(await promotions.publicList(),[]);
  assert.equal((await award(a)).bonusIdr,0,'unpublished campaigns cannot issue new quotes');
  campaign = await modify(campaign,'edit',{...campaign.config,visible:true,pricing:false});
  assert.deepEqual(await promotions.publicList('pricing'),[]);
  assert.equal((await promotions.publicList())[0].packages.length,1,'public display respects remaining budget');
  const [qa,qb] = await Promise.all([award(a),award(b)]);
  assert.equal(qa.bonusIdr,100);
  await assert.rejects(order(b,qa).create(),{code:409});
  await assert.rejects(s.createPaymentOrder({reference:'tamper',uid:a,amountIdr:25000,credits:999,promotionQuoteId:qa.id,rateMajorPerCredit:rate}),{code:409});
  const qaOrder = order(a,qa), qbOrder = order(b,qb);
  const reserved = await Promise.allSettled([qaOrder.create(),qbOrder.create()]);
  assert.equal(reserved.filter(x=>x.status==='fulfilled').length,1);
  const win = reserved[0].status==='fulfilled' ? qaOrder : qbOrder;
  const winner = win===qaOrder ? a : b;
  const loser = winner===a ? b : a;
  assert.equal((await award(loser)).bonusIdr,0);
  await assert.rejects(win.settle('paid',9999),{code:409});
  campaign = await modify(campaign,'edit',{...campaign.config,cap:10});
  campaign = await modify(campaign,'pause');
  assert.deepEqual(await promotions.publicList(),[]);
  const results = await Promise.all([win.settle(),win.settle()]);
  assert.equal(results.filter(result=>result.applied).length,1);
  assert.equal((await s.account(winner)).balance,idrToMicroCredits(10100,rate));
  assert.equal((await s.paymentOrders(winner)).find(order => order.reference === win.reference).bonusIdr,100);
  assert.equal((await promotions.analytics(campaign.id,null,null)).bonusIdr,100);
  campaign = await modify(campaign,'edit',{...campaign.config,budget:null,cap:200000,perUser:null,perUserBonus:100});
  campaign = await modify(campaign,'activate');
  assert.equal((await award(winner)).bonusIdr,0,'settled award counts against the personal bonus cap');
  assert.equal((await award(loser)).bonusIdr,100,'another customer retains their individual allowance');
  campaign = await modify(campaign,'edit',{...campaign.config,perUser:1,perUserBonus:null});
  campaign = await modify(campaign,'activate');
  assert.equal((await award(winner)).bonusIdr,0,'settled redemption counts against per-user limit');
  assert.equal((await award(loser)).bonusIdr,100);
  assert.equal(await s.refundQris({reference:win.reference,actor:null,reason:'Verified test refund'}),true);
  assert.equal(await s.refundQris({reference:win.reference,actor:null,reason:'Duplicate'}),false);
  assert.equal((await s.account(winner)).balance,0);
  assert.equal((await win.settle()).applied,false);
  assert.equal((await promotions.analytics(campaign.id,null,null)).redemptions,0);
  campaign = await modify(campaign,'edit',{...campaign.config,cap:200000,budget:null,audience:'first'});
  campaign = await modify(campaign,'activate');
  assert.equal((await award(winner)).bonusIdr,0);
  const failedReference = 'qr-test-failed-'+randomUUID();
  await s.createPaymentOrder({reference:failedReference,uid:loser,amountIdr:10000,
    credits:idrToMicroCredits(10000,rate),promotionQuoteId:(await award(loser)).id,rateMajorPerCredit:rate});
  await s.activatePaymentOrder({reference:failedReference,transactionId:null,qrUrl:null,expiredAt:null,status:'failed'});
  assert.equal((await award(loser)).bonusIdr,100,'invoice creation failure releases the reservation');
  const expiring = order(loser,await award(loser));
  await expiring.create();
  assert.equal((await award(loser)).bonusIdr,0,'first-deposit reservation excludes a second invoice');
  await expiring.settle('expired');
  assert.equal((await award(loser)).bonusIdr,100,'expiry releases the reservation');
  const late = order(loser,await award(loser),Math.floor(Date.now()/1000)-1);
  await late.create();
  assert.equal((await award(loser)).bonusIdr,100,'provider expiry releases the reservation without a callback');
  await late.settle();
  assert.equal((await s.account(loser)).balance,idrToMicroCredits(10000,rate));
  assert.equal((await promotions.analytics(campaign.id,null,null)).redemptions,0,'late payment credits principal only');
  const inviter = await customer(), invitee = await customer();
  await s.setReferralAgent(inviter,true,1000);
  await s.bindReferral(invitee,await s.mintReferralCode(inviter));
  const nonStackingInvitee = await customer();
  await s.bindReferral(nonStackingInvitee,await s.mintReferralCode(inviter));
  const nonStackingQuote = await award(nonStackingInvitee);
  assert.equal(nonStackingQuote.bonusIdr,100,'referred customers qualify');
  const nonStackingOrder = order(nonStackingInvitee,nonStackingQuote);
  await nonStackingOrder.create();
  await nonStackingOrder.settle();
  assert.equal((await s.account(inviter)).balance,0,'default promotion does not stack with referral earnings');
  await s.refundQris({reference:nonStackingOrder.reference,actor:null,reason:'Fixture refund'});
  campaign = await modify(campaign,'edit',{...campaign.config,referralCompatible:true});
  const cryptoQuote = await promotions.quote(invitee,10000,'crypto',rate);
  assert.equal(cryptoQuote.bonusIdr,100);
  const reference='krc_'+randomUUID().replaceAll('-','');
  const paymentId='crypto-'+randomUUID();
  const crypto = {
    reference,uid:invitee,amountIdr:10000,credits:idrToMicroCredits(10000,rate),
    invoiceAmountIdr:10310,fxBufferBps:300,fxChargeIdr:310,payCurrency:'usdttrc20',
    expectedPayAmount:'1',rateSnapshot:{},clientKey:randomUUID(),promotionQuoteId:cryptoQuote.id,
    rateMajorPerCredit:rate
  };
  await s.createCryptoPaymentOrder(crypto);
  assert.equal((await s.createCryptoPaymentOrder(crypto)).duplicate,true);
  await s.activateCryptoPayment({reference,paymentId,payAddress:'test-only',status:'waiting',
    expiredAt:Math.floor(Date.now()/1000)+120,expectedPayAmount:'1'});
  const applyCrypto = (status, credit=false) => s.settleCryptoPayment({reference, status, credit,
    rateMajorPerCredit:rate,payment:{paymentId,actuallyPaid:credit?'1':'0.5',outcomeAmount:null,outcomeCurrency:null}});
  assert.equal((await applyCrypto('partially_paid')).applied,false);
  assert.equal((await s.account(invitee)).balance,0);
  assert.equal((await applyCrypto('finished',true)).applied,true);
  assert.equal((await s.account(invitee)).balance,idrToMicroCredits(10100,rate));
  assert.equal((await s.account(inviter)).balance,idrToMicroCredits(1000,rate),'commission excludes bonus and FX charge');
  await s.adjust(invitee,-idrToMicroCredits(10050,rate),'test-credit-use');
  assert.equal((await applyCrypto('refunded')).applied,true);
  assert.equal((await s.account(invitee)).balance,0);
  assert.equal((await s.account(inviter)).balance,0);
  assert.equal((await applyCrypto('finished',true)).applied,false);
  await s.adjust(invitee,idrToMicroCredits(11000,rate),'test-post-refund-credit');
  assert.equal((await s.account(invitee)).balance,idrToMicroCredits(950,rate),'new credit recovers refund debt');
  campaign = await modify(campaign,'edit',{...campaign.config,audience:'all',creditExpiryDays:7});
  const walletUser = await customer();
  const walletOrder = order(walletUser,await award(walletUser));
  await walletOrder.create();
  await walletOrder.settle();
  await s.sync(['promo-test-model']);
  const model={id:'promo-test-model',source:'promo-test-model',name:'Promo usage test',family:'Test',
    description:'Fixture',input:10000000000,output:20000000000,maxIn:100,maxOut:20,enabled:1};
  await s.model(model);
  await s.reserve(walletUser,'promo-hold','fingerprint',model,2,true,null,2);
  assert.equal((await s.settle(walletUser,'promo-hold',1,0)),true);
  let stats=await promotions.analytics(campaign.id,null,null);
  assert.equal(stats.consumedMicrocredits,10000);
  assert.equal(stats.outstandingMicrocredits,idrToMicroCredits(100,rate)-10000);
  assert.equal(stats.heldMicrocredits,0);
  const {default:pg}=await import('pg');
  const client=new pg.Client({connectionString:process.env.KARUNI_POSTGRES_URL});
  await client.connect();
  try {
    await s.reserve(walletUser,'expiry-hold','fingerprint',model,1,true,null,2);
    await client.query("UPDATE promotion_credit_lots SET expires_at=now()-interval '1 second' WHERE uid=$1",[walletUser]);
    await s.expirePromotions();
    assert.equal(await s.reject(walletUser,'expiry-hold'),true);
    stats=await promotions.analytics(campaign.id,null,null);
    assert.equal(stats.outstandingMicrocredits,0);
    assert.equal(stats.consumedMicrocredits,10000);
    assert.equal(stats.heldMicrocredits,0);
    assert.equal((await s.account(walletUser)).balance,idrToMicroCredits(10000,rate));
    await s.refundQris({reference:walletOrder.reference,actor:null,reason:'Refund after expiration'});
    await s.adjust(walletUser,20000,'test-post-expiry-refund');
    assert.equal((await s.account(walletUser)).balance,10000,'refund recovers only consumed bonus after expiry');
  } finally {
    await client.end();
  }
  campaign = await modify(campaign,'archive');
  assert.equal((await promotions.history(campaign.id)).length,campaign.version);
  console.log('PROMOTION POSTGRES TESTS PASSED');
} finally {
  await s.close();
}
