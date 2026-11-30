// Original perspective-projected 3D geometry. No external libraries or telemetry.
let userMotionOverride=null;
class KaruniNetwork extends HTMLElement {
 connectedCallback(){
  this.innerHTML=`<div class="network-frame"><canvas width="640" height="340" role="img" aria-label="Rotating three-dimensional gateway cube connected to orbiting model nodes">Karuni network illustration.</canvas><div class="network-controls"><span>FIG 01 / 3D NETWORK · ILLUSTRATIVE</span><button type="button" aria-pressed="false">Pause motion</button></div></div>`;
  this.canvas=this.querySelector('canvas');this.ctx=this.canvas.getContext('2d');this.button=this.querySelector('button');this.motion=matchMedia('(prefers-reduced-motion: reduce)');this.paused=userMotionOverride??this.motion.matches;this.t=0;this.last=0;this.frame=0;
  this.sync=()=>{this.button.textContent=this.paused?'Play motion':'Pause motion';this.button.setAttribute('aria-pressed',String(this.paused));};this.sync();
  this.button.onclick=()=>{this.paused=!this.paused;userMotionOverride=this.paused;this.sync();this.schedule()};
  this.onMotion=()=>{userMotionOverride=null;this.paused=this.motion.matches;this.sync();this.schedule()};this.motion.addEventListener('change',this.onMotion);
  this.visible=true;this.io=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.schedule()});this.io.observe(this);this.onVisibility=()=>this.schedule();document.addEventListener('visibilitychange',this.onVisibility);this.draw();this.schedule();
 }
 disconnectedCallback(){cancelAnimationFrame(this.frame);this.io?.disconnect();this.motion?.removeEventListener('change',this.onMotion);document.removeEventListener('visibilitychange',this.onVisibility)}
 schedule(){cancelAnimationFrame(this.frame);this.frame=0;this.last=0;if(!this.paused&&this.visible&&!document.hidden&&this.isConnected)this.frame=requestAnimationFrame(this.loop)}
 loop=(now)=>{if(this.last)this.t+=Math.min(.05,(now-this.last)/1000);this.last=now;this.draw();if(!this.paused&&this.visible&&!document.hidden&&this.isConnected)this.frame=requestAnimationFrame(this.loop)};
 draw(){const c=this.ctx;if(!c)return;const w=640,h=340,t=this.t;const project=([x,y,z],spin=0)=>{const a=spin,xx=x*Math.cos(a)+z*Math.sin(a),zz=z*Math.cos(a)-x*Math.sin(a);const tilt=.32,yy=y*Math.cos(tilt)-zz*Math.sin(tilt),depth=y*Math.sin(tilt)+zz*Math.cos(tilt);const k=480/(480+depth);return [320+xx*k,170+yy*k,depth]};
 const line=(a,b,color,width=1)=>{c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.stroke()};
 c.fillStyle='#101e3c';c.fillRect(0,0,w,h);for(let i=0;i<w;i+=20)line([i,0],[i,h],'#203354');for(let i=0;i<h;i+=20)line([0,i],[w,i],'#203354');
 // Perspective floor grid, three differently tilted orbital rings.
 for(let i=-240;i<=240;i+=40){line(project([i,105,-200]),project([i,105,200]),'#385071');line(project([-240,105,i]),project([240,105,i]),'#385071')}
 const orbit=(a,j)=>{let x=150*Math.cos(a),y=150*Math.sin(a),z=0;const r=j*Math.PI/3;return [x*Math.cos(r)-y*.3*Math.sin(r),y*.3*Math.cos(r)+x*Math.sin(r),y*.9]};
 for(let j=0;j<3;j++){for(let i=0;i<90;i++)line(project(orbit(i*Math.PI/45,j),t*.28),project(orbit((i+1)*Math.PI/45,j),t*.28),'#6688c7',1.2)}
 const nodes=Array.from({length:6},(_,i)=>{let a=i*Math.PI/3+t*.33;return project([205*Math.cos(a),58*Math.sin(a*2),130*Math.sin(a)])});
 for(let i=0;i<nodes.length;i++){const p=nodes[i];line([320,170],p,'#647b9e');let f=(t*.45+i/6)%1;c.fillStyle='#e4f3a3';c.fillRect(320+(p[0]-320)*f-2,170+(p[1]-170)*f-2,5,5)}
 const cube=(size,offset,angle,colors)=>{const pts=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]].map(([x,y,z])=>project([offset[0]+size*(x*Math.cos(angle)+z*Math.sin(angle)),offset[1]+size*y,offset[2]+size*(z*Math.cos(angle)-x*Math.sin(angle))]));const faces=[[0,1,2,3],[4,5,6,7],[0,4,7,3],[1,5,6,2],[0,1,5,4],[3,2,6,7]].map((v,i)=>({v,i,z:v.reduce((s,k)=>s+pts[k][2],0)/4})).sort((a,b)=>b.z-a.z);for(const f of faces){c.beginPath();f.v.forEach((k,i)=>i?c.lineTo(...pts[k].slice(0,2)):c.moveTo(...pts[k].slice(0,2)));c.closePath();c.fillStyle=colors[f.i%colors.length];c.fill();c.strokeStyle='#d4e1f3';c.lineWidth=1.2;c.stroke()} };
 nodes.forEach((p,i)=>{c.fillStyle=i%2?'#d8e4a7':'#9ebae4';c.fillRect(p[0]-6,p[1]-6,12,12);c.strokeStyle='#f0f5e6';c.strokeRect(p[0]-6,p[1]-6,12,12)});
 cube(43,[0,0,0],t*.65,['#687da2','#b9cbe4','#476599','#9eb1d0','#d6ddd9','#3b547b']);c.textAlign='left';c.font='12px monospace';c.fillStyle='#c0cde5';c.fillText('KARUNI / GATEWAY TOPOLOGY',16,23);c.fillStyle='#d6e6a5';c.fillText('● SIMULATED DATA FLOW',16,320);c.fillStyle='#c0cde5';c.textAlign='right';c.fillText('XYZ / 3D',624,320);c.textAlign='left';
 }
}
customElements.define('karuni-network',KaruniNetwork);
