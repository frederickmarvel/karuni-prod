const internal=/(?:weize[\s._-]*router|\b9[\s._-]*router|(?:^|[^\w])(?:wz|cx|ag|oai62r)\/|(?:https?:\/\/)?(?:127\.\d+\.\d+\.\d+|localhost):\d+|\bsk-[\w-]{4,}|\bKARUNI_UPSTREAM_[A-Z_]+|\bwzr?[-_](?:live[-_]|uc[-_]|jb[-_])[\w-]+)/i;
export function privateText(text,markers=[]){if(typeof text!=='string')return false;const value=text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'');return internal.test(value)||markers.some(m=>typeof m==='string'&&m.length>=4&&value.toLowerCase().includes(m.toLowerCase()));}
export function publicModels(rows,markers=[]){return rows.filter(x=>typeof x.id==='string'&&/^(?:karuni\/)?[a-z0-9][a-z0-9._-]{0,100}$/.test(x.id)&&typeof x.name==='string'&&typeof x.family==='string'&&!/^karuni$/i.test(x.family.trim())&&![x.id,x.name,x.family,x.description].some(v=>privateText(v,markers))).map(({id,name,family,description,input,output,maxIn,maxOut})=>({id,name,family,description,input,output,maxIn,maxOut}));}
const errors={400:'Invalid request.',401:'Authentication required.',402:'Insufficient balance.',403:'Access denied.',404:'Endpoint or model not found.',409:'This request conflicts with an earlier one.',413:'Request body is too large.',415:'Request body must be JSON.',429:'Too many requests. Try again later.'};
// Messages written for developers. Only these exact strings may reach a client; anything else falls back to the generic text above.
const safe=new Set(['Request body must be JSON','Request body is too large','Invalid JSON','Request origin not allowed','Too many attempts. Try again in a minute','Too many requests. Try again later.','Enter a valid email and a password of at least 12 characters','Registration is not open','Referral program is not available','This email is already registered','Incorrect email or password','Endpoint not found','Sign in required','Invalid key name, or the limit of 10 active keys was reached','Invalid ID','Admin access required','Catalog sync failed','Invalid amount or reference','Invalid API key','Invalid date range','Invalid page','Invalid model filter','Invalid state filter','Invalid referral code','Self-referral is not allowed','Invalid deposit','Deposit reference conflicts','Invalid payout request','Insufficient referral earnings','Weekly withdrawal request limit reached','Payout request not found','Payout state conflict','Payout allocation conflict','Payout encryption is not configured','Payout banking data is unavailable','Invalid catalog seed','Invalid model ID','Model not found','Model has pending requests','Model is not in synced inventory','Model not available','Invalid max_tokens','Only non-streaming text chat is supported','Invalid messages format','Input exceeds the model context limit','Invalid Idempotency-Key','This request was already submitted','The result could not be confirmed. Your balance hold is under review.','Insufficient balance','One request in flight per account','Account disabled','Idempotency key conflicts']);
safe.add('No referral balance available');
safe.add('Master admin access required');
safe.add('Invalid administrator credentials');
safe.add('QRIS checkout is awaiting merchant credentials');
safe.add('QRIS payment could not be created. Please check the amount and try again.');
safe.add('Enter an amount from Rp 1,000 to Rp 100,000,000');
for(const message of [
 'Refresh your promotion quote','Invalid quote','Campaign changed. Reload before saving.',
 'Campaign is archived','Campaign has already ended','Campaign must offer a positive bonus',
 'Scheduling requires a future start','Campaign code already exists','Campaign not found',
 'Invalid campaign name or code','Only top-up bonuses can be published','Campaign currency must be IDR','Invalid description',
 'Use a timestamp with a timezone','End must follow start','Invalid priority or tier match',
 'Invalid campaign limit','Invalid promotional credit expiration','Invalid deposit range','Invalid audience','Invalid payment methods',
 'Invalid campaign options','Enter between 1 and 50 tiers','Invalid deposit tier','Duplicate deposit tiers',
 'Invalid simulation assumptions','Promotions require PostgreSQL','Credit conversion unavailable',
 'Payment is not settled','No promotion redemption to reverse','Invalid payment reference','Invalid deposit or method'
])safe.add(message);
export function publicError(e){const m=typeof e?.message==='string'?e.message:'';if(Number.isInteger(e?.code)&&safe.has(m))return {message:m};return {message:errors[e?.code]??'Karuni is temporarily unavailable. Please try again.'};}
