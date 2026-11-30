/** Optional aggregate helper, NOT wired. Inject existing pg query function. Confirm UTC text timestamps and query index. Privacy thresholds require approval. */
export function publicStats(query,{ttlMs=60000,minAccounts=10}={}){
 let cached=null,expires=0,inflight=null;
 return async()=>{
  if(cached&&Date.now()<expires)return cached;
  if(inflight)return inflight;
  inflight=(async()=>{
   const asOf=new Date().toISOString();
   const result=await query(`SELECT count(DISTINCT uid)::text AS accounts, count(*)::text AS requests, coalesce(sum(input) FILTER (WHERE state='settled'),0)::text AS input, coalesce(sum(output) FILTER (WHERE state='settled'),0)::text AS output FROM requests WHERE at >= $1 AND at < $2`,[new Date(Date.parse(asOf)-86400000).toISOString(),asOf]);
   const row=(result.rows??result)[0],publish=BigInt(row.accounts)>=BigInt(minAccounts);
   const rounded=(x,base)=>{const v=x/base*base;return v<=BigInt(Number.MAX_SAFE_INTEGER)?Number(v):null};
   cached={requests24h:publish?rounded(BigInt(row.requests),100n):null,tokens24h:publish?rounded(BigInt(row.input)+BigInt(row.output),10000n):null,asOf};expires=Date.now()+ttlMs;return cached;
  })();try{return await inflight}finally{inflight=null}
 };
}
