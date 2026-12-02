import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const freePort=async()=>{const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));return port};

test('dedicated customer auth pages preserve redirects and email auth behavior',async t=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'karuni-auth-')),db=path.join(directory,'test.sqlite'),port=await freePort(),origin=`http://127.0.0.1:${port}`;
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const child=spawn(process.execPath,['server.mjs'],{cwd:path.resolve(import.meta.dirname,'..'),env:{...process.env,PORT:String(port),KARUNI_ORIGIN:origin,KARUNI_DB:db,KARUNI_REGISTRATION:'open',KARUNI_GOOGLE_CLIENT_ID:'',GOOGLE_ADS_ID:'AW-123456789',GOOGLE_ADS_TOPUP_LABEL:'repeat_label',GOOGLE_ADS_FIRST_TOPUP_LABEL:'first_label',GOOGLE_ADS_SIGNUP_LABEL:'signup_label',GOOGLE_ANALYTICS_ID:'G-ABCDEF12'}});
  let stderr='';child.stderr.on('data',chunk=>stderr+=chunk);t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL')});
  for(let i=0;i<80;i++){try{if((await fetch(origin+'/health')).ok)break}catch{}await new Promise(resolve=>setTimeout(resolve,20));if(i===79)throw new Error('test server failed to start: '+stderr)}

  const dashboard=await fetch(origin+'/dashboard',{redirect:'manual'});assert.equal(dashboard.status,302);assert.equal(dashboard.headers.get('location'),'/login');
  const referral=await fetch(origin+'/dashboard?invite=AGENT42',{redirect:'manual'});assert.equal(referral.status,302);assert.equal(referral.headers.get('location'),'/register?invite=AGENT42');
  const legacy=await fetch(origin+'/google-login?invite=AGENT42',{redirect:'manual'});assert.equal(legacy.status,302);assert.equal(legacy.headers.get('location'),'/register?invite=AGENT42');
  for(const [route,title] of [['/','Karuni AI — One API. Every Model.'],['/models','AI Models and API Pricing — Karuni AI'],['/docs','Karuni AI API Documentation — Quick Start'],['/arcade','Token Runner — Karuni Arcade']]){const response=await fetch(origin+route),html=await response.text();assert.equal(response.status,200);assert.match(html,new RegExp(`<title>${title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}</title>`));assert.match(html,new RegExp(`<link rel="canonical" href="https://karuni.app${route==='/'?'':route}">`));assert.match(html,/property="og:image"/);if(route==='/')assert.match(html,/application\/ld\+json/)}
  const robots=await (await fetch(origin+'/robots.txt')).text();assert.match(robots,/Disallow: \/dashboard/);assert.match(robots,/Sitemap: https:\/\/karuni\.app\/sitemap\.xml/);
  const map=await (await fetch(origin+'/sitemap.xml')).text();assert.match(map,/<loc>https:\/\/karuni\.app\/models<\/loc>/);assert.doesNotMatch(map,/dashboard|login|admin/);
  const missing=await fetch(origin+'/definitely-missing');assert.equal(missing.status,404);
  const config=await (await fetch(origin+'/api/marketing/config')).json();assert.deepEqual(config,{adsId:'AW-123456789',topupLabel:'repeat_label',firstTopupLabel:'first_label',signupLabel:'signup_label',analyticsId:'G-ABCDEF12',tagId:'G-ABCDEF12',enabled:true});
  const loginResponse=await fetch(origin+'/login'),loginPage=await loginResponse.text();assert.match(loginPage,/data-mode="login"/);assert.doesNotMatch(loginPage,/Confirm password|Referral code/);assert.match(loginPage,/name="robots" content="noindex,nofollow,noarchive"/);assert.equal(loginResponse.headers.get('x-robots-tag'),'noindex, nofollow, noarchive');
  const registerPage=await (await fetch(origin+'/register?invite=AGENT42')).text();assert.match(registerPage,/data-mode="register"/);assert.match(registerPage,/Confirm password/);assert.match(registerPage,/Referral code/);

  const post=(endpoint,body,cookie)=>fetch(origin+endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
  const weak=await post('/api/register',{email:'person@example.invalid',password:'short'});assert.equal(weak.status,400);
  const created=await post('/api/register',{email:'person@example.invalid',password:'correct horse battery staple',attribution:{gclid:'valid-click.123',unexpected:'ignored'}});assert.equal(created.status,200);const cookie=created.headers.get('set-cookie').split(';',1)[0];
  const events=await (await fetch(origin+'/api/marketing/events',{headers:{Cookie:cookie}})).json();assert.deepEqual(events.events.map(x=>x.kind),['signup']);
  const ack=await post('/api/marketing/events/ack',{ids:events.events.map(x=>x.id)},cookie);assert.equal(ack.status,200);assert.deepEqual((await (await fetch(origin+'/api/marketing/events',{headers:{Cookie:cookie}})).json()).events,[]);
  const duplicate=await post('/api/register',{email:'person@example.invalid',password:'correct horse battery staple'});assert.equal(duplicate.status,409);
  const authenticated=await fetch(origin+'/login',{headers:{Cookie:cookie},redirect:'manual'});assert.equal(authenticated.status,302);assert.equal(authenticated.headers.get('location'),'/dashboard');
  const logout=await post('/api/logout',{},cookie);assert.equal(logout.status,200);
  const wrong=await post('/api/login',{email:'person@example.invalid',password:'incorrect password value'});assert.equal(wrong.status,401);
  const signedIn=await post('/api/login',{email:'person@example.invalid',password:'correct horse battery staple'});assert.equal(signedIn.status,200);assert.match(signedIn.headers.get('set-cookie'),/^karuni_session=[0-9a-f]{64}/);

  child.kill('SIGTERM');await once(child,'exit');assert.equal(child.exitCode,0,stderr);
});
