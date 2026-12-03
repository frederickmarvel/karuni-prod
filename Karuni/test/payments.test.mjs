import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ceilBufferedIdr,compareDecimals,idrToMicroCredits} from '../lib/payments/money.mjs';
import {availableCurrencies,canonicalIpn,classifySettlement,config,quote,readiness,verifyIpn} from '../lib/payments/nowpayments.mjs';
import {resetRateCache,referenceRate,validateRate} from '../lib/payments/fx.mjs';
import {store} from '../store.mjs';

test('FX buffer uses exact ceiling arithmetic without double charging',()=>{
 assert.equal(ceilBufferedIdr(100000,300),103093);
 assert.equal(ceilBufferedIdr(100000,0),100000);
 assert.equal(idrToMicroCredits(100000,'1'),100000000000);
 assert.equal(idrToMicroCredits(100000,'2.5'),40000000000);
 assert.equal(compareDecimals('1.2300','1.23'),0);
});

test('NOWPayments IPN canonicalization recursively sorts keys and verifies HMAC-SHA512',()=>{
 const payload={z:1,nested:{b:2,a:[{d:4,c:3}]},a:'first'},raw=JSON.stringify(payload),secret='test-ipn-secret';
 assert.equal(canonicalIpn(payload),'{"a":"first","nested":{"a":[{"c":3,"d":4}],"b":2},"z":1}');
 const signature=createHmac('sha512',secret).update(canonicalIpn(payload)).digest('hex');
 assert.equal(verifyIpn(raw,signature,secret),true);
 assert.equal(verifyIpn(raw,'0'.repeat(128),secret),false);
 assert.equal(verifyIpn('{bad',signature,secret),false);
});

test('feature and merchant eligibility gates fail closed',()=>{
 const prior={...process.env};
 try{process.env.NOWPAYMENTS_ENABLED='true';process.env.NOWPAYMENTS_MERCHANT_ELIGIBLE='false';process.env.NOWPAYMENTS_API_KEY='key';process.env.NOWPAYMENTS_IPN_SECRET='secret';assert.deepEqual(readiness(config()).reasons,['merchant_eligibility_required'])}finally{for(const key of Object.keys(process.env))if(!(key in prior))delete process.env[key];Object.assign(process.env,prior)}
});

test('provider currencies accept current object and legacy string response shapes',async()=>{
 const prior={...process.env};process.env.NOWPAYMENTS_ALLOWED_CURRENCIES='usdtbsc,usdttrc20,usdterc20';
 const fetchImpl=async()=>new Response(JSON.stringify({currencies:[{currency:'usdttrc20',min_amount:10},'USDTBSC',{currency:null},{symbol:'usdterc20'}]}),{status:200,headers:{'content-type':'application/json'}});
 try{assert.deepEqual(await availableCurrencies({fetchImpl}),['usdtbsc','usdttrc20'])}finally{for(const key of Object.keys(process.env))if(!(key in prior))delete process.env[key];Object.assign(process.env,prior)}
});

test('provider quote validates allowed network and dynamic minimum',async()=>{
 const prior={...process.env};process.env.NOWPAYMENTS_ALLOWED_CURRENCIES='usdttrc20';
 const responses=[{min_amount:'5.00'},{estimated_amount:'6.25'}],fetchImpl=async()=>new Response(JSON.stringify(responses.shift()),{status:200,headers:{'content-type':'application/json'}});
 try{const result=await quote({invoiceAmountIdr:103093,payCurrency:'usdttrc20',fetchImpl});assert.equal(result.payAmount,'6.25');assert.equal(result.minimumAmount,'5');assert.equal(result.providerRateSource,'nowpayments_estimate');assert.equal(result.impliedIdrPerUnitBps,164948800);assert.ok(Number.isFinite(Date.parse(result.providerRateTimestamp)))}finally{for(const key of Object.keys(process.env))if(!(key in prior))delete process.env[key];Object.assign(process.env,prior)}
});

test('independent FX health rejects stale, deviating, and depegged references',async()=>{
 resetRateCache();const now=Date.now(),fetchImpl=async()=>new Response(JSON.stringify({tether:{idr:16494,usd:1}}),{status:200}),reference=await referenceRate({fetchImpl,force:true,now});
 assert.equal(validateRate({invoiceAmountIdr:103093,payAmount:'6.25',reference,now}).healthy,true);
 assert.equal(validateRate({invoiceAmountIdr:103093,payAmount:'5',reference,now}).reason,'rate_deviation');
 assert.equal(validateRate({invoiceAmountIdr:103093,payAmount:'6.25',reference:{...reference,usdPerUsdt:'0.95'},now}).reason,'usdt_depeg');
 assert.equal(validateRate({invoiceAmountIdr:103093,payAmount:'6.25',reference:{...reference,timestamp:new Date(now-301000).toISOString()},now}).reason,'stale_reference');
});

test('settlement classification requires exact order, currency, amount, status, and timeliness',()=>{
 const order={reference:'krc_test',transactionId:'123',invoiceAmountIdr:103093,payCurrency:'usdttrc20',expectedPayAmount:'6.25',expiredAt:2000000000},base={orderId:'krc_test',paymentId:'123',priceAmount:'103093',priceCurrency:'idr',payAmount:'6.25',actuallyPaid:'6.25',payCurrency:'usdttrc20',status:'finished'};
 assert.equal(classifySettlement(order,base,1900000000).credit,true);
 assert.equal(classifySettlement(order,{...base,status:'confirming'},1900000000).credit,undefined);
 assert.equal(classifySettlement(order,{...base,actuallyPaid:'6.24'},1900000000).reason,'underpaid');
 assert.equal(classifySettlement(order,{...base,actuallyPaid:'6.26'},1900000000).reason,'overpaid');
 assert.equal(classifySettlement(order,base,2100000000).reason,'late_payment');
 assert.equal(classifySettlement(order,{...base,payCurrency:'usdtbsc'},1900000000).reason,'authoritative_payment_conflict');
});

test('crypto settlement credits wallet and referral exactly once',()=>{
 const dir=mkdtempSync(join(tmpdir(),'karuni-payments-')),db=join(dir,'test.sqlite'),s=store(db);
 try{const inviter=s.user('pay-inviter@example.invalid','password');s.setReferralAgent(inviter,true,1000);const code=s.referralState(inviter).code,uid=s.user('payer@example.invalid','password','customer',code),stranger=s.user('stranger@example.invalid','password'),reference='krc_0123456789abcdef0123456789abcdef';s.createCryptoPaymentOrder({reference,uid,amountIdr:100000,credits:100000000000,invoiceAmountIdr:103093,fxBufferBps:300,fxChargeIdr:3093,payCurrency:'usdttrc20',expectedPayAmount:'6.25',rateSnapshot:{source:'test'},clientKey:'abcdefghijklmnop'});assert.equal(s.cryptoPayment(reference,stranger),undefined);s.activateCryptoPayment({reference,paymentId:'np_123',payAddress:'T-address',payinExtraId:null,status:'waiting',expiredAt:2000000000,expectedPayAmount:'6.25'});const payment={paymentId:'np_123',actuallyPaid:'6.25',outcomeAmount:'6.20',outcomeCurrency:'usdttrc20'};assert.equal(s.settleCryptoPayment({reference,payment,status:'finished',credit:true}).applied,true);assert.equal(s.settleCryptoPayment({reference,payment,status:'finished',credit:true}).applied,false);assert.equal(s.account(uid).balance,100000000000);assert.equal(s.account(inviter).balance,10000000000);assert.equal(s.paymentOrders(uid)[0].provider,'nowpayments');}finally{s.close();rmSync(dir,{recursive:true,force:true})}
});

test('top-up history excludes failed and expired invoices before applying the history limit',()=>{
 const s=store(':memory:');
 try{
  const uid=s.user('invoice-history@example.invalid','password');
  const now=Math.floor(Date.now()/1000);
  function invoice(reference,status,expiredAt){
   s.createPaymentOrder({reference,uid,amountIdr:10000,credits:10000000000});
   s.activatePaymentOrder({reference,transactionId:reference,qrUrl:null,status,expiredAt});
  }
  invoice('payable','pending',now+3600);
  invoice('deadline-passed','pending',now-1);
  invoice('expired','expired',null);
  invoice('cancelled','cancelled',null);
  for(let i=0;i<20;i++)invoice('failed-'+i,'failed',null);
  invoice('paid','pending',now-1);
  s.settlePayment({reference:'paid',transactionId:'paid',amountIdr:10000,status:'paid',rateBps:0});
  assert.deepEqual(s.paymentOrders(uid).map(order=>order.reference).sort(),['paid','payable']);
 }finally{s.close()}
});
