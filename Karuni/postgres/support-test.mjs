import assert from 'node:assert/strict';
import pg from 'pg';
import {scryptSync} from 'node:crypto';
import http from 'node:http';

process.env.NODE_ENV='test';
process.env.KARUNI_ORIGIN='http://support.test';
const db=new pg.Pool({connectionString:process.env.KARUNI_POSTGRES_URL});
const encode=password=>{const salt='support-test-salt';return salt+':'+scryptSync(password,salt,64).toString('hex')};
const password='support-test-password';
let support,aiServer;
try{
 const customer=(await db.query("INSERT INTO users(email,password,role) VALUES('support-a@example.invalid',$1,'customer') RETURNING id,email,role",[encode(password)])).rows[0];
 const other=(await db.query("INSERT INTO users(email,password,role) VALUES('support-b@example.invalid',$1,'customer') RETURNING id,email,role",[encode(password)])).rows[0];
 const admin=(await db.query("INSERT INTO users(email,password,role) VALUES('support-admin@example.invalid',$1,'admin') RETURNING id,email,role",[encode(password)])).rows[0];
 await db.query(`CREATE TABLE control_tickets(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,uid BIGINT NOT NULL REFERENCES users(id),subject TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',note TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
 const legacy=(await db.query("INSERT INTO control_tickets(uid,subject,body,note) VALUES($1,'Legacy','Original body','Visible legacy answer') RETURNING id",[customer.id])).rows[0];
 support=await import('../control.mjs');await support.initControl();await support.initControl();
 assert.equal(Number((await db.query('SELECT count(*) FROM control_ticket_messages WHERE ticket_id=$1',[legacy.id])).rows[0].count),2,'legacy migration is idempotent');

 const call=async({path,method='GET',actor,payload})=>{let response;try{await support.controlRoute({p:path.split('?')[0],m:method,q:{url:path,headers:{origin:'http://support.test'}},r:{},a:actor,body:async()=>payload,send:(_r,code,value)=>(response={code,value})})}catch(error){response={code:error.code||500,value:{error:error.message}}}return response};
 aiServer=http.createServer(async(request,response)=>{for await(const _chunk of request){}response.writeHead(200,{'Content-Type':'application/json'});response.end(JSON.stringify({choices:[{message:{content:'Automated triage response'}}],usage:{prompt_tokens:20,completion_tokens:5}}))});await new Promise(resolve=>aiServer.listen(0,'127.0.0.1',resolve));
 process.env.KARUNI_SUPPORT_AI_ENABLED='true';process.env.KARUNI_SUPPORT_AI_MODEL='support-test-model';process.env.KARUNI_SUPPORT_AI_KEY='support-test-key';process.env.KARUNI_UPSTREAM_URL=`http://127.0.0.1:${aiServer.address().port}`;process.env.KARUNI_ALLOW_INSECURE_UPSTREAM='true';
 const createPayload={subject:'API failed',body:'Please inspect request state',category:'api',clientToken:'create:12345678'};
 const created=await call({path:'/api/business/ticket',method:'POST',actor:customer,payload:createPayload});assert.equal(created.code,201);
 const id=Number(created.value.id);
 const duplicateCreate=await call({path:'/api/business/ticket',method:'POST',actor:customer,payload:createPayload});assert.equal(Number(duplicateCreate.value.id),id);assert.equal(duplicateCreate.value.duplicate,true);
 const {runSupportWorkerOnceForTests}=await import('../support-services.mjs');await runSupportWorkerOnceForTests(db);await runSupportWorkerOnceForTests(db);
 assert.equal((await db.query("SELECT count(*) FROM support_ai_usage WHERE ticket_id=$1",[id])).rows[0].count,'1');assert.equal((await db.query("SELECT count(*) FROM control_ticket_messages WHERE ticket_id=$1 AND source='ai'",[id])).rows[0].count,'1');
 assert.equal((await call({path:`/api/business/ticket?id=${id}`,actor:other})).code,404,'other customer cannot read ticket');
 const firstReply=await call({path:'/api/business/ticket-reply',method:'POST',actor:customer,payload:{id,body:'Additional detail',clientToken:'reply:12345678'}});assert.equal(firstReply.code,200);
 const duplicateReply=await call({path:'/api/business/ticket-reply',method:'POST',actor:customer,payload:{id,body:'Additional detail',clientToken:'reply:12345678'}});assert.equal(duplicateReply.value.duplicate,true);
 for(const action of [{action:'note',body:'Internal only'},{action:'reply',body:'Public support answer'},{action:'update',priority:'urgent',category:'technical',status:'investigating',assignedTo:Number(admin.id)}]){const result=await call({path:'/api/business/ticket-action',method:'POST',actor:admin,payload:{id,...action,reason:'Regression test',password}});assert.equal(result.code,200,JSON.stringify(result))}
 const customerDetail=await call({path:`/api/business/ticket?id=${id}`,actor:customer});assert.equal(customerDetail.code,200);assert.equal(customerDetail.value.messages.some(x=>x.visibility==='private'),false);assert.equal(customerDetail.value.messages.some(x=>x.body==='Public support answer'),true);
 const adminDetail=await call({path:`/api/business/ticket?id=${id}`,actor:admin});assert.equal(adminDetail.value.messages.some(x=>x.body==='Internal only'&&x.visibility==='private'),true);
 const row=(await db.query('SELECT priority,category,assigned_to,note,first_human_response_at FROM control_tickets WHERE id=$1',[id])).rows[0];assert.equal(row.priority,'urgent');assert.equal(row.category,'technical');assert.equal(Number(row.assigned_to),Number(admin.id));assert.equal(row.note,'Public support answer');assert.ok(row.first_human_response_at);
 assert.ok(Number((await db.query('SELECT count(*) FROM support_notification_outbox WHERE ticket_id=$1',[id])).rows[0].count)>=3);
 assert.equal(Number((await db.query("SELECT count(*) FROM ledger WHERE uid=$1",[customer.id])).rows[0].count),0,'support and AI paths do not charge customer ledger');
 console.log('PASS support: additive migration, ownership, thread idempotency, private notes, reply, routing, outbox, AI isolation, zero billing');
}finally{if(aiServer)await new Promise(resolve=>aiServer.close(resolve));await support?.closeControlForTests();await db.end()}
