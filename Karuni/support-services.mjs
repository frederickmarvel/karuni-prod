const enabled=v=>v==='true';
const safeString=(value,max=4000)=>typeof value==='string'?value.slice(0,max):'';

async function deliverEmail(job){
 const key=process.env.KARUNI_SUPPORT_EMAIL_API_KEY,from=process.env.KARUNI_SUPPORT_EMAIL_FROM;
 if(!key||!from)throw Object.assign(Error('email_not_configured'),{permanent:true});
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json','Idempotency-Key':job.dedupe_key},body:JSON.stringify({from,to:[job.destination],subject:safeString(job.payload.subject,180),text:safeString(job.payload.text,8000)}) ,signal:AbortSignal.timeout(10000)});
 if(!response.ok){await response.body?.cancel();throw Object.assign(Error('email_http_'+response.status),{permanent:response.status>=400&&response.status<500&&response.status!==429})}
 await response.body?.cancel();
}

async function deliverTelegram(job){
 const token=process.env.KARUNI_SUPPORT_TELEGRAM_BOT_TOKEN;
 if(!token)throw Object.assign(Error('telegram_not_configured'),{permanent:true});
 const response=await fetch(`https://api.telegram.org/bot${token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:job.destination,text:safeString(job.payload.text,3500),disable_web_page_preview:true}),signal:AbortSignal.timeout(10000)});
 if(!response.ok){await response.body?.cancel();throw Object.assign(Error('telegram_http_'+response.status),{permanent:response.status>=400&&response.status<500&&response.status!==429})}
 await response.body?.cancel();
}

async function deliverInApp(client,job){
 await client.query(`INSERT INTO support_notifications(uid,role_target,ticket_id,title,body,dedupe_key)
  VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(dedupe_key) DO NOTHING`,[job.recipient_uid,job.role_target,job.ticket_id,safeString(job.payload.subject,180),safeString(job.payload.text,1000),job.dedupe_key]);
}

function upstreamConfig(){
 const base=process.env.KARUNI_UPSTREAM_URL?.replace(/\/+$/,''),key=process.env.KARUNI_SUPPORT_AI_KEY||process.env.KARUNI_UPSTREAM_KEY,model=process.env.KARUNI_SUPPORT_AI_MODEL;
 if(!enabled(process.env.KARUNI_SUPPORT_AI_ENABLED)||!base||!key||!model)return null;
 const endpoint=new URL(base);const local=['127.0.0.1','localhost'].includes(endpoint.hostname);
 if(endpoint.protocol!=='https:'&&!(endpoint.protocol==='http:'&&local&&process.env.KARUNI_ALLOW_INSECURE_UPSTREAM==='true'))return null;
 return {base,key,model};
}

async function deliverAi(pool,job){
 const config=upstreamConfig();if(!config)throw Object.assign(Error('support_ai_not_configured'),{permanent:true});
 const data=(await pool.query(`SELECT t.id,t.uid,t.subject,t.category,t.priority,
  coalesce(json_agg(json_build_object('role',m.author_role,'body',m.body,'at',m.at) ORDER BY m.id)
   FILTER(WHERE m.id IS NOT NULL AND m.visibility='public'),'[]') messages
  FROM control_tickets t LEFT JOIN control_ticket_messages m ON m.ticket_id=t.id
  WHERE t.id=$1 GROUP BY t.id`,[job.ticket_id])).rows[0];
 if(!data)return;
 const messages=data.messages.slice(-12).map(m=>({role:m.role==='customer'?'user':'assistant',content:safeString(m.body,2000)}));
 if(messages.some(message=>/kr_live_[a-f0-9]{16,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|(?:password|api[_ -]?key)\s*[:=]/i.test(message.content)))throw Object.assign(Error('support_ai_sensitive_content'),{permanent:true});
 const system='You are Karuni customer support. Give a concise, safe troubleshooting reply using only the supplied ticket conversation. Never request or reveal passwords, API keys, secrets, private notes, other users data, or promise refunds/credits. Do not claim an outage. If account, payment, billing, or request state must be changed or is uncertain, clearly escalate to a human. Reply in the customer language. Maximum 180 words.';
 const response=await fetch(`${config.base}/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${config.key}`,'Content-Type':'application/json'},body:JSON.stringify({model:config.model,messages:[{role:'system',content:system},...messages],max_tokens:320,temperature:0.2,stream:false}),redirect:'error',signal:AbortSignal.timeout(45000)});
 if(!response.ok){await response.body?.cancel();throw Object.assign(Error('support_ai_http_'+response.status),{permanent:response.status>=400&&response.status<500&&response.status!==429})}
 const result=await response.json(),reply=safeString(result.choices?.[0]?.message?.content,4000).trim();
 if(!reply)throw Error('support_ai_empty');
 const usage=result.usage||{};
 const client=await pool.connect();try{await client.query('BEGIN');const ticket=(await client.query('SELECT * FROM control_tickets WHERE id=$1 FOR UPDATE',[data.id])).rows[0];if(!ticket||ticket.first_human_response_at||ticket.status==='closed'){await client.query('ROLLBACK');return}
  const inserted=(await client.query(`INSERT INTO control_ticket_messages(ticket_id,author_role,visibility,body,source,client_token)
   VALUES($1,'assistant','public',$2,'ai',$3) ON CONFLICT(ticket_id,client_token) DO NOTHING RETURNING id`,[data.id,reply,'ai:'+job.id])).rows[0];
  if(inserted){await client.query("UPDATE control_tickets SET note=$1,status=CASE WHEN status='open' THEN 'investigating' ELSE status END,last_admin_message_at=now(),updated_at=now(),version=version+1 WHERE id=$2",[reply,data.id]);
   await client.query('INSERT INTO support_ai_usage(ticket_id,message_id,model,input_tokens,output_tokens,request_ref) VALUES($1,$2,$3,$4,$5,$6)',[data.id,inserted.id,config.model,Number.isSafeInteger(usage.prompt_tokens)?usage.prompt_tokens:null,Number.isSafeInteger(usage.completion_tokens)?usage.completion_tokens:null,'outbox:'+job.id]);
   await enqueueCustomer(client,ticket,'ai_reply',`Karuni Support replied to ticket #${data.id}.`,data.id)}
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}

async function enqueueCustomer(client,ticket,event,text,ticketId){
 const email=(await client.query('SELECT email FROM users WHERE id=$1',[ticket.uid])).rows[0]?.email;
 const payload=JSON.stringify({subject:`Karuni ticket #${ticketId}`,text});
 await client.query(`INSERT INTO support_notification_outbox(channel,recipient_uid,ticket_id,destination,payload,dedupe_key)
  VALUES('in_app',$1,$2,NULL,$3,$4) ON CONFLICT(dedupe_key) DO NOTHING`,[ticket.uid,ticketId,payload,`${event}:${ticketId}:app:${ticket.version+1}`]);
 if(email&&process.env.KARUNI_SUPPORT_EMAIL_API_KEY&&process.env.KARUNI_SUPPORT_EMAIL_FROM)await client.query(`INSERT INTO support_notification_outbox(channel,recipient_uid,ticket_id,destination,payload,dedupe_key)
  VALUES('email',$1,$2,$3,$4,$5) ON CONFLICT(dedupe_key) DO NOTHING`,[ticket.uid,ticketId,email,payload,`${event}:${ticketId}:email:${ticket.version+1}`]);
}

async function claim(pool){
 const client=await pool.connect();try{await client.query('BEGIN');const job=(await client.query(`SELECT * FROM support_notification_outbox
  WHERE status='pending' AND available_at<=now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1`)).rows[0];
  if(job)await client.query("UPDATE support_notification_outbox SET status='processing',attempts=attempts+1,updated_at=now() WHERE id=$1",[job.id]);
  await client.query('COMMIT');return job;
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}

async function runOne(pool){
 const job=await claim(pool);if(!job)return false;
 try{
  if(job.channel==='in_app'){const client=await pool.connect();try{await deliverInApp(client,job)}finally{client.release()}}
  else if(job.channel==='email')await deliverEmail(job);
  else if(job.channel==='telegram')await deliverTelegram(job);
  else if(job.channel==='ai')await deliverAi(pool,job);
  else throw Object.assign(Error('unknown_notification_channel'),{permanent:true});
  await pool.query("UPDATE support_notification_outbox SET status='delivered',delivered_at=now(),last_error=NULL,updated_at=now() WHERE id=$1",[job.id]);
 }catch(error){const permanent=error.permanent||job.attempts>=5;await pool.query(`UPDATE support_notification_outbox SET status=$2,last_error=$3,available_at=CASE WHEN $2='pending' THEN now()+make_interval(secs=>LEAST(3600,30*(2^attempts))) ELSE available_at END,updated_at=now() WHERE id=$1`,[job.id,permanent?'failed':'pending',safeString(error.message,300)])}
 return true;
}

export const runSupportWorkerOnceForTests=runOne;

let started=false;
export function startSupportWorkers(pool){
 if(started||process.env.NODE_ENV==='test')return;started=true;let running=false;
 const tick=async()=>{if(running)return;running=true;try{await pool.query("UPDATE support_notification_outbox SET status='pending',available_at=now(),updated_at=now() WHERE status='processing' AND updated_at<now()-interval '10 minutes'");for(let i=0;i<10&&await runOne(pool);i++){} }catch(error){console.error('[support-worker] '+safeString(error.message,200))}finally{running=false}};
 setTimeout(()=>tick(),1000).unref();setInterval(()=>tick(),5000).unref();
}
