const text=(tag,value,cls)=>{const node=document.createElement(tag);node.textContent=value??'';if(cls)node.className=cls;return node};
const rupiah=value=>'Rp '+Number(value).toLocaleString('en-US',{maximumFractionDigits:0});
const statusText={creating:'Creating payment…',pending:'Waiting for QRIS payment.',waiting:'Waiting for cryptocurrency payment.',confirming:'Payment detected. Waiting for network confirmations.',confirmed:'Blockchain confirmations complete. Settlement is processing.',sending:'Settlement is being sent to the merchant wallet.',finished:'Payment verified and wallet credited.',paid:'Payment verified and wallet credited.',partially_paid:'Underpaid. This payment requires review.',review:'Payment received with an exception and queued for review.',expired:'Invoice expired. Late transfers require review.',failed:'Payment failed. No wallet credit was issued.',refunded:'Provider reports this payment as refunded.',cancelled:'Invoice cancelled.'};

const awaitingPayment=order=>order.status==='pending'||order.status==='waiting';
const visibleOrder=order=>!['failed','expired','cancelled'].includes(order.status)
 && !(awaitingPayment(order)&&order.expiredAt!=null&&Number(order.expiredAt)*1000<=Date.now());

async function cryptoRequest(path,data,idempotencyKey){const response=await fetch('/api/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json',...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})},body:data===undefined?undefined:JSON.stringify(data)}),result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.error?.message||'Payment request failed');return result}
const randomKey=()=>{const bytes=crypto.getRandomValues(new Uint8Array(24));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')};

export async function renderPayments({host,api,make,btn,fmt,checkout}){
 const capabilities=await cryptoRequest('checkout/crypto/capabilities').catch(()=>({enabled:false,networks:[],reasons:['unavailable'],minTopupIdr:100000,maxTopupIdr:10000000,bufferBps:300}));
 const packages=await api('promotions/packages').catch(()=>({qris:[],crypto:[]}));
 const amounts=[...new Set([...packages.qris,...packages.crypto].map(tier=>tier.amount)
  .concat(10000,25000,50000,100000,250000,500000,1000000))].sort((a,b)=>a-b);
 const selected=Number(new URLSearchParams(location.search).get('deposit'));
 const draft={method:'qris',activeReference:null,orders:checkout.orders.filter(visibleOrder),quote:null,quoteTimer:null,idempotencyKey:null};
 let ordersRevision=0;
 const grid=text('div',null,'topup-grid'),formCard=text('section',null,'topup-card pay-config'),terminal=text('section',null,'topup-card pay-terminal'),historyHost=text('div',null,'pay-history');
 formCard.append(text('h2','Top up credits'),text('p','Your Karuni balance and all usage billing remain in IDR. QRIS is selected by default.'));
 const form=document.createElement('form');form.className='pay-form';
 const amountLabel=text('label','Amount to credit (IDR)'),amount=document.createElement('input');amount.type='number';amount.min='1000';amount.max='100000000';amount.step='1';amount.value=Number.isSafeInteger(selected)&&selected>=1000&&selected<=100000000?String(selected):'100000';amount.inputMode='numeric';amount.required=true;amountLabel.append(amount);
 const presets=text('div',null,'topup-presets');for(const value of amounts){const button=btn(rupiah(value),()=>{amount.value=String(value);changed()});button.dataset.amount=value;presets.append(button)}
 const methods=document.createElement('fieldset');methods.className='pay-methods';methods.append(text('legend','Payment method'));
 function method(value,title,description,disabled=false){const label=text('label',null,'pay-method'),radio=document.createElement('input');radio.type='radio';radio.name='payment-method';radio.value=value;radio.checked=value==='qris';radio.disabled=disabled;const copy=text('span');copy.append(text('b',title),text('small',description));label.append(radio,copy,text('span',value==='qris'?'QR':'USDT','pay-code'));return label}
 methods.append(method('qris','QRIS','Pay with a QRIS-compatible banking or wallet app where supported by your issuer and the configured gateway.'),method('crypto','Cryptocurrency / USDT',capabilities.enabled?'NOWPayments fixed-rate checkout. Network and provider fees are included in the provider amount.':'Unavailable until merchant eligibility, gateway credentials, and rate checks are approved.',!capabilities.enabled));
 const cryptoOptions=text('div',null,'crypto-options');cryptoOptions.hidden=true;const networkLabel=text('label','USDT network'),network=document.createElement('select');networkLabel.append(network);for(const item of capabilities.networks||[]){const option=text('option',item.label);option.value=item.id;network.append(option)}cryptoOptions.append(networkLabel,text('p','Send only USDT on the selected network. A wrong asset or network cannot be credited automatically.','pay-note'));
 const summary=text('div',null,'pay-summary'),notice=text('output','', 'topup-notice'),submit=document.createElement('button');submit.type='submit';submit.className='wk-primary pay-submit';submit.textContent='Generate QRIS';notice.setAttribute('aria-live','polite');summary.setAttribute('aria-live','polite');
 form.append(amountLabel,presets,methods,cryptoOptions,summary,submit,notice);formCard.append(form);grid.append(formCard,terminal);host.append(grid,text('h2','Top-up history'),historyHost);
 function summaryRow(label,value,cls=''){const row=text('div',null,cls);row.append(text('span',label),text('b',value));return row}
 function renderSummary(){
  const promo=draft.promotion;
  summary.replaceChildren(summaryRow('Deposit credit',rupiah(Number(amount.value)||0)));
  if(promo){
   summary.append(summaryRow('Promotion',promo.campaign?.name||'No bonus for this amount and method'),
    summaryRow('Bonus credit',rupiah(promo.bonusIdr)),
    summaryRow('Total wallet credit',rupiah(promo.totalIdr),'pay-total'));
  }
  for(const button of presets.querySelectorAll('button')){
   const value=Number(button.dataset.amount);
   button.setAttribute('aria-pressed',String(value===Number(amount.value)));
   const packageBonus=packages[draft.method].find(tier=>tier.amount===value)?.bonusIdr;
   const bonus=promo?.amountIdr===value?promo.bonusIdr:packageBonus;
   button.textContent=rupiah(value)+(bonus?' · +'+rupiah(bonus):'');
   button.hidden=value<Number(amount.min)||value>Number(amount.max);
  }
if(draft.method==='crypto'){if(draft.quote){summary.append(summaryRow('FX protection charge',rupiah(draft.quote.fxChargeIdr)),summaryRow('Invoice before provider fees',rupiah(draft.quote.invoiceAmountIdr)),summaryRow('Reference rate',rupiah(draft.quote.rate.secondary.idrPerUsdt)+' / USDT'),summaryRow('Gateway / network fees',draft.quote.feePaidByUser?'Included by provider in payable amount':'Merchant-paid'),summaryRow('Final payable',draft.quote.payAmount+' '+draft.quote.payCurrency.toUpperCase(),'pay-total'));summary.append(text('small','Rate checked against '+draft.quote.rate.secondary.source+' at '+new Date(draft.quote.rate.secondary.timestamp).toLocaleString()+'.'))}else summary.append(text('small','Checking provider minimum and independent exchange-rate reference…'))}else summary.append(summaryRow('Amount payable before gateway surcharge',rupiah(Number(amount.value)||0),'pay-total'))}
 async function loadQuote(){
  const value=Number(amount.value),method=draft.method,serial=randomKey();
  draft.quoteSerial=serial;
  if(!form.checkValidity())return;
  const promo=cryptoRequest('promotions/quote',{amount:value,method}).then(result=>{
   if(draft.quoteSerial===serial){draft.promotion=result;renderSummary()}
  });
  const fx=method==='crypto'?cryptoRequest('checkout/crypto/quote',{amount:value,payCurrency:network.value}).then(result=>{
   if(draft.quoteSerial===serial){draft.quote=result;renderSummary()}
  }):Promise.resolve();
  const results=await Promise.allSettled([promo,fx]);
  if(draft.quoteSerial===serial){
   const error=results.find(x=>x.status==='rejected');
   notice.textContent=error?.reason?.message||'';
  }
 }
 function changed(){
  draft.method=form.elements['payment-method'].value;
  const cryptoPay=draft.method==='crypto';
  cryptoOptions.hidden=!cryptoPay;
  amount.min=cryptoPay?String(capabilities.minTopupIdr):'1000';
  amount.max=cryptoPay?String(capabilities.maxTopupIdr):'100000000';
  submit.textContent=cryptoPay?'Create cryptocurrency invoice':'Generate QRIS';
  draft.quote=null;
  draft.promotion=null;
  draft.quoteSerial=null;
  draft.idempotencyKey=null;
  clearTimeout(draft.quoteTimer);
  draft.quoteTimer=setTimeout(loadQuote,350);
  renderSummary();
 }
 form.addEventListener('input',changed);network.addEventListener('change',changed);
 form.addEventListener('submit',async event=>{event.preventDefault();const value=Number(amount.value);if(!form.reportValidity()||!Number.isSafeInteger(value))return;submit.disabled=true;notice.textContent='Creating secure payment invoice…';try{const method=draft.method,currency=network.value;
  clearTimeout(draft.quoteTimer);
  const old=draft.promotion;
  const promotion=old&&Date.parse(old.expiresAt)>Date.now()?old:await cryptoRequest('promotions/quote',{amount:value,method});
  if(value!==Number(amount.value)||method!==draft.method||currency!==network.value)throw Error('Review the updated payment selection.');
  if(promotion?.bonusIdr && promotion.id!==old?.id){
   draft.promotion=promotion;renderSummary();throw Error('Review your updated bonus and submit again.');
  }
  const promotionQuoteId=promotion?.id;
  let order;
  if(method==='crypto'){
   draft.idempotencyKey=draft.idempotencyKey||randomKey();
   order=await cryptoRequest('checkout/crypto',{amount:value,payCurrency:currency,promotionQuoteId},draft.idempotencyKey);
  }else{
   const result=await api('checkout',{amount:value,promotionQuoteId});
   order={...result,provider:'belibayar',status:result.status||'pending',createdAt:new Date().toISOString()};
  }
  ordersRevision++;
  draft.activeReference=order.reference;
  order={...order,bonusIdr:promotion?.bonusIdr,campaignName:promotion?.campaign?.name};
  draft.orders=[order,...draft.orders.filter(x=>x.reference!==order.reference)];
  window.KaruniTracking?.flush?.();
  notice.textContent=visibleOrder(order)?'Invoice created.':statusText[awaitingPayment(order)?'expired':order.status];
  draft.promotion=null;
  draft.idempotencyKey=null;
  await renderOrders();
 }catch(error){notice.textContent=error.message;draft.promotion=null}finally{submit.disabled=false}});
 function renderTerminal(order){terminal.replaceChildren(text('h2','Payment terminal'));if(!order){terminal.append(text('p','No active invoice. Choose an amount and payment method.'));return}const cryptoPay=order.provider==='nowpayments';if(awaitingPayment(order)&&cryptoPay&&order.paymentQr){const image=document.createElement('img');image.src=order.paymentQr;image.alt='Payment address QR code';image.className='payment-qr';terminal.append(text('strong',order.expectedPayAmount+' '+String(order.payCurrency).toUpperCase()),image);const address=text('code',order.payAddress,'pay-address');terminal.append(address,btn('Copy payment address',async()=>{await navigator.clipboard.writeText(order.payAddress)}));if(order.payinExtraId)terminal.append(text('p','Memo / extra ID: '+order.payinExtraId));terminal.append(text('p','Send only the displayed asset on the selected network. Confirmation time depends on the blockchain.','pay-warning'))}else if(awaitingPayment(order)&&!cryptoPay&&order.qrUrl){const image=document.createElement('img');image.src=order.qrUrl;image.alt='QRIS payment code for '+rupiah(order.amountIdr);image.className='payment-qr';terminal.append(text('strong',rupiah(order.amountIdr)),image)}const state=text('output',statusText[order.status]||String(order.status),'pay-state');state.dataset.state=order.status;terminal.append(state);if(order.bonusIdr>0)terminal.append(text('p',order.campaignName+' · '+rupiah(order.bonusIdr)+' extra credit'));if(awaitingPayment(order)&&order.expiredAt){const countdown=text('span','','pay-countdown');countdown.dataset.expiry=order.expiredAt;terminal.append(countdown);updateCountdown(countdown)}}
 function updateCountdown(node){const seconds=Math.max(0,Number(node.dataset.expiry)-Math.floor(Date.now()/1000));node.textContent=seconds?'Expires in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Invoice expired'}
 function renderHistory(){historyHost.replaceChildren();if(!draft.orders.length){historyHost.append(text('p','No top-ups yet.'));return}for(const order of draft.orders){const row=text('article');for(const [label,value] of [['Created',new Date(order.createdAt||Date.now()).toLocaleString()],['Method',order.provider==='nowpayments'?String(order.payCurrency||'Crypto').toUpperCase():'QRIS'],['Credit',order.bonusIdr>0?rupiah(order.amountIdr)+' + '+rupiah(order.bonusIdr)+' bonus':rupiah(order.amountIdr)],['Status',order.status]]){const cell=text('div');cell.append(text('small',label),text('b',value));row.append(cell)}historyHost.append(row)}}
 async function renderOrders(){
  const revision=ordersRevision;
  draft.orders=draft.orders.filter(visibleOrder);
  let active=draft.orders.find(order=>order.reference===draft.activeReference)||draft.orders.find(awaitingPayment);
  if(active?.provider==='nowpayments'&&awaitingPayment(active)&&!active.paymentQr){
   const reference=active.reference;
   const details=await cryptoRequest('checkout/crypto/'+encodeURIComponent(reference)).catch(()=>null);
   if(revision!==ordersRevision)return;
   draft.orders=draft.orders.map(order=>order.reference===reference&&details?{...order,...details}:order).filter(visibleOrder);
   active=draft.orders.find(order=>order.reference===reference)||draft.orders.find(awaitingPayment);
  }
  draft.activeReference=active?.reference||null;
  renderTerminal(active);
  renderHistory();
 }
 async function refresh(){
  const revision=ordersRevision;
  const next=await api('checkout');
  if(revision!==ordersRevision)return;
  ordersRevision++;
  draft.orders=next.orders;
  await renderOrders();
  window.KaruniTracking?.flush?.();
 }
 changed();
 await renderOrders();
 return refresh;
}
