import fs from 'node:fs';

const path=process.argv[2]||'.env';
if(!fs.existsSync(path))throw Error(`${path} is missing; copy .env.example and provide real deployment values`);
const env={};
for(const raw of fs.readFileSync(path,'utf8').split(/\r?\n/)){
  const line=raw.trim();
  if(!line||line.startsWith('#'))continue;
  const at=line.indexOf('=');
  if(at<1)throw Error(`Invalid environment line: ${raw}`);
  env[line.slice(0,at).trim()]=line.slice(at+1).trim();
}
const required=['POSTGRES_PASSWORD','KARUNI_ORIGIN','KARUNI_ADMIN_EMAIL','KARUNI_ADMIN_PASSWORD','KARUNI_UPSTREAM_URL','KARUNI_UPSTREAM_KEY'];
for(const name of required)if(!env[name]||/replace-with|<[^>]+>|admin@example\.com|ai\.example\.com/i.test(env[name]))throw Error(`${name} must contain a real deployment value`);
if(!/^[A-Za-z0-9_-]{24,}$/.test(env.POSTGRES_PASSWORD))throw Error('POSTGRES_PASSWORD must be at least 24 URL-safe characters');
if(env.KARUNI_ADMIN_PASSWORD.length<16)throw Error('KARUNI_ADMIN_PASSWORD must be at least 16 characters');
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.KARUNI_ADMIN_EMAIL))throw Error('KARUNI_ADMIN_EMAIL is invalid');
const origin=new URL(env.KARUNI_ORIGIN),upstream=new URL(env.KARUNI_UPSTREAM_URL);
if(origin.pathname!=='/'||origin.search||origin.hash)throw Error('KARUNI_ORIGIN must contain only scheme and host');
if(!upstream.pathname.replace(/\/$/,'').endsWith('/v1'))throw Error('KARUNI_UPSTREAM_URL must end in /v1');
if(upstream.protocol!=='https:'&&env.KARUNI_ALLOW_INSECURE_UPSTREAM!=='true')throw Error('HTTP upstream requires KARUNI_ALLOW_INSECURE_UPSTREAM=true');
if(env.KARUNI_GOOGLE_CLIENT_ID&&!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(env.KARUNI_GOOGLE_CLIENT_ID))throw Error('KARUNI_GOOGLE_CLIENT_ID is invalid');
if(env.GOOGLE_ADS_ID&&!/^AW-\d{5,20}$/.test(env.GOOGLE_ADS_ID))throw Error('GOOGLE_ADS_ID is invalid');
if(env.GOOGLE_ANALYTICS_ID&&!/^G-[A-Z0-9]{4,20}$/.test(env.GOOGLE_ANALYTICS_ID))throw Error('GOOGLE_ANALYTICS_ID is invalid');
for(const name of ['GOOGLE_ADS_TOPUP_LABEL','GOOGLE_ADS_FIRST_TOPUP_LABEL','GOOGLE_ADS_SIGNUP_LABEL'])if(env[name]&&!/^[A-Za-z0-9_-]{1,100}$/.test(env[name]))throw Error(`${name} is invalid`);
if(!env.GOOGLE_ADS_ID&&['GOOGLE_ADS_TOPUP_LABEL','GOOGLE_ADS_FIRST_TOPUP_LABEL','GOOGLE_ADS_SIGNUP_LABEL'].some(name=>env[name]))throw Error('GOOGLE_ADS_ID is required when a conversion label is configured');
if(env.KARUNI_SEO_LASTMOD&&!/^\d{4}-\d{2}-\d{2}$/.test(env.KARUNI_SEO_LASTMOD))throw Error('KARUNI_SEO_LASTMOD must be YYYY-MM-DD');
if(!['','true','false'].includes(env.KARUNI_SUPPORT_AI_ENABLED||''))throw Error('KARUNI_SUPPORT_AI_ENABLED must be true or false');
if(env.KARUNI_SUPPORT_AI_ENABLED==='true'&&!env.KARUNI_SUPPORT_AI_MODEL)throw Error('KARUNI_SUPPORT_AI_MODEL is required when support AI is enabled');
if(Boolean(env.KARUNI_SUPPORT_EMAIL_API_KEY)!==Boolean(env.KARUNI_SUPPORT_EMAIL_FROM))throw Error('Support email key and sender must be configured together');
if(env.KARUNI_SUPPORT_EMAIL_FROM&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.KARUNI_SUPPORT_EMAIL_FROM.replace(/^.*<|>.*$/g,'')))throw Error('KARUNI_SUPPORT_EMAIL_FROM is invalid');
if(Boolean(env.KARUNI_SUPPORT_TELEGRAM_BOT_TOKEN)!==Boolean(env.KARUNI_SUPPORT_TELEGRAM_CHAT_ID))throw Error('Support Telegram bot token and chat ID must be configured together');
try{const models=JSON.parse(env.KARUNI_UNCENSORED_MODELS||'[]');if(!Array.isArray(models)||!models.every(x=>typeof x==='string'))throw Error()}catch{throw Error('KARUNI_UNCENSORED_MODELS must be a JSON string array')}
const mode=env.KARUNI_SSE_MODE||'upstream';if(!['upstream','buffered'].includes(mode))throw Error('KARUNI_SSE_MODE must be upstream or buffered');
const ranges={KARUNI_SSE_HEADERS_TIMEOUT_MS:[1000,180000],KARUNI_SSE_FIRST_TOKEN_TIMEOUT_MS:[1000,600000],KARUNI_SSE_IDLE_TIMEOUT_MS:[1000,600000],KARUNI_SSE_BACKPRESSURE_TIMEOUT_MS:[1000,120000],KARUNI_SSE_MAX_DURATION_MS:[1000,3600000],KARUNI_SSE_MAX_EVENT_BYTES:[1024,1048576],KARUNI_SSE_MAX_BUFFER_BYTES:[4096,4194304],KARUNI_SSE_MAX_TOTAL_BYTES:[4096,67108864],KARUNI_SSE_MAX_EVENTS:[1,1000000],KARUNI_SSE_MAX_TOOL_CALL_BYTES:[1024,4194304],KARUNI_SSE_MAX_CONCURRENT_GLOBAL:[1,10000],KARUNI_SSE_HEARTBEAT_MS:[1000,120000],KARUNI_SHUTDOWN_GRACE_MS:[1000,300000]};for(const [name,[min,max]] of Object.entries(ranges)){if(env[name]===undefined||env[name]==='')continue;const value=Number(env[name]);if(!Number.isSafeInteger(value)||value<min||value>max)throw Error(`${name} must be an integer between ${min} and ${max}`)}
if(origin.protocol==='https:'&&(!env.KARUNI_DOMAIN||env.KARUNI_DOMAIN!==origin.hostname))throw Error('For HTTPS deployment, KARUNI_DOMAIN must equal the KARUNI_ORIGIN hostname');
console.log(`Deployment preflight passed for ${origin.origin}; secrets were not printed.`);
