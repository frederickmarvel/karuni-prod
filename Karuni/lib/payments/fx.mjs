import {decimalParts} from './money.mjs';

let cached=null,inflight=null;
const integer=(name,fallback,min,max)=>{const value=Number(process.env[name]??fallback);return Number.isSafeInteger(value)&&value>=min&&value<=max?value:fallback};

function scaled(value,scale=8){const part=decimalParts(value);return part.coefficient*10n**BigInt(Math.max(0,scale-part.scale))/10n**BigInt(Math.max(0,part.scale-scale))}
function deviationBps(left,right){const a=scaled(left),b=scaled(right);if(a<=0n||b<=0n)throw Error('Invalid FX reference');return Number((a>b?a-b:b-a)*10000n/b)}

export async function referenceRate({fetchImpl=fetch,force=false,now=Date.now()}={}){
 const refreshMs=integer('FX_REFRESH_INTERVAL_SECONDS',60,1,3600)*1000;
 if(!force&&cached&&now-cached.fetchedAt<refreshMs)return cached;
 if(inflight)return inflight;
 inflight=(async()=>{
  const url=process.env.FX_REFERENCE_URL||'https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=idr,usd';
  const response=await fetchImpl(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)}),data=await response.json().catch(()=>null);
  const idr=String(data?.tether?.idr??''),usd=String(data?.tether?.usd??'');decimalParts(idr);decimalParts(usd);
  if(!response.ok||scaled(idr)<=0n||scaled(usd)<=0n)throw Error('Independent FX reference is unavailable');
  cached={idrPerUsdt:idr,usdPerUsdt:usd,source:'coingecko_tether_spot',timestamp:new Date(now).toISOString(),fetchedAt:now};return cached;
 })().finally(()=>{inflight=null});return inflight;
}

export function validateRate({invoiceAmountIdr,payAmount,reference,now=Date.now()}){
 const maxAge=integer('FX_MAX_RATE_AGE_SECONDS',300,1,3600),maxDeviation=integer('FX_MAX_SOURCE_DEVIATION_BPS',200,0,5000),ageSeconds=Math.max(0,Math.floor((now-Date.parse(reference.timestamp))/1000));
 if(ageSeconds>maxAge)return {healthy:false,reason:'stale_reference',ageSeconds};
 const providerRate=(scaled(String(invoiceAmountIdr))/scaled(payAmount)).toString(),sourceDeviationBps=deviationBps(providerRate,reference.idrPerUsdt),depegBps=deviationBps(reference.usdPerUsdt,'1');
 if(depegBps>maxDeviation)return {healthy:false,reason:'usdt_depeg',ageSeconds,sourceDeviationBps,depegBps,providerRate};
 if(sourceDeviationBps>maxDeviation)return {healthy:false,reason:'rate_deviation',ageSeconds,sourceDeviationBps,depegBps,providerRate};
 return {healthy:true,ageSeconds,sourceDeviationBps,depegBps,providerRate};
}

export function resetRateCache(){cached=null;inflight=null}
