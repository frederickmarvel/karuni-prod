import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createHmac, randomUUID} from 'node:crypto';
import {store} from '../postgres/store.mjs';

const database = process.env.KARUNI_POSTGRES_URL;
const listen = server => new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const address = server => 'http://127.0.0.1:'+server.address().port;
const webhookSecret = 'qris-fixture-webhook';
const signature = raw => createHmac('sha256',webhookSecret).update(raw).digest('hex');

test('signed QRIS HTTP callback credits a promoted deposit exactly once',{skip:!database,timeout:20000},async () => {
  assert.equal(new URL(database).hostname,'127.0.0.1');
  const fixtureOrders = new Map();
  const provider = http.createServer(async (req,res) => {
    res.setHeader('content-type','application/json');
    if (req.method==='POST' && req.url==='/direct/v1/payment/charge') {
      let raw='';
      for await (const value of req) raw+=value;
      const charge=JSON.parse(raw);
      const invoice={reference:charge.reference,transaction_id:randomUUID(),qr_url:'https://link.belibayar.id/fixture.png',
        status:'pending',expired_at:charge.expired_time,payment_method:'qris',base_amount:charge.amount};
      fixtureOrders.set(charge.reference,invoice);
      return res.end(JSON.stringify({success:true,data:invoice}));
    }
    const invoice=fixtureOrders.get(req.url.split('/').at(-1));
    res.statusCode=invoice?200:404;
    res.end(JSON.stringify({success:!!invoice,data:invoice}));
  });
  await listen(provider);
  const portProbe=http.createServer();
  await listen(portProbe);
  const origin=address(portProbe),port=portProbe.address().port;
  await new Promise(resolve=>portProbe.close(resolve));
  const s=await store(database);
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:new URL('../',import.meta.url),
    env:{PATH:process.env.PATH,PORT:String(port),KARUNI_ORIGIN:origin,KARUNI_POSTGRES_URL:database,
      KARUNI_IDR_PER_CREDIT:'2.5',KARUNI_BELIBAYAR_BASE_URL:address(provider),
      KARUNI_BELIBAYAR_API_KEY:'fixture',KARUNI_BELIBAYAR_SECRET_KEY:'fixture',
      KARUNI_BELIBAYAR_WEBHOOK_SECRET:webhookSecret},stdio:['ignore','pipe','pipe']
  });
  let logs='';
  child.stdout.on('data',value=>{logs+=value});
  child.stderr.on('data',value=>{logs+=value});
  try {
    for(let count=0;count<50;count++){
      if((await fetch(origin+'/health').catch(()=>null))?.ok)break;
      assert.equal(child.exitCode,null,logs);
      assert.ok(count<49,logs);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const uid=await s.user(randomUUID()+'@example.invalid','test-fixture-user');
    const draft=(await s.promotions.list()).find(row=>row.code==='INFLORA_LAUNCH');
    assert.equal(draft.status,'draft');
    const active=await s.promotions.mutate(draft.id,'activate',{version:draft.version,reason:'QRIS HTTP fixture'},null);
    const session=await s.session(uid);
    const request=(path,body)=>fetch(origin+path,{method:'POST',headers:{origin,
      cookie:'karuni_session='+session,'content-type':'application/json'},body:JSON.stringify(body)});
    let response=await request('/api/promotions/quote',{method:'qris',amount:250000,bonusIdr:99999999});
    assert.equal(response.status,200);
    const quote=await response.json();
    assert.equal(quote.bonusIdr,30000);
    response=await request('/api/checkout',{amount:250000,promotionQuoteId:quote.id,bonusIdr:99999999});
    assert.equal(response.status,201,await response.clone().text());
    const invoice=await response.json();
    assert.equal(fixtureOrders.get(invoice.reference).base_amount,250000);
    await s.promotions.mutate(active.id,'pause',{version:active.version,reason:'Pause after invoice fixture'},null);
    const notification={status:'paid',payment_method:'qris',currency:'IDR',reference:invoice.reference,
      transaction_id:invoice.transactionId,base_amount:250000,amount:250000};
    const webhook=(body,valid=true)=>{
      const raw=JSON.stringify(body);
      return fetch(origin+'/api/payments/belibayar/webhook',{method:'POST',headers:{
        'content-type':'application/json','x-belibayar-signature':valid?signature(raw):'0'.repeat(64)},body:raw});
    };
    assert.equal((await webhook(notification,false)).status,401);
    assert.equal((await webhook({...notification,amount:249999})).status,400);
    assert.equal((await webhook({...notification,currency:'USD'})).status,400);
    assert.equal((await s.account(uid)).balance,0);
    const duplicate=await Promise.all([webhook(notification),webhook(notification)]);
    assert.deepEqual(duplicate.map(r=>r.status),[200,200]);
    assert.equal((await s.account(uid)).balance,112000000000);
    const analytics=await s.promotions.analytics(draft.id,null,null);
    assert.equal(analytics.redemptions,1);
    assert.equal(analytics.depositIdr,250000);
    assert.equal(analytics.bonusIdr,30000);
  } finally {
    if(child.exitCode===null){
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
    await new Promise(resolve=>provider.close(resolve));
    await s.close();
  }
});
