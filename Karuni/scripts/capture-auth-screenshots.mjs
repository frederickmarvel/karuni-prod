import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const origin=process.env.KARUNI_CAPTURE_ORIGIN||'http://127.0.0.1:18787';
const executablePath=process.env.KARUNI_BROWSER_PATH;
if(!executablePath)throw new Error('KARUNI_BROWSER_PATH is required');
const output=path.resolve(process.env.KARUNI_CAPTURE_OUTPUT||'artifacts/auth');
fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
const widths=[320,375,390,430,768,1024,1440],pages=['login','register'],results=[];
try{
  for(const pageName of pages){
    for(const width of widths){
      const page=await browser.newPage({viewport:{width,height:width<=430?844:1000},deviceScaleFactor:1,isMobile:width<=430,hasTouch:width<=430});
      await page.goto(`${origin}/${pageName}${pageName==='register'?'?invite=QA-CODE':''}`,{waitUntil:'networkidle'});
      await page.locator('#karuni-loading').waitFor({state:'detached',timeout:6000}).catch(()=>{});
      const metrics=await page.evaluate(()=>({
        overflow:document.documentElement.scrollWidth-window.innerWidth,
        inputFonts:[...document.querySelectorAll('input')].map(node=>Number.parseFloat(getComputedStyle(node).fontSize)),
        smallTargets:[...document.querySelectorAll('a,button')].map(node=>{const box=node.getBoundingClientRect();return {label:(node.textContent||node.getAttribute('aria-label')||'').trim(),width:box.width,height:box.height}}).filter(item=>item.width>0&&item.height>0&&(item.width<44||item.height<44))
      }));
      assert(metrics.overflow<=0,`${pageName} ${width}px overflows by ${metrics.overflow}px`);
      if(width<=430)assert(metrics.inputFonts.every(size=>size>=16),`${pageName} ${width}px has an input below 16px`);
      assert(metrics.smallTargets.length===0,`${pageName} ${width}px has small targets: ${JSON.stringify(metrics.smallTargets)}`);
      results.push({page:pageName,width,...metrics});
      if(width===390||width===1440)await page.screenshot({path:path.join(output,`${pageName}-${width===390?'mobile':'desktop'}.png`),fullPage:true});
      await page.close();
    }
  }
}finally{
  await browser.close();
}
console.log(JSON.stringify({ok:true,viewports:results.map(({page,width})=>({page,width})),output},null,2));

function assert(value,message){if(!value)throw new Error(message)}
