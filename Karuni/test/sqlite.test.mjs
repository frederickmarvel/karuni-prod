import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {store,usageCharge} from '../store.mjs';
import {parseSeedCatalog} from '../catalog-seed.mjs';

test('blended per-million pricing uses exact integer arithmetic',()=>{
  assert.equal(usageCharge(100_000,277_500_000,50_000,277_500_000),41_625_000);
  assert.equal(usageCharge(1_000_000,3_960_000_000,0,3_960_000_000),3_960_000_000);
});

test('catalog seed is normalized, idempotent, disabled, and respects removals',()=>{
  const rows=parseSeedCatalog(fs.readFileSync(new URL('../data/seed-catalog.csv',import.meta.url),'utf8')),s=store(':memory:');
  try{
    assert.equal(rows.length,70);
    assert.equal(rows.some(x=>/^(wz|cx|ag)\//.test(x.id)),false);
    assert.equal(rows.find(x=>x.source==='wz/weizerouter-v1').id,'general-v1');
    assert.equal(rows.find(x=>x.source==='wz/weizerouter-image').id,'image-generation-v1');
    assert.equal(s.seedModels(rows),70);
    assert.equal(s.seedModels(rows),0);
    assert.equal(s.catalog().length,0);
    const actor=s.user('catalog-admin@example.invalid','password','admin'),model=rows[0];
    s.sync([model.source],actor);
    s.model({...model,enabled:1},actor);
    assert.equal(s.catalog().length,1);
    s.archiveModel(model.id,actor);
    assert.equal(s.seedModels(rows),0);
    assert.equal(s.getModel(model.id),undefined);
  }finally{
    s.close();
  }
});

test('SQLite store preserves billing, replay, and pending-request invariants',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('sqlite-test@example.invalid','encoded-password');
    const key=s.key(uid,'test key');
    assert.match(key,/^kr_live_[a-f0-9]{64}$/);
    assert.equal(s.keyUser(key).id,uid);
    const keyId=s.keyUser(key).keyId;
    assert.equal(s.adjust(uid,1000,'initial-credit'),true);
    assert.equal(s.adjust(uid,1000,'initial-credit'),false);
    s.sync(['upstream/test']);
    const model={id:'test-model',source:'upstream/test',name:'Test Model',family:'Test',description:'SQLite fixture',input:2_000_000,output:3_000_000,maxIn:10,maxOut:10,enabled:1};
    s.model(model);

    const first=s.reserve(uid,'request-1','fingerprint-1',model,10,true,null,10,keyId);
    assert.equal(first.held,50);
    assert.equal(s.settle(uid,'request-1',4,2),true);
    assert.equal(s.settle(uid,'request-1',4,2),false);
    assert.equal(s.account(uid).balance,986);
    assert.equal(s.summary(uid).spend,14);

    s.reserve(uid,'request-2','fingerprint-2',model,10,true,null,10,keyId,{leaseMs:0});
    assert.deepEqual(s.balanceState(uid),{available:986,held:50,effective:936,pending:1});
    assert.equal(s.reapPending(0),1);
    assert.equal(s.history(uid)[0].state,'rejected');
    assert.equal(s.account(uid).balance,986);
    assert.deepEqual(s.balanceState(uid),{available:986,held:0,effective:986,pending:0});
    assert.deepEqual({...s.usageTokens(uid).summary},{input:4,output:2,requests:2,successes:1});
    assert.deepEqual({...s.usageTokens(uid).byModel[0]},{model:'test-model',requests:2,input:4,output:2,charge:14,finished:2,successes:1});
    assert.deepEqual(s.usageTokens(s.user('isolated@example.invalid','password')).byModel,[]);
    assert.equal(s.usageRequests(uid,{state:'settled',page:1}).data.length,1);
    assert.equal(s.usageRequests(uid,{state:'settled',page:1}).has_more,false);
    assert.equal(s.usageLedger(uid,1).has_more,false);
    assert.deepEqual(s.usageByKey(uid).map(x=>({name:x.name,requests:x.requests,input:x.input,output:x.output,charge:x.charge})),[{name:'test key',requests:2,input:4,output:2,charge:14}]);
    assert.deepEqual(s.usageLog(uid).summary.map(x=>({model:x.model,requests:x.requests,input:x.input,output:x.output,cost:x.cost})),[{model:'test-model',requests:1,input:4,output:2,cost:14}]);
  }finally{
    s.close();
  }
});

test('lease recovery releases unsubmitted work but reviews uncertain upstream work',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('recovery@example.invalid','encoded-password');
    s.adjust(uid,1000,'credit');s.sync(['upstream/recovery']);
    const model={id:'recovery',source:'upstream/recovery',name:'Recovery',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:10,maxOut:10,enabled:1};s.model(model);
    s.reserve(uid,'not-submitted','fp-1',model,10,true,null,10,null,{leaseMs:0});
    assert.equal(s.reapPending(0),1);assert.equal(s.history(uid)[0].state,'rejected');
    s.reserve(uid,'submitted','fp-2',model,10,true,null,10,null,{leaseMs:0});
    s.markUpstreamStarted(uid,'submitted',-60001);
    assert.equal(s.reapPending(0),1);assert.equal(s.history(uid)[0].state,'review');
    assert.deepEqual(s.balanceState(uid),{available:1000,held:20,effective:980,pending:0});
    assert.equal(s.resolveReview(uid,'submitted','release'),true);assert.equal(s.account(uid).balance,1000);
  }finally{s.close()}
});

test('authoritative usage over the requested token cap settles when covered by the hold',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('invalid-usage@example.invalid','encoded-password');
    s.adjust(uid,1000,'credit');s.sync(['upstream/invalid']);
    const model={id:'invalid-usage',source:'upstream/invalid',name:'Invalid usage',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:10,maxOut:10,enabled:1};s.model(model);
    s.reserve(uid,'invalid','fp',model,10,true,null,10);
    assert.equal(s.settle(uid,'invalid',11,1),true);
    assert.equal(s.history(uid)[0].state,'settled');
    assert.equal(s.account(uid).balance,988);
  }finally{s.close()}
});

test('authoritative charge above the hold preserves a normalized review hold',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('over-hold@example.invalid','encoded-password');
    s.adjust(uid,1000,'credit');s.sync(['upstream/over-hold']);
    const model={id:'over-hold',source:'upstream/over-hold',name:'Over hold',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:10,maxOut:10,enabled:1};s.model(model);
    s.reserve(uid,'over-hold','fp',model,10,true,null,10);
    assert.equal(s.settle(uid,'over-hold',11,11),null);
    assert.equal(s.history(uid)[0].state,'review');
    assert.deepEqual(s.balanceState(uid),{available:1000,held:20,effective:980,pending:0});
    assert.equal(s.resolveReview(uid,'over-hold','release'),true);
    assert.equal(s.account(uid).balance,1000);
  }finally{s.close()}
});

test('retention pruning caps completed request details and keeps review evidence',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('retention@example.invalid','encoded-password');
    s.adjust(uid,1000,'credit');s.sync(['upstream/retention']);
    const model={id:'retention',source:'upstream/retention',name:'Retention',family:'Test',description:'',input:1_000_000,output:1_000_000,maxIn:1,maxOut:1,enabled:1};s.model(model);
    for(let i=0;i<101;i++){s.reserve(uid,'done-'+i,'fp-'+i,model,1,true,null,1);assert.equal(s.settle(uid,'done-'+i,0,0),true)}
    s.reserve(uid,'keep-review','review-fp',model,1,true,null,1);s.markUpstreamStarted(uid,'keep-review',1000);assert.equal(s.review(uid,'keep-review','test_review'),true);
    assert.deepEqual(s.prune(90,100),{requests:1,sessions:0});
    assert.equal(s.usageRequests(uid,{state:'settled'}).data.length,100);
    assert.equal(s.usageRequests(uid,{state:'review'}).data.length,1);
  }finally{s.close()}
});

test('referral bonuses credit the inviter main balance immediately',()=>{
  const s=store(':memory:');
  try{
    const inviter=s.user('inviter@example.invalid','password');
    assert.throws(()=>s.referralState(inviter),/not been enabled/);
    s.setReferralAgent(inviter,true,1000);
    const code=s.referralState(inviter).code;
    const invitee=s.user('invitee@example.invalid','password','customer',code);
    const second=s.user('second@example.invalid','password');
    s.setReferralAgent(inviter,false,1000);
    assert.throws(()=>s.bindReferral(second,code),/Invalid referral code/);
    s.setReferralAgent(inviter,true,1000);
    const deposit=s.applyDeposit({uid:invitee,amount:1_000,ref:'deposit-1',actor:inviter,rateBps:1000});
    assert.deepEqual(deposit,{applied:true,id:1,earning:100});
    assert.equal(s.applyDeposit({uid:invitee,amount:1_000,ref:'deposit-1',actor:inviter,rateBps:1000}).applied,false);
    assert.equal(s.account(invitee).balance,1_000);
    assert.equal(s.account(inviter).balance,100);
    const state=s.referralState(inviter);
    assert.equal(state.total,100);
    assert.equal(state.referred,1);
    assert.equal(state.bonuses,1);
    const earning=s.adminReferralIndex().earnings[0];
    assert.equal(earning.state,'approved');
    assert.equal(earning.paid_amount,100);
    assert.throws(()=>s.transferReferral(inviter),/No referral balance available/);
    assert.equal(s.usageLedger(inviter).data[0].kind,'referral_bonus');
  }finally{
    s.close();
  }
});

test('Google registration preserves referral attribution',()=>{
  const s=store(':memory:');
  try{
    const inviter=s.user('google-inviter@example.invalid','password');s.setReferralAgent(inviter,true,500);const code=s.referralState(inviter).code;
    const invitee=s.googleUser('google-subject','google-invitee@example.invalid','encoded-password',code);
    s.applyDeposit({uid:invitee,amount:2_000,ref:'google-referral-deposit',rateBps:500});
    assert.equal(s.account(inviter).balance,100);
    assert.deepEqual({...s.referralState(inviter)},{code,total:100,bonuses:1,referred:1,rateBps:500});
  }finally{
    s.close();
  }
});

test('Google sign-in cannot create an account when registration is closed',()=>{
  const s=store(':memory:');
  try{
    assert.throws(()=>s.googleUser('closed-subject','closed@example.invalid','encoded-password',null,false),/Registration is not open/);
    const uid=s.googleUser('existing-subject','existing@example.invalid','encoded-password');
    assert.equal(s.googleUser('existing-subject','existing@example.invalid','encoded-password',null,false),uid);
  }finally{
    s.close();
  }
});

test('QRIS payment settlement is idempotent and applies referral commission',()=>{
  const s=store(':memory:');
  try{
    const inviter=s.user('payment-inviter@example.invalid','password');s.setReferralAgent(inviter,true,1000);const code=s.referralState(inviter).code;
    const invitee=s.user('payment-invitee@example.invalid','password','customer',code);
    s.createPaymentOrder({reference:'krq_test',uid:invitee,amountIdr:10_000,credits:10_000_000_000});
    s.activatePaymentOrder({reference:'krq_test',transactionId:'trx_test',qrUrl:'https://link.belibayar.id/test.png',expiredAt:2_000_000_000});
    assert.equal(s.settlePayment({reference:'krq_test',transactionId:'trx_test',amountIdr:10_000,status:'paid',rateBps:1000}).applied,true);
    assert.equal(s.settlePayment({reference:'krq_test',transactionId:'trx_test',amountIdr:10_000,status:'paid',rateBps:1000}).applied,false);
    assert.equal(s.account(invitee).balance,10_000_000_000);
    assert.equal(s.account(inviter).balance,1_000_000_000);
  }finally{
    s.close();
  }
});

test('marketing outbox deduplicates milestones and classifies confirmed top-ups',()=>{
  const s=store(':memory:');
  try{
    const uid=s.user('marketing@example.invalid','password');
    s.saveAttribution(uid,{gclid:'click-123'});
    assert.deepEqual(s.pendingMarketingEvents(uid).map(x=>x.kind),['signup']);
    s.key(uid,'first');s.key(uid,'second');
    assert.deepEqual(new Set(s.pendingMarketingEvents(uid).map(x=>x.kind)),new Set(['signup','first_api_key']));
    s.createPaymentOrder({reference:'krq_first',uid,amountIdr:15_000,credits:15_000});
    s.activatePaymentOrder({reference:'krq_first',transactionId:'trx_first',qrUrl:'https://link.belibayar.id/first.png',expiredAt:2_000_000_000});
    s.settlePayment({reference:'krq_first',transactionId:'trx_first',amountIdr:15_000,status:'paid',rateBps:0});
    s.settlePayment({reference:'krq_first',transactionId:'trx_first',amountIdr:15_000,status:'paid',rateBps:0});
    s.createPaymentOrder({reference:'krq_repeat',uid,amountIdr:20_000,credits:20_000});
    s.activatePaymentOrder({reference:'krq_repeat',transactionId:'trx_repeat',qrUrl:'https://link.belibayar.id/repeat.png',expiredAt:2_000_000_000});
    s.settlePayment({reference:'krq_repeat',transactionId:'trx_repeat',amountIdr:20_000,status:'paid',rateBps:0});
    const events=s.pendingMarketingEvents(uid),topups=events.filter(x=>x.kind.endsWith('topup'));
    assert.deepEqual(topups.map(x=>({kind:x.kind,value:x.valueIdr})).sort((a,b)=>a.value-b.value),[{kind:'first_topup',value:15_000},{kind:'repeat_topup',value:20_000}]);
    assert.equal(new Set(events.map(x=>x.transactionId)).size,events.length);
    s.acknowledgeMarketingEvents(uid,events.map(x=>x.id));
    assert.deepEqual(s.pendingMarketingEvents(uid),[]);
  }finally{s.close()}
});

test('master admin can create a non-master administrator',()=>{
  const s=store(':memory:');
  try{
    const master=s.user('master@example.invalid','encoded-password','admin');
    s.ensureMaster(master);
    assert.equal(s.account(master).role,'master');
    const admin=s.createAdmin('admin@example.invalid','encoded-password',master,'Delegate operations');
    assert.equal(s.account(admin).role,'admin');
    assert.equal(s.login('admin@example.invalid').role,'admin');
    assert.throws(()=>s.createAdmin('admin@example.invalid','encoded-password',master,'Duplicate'),/already registered/);
  }finally{
    s.close();
  }
});
