import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {store} from '../postgres/store.mjs';

const base = process.env.KARUNI_PROMOTION_TEST_ORIGIN;
const database = process.env.KARUNI_POSTGRES_URL;
const email = process.env.KARUNI_PROMOTION_TEST_ADMIN;
const password = process.env.KARUNI_PROMOTION_TEST_PASSWORD;
const widths = [320,375,390,430,768,1024,1440,1920];
const screenshotDir = process.env.KARUNI_PROMOTION_SCREENSHOTS;
async function capture(page, name, width=1440) {
  if (!screenshotDir) return;
  await mkdir(screenshotDir, {recursive:true});
  await page.setViewportSize({width,height:960});
  await page.locator('#karuni-loading').waitFor({state:'detached'});
  await page.screenshot({path:screenshotDir+'/'+name+'.png', animations:'disabled'});
}
const checked = async (page, width, label) => {
  await page.setViewportSize({width,height:900});
  const actual = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(actual <= width, label + ' overflows at ' + width + 'px (' + actual + ')');
};

test('Inflora landing, administrator and workspace against the test application', {
  skip: !base || !database || !email || !password, timeout: 90000
}, async () => {
  assert.ok(base.startsWith('http://127.0.0.1:'));
  const s = await store(database);
  const browser = await chromium.launch();
  try {
    const account = await s.login(email);
    assert.ok(account);
    const adminId = account.id;
    const userId = await s.user(randomUUID()+'@example.invalid','test-only-password');
    const outsider = await browser.newContext();
    assert.equal((await outsider.request.get(base+'/api/admin/promotions')).status(),401);
    assert.equal((await outsider.request.get(base+'/inflora-admin.mjs')).status(),403);
    assert.equal((await outsider.request.get(base+'/frontend/promotions.html')).status(),404);
    const promotionList = () => outsider.request.get(base+'/api/public/promotions').then(r=>r.json());
    assert.deepEqual(await promotionList(), []);
    const admin = await browser.newContext();
    const customer = await browser.newContext();
    for (const [context, id] of [[admin,adminId],[customer,userId]]) {
      await context.addCookies([{name:'karuni_session',value:await s.session(id),url:base}]);
    }
    assert.equal((await customer.request.get(base+'/api/admin/promotions')).status(),403);
    assert.equal((await customer.request.post(base+'/api/admin/promotions/simulate',{
      headers:{origin:base},data:{}
    })).status(),403);
    await s.sync(['inflora-pricing-test']);
    await s.model({id:'inflora-pricing-test',source:'inflora-pricing-test',name:'Pricing test model',family:'Browser fixture',
      description:'Isolated pricing fixture',enabled:1,input:400000000,output:800000000,maxIn:32000,maxOut:2000});
    const adminPage = await admin.newPage();
    await adminPage.goto(base+'/admin');
    await adminPage.getByRole('button',{name:'Promotions',exact:true}).click();
    const adminPanel = adminPage.locator('#promotions-admin');
    await adminPanel.getByLabel('Campaign name').waitFor();
    assert.equal(await adminPanel.getByLabel('Campaign name').inputValue(),'Inflora Launch Bonus');
    assert.equal(await adminPanel.getByLabel('Deposit (IDR)',{exact:true}).count(),7);
    await adminPanel.getByRole('button',{name:'Preview and simulate'}).click();
    await adminPanel.getByText('Rp955.080',{exact:true}).waitFor();
    for (const width of widths) await checked(adminPage,width,'Admin editor');
    await adminPanel.getByLabel('Confirm password',{exact:true}).first().fill(password);
    await adminPanel.getByLabel('Reason for change').fill('Isolated browser fixture activation');
    await adminPanel.getByRole('button',{name:'Activate',exact:true}).click();
    await adminPanel.getByText('Inflora Launch Bonus · active · revision 2',{exact:true}).waitFor();
    const publicData = await promotionList();
    assert.equal(publicData[0].packages.length,7);
    assert.equal(Object.hasOwn(publicData[0],'budget'),false);
    const landing = await outsider.newPage();
    await landing.goto(base+'/');
    await landing.getByRole('heading',{name:/up to 20% extra AI credits/i}).waitFor();
    await landing.getByRole('heading',{name:'Pricing test model',exact:true}).waitFor();
    await landing.locator('#inflora-price-tier').selectOption({label:'Inflora Launch Bonus · Rp1.000.000'});
    await landing.getByText('Effective cost Rp833,33 / million tokens',{exact:true}).waitFor();
    for (const width of widths) await checked(landing,width,'Landing');
    await capture(landing,'landing');
    await capture(adminPage,'admin-campaign');
    const pricing = await outsider.newPage({reducedMotion:'reduce'});
    await pricing.goto(base+'/pricing');
    await pricing.getByRole('cell',{name:/Pricing test model/}).waitFor();
    await pricing.getByText('Rp833,3333 effective',{exact:true}).waitFor();
    assert.equal(await pricing.locator('link[rel=canonical]').getAttribute('href'),'https://karuni.app/pricing');
    for (const width of widths) await checked(pricing,width,'Pricing');
    await capture(pricing,'pricing');
    await capture(pricing,'pricing-mobile',390);
    const selected = landing.locator('#promotions a').nth(4);
    const destination = await selected.getAttribute('href');
    assert.equal(destination,'/dashboard?deposit=250000#top-up');
    await selected.focus();
    await selected.press('Enter');
    await landing.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('deposit')==='250000');
    await landing.locator('#switch-auth').click();
    await landing.waitForURL(url=>url.pathname==='/register'&&url.searchParams.get('deposit')==='250000');
    await landing.locator('#email').fill(randomUUID()+'@example.invalid');
    await landing.locator('#password').fill('browser-registration-password');
    await landing.locator('#confirm-password').fill('browser-registration-password');
    await landing.locator('#submit').click();
    await landing.waitForURL(url=>url.pathname==='/dashboard'&&url.searchParams.get('deposit')==='250000'&&url.hash==='#top-up');
    const checkout = await customer.newPage();
    await checkout.goto(base+destination);
    await checkout.getByText('Rp 280,000',{exact:true}).waitFor();
    assert.equal(await checkout.getByLabel('Amount to credit (IDR)').inputValue(),'250000');
    assert.equal(await checkout.getByText('Rp 30,000',{exact:true}).isVisible(),true);
    for (const width of widths) await checked(checkout,width,'Top-up');
    await capture(checkout,'top-up');
    await checkout.getByLabel('Amount to credit (IDR)').fill('275000');
    await checkout.getByText('No bonus for this amount and method',{exact:true}).waitFor();
    await adminPanel.getByLabel('Confirm password',{exact:true}).first().fill(password);
    await adminPanel.getByLabel('Reason for change').fill('Pause isolated fixture');
    await adminPanel.getByRole('button',{name:'Pause',exact:true}).click();
    await adminPanel.getByText('Inflora Launch Bonus · paused · revision 3',{exact:true}).waitFor();
    assert.deepEqual(await promotionList(), []);
    await pricing.reload();
    await pricing.getByRole('cell',{name:/Pricing test model/}).waitFor();
    assert.equal(await pricing.locator('#offers').isVisible(),false);
    await pricing.route('**/api/public/pricing',route=>route.fulfill({json:{idrPerCredit:2.5,models:[]}}));
    await pricing.reload();
    await pricing.getByText('No published models are available.').waitFor();
    await pricing.unroute('**/api/public/pricing');
    await pricing.route('**/api/public/pricing',route=>route.fulfill({status:503}));
    await pricing.reload();
    await pricing.getByText('Published pricing is temporarily unavailable. Reload to retry.').waitFor();
  } finally {
    await browser.close();
    await s.close();
  }
});
