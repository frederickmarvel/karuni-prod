'use strict';
// One form, one explicit intent. Passwords and OAuth credentials remain in memory only.
const form=document.querySelector('#auth-form'),notice=document.querySelector('#notice'),submit=document.querySelector('#submit'),password=document.querySelector('#password'),toggle=document.querySelector('#show-password'),inviteField=document.querySelector('#invite'),confirmField=document.querySelector('#confirm-password'),mode=form.dataset.mode;
const googleButton=document.querySelector('.g_id_signin');if(googleButton)googleButton.dataset.width=String(Math.max(200,Math.min(400,googleButton.parentElement.clientWidth)));
const queryInvite=new URLSearchParams(location.search).get('invite')||'';
if(inviteField&&queryInvite.length<=32)inviteField.value=queryInvite;
const switchLink=document.querySelector('#switch-auth');
if(mode==='login'&&queryInvite&&queryInvite.length<=32)switchLink.href='/register?invite='+encodeURIComponent(queryInvite);
const rawDeposit = new URLSearchParams(location.search).get('deposit');
const deposit = /^\d{4,9}$/.test(rawDeposit || '') && Number(rawDeposit) >= 1000 && Number(rawDeposit) <= 100000000 ? Number(rawDeposit) : null;
if (deposit && switchLink) {
  const target = new URL(switchLink.href);
  target.searchParams.set('deposit', deposit);
  switchLink.href = target.pathname + target.search;
}
let busy=false;
function report(message,working=false){notice.textContent=message;notice.classList.toggle('busy',working)}
function pending(value){busy=value;submit.disabled=value;form.setAttribute('aria-busy',String(value));if(value)report('Connecting to Karuni…',true)}
toggle.addEventListener('click',()=>{const visible=password.type==='password';password.type=visible?'text':'password';toggle.textContent=visible?'Hide':'Show';toggle.setAttribute('aria-pressed',String(visible))});
function validateConfirmation(){if(confirmField)confirmField.setCustomValidity(confirmField.value===password.value?'':'Passwords do not match.')}
if(confirmField){confirmField.addEventListener('input',validateConfirmation);password.addEventListener('input',validateConfirmation)}
function errorMessage(status,google){if(status===429)return 'Too many attempts. Please try again in a minute.';if(status===409)return google?'This email already has an account. Use your existing sign-in method.':'This email is already registered. Please sign in.';if(status===403)return mode==='register'?'Registration or referral access is currently unavailable.':'No Google account was found. Create an account first.';if(status===401)return google?'Google sign-in failed. Reload the page and try again.':'Incorrect email or password.';if(status===400)return 'Check your email, password or referral code and try again.';return 'Unable to continue. Please try again.'}
async function authenticate(endpoint,data,google=false){if(busy)return;pending(true);try{const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json().catch(()=>null);if(!response.ok){report(errorMessage(response.status,google));return}if(result?.requireTotp||result?.requireTotpSetup){location.replace('/admin/login');return}if(result?.ok===true){location.replace(deposit ? '/dashboard?deposit=' + deposit + '#top-up' : '/dashboard');return}report('Unable to confirm sign-in. Please try again.')}catch{report('Connection failed. Please try again.')}finally{pending(false)}}
form.addEventListener('submit',event=>{event.preventDefault();validateConfirmation();if(!form.reportValidity()||busy)return;const data={email:form.elements.email.value,password:password.value};if(mode==='register'){data.invite=inviteField.value.trim();data.attribution=window.KaruniTracking?.attribution?.()||{}}authenticate('/api/'+mode,data)});
window.karuniGoogle=({credential}={})=>{if(typeof credential!=='string'||!credential)return;authenticate('/api/google',{credential,mode,invite:mode==='register'?inviteField.value.trim():'',attribution:mode==='register'?(window.KaruniTracking?.attribution?.()||{}):{}},true)};
