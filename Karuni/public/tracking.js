'use strict';
(()=>{
 const COOKIE='karuni_consent',CLICK_IDS=['gclid','gbraid','wbraid'],EVENTS=new Set(['signup','first_api_key','first_api_call','checkout','first_topup','repeat_topup']);
 const cookie=name=>document.cookie.split('; ').find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
 const consent=()=>cookie(COOKIE);
 const setConsent=value=>{document.cookie=`${COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`};
 const validId=value=>typeof value==='string'&&/^[A-Za-z0-9._~-]{1,200}$/.test(value);
 const readQuery=()=>{const q=new URLSearchParams(location.search),out={};for(const key of CLICK_IDS){const value=q.get(key);if(validId(value))out[key]=value}return out};
 const readStored=()=>{try{return JSON.parse(localStorage.getItem('karuni_attribution')||'{}')}catch{return {}}};
 let transient={...readStored(),...readQuery()};
 const attribution=()=>consent()==='granted'?{...readStored(),...transient}:{};
 window.KaruniTracking={attribution,flush:()=>flush()};
 window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){dataLayer.push(arguments)};
 gtag('consent','default',{ad_storage:'denied',analytics_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',wait_for_update:500});
 let config=null,tagLoaded=false;
 async function getConfig(){if(config)return config;const response=await fetch('/api/marketing/config',{credentials:'same-origin'});if(!response.ok)throw Error('tracking unavailable');config=await response.json();return config}
 function loadTag(){if(tagLoaded||!config?.tagId)return;tagLoaded=true;const script=document.createElement('script');script.async=true;script.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(config.tagId);document.head.append(script);if(config.analyticsId)gtag('config',config.analyticsId,{send_page_view:true});if(config.adsId)gtag('config',config.adsId)}
 async function persistAttribution(){const data=attribution();if(!Object.keys(data).length)return;try{await fetch('/api/marketing/attribution',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})}catch{}}
 function destination(event){if(event.kind==='signup'&&config.signupLabel)return `${config.adsId}/${config.signupLabel}`;if(event.kind==='first_topup'&&config.firstTopupLabel)return `${config.adsId}/${config.firstTopupLabel}`;if(event.kind==='repeat_topup'&&config.topupLabel)return `${config.adsId}/${config.topupLabel}`;return null}
 async function acknowledge(ids){if(!ids.length)return;try{await fetch('/api/marketing/events/ack',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})})}catch{}}
 let flushing=null;
 async function deliver(){if(consent()!=='granted')return;let response;try{response=await fetch('/api/marketing/events',{credentials:'same-origin'})}catch{return}if(!response.ok)return;const {events=[]}=await response.json();for(const event of events){if(!EVENTS.has(event.kind))continue;const params={transaction_id:event.transactionId};if(Number.isSafeInteger(event.valueIdr)){params.value=event.valueIdr;params.currency='IDR'}const sendTo=destination(event);if(sendTo)params.send_to=config.analyticsId?[config.analyticsId,sendTo]:sendTo;const deliverable=Boolean(config.analyticsId||sendTo);if(!deliverable)continue;const delivered=await new Promise(resolve=>{let done=false;const finish=value=>{if(!done){done=true;resolve(value)}};gtag('event',event.kind,{...params,event_callback:()=>finish(true),event_timeout:1800});setTimeout(()=>finish(false),2000)});if(delivered)await acknowledge([event.id])}}
 function flush(){return flushing||(flushing=deliver().finally(()=>{flushing=null}))}
 async function enable(){setConsent('granted');try{localStorage.setItem('karuni_attribution',JSON.stringify(transient))}catch{}gtag('consent','update',{ad_storage:'granted',analytics_storage:'granted',ad_user_data:'granted',ad_personalization:'denied'});loadTag();await persistAttribution();await flush()}
 function disable(){setConsent('denied');gtag('consent','update',{ad_storage:'denied',analytics_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});try{localStorage.removeItem('karuni_attribution')}catch{}transient={}}
 function banner(){if(document.querySelector('.karuni-consent'))return;const privacy=document.querySelector('.karuni-privacy');if(privacy)privacy.hidden=true;const box=document.createElement('aside');box.className='karuni-consent';box.setAttribute('aria-label','Analytics privacy choices');box.innerHTML='<p>Karuni uses optional analytics and advertising measurement. Essential account, API, and payment functions work without it.</p><div class="karuni-consent-actions"><button type="button" data-choice="denied">Decline</button><button type="button" data-choice="granted">Allow</button></div>';box.addEventListener('click',event=>{const choice=event.target?.dataset?.choice;if(!choice)return;box.remove();if(privacy)privacy.hidden=false;choice==='granted'?enable():disable()});document.body.append(box)}
 function privacyButton(){const button=document.createElement('button');button.type='button';button.className='karuni-privacy';button.textContent='Privacy choices';button.addEventListener('click',banner);const footer=document.querySelector('footer');(footer||document.body).append(button);return button}
 addEventListener('DOMContentLoaded',async()=>{try{await getConfig()}catch{return}if(!config.enabled)return;privacyButton();if(consent()==='granted')await enable();else if(consent()==='denied')disable();else banner()});
})();
