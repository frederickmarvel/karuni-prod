
/* Native Karuni Classic support. No automatic mounting or global DOM mutation. */
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
const button=(text,fn,primary=false)=>{const b=el('button',text,primary?'wk-primary':'');b.type='button';b.addEventListener('click',fn);return b};
const labels={open:'Open',investigating:'In progress',resolved:'Resolved',closed:'Closed'};
const stamp=v=>{const d=new Date(v);return v&&!Number.isNaN(d.valueOf())?d.toLocaleString():'Not recorded'};
const tag=v=>el('span',labels[v]||String(v||'Unknown'),'support-tag support-'+(Object.hasOwn(labels,v)?v:'unknown'));
function windowPanel(title){const box=el('section',undefined,'support-window');box.append(el('h2',title,'support-bar'));const body=el('div',undefined,'support-inside');box.append(body);return [box,body]}
export function mountSupport(host,api){
 host.className='wk-support';let tickets=[],announcements=[],serial=0,creating=false,selected=null,filter='all',loading=false;
 const feedback=el('p','','support-feedback');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
 const content=el('div');const toolbar=el('div',undefined,'wk-actions');
 const refresh=button('Refresh',()=>load());const create=button('+ Create support ticket',()=>{selected=null;showForm()},true);
 toolbar.append(create,refresh,button('Request logs',()=>location.hash='request-logs'),button('Transactions',()=>location.hash='transactions'),button('Documentation',()=>location.hash='documentation'));
 host.append(el('p','Manage support requests and get assistance with your Karuni account.'),toolbar,feedback,content);
 const alive=()=>host.isConnected;
 function showForm(){
  content.replaceChildren();const [box,body]=windowPanel('New support request');content.append(box);
  const form=el('form',undefined,'support-form');const fields={};
  for(const [name,title,max,kind] of [['subject','Subject',150,'input'],['body','Description',4000,'textarea']]){
   const l=el('label',title);const n=el(kind);n.name=name;n.required=true;n.maxLength=max;if(kind==='textarea')n.rows=6;l.append(n);form.append(l);fields[name]=n;
  }
  const help=el('p','Include the relevant transaction or request ID if applicable. Never include passwords, API keys or private keys.');form.append(help);
  const actions=el('div',undefined,'wk-actions'),submit=el('button','Submit ticket','wk-primary');submit.type='submit';
  actions.append(submit,button('Cancel',()=>render()));form.append(actions);body.append(form);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(creating)return;
   const subject=fields.subject.value.trim(),description=fields.body.value.trim();if(!subject||!description){feedback.textContent='Subject and description are required.';return}
   creating=true;submit.disabled=true;create.disabled=true;feedback.textContent='Submitting ticket…';
   try{const result=await api('business/ticket',{subject,body:description});if(!alive())return;selected=String(result.id);feedback.textContent='Ticket #'+result.id+' created.';await load(true)}
   catch(error){if(alive())feedback.textContent=error.message||'Ticket could not be created. Check your ticket list before retrying.'}
   finally{creating=false;submit.disabled=false;create.disabled=false}
  });fields.subject.focus();
 }
 function detail(t){
  selected=String(t.id);content.replaceChildren();const [box,body]=windowPanel('Support request #'+t.id);content.append(box);
  body.append(el('h3',t.subject),tag(t.status),el('p','Created: '+stamp(t.at)+' · Updated: '+stamp(t.updated_at)));
  const message=el('article',undefined,'support-message');message.append(el('h3','Your request'),el('p',t.body||'Request description unavailable.'));body.append(message);
  const reply=el('article',undefined,'support-message support-reply');reply.append(el('h3','Karuni Support'),el('p',t.note||'No support response yet.'));body.append(reply);
  body.append(el('p','Threaded replies are not available yet. The current ticket stores a single customer-visible support response.'),button('Back to tickets',()=>{selected=null;render()}));
 }
 function render(){
  if(!alive())return;content.replaceChildren();
  if(selected){const t=tickets.find(x=>String(x.id)===selected);if(t){detail(t);return}selected=null}
  if(announcements.length){const [box,body]=windowPanel('Announcements');for(const a of announcements)body.append(el('h3',a.title),el('p',a.body));content.append(box)}
  const metrics=el('div',undefined,'metrics');for(const [label,n] of [['Open',tickets.filter(t=>t.status==='open').length],['In progress',tickets.filter(t=>t.status==='investigating').length],['Resolved / closed',tickets.filter(t=>['resolved','closed'].includes(t.status)).length]]){const a=el('article');a.append(el('label',label),el('b',n));metrics.append(a)}content.append(metrics);
  const [box,body]=windowPanel('Your support tickets');content.append(box);body.append(el('p','Showing up to the 100 most recent tickets.'));
  const l=el('label','Filter status'),select=el('select');for(const [v,name] of [['all','All statuses'],...Object.entries(labels)])select.append(new Option(name,v));select.value=filter;l.append(select);body.append(l);
  select.addEventListener('change',()=>{filter=select.value;render();content.querySelector('select')?.focus()});
  const items=tickets.filter(t=>filter==='all'||t.status===filter);
  if(!items.length){body.append(el('p','No tickets match this view.','empty'));return}
  const wrap=el('div',undefined,'scrolltable support-table'),table=el('table'),head=table.insertRow();const headers=['Ticket','Subject','Status','Updated','Action'];for(const h of headers){const th=el('th',h);th.scope='col';head.append(th)}
  for(const t of items){const tr=table.insertRow();for(const [i,value] of ['#'+t.id,t.subject,tag(t.status),stamp(t.updated_at),button('Open',()=>detail(t))].entries()){const td=el('td');td.dataset.label=headers[i];td.append(value instanceof Node?value:String(value));tr.append(td)}}
  wrap.append(table);body.append(wrap);
 }
 async function load(keepFeedback=false){
  if(loading)return;loading=true;refresh.disabled=true;const id=++serial;if(!keepFeedback)feedback.textContent='Loading support requests…';
  try{const data=await api('business/public');if(!alive()||id!==serial)return;if(!Array.isArray(data.tickets)||!Array.isArray(data.announcements))throw Error('Unexpected support response.');tickets=data.tickets;announcements=data.announcements;render();if(!keepFeedback)feedback.textContent=''}
  catch(e){if(alive())feedback.textContent=e.message||'Support unavailable. Try refreshing.'}
  finally{loading=false;refresh.disabled=false}
 }
 load();
}
