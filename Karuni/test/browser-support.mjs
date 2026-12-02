import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright';

const publicDir=path.resolve(import.meta.dirname,'../public');
const customerHtml=`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/workspace.css"><style>body.wk{display:block}main{max-width:1440px;margin:auto;padding:8px}</style><body class="wk"><main><h1>Support</h1><div id="support"></div></main><script type="module">import {mountSupport} from '/customer-support.js';const fixture={id:41,uid:7,subject:'A very long API request title that must wrap safely without expanding the viewport',status:'open',category:'api',priority:'high',at:new Date().toISOString(),updated_at:new Date().toISOString(),customer_unread:true,message_count:2,messages:[{id:1,author_role:'customer',visibility:'public',source:'web',body:'Long customer message '.repeat(80),at:new Date().toISOString()},{id:2,author_role:'admin',visibility:'public',source:'web',body:'Support response '.repeat(40),at:new Date().toISOString()}],diagnostics:{request:{id:'request-with-a-long-identifier',state:'review',termination_reason:'upstream_timeout'}}};const api=async(path,data)=>{if(path==='business/public')return {announcements:[{title:'Service notice',body:'Verified information only.'}],tickets:[fixture],notifications:[],switches:{}};if(path.startsWith('business/ticket?'))return fixture;if(path==='business/ticket')return {id:42};return {ok:true}};mountSupport(document.querySelector('#support'),api)</script>`;
const adminHtml=`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/admin.css"><body><main><div id="business-root"></div><p id="status"></p></main><script type="module" src="/control-ui.js"></script>`;
const server=http.createServer((request,response)=>{const url=new URL(request.url,'http://local');if(url.pathname==='/customer'){response.writeHead(200,{'Content-Type':'text/html'});return response.end(customerHtml)}if(url.pathname==='/admin-harness'){response.writeHead(200,{'Content-Type':'text/html'});return response.end(adminHtml)}const file=path.join(publicDir,path.basename(url.pathname));if(['/workspace.css','/customer-support.js','/admin.css','/control-ui.js'].includes(url.pathname)&&fs.existsSync(file)){response.writeHead(200,{'Content-Type':url.pathname.endsWith('.css')?'text/css':'text/javascript'});return response.end(fs.readFileSync(file))}response.writeHead(404);response.end()});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const ticket={id:41,uid:7,subject:'Long admin queue title '.repeat(8),status:'open',category:'technical',priority:'urgent',assigned_to:null,at:new Date().toISOString(),updated_at:new Date().toISOString(),admin_unread:true,messages:[{author_role:'customer',visibility:'public',source:'web',body:'Customer detail '.repeat(80),at:new Date().toISOString()},{author_role:'admin',visibility:'private',source:'web',body:'Private note',at:new Date().toISOString()}],diagnostics:{payment:{reference:'krq_test',status:'pending'}}};
const adminState={overview:{users:1},switches:{},referral:{rate_bps:1000},stock:[],expenses:[],tickets:[ticket],admins:[{id:9,email:'admin@example.invalid'}],announcements:[],history:[],modelCosts:[],daily:[],topModels:[],topUsers:[],capabilities:{supportAi:'disabled'}};
let browser;
test.after(async()=>{await browser?.close();server.close();await once(server,'close')});

test('Classic support remains usable without horizontal overflow at supported viewports',async()=>{
 browser=await chromium.launch({headless:true});
 for(const width of [320,375,390,430,768,900,1024,1440]){const page=await browser.newPage({viewport:{width,height:850}});await page.goto(base+'/customer');await page.getByRole('button',{name:'Open'}).click();await page.getByLabel('Reply').fill('Keyboard reply');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,`customer overflow at ${width}px`);assert.equal(await page.getByText('Linked diagnostics').isVisible(),true);await page.close()}
});

test('Classic admin ticket queue wraps and keeps private-note controls reachable',async()=>{
 const page=await browser.newPage({viewport:{width:320,height:900}});await page.route('**/api/business/**',async route=>{const url=new URL(route.request().url());const value=url.pathname.endsWith('/state')?adminState:url.pathname.endsWith('/ticket')?ticket:{ok:true};await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)})});await page.goto(base+'/admin-harness');await page.locator('.classic-support-admin > summary').click();await page.locator('.classic-support-queue button').click();await page.getByText('Add private note').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.equal(await page.getByLabel('Private note').isVisible(),true);await page.close()
});
