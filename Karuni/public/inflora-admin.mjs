const root = document.getElementById('inflora-admin-root');
const rpc = async (path = '', payload, method = 'POST') => {
  const response = await fetch('/api/admin/promotions' + path, payload === undefined ? {} : {
    method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
  });
  const body = await response.json();
  if (!response.ok) throw Error(body.error?.message || 'Promotion request failed');
  return body;
};
function el(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  if (className) node.className = className;
  return node;
}
const idr = value => 'Rp' + Number(value).toLocaleString('id-ID');
const date = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short'});
const actions = el('div', null, 'promo-actions');
const message = el('p');
message.setAttribute('role', 'status');
function button(label, run) {
  const b = el('button', label);
  b.type = 'button';
  b.onclick = async () => {
    b.disabled = true;
    message.textContent = '';
    try { await run(); }
    catch (error) { message.textContent = error.message; }
    finally { b.disabled = false; }
  };
  return b;
}
function field(label, type, value, choices) {
  const wrapper = el('label', label);
  const input = el(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  if (choices) for (const [key, caption] of Object.entries(choices)) {
    const option = el('option', caption); option.value = key; input.append(option);
  }
  else if (type !== 'textarea') input.type = type;
  if (type === 'checkbox') input.checked = value;
  else input.value = value ?? '';
  wrapper.append(input);
  return {wrapper, input};
}
function windowPanel(title) {
  const section = el('section', null, 'promo-window');
  section.append(el('h3', title, 'promo-bar'));
  return section;
}
function grid(parent, className = 'promo-fields') {
  const host = el('div', null, className);
  parent.append(host);
  return host;
}
function table(headers, rows) {
  const wrap = el('div', null, 'scroll');
  const table = el('table');
  const head = table.createTHead().insertRow();
  headers.forEach(header => head.append(el('th', header)));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach(cell => tr.append(el('td', cell)));
  }
  wrap.append(table);
  return wrap;
}
const pane = el('div'), selector = field('Campaign', 'select', '', {});
let current;
root.replaceChildren(selector.wrapper, pane, message);
async function load(id) {
  const rows = await rpc();
  selector.input.replaceChildren();
  for (const row of rows) {
    const option = el('option', row.config.name + ' · ' + row.effectiveStatus);
    option.value = row.id;
    selector.input.append(option);
  }
  const create = el('option', 'New campaign'); create.value = 'new'; selector.input.append(create);
  if (id) selector.input.value = id;
  current = rows.find(row => String(row.id) === selector.input.value);
  editor();
}
selector.input.onchange = () => load(selector.input.value).catch(error => { message.textContent = error.message; });
document.querySelector('[data-tab="promotions-admin"]').addEventListener('click', () => {
  if (!pane.children.length) load().catch(error => { message.textContent = error.message; });
});
function editor() {
  pane.replaceChildren();
  const row = current, c = row?.config ?? {methods: ['qris','crypto'], audience: 'all', match: 'exact',
    visible: true, landing: true, pricing: true, topup: true, priority: 0, tiers: []};
  const columns = grid(pane, 'promo-admin');
  const config = windowPanel('Campaign settings and bonus tiers');
  const settings = grid(config);
  const fields = {};
  const add = (key, label, type, value = c[key], choices) => {
    const {wrapper,input} = field(label,type,value,choices);
    fields[key] = input;
    settings.append(wrapper);
    return input;
  };
  add('name','Campaign name','text');
  add('code','Campaign code','text');
  add('description','Public description','textarea');
  add('internalDescription','Internal description','textarea');
  const local = value => value ? new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0,16) : '';
  add('starts','Starts (Jakarta)','datetime-local',local(c.starts));
  add('ends','Ends (Jakarta)','datetime-local',local(c.ends));
  add('match','Tier matching','select',c.match,{exact:'Exact amount',threshold:'Minimum threshold'});
  add('audience','Audience','select',c.audience,{all:'All users',first:'First deposit',returning:'Returning users',selected:'Selected users'});
  add('selectedUsers','Selected account IDs (comma-separated)','text',c.selectedUsers?.join(',') ?? '');
  const limits = {priority:'Priority',cap:'Bonus cap (IDR)',minimum:'Minimum deposit (IDR)',maximum:'Maximum deposit (IDR)',
    perUser:'Redemptions per user',perUserBonus:'Bonus cap per user (IDR)',totalLimit:'Total redemptions',budget:'Bonus budget (IDR)',creditExpiryDays:'Credit expiration (days, optional)'};
  for (const [key,label] of Object.entries(limits)) add(key,label,'number');
  for (const [key,label] of Object.entries({visible:'Publish offer',landing:'Show on landing page',pricing:'Show on pricing page',
    topup:'Show top-up presets',referralCompatible:'Allow with referral commission'})) {
    add(key,label,'checkbox',key === 'pricing' ? c.pricing ?? c.landing : c[key]);
  }
  add('qris','QRIS','checkbox',c.methods.includes('qris'));
  add('crypto','Cryptocurrency','checkbox',c.methods.includes('crypto'));
  const tierHost = el('div'), tierReaders = new Map();
  function tier(t = {}) {
    const item = el('div',null,'promo-editor-row');
    const a = field('Deposit (IDR)','number',t.amount);
    const mode = field('Bonus type','select',t.fixed == null ? 'bps' : 'fixed',{bps:'Percentage (basis points)',fixed:'Fixed (IDR)'});
    const value = field('Bonus value','number',t.fixed ?? t.bps);
    const featured = field('Featured','checkbox',t.featured);
    item.append(a.wrapper,mode.wrapper,value.wrapper,featured.wrapper,button('Remove',() => {
      tierReaders.delete(item); item.remove();
    }));
    tierReaders.set(item, () => ({amount:Number(a.input.value),bps:mode.input.value==='bps'?Number(value.input.value):null,
      fixed:mode.input.value==='fixed'?Number(value.input.value):null, featured:featured.input.checked}));
    tierHost.append(item);
  }
  for (const t of c.tiers) tier(t);
  config.append(el('h4','Deposit schedule'),tierHost,button('Add tier',() => tier()));
  const value = key => fields[key].value;
  function read() {
    const payload = {type:'TOPUP_BONUS',name:value('name'),code:value('code'),description:value('description'),
      internalDescription:value('internalDescription'),match:value('match'),audience:value('audience'),
      selectedUsers:value('selectedUsers').split(',').map(x=>x.trim()).filter(Boolean).map(Number),
      methods:['qris','crypto'].filter(key=>fields[key].checked),tiers:[...tierReaders.values()].map(fn=>fn())};
    for (const key of Object.keys(limits)) payload[key] = value(key) ? Number(value(key)) : null;
    for (const key of ['starts','ends']) payload[key] = value(key) ? value(key) + '+07:00' : null;
    for (const key of ['visible','landing','pricing','topup','referralCompatible']) payload[key] = fields[key].checked;
    return payload;
  }
  const password = field('Confirm password','password');
  password.input.autocomplete = 'current-password';
  const reason = field('Reason for change','text');
  config.append(password.wrapper, reason.wrapper, actions);
  actions.replaceChildren();
  function mutate(label, action, extra) {
    actions.append(button(label, async () => {
      const auth = {password:password.input.value,reason:reason.input.value,version:row?.version};
      password.input.value = '';
      if (!auth.password || !auth.reason.trim()) throw Error('Enter your password and a reason.');
      const path = row ? '/' + row.id + (action === 'edit' ? '' : '/' + action) : '';
      const result = await rpc(path,{...auth,...extra?.()}, action==='edit'?'PATCH':'POST');
      await load(result.id);
      message.textContent = result.config.name + ' · ' + result.status + ' · revision ' + result.version;
    }));
  }
  mutate(row?'Save configuration':'Create draft',row?'edit':'create',()=>({config:read()}));
  if (row) {
    for (const action of ['schedule','activate','pause','archive']) mutate(action[0].toUpperCase()+action.slice(1),action);
    const copyName=field('Duplicate name','text'),copyCode=field('Duplicate code','text');
    config.append(copyName.wrapper,copyCode.wrapper);
    mutate('Duplicate as draft','duplicate',()=>({config:{name:copyName.input.value,code:copyCode.input.value}}));
  }
  const simulator = windowPanel('Profitability simulator · Admin only');
  simulator.append(el('p','Planning estimates in IDR. Use a percentage of utilized credit or enter a hypothetical upstream cost per million tokens.'));
  const inputs=grid(simulator), outputs=el('div');
  const assumptions = {};
  for(const [key,label,defaultValue] of [
    ['hppBps','HPP (%)',2.91],['feeBps','Gateway fee (%)',1],['fixedFee','Fixed fee (IDR)',0],
    ['utilizationBps','Credit utilization (%)',100],['targetBps','Target margin (%)',30],['additionalCosts','Additional costs (IDR)',0]
  ]) {
    const f=field(label,'number',defaultValue);f.input.step=key.endsWith('Bps')?'.01':'1';
    inputs.append(f.wrapper);
    assumptions[key]=f.input;
  }
  const tokenCost = field('Assumed upstream cost per million tokens (IDR)', 'number');
  tokenCost.input.placeholder = '100';
  const tokenVolume = field('Expected tokens per Rp100,000 utilized credit', 'number', 1000000);
  inputs.append(tokenCost.wrapper, tokenVolume.wrapper);
  simulator.append(button('Preview and simulate',async()=>{
    const draft=read();
    const values = Object.fromEntries(Object.entries(assumptions)
      .map(([key,input])=>[key,key.endsWith('Bps')?Math.round(Number(input.value)*100):Number(input.value)]));
    values.tokenCostIdrPerMillion = tokenCost.input.value === '' ? null : Number(tokenCost.input.value);
    values.tokensPer100kCredit = Number(tokenVolume.input.value);
    const data=await rpc('/simulate',{config:draft,assumptions:values});
    const preview=el('section',null,'promo-ticket');
    preview.append(el('h4',draft.name),el('p',draft.description));
    const cards=grid(preview,'promo-cards');
    for(const entry of data.filter(row=>row.bonusIdr>0)){
      const card=el('article',null,'promo-card');
      card.append(el('h4',idr(entry.amount)),el('strong','+'+idr(entry.bonusIdr)),
        el('p',idr(entry.amount+entry.bonusIdr)+' total credit'));
      cards.append(card);
    }
    outputs.replaceChildren(preview,table(['Cash','Bonus','Credit','Est. HPP','Fee','Est. contribution','Est. margin'],
      data.map(t=>[idr(t.amount),idr(t.bonusIdr),idr(t.amount+t.bonusIdr),idr(t.hpp),idr(t.fee),idr(t.contribution),
        t.margin.toFixed(2)+'%'+(t.belowTarget?' · below target':'')])));
  }),outputs);
  columns.append(config,simulator);
  if (row) analytics(row.id);
}

function analytics(id) {
  const panel = windowPanel('Campaign analytics and audit history');
  const from=field('From (Jakarta)','date'),to=field('Before (Jakarta)','date');
  const result=el('div'),history=el('div'), link=el('a','Export CSV');
  link.hidden=true;
  panel.append(from.wrapper,to.wrapper,button('Load analytics',async()=>{
    const params=new URLSearchParams();
    if(from.input.value)params.set('from',from.input.value);
    if(to.input.value)params.set('to',to.input.value);
    const path='/'+id+'/analytics?'+params;
    const data=await rpc(path);
    params.set('format','csv');
    link.href='/api/admin/promotions/'+id+'/analytics?'+params;
    link.hidden=false;
    result.replaceChildren(table(['Deposits','Redemptions','Unique users','First deposits','Returning',
      'Average deposit','Bonus issued','Remaining budget','Est. contribution','Est. margin'],[[idr(data.depositIdr),data.redemptions,data.uniqueUsers,
      data.firstDeposits,data.returning,idr(data.averageDepositIdr),idr(data.bonusIdr),
      data.remainingBudgetIdr===null?'Unlimited':idr(data.remainingBudgetIdr),idr(data.estimatedContributionIdr),
      data.estimatedMargin===null?'—':data.estimatedMargin.toFixed(2)+'%']]),
      el('p','Contribution estimates use the default simulator assumptions.'),
      table(['Wallet credits available','Wallet credits consumed','Wallet credits on hold'],
        [[data.outstandingMicrocredits/1e6,data.consumedMicrocredits/1e6,data.heldMicrocredits/1e6]]),
      table(['Tier','Redemptions'],data.byTier.map(r=>[idr(r.value),r.count])),
      table(['Method','Redemptions'],data.byMethod.map(r=>[r.value,r.count])),
      table(['Settled (Jakarta)','Tier','Method','Deposit','Bonus'],data.rows.map(r=>
        [date.format(new Date(r.settled_at)),idr(r.tier),r.method,idr(r.amount_idr),idr(r.bonus_idr)])));
  }),link,result,button('Load revision history',async()=>{
    const rows=await rpc('/'+id+'/history');
    history.replaceChildren(table(['Revision','Status','Actor ID','Reason','Time (Jakarta)'],rows.map(r=>
      [r.version,r.status,r.actor,r.reason,date.format(new Date(r.created_at))])));
  }),history);
  const refund=windowPanel('Record a verified QRIS refund');
  const reference=field('QRIS payment reference','text');
  const reason=field('Refund evidence or reference','text');
  const password=field('Confirm password','password');
  password.input.autocomplete='current-password';
  refund.append(reference.wrapper,reason.wrapper,password.wrapper,button('Reverse refunded deposit',async()=>{
    const payload={reference:reference.input.value.trim(),reason:reason.input.value,password:password.input.value};
    password.input.value='';
    const result=await rpc('/refund',payload);
    message.textContent=result.applied?'Refund reversal recorded.':'Refund already reversed.';
  }));
  pane.append(panel,refund);
}
