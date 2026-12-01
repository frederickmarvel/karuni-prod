// Local-only UX reference. No fetch, provider keys, payment addresses or real credits.
const $=id=>document.getElementById(id);
const fmt=n=>'Rp '+Number(n).toLocaleString('en-US',{maximumFractionDigits:0});
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node};
const amount=$('amount'), network=$('network'), form=$('deposit-form');
const method=()=>form.querySelector('input[name=method]:checked').value;
const RATE=18000, BUFFER_BPS=300;
const orders=[];
function summary(){
 const crypto=method()==='crypto', d=Number(amount.value);
 amount.min=crypto?'100000':'1000';amount.max=crypto?'10000000':'100000000';
 $('crypto-options').hidden=!crypto;
 for(const id of ['fx-row','rate-row','fee-row'])$(id).hidden=!crypto;
 const valid=amount.validity.valid&&Number.isSafeInteger(d)&&d>0;
 const invoice=valid?(crypto?Math.ceil(d*10000/(10000-BUFFER_BPS)):d):0;
 $('credit').textContent=valid?fmt(d):'—';
 $('fx-charge').textContent=valid?fmt(invoice-d):'—';
 $('total-label').textContent=crypto?'Indicative before provider fees':'Base invoice';
 $('total').textContent=valid?(crypto?(invoice/RATE).toFixed(4)+' USDT':fmt(invoice)):'—';
 $('summary-note').textContent=crypto?'Example only. Final amount, network minimum and expiry must come from NOWPayments. FX charge is not deducted from your credits.':'Existing QRIS fee and expiry policy remains unchanged.';
 $('generate').textContent=crypto?'Generate crypto preview':'Generate QRIS preview';
 $('generate').disabled=!valid;
 $('form-notice').textContent=valid?'':('Choose an amount between '+fmt(amount.min)+' and '+fmt(amount.max)+' in Rp 1,000 increments.');
 for(const b of form.querySelectorAll('[data-amount]')){b.disabled=Number(b.dataset.amount)<Number(amount.min)||Number(b.dataset.amount)>Number(amount.max);b.setAttribute('aria-pressed',String(Number(b.dataset.amount)===d))}
}
for(const b of form.querySelectorAll('[data-amount]'))b.addEventListener('click',()=>{amount.value=b.dataset.amount;summary()});
form.addEventListener('input',summary);
const states={waiting:'Waiting for payment. No wallet credit.',confirming:'Payment detected; waiting for verification.',finished:'Example only: the verified order would credit the exact IDR amount once.',partially_paid:'Underpaid. Do not credit; reconciliation required.',expired:'Quote expired. Request a new invoice; late transfers require review.',failed:'Payment failed. No wallet credit.'};
function history(){
 const host=$('history');host.replaceChildren();
 for(const order of orders){const a=el('article');for(const [k,v] of [['Order',order.id],['Method',order.method==='qris'?'QRIS':order.network],['Credit',fmt(order.amount)],['State',order.state]]){const d=el('div');d.append(el('small',k),el('b',v));a.append(d)}host.append(a)}
}
function terminal(order){
 const host=$('terminal'), crypto=order.method==='crypto';
 const marker=el('div',crypto?'[ PROVIDER PAYMENT ADDRESS / QR ]':'[ EXISTING QRIS IMAGE ]','pay-placeholder');
 const title=el('h2',crypto?'USDT payment preview':'Scan to pay / preview');
 const detail=el('p',crypto?'Network: '+order.network+' · '+(order.invoice/RATE).toFixed(4)+' USDT indicative, before gateway fees.':'Invoice: '+fmt(order.invoice)+'. Existing QRIS checkout is retained.');
 const credit=el('p','Balance to credit: '+fmt(order.amount));
 const warning=el('p',crypto?'No real payment address is displayed. Production must use the provider-returned amount, address, network and expiry.':'No real QR code is generated. Production uses the existing gateway response.','pay-note');
 const state=el('output',states[order.state],'pay-state');state.dataset.state=order.state;state.setAttribute('aria-live','polite');
 const label=el('label','Simulate status (preview only)');label.htmlFor='demo-status';
 const select=el('select');select.id='demo-status';
 for(const s of Object.keys(states)){if(!crypto&&['partially_paid','confirming'].includes(s))continue;const o=el('option',s.replaceAll('_',' '));o.value=s;select.append(o)}
 select.value=order.state;select.addEventListener('change',()=>{order.state=select.value;state.textContent=states[order.state];state.dataset.state=order.state;history()});
 host.replaceChildren(marker,title,detail,credit,warning,label,select,state);
}
form.addEventListener('submit',e=>{e.preventDefault();summary();if(!form.reportValidity()||$('generate').disabled)return;
 const d=Number(amount.value),crypto=method()==='crypto';const order={id:'DEMO-'+String(orders.length+1).padStart(3,'0'),amount:d,method:method(),network:crypto?network.value:null,invoice:crypto?Math.ceil(d*10000/(10000-BUFFER_BPS)):d,state:'waiting'};
 orders.unshift(order);terminal(order);history();$('form-notice').textContent='Preview created. No real payment or wallet mutation occurred.';
});
summary();
