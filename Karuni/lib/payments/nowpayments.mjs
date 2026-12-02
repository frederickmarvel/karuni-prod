import {createHmac,timingSafeEqual} from 'node:crypto';
import {canonicalDecimal,compareDecimals,decimalRatioBps} from './money.mjs';

export const callbackPath='/api/payments/nowpayments/webhook';
export const FINAL_STATUSES=new Set(['finished','failed','refunded','expired']);
export const PAYMENT_STATUSES=new Set(['waiting','confirming','confirmed','sending','finished','partially_paid','failed','refunded','expired']);

function bool(name,fallback=false){const value=process.env[name];return value===undefined?fallback:value==='true'}
function integer(name,fallback,min,max){const value=Number(process.env[name]??fallback);return Number.isSafeInteger(value)&&value>=min&&value<=max?value:fallback}
function allowedCurrencies(){return [...new Set(String(process.env.NOWPAYMENTS_ALLOWED_CURRENCIES||'usdtbsc,usdttrc20').split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^[a-z0-9]{2,24}$/.test(x)))]}

export function config(){
 const maxBufferBps=integer('FX_MAX_BUFFER_BPS',500,0,500),defaultBufferBps=integer('FX_DEFAULT_BUFFER_BPS',300,0,maxBufferBps);
 return {apiUrl:String(process.env.NOWPAYMENTS_API_URL||'https://api.nowpayments.io/v1').replace(/\/+$/,''),apiKey:process.env.NOWPAYMENTS_API_KEY||'',ipnSecret:process.env.NOWPAYMENTS_IPN_SECRET||'',enabled:bool('NOWPAYMENTS_ENABLED'),eligible:bool('NOWPAYMENTS_MERCHANT_ELIGIBLE'),priceCurrency:String(process.env.NOWPAYMENTS_PRICE_CURRENCY||'idr').toLowerCase(),fixedRate:bool('NOWPAYMENTS_FIXED_RATE',true),feePaidByUser:bool('NOWPAYMENTS_FEE_PAID_BY_USER',true),allowedCurrencies:allowedCurrencies(),defaultBufferBps,maxBufferBps,minTopupIdr:integer('CRYPTO_MIN_TOPUP_IDR',100000,1,1e12),maxTopupIdr:integer('CRYPTO_MAX_TOPUP_IDR',10000000,1,1e12),underpaymentToleranceBps:integer('CRYPTO_UNDERPAYMENT_TOLERANCE_BPS',0,0,1000),maxRateAgeSeconds:integer('FX_MAX_RATE_AGE_SECONDS',300,1,3600),maxDeviationBps:integer('FX_MAX_SOURCE_DEVIATION_BPS',200,0,5000)};
}

export function readiness(c=config()){const reasons=[];if(!c.enabled)reasons.push('feature_disabled');if(!c.eligible)reasons.push('merchant_eligibility_required');if(!c.apiKey)reasons.push('api_key_required');if(!c.ipnSecret)reasons.push('ipn_secret_required');if(c.priceCurrency!=='idr')reasons.push('native_idr_required');return {enabled:reasons.length===0,reasons}}

async function request(path,{method='GET',body,fetchImpl=fetch}={}){
 const c=config(),response=await fetchImpl(c.apiUrl+path,{method,headers:{'x-api-key':c.apiKey,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Object.assign(Error('Cryptocurrency provider is temporarily unavailable'),{code:502,providerStatus:response.status});
 return data;
}

export async function availableCurrencies(options={}){
 const c=config(),data=await request('/currencies?fixed_rate='+String(c.fixedRate),options),provider=new Set((data.currencies||[]).map(x=>typeof x==='string'?x:x?.currency).filter(x=>typeof x==='string').map(x=>x.toLowerCase()));
 return c.allowedCurrencies.filter(x=>provider.has(x));
}

export async function quote({invoiceAmountIdr,payCurrency,fetchImpl=fetch}){
 const c=config();if(!c.allowedCurrencies.includes(payCurrency))throw Object.assign(Error('Unsupported cryptocurrency network'),{code:400});
 const outcomeCurrency=String(process.env.NOWPAYMENTS_OUTCOME_CURRENCY||payCurrency).toLowerCase(),params=new URLSearchParams({currency_from:payCurrency,currency_to:outcomeCurrency,fiat_equivalent:c.priceCurrency,is_fixed_rate:String(c.fixedRate),is_fee_paid_by_user:String(c.feePaidByUser)});
 const estimateParams=new URLSearchParams({amount:String(invoiceAmountIdr),currency_from:c.priceCurrency,currency_to:payCurrency});
 const [minimum,estimate]=await Promise.all([request('/min-amount?'+params,{fetchImpl}),request('/estimate?'+estimateParams,{fetchImpl})]);
 const payAmount=canonicalDecimal(estimate.estimated_amount),minimumAmount=canonicalDecimal(minimum.min_amount);
 if(compareDecimals(payAmount,minimumAmount)<0)throw Object.assign(Error('Amount is below the provider minimum for this network'),{code:400,minimumAmount});
 return {payAmount,minimumAmount,providerRateTimestamp:new Date().toISOString(),providerRateSource:'nowpayments_estimate',impliedIdrPerUnitBps:decimalRatioBps(String(invoiceAmountIdr),payAmount)};
}

export async function createPayment({reference,invoiceAmountIdr,payCurrency,callbackUrl,fetchImpl=fetch}){
 const c=config(),result=await request('/payment',{method:'POST',fetchImpl,body:{price_amount:invoiceAmountIdr,price_currency:c.priceCurrency,pay_currency:payCurrency,ipn_callback_url:callbackUrl,order_id:reference,order_description:'Karuni wallet top-up',is_fixed_rate:c.fixedRate,is_fee_paid_by_user:c.feePaidByUser}});
 if(String(result.order_id)!==reference||String(result.pay_currency).toLowerCase()!==payCurrency||!result.payment_id||!result.pay_address||!PAYMENT_STATUSES.has(String(result.payment_status)))throw Object.assign(Error('Cryptocurrency provider returned an invalid payment'),{code:502});
 return normalizePayment(result);
}

export async function paymentStatus(paymentId,{fetchImpl=fetch}={}){return normalizePayment(await request('/payment/'+encodeURIComponent(paymentId),{fetchImpl}))}

export function normalizePayment(data){
 const status=String(data.payment_status||'');if(!PAYMENT_STATUSES.has(status))throw Object.assign(Error('Unknown cryptocurrency payment status'),{code:502});
 return {paymentId:String(data.payment_id),status,orderId:String(data.order_id||''),priceAmount:canonicalDecimal(data.price_amount),priceCurrency:String(data.price_currency||'').toLowerCase(),payAmount:canonicalDecimal(data.pay_amount),actuallyPaid:canonicalDecimal(data.actually_paid??data.amount_received??0),payCurrency:String(data.pay_currency||'').toLowerCase(),payAddress:String(data.pay_address||''),network:String(data.network||''),payinExtraId:data.payin_extra_id==null?null:String(data.payin_extra_id),outcomeAmount:data.outcome_amount==null?null:canonicalDecimal(data.outcome_amount),outcomeCurrency:data.outcome_currency==null?null:String(data.outcome_currency).toLowerCase(),expiration:dateToEpoch(data.expiration_estimate_date),raw:data};
}
function dateToEpoch(value){const ms=Date.parse(value);return Number.isFinite(ms)?Math.floor(ms/1000):null}

function sortObject(value){if(Array.isArray(value))return value.map(sortObject);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,sortObject(value[key])]));return value}
export function canonicalIpn(payload){return JSON.stringify(sortObject(payload))}
export function verifyIpn(raw,signature,secret=config().ipnSecret){
 if(!secret||typeof signature!=='string'||!/^[a-f0-9]{128}$/i.test(signature))return false;
 let payload;try{payload=JSON.parse(Buffer.isBuffer(raw)?raw.toString('utf8'):String(raw))}catch{return false}
 const expected=createHmac('sha512',secret).update(canonicalIpn(payload)).digest('hex'),actual=signature.toLowerCase();
 return timingSafeEqual(Buffer.from(expected),Buffer.from(actual));
}

export function classifySettlement(order,payment,nowEpoch=Math.floor(Date.now()/1000)){
 if(payment.orderId!==order.reference||payment.paymentId!==String(order.transactionId)||payment.payCurrency!==order.payCurrency||payment.priceCurrency!=='idr'||compareDecimals(payment.priceAmount,String(order.invoiceAmountIdr))!==0)return {status:'review',reason:'authoritative_payment_conflict'};
 if(payment.status==='refunded')return {status:'refunded',reason:null};
 const amountComparison=compareDecimals(payment.actuallyPaid,order.expectedPayAmount),toleranceBps=config().underpaymentToleranceBps;
 if(amountComparison<0&&decimalRatioBps(payment.actuallyPaid,order.expectedPayAmount)<10000-toleranceBps)return {status:payment.status==='expired'?'review':'partially_paid',reason:'underpaid'};
 if(amountComparison>0)return {status:'review',reason:'overpaid'};
 if(order.expiredAt&&nowEpoch>Number(order.expiredAt)&&payment.status==='finished')return {status:'review',reason:'late_payment'};
 if(payment.status!=='finished')return {status:payment.status,reason:null};
 return {status:'finished',reason:null,credit:true};
}
