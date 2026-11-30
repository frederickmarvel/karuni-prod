from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parent
out=base.parent/'screenshots';out.mkdir(exist_ok=True)
def mount(page,live=False):
 import base64
 html=(base/'index.html').read_text()
 css=(base/'classic.css').read_text()
 html=html.replace('<link rel="stylesheet" href="classic.css">','<style>'+css+'</style>')
 for name in ('retro3d','arcade','classic'):
  html=html.replace(f'<script type="module" src="{name}.mjs"></script>','')
 html=html.replace('assets/mark.svg','data:image/svg+xml;base64,'+base64.b64encode((base/'assets/mark.svg').read_bytes()).decode())
 page.set_content(html)
 page.evaluate("""()=>{let store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v))}})}""")
 if live: page.evaluate("""()=>{location.hash='arcade';window.fetch=async p=>({ok:false,status:p.includes('admin')?403:404})}""")
 for name in ('retro3d','arcade','classic'):
  js=(base/f'{name}.mjs').read_text()
  if live: js=js.replace("const live=new URLSearchParams(location.search).get('mode')==='live';",'const live=true;')
  page.add_script_tag(content=js,type='module')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':1050});errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
 mount(page);page.wait_for_selector('karuni-network canvas');page.wait_for_timeout(250)
 assert page.evaluate('document.querySelector("karuni-network").t > 0')
 page.get_by_role('button',name='Pause motion').click();t=page.evaluate('document.querySelector("karuni-network").t');page.wait_for_timeout(200);assert page.evaluate('document.querySelector("karuni-network").t')==t
 page.screenshot(path=str(out/'home.png'),full_page=True)
 page.get_by_role('button',name='Play motion').click();page.wait_for_timeout(100);assert page.evaluate('document.querySelector("karuni-network").t')>t
 page.locator('#search').fill('does-not-exist');assert 'No records' in page.locator('#catalog-table').inner_text();page.locator('#search').fill('')
 page.locator('[data-page="arcade"]').click();page.wait_for_selector('karuni-arcade canvas');page.screenshot(path=str(out/'arcade.png'),full_page=True)
 page.get_by_role('button',name='Start game').click();page.keyboard.down('ArrowRight');page.wait_for_timeout(300);page.keyboard.up('ArrowRight');assert page.evaluate('document.querySelector("karuni-arcade").x')>250
 # inject deterministic falling objects to test scoring and collision paths
 page.evaluate('''()=>{let g=document.querySelector('karuni-arcade');g.objects=[{x:g.x,y:282,bad:false}];g.spawn=100}''');page.wait_for_timeout(90);assert page.locator('[data-score]').inner_text()=='0010'
 page.get_by_role('button',name='Pause',exact=True).click();assert 'PAUSED' in page.locator('.arcade-status').inner_text();page.get_by_role('button',name='Refresh').click();assert 'PAUSED' in page.locator('.arcade-status').inner_text();page.get_by_role('button',name='Resume').click();page.evaluate('''()=>{let g=document.querySelector('karuni-arcade');g.objects=Array.from({length:3},()=>({x:g.x,y:282,bad:true}));g.spawn=100}''');page.wait_for_timeout(90);assert 'GAME OVER' in page.locator('.arcade-status').inner_text();assert page.locator('[data-lives]').inner_text()=='0';assert page.evaluate('localStorage.getItem("karuni.arcade.best.v1")')=='10'
 page.get_by_role('button',name='Play again').click();assert page.locator('[data-score]').inner_text()=='0000';assert page.locator('[data-best]').inner_text()=='0010'
 page.get_by_role('button',name='Pause',exact=True).click()
 for name in ['dashboard','admin']:
  page.locator(f'[data-page="{name}"]').click();page.wait_for_selector('.ticker');assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.screenshot(path=str(out/(name+'.png')),full_page=True)
  if name=='admin':
   page.locator('[data-user]').first.click();assert 'recent usage sample' in page.locator('#user-detail').inner_text();assert page.locator('#user-detail .model-table tbody tr').count()>0
   page.locator('#user-detail [data-model-metric]').select_option('charge');assert 'Settled spend' in page.locator('#user-detail .model-ring').inner_text()
   page.screenshot(path=str(out/'admin-user.png'),full_page=True)
  else:
   page.locator('.chart button').last.click();assert 'requests' in page.locator('.chart-readout').inner_text()
   assert page.locator('.model-table tbody tr').count()==6
   assert len(set(page.locator('.model-bars .model-label i').evaluate_all('(els)=>els.map(x=>x.style.background)')))==6
   page.locator('[data-model-metric]').select_option('charge');assert '86,750' in page.locator('.model-ring').inner_text()
   page.locator('[data-model-metric]').select_option('requests');assert '1.3K' in page.locator('.model-ring').inner_text()
   page.locator('[data-model-metric]').select_option('tokens');page.locator('.model-table summary').first.click();assert page.locator('.model-extra').first.is_visible()
   page.locator('.model-table summary').first.click();page.locator('.model-analytics').screenshot(path=str(out/'model-usage.png'))
 page.set_viewport_size({'width':390,'height':844})
 for name in ['home','dashboard','admin','arcade']:
  page.locator(f'[data-page="{name}"]').click();page.wait_for_selector('karuni-arcade canvas' if name=='arcade' else '.ticker');assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),name;page.screenshot(path=str(out/(name+'-mobile.png')),full_page=True)
 reduced=b.new_page(reduced_motion='reduce');mount(reduced);reduced.wait_for_selector('karuni-network canvas');assert reduced.get_by_role('button',name='Play motion').is_visible();assert reduced.evaluate('document.querySelector("karuni-network").t')==0
 live=b.new_page();live.on('pageerror',lambda err:errors.append(str(err)));live.route('**/api/**',lambda route:route.fulfill(status=403 if 'admin' in route.request.url else 404,body='{}'));mount(live,True);live.wait_for_selector('karuni-arcade canvas');assert 'local free play' in live.locator('#status').inner_text();live.locator('[data-page="admin"]').click();live.wait_for_selector('.error');assert 'No demo data' in live.locator('.error').inner_text()
 # Live token-only rows must not imply requests, spend or successful completions.
 live.evaluate('''()=>{window.fetch=async p=>({ok:true,json:async()=>({ '/api/account':{email:'live@example.test'},'/api/usage':{summary:{requests:1,input:100,output:50,spend:1000,finished:1,successes:1},days:[],idrPerCredit:1},'/api/usage/balance':{effective:1000,held:0,pending:0},'/api/usage/tokens':{byModel:[{model:'kg/live-test',input:100,output:50}]},'/api/usage/by-key':[], '/api/usage/requests?page=1':{data:[]} }[p])})}''');live.locator('[data-page="dashboard"]').click();live.wait_for_selector('.model-table');assert live.locator('.model-table tbody td').nth(1).inner_text()=='—';assert live.locator('.model-table tbody td').nth(6).inner_text()=='—';live.locator('[data-model-metric]').select_option('charge');assert '—' in live.locator('.model-ring').inner_text()
 assert not errors,errors;b.close()
print('PASS: 3D motion/pause/reduced motion, game controls/scoring/collision/restart/local high score, desktop/mobile, dashboard/admin, model metric switching/colour differentiation/details, live missing-field handling, mocked live admin denial.')
