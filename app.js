'use strict';
const $=id=>document.getElementById(id);
const timeLabel=t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
let cases=[];
const controllers=[];
const posterObserver=new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting){
  const image=entry.target;image.src=image.dataset.src;posterObserver.unobserve(image);
 }
},{rootMargin:'350px'});
const mediaQueue=[];let mediaLoads=0;
function scheduleMedia(task){return new Promise((resolve,reject)=>{mediaQueue.push({task,resolve,reject});pumpMedia();});}
function pumpMedia(){while(mediaLoads<2&&mediaQueue.length){const job=mediaQueue.shift();mediaLoads++;Promise.resolve().then(job.task).then(job.resolve,job.reject).finally(()=>{mediaLoads--;pumpMedia();});}}
const dialog=$('case-dialog');let detailState=null;
function ready(video,url){return new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>finish(Error('Video loading timed out')),45000),loaded=()=>finish(),failed=()=>finish(Error('Video unavailable'));
 function finish(error){clearTimeout(timer);video.removeEventListener('loadeddata',loaded);video.removeEventListener('error',failed);error?reject(error):resolve();}
 video.addEventListener('loadeddata',loaded,{once:true});video.addEventListener('error',failed,{once:true});video.preload='auto';video.src=url;video.load();
});}
function waitForSeek(video){return new Promise((resolve,reject)=>{
 if(!video.seeking){resolve();return;}
 const done=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);resolve();};
 const timer=setTimeout(()=>{video.removeEventListener('seeked',done);reject(Error('Seek timed out'));},15000);
 video.addEventListener('seeked',done,{once:true});
});}
const revealer=new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('is-in');revealer.unobserve(entry.target);}
},{rootMargin:'0px 0px -8% 0px'});
function reveal(element,index=0){element.classList.add('reveal');element.style.setProperty('--i',index);revealer.observe(element);}
document.querySelectorAll('.section-heading,.collection-toolbar').forEach(element=>reveal(element));
document.querySelectorAll('.steps article').forEach((element,index)=>reveal(element,index));
function createCase(item,index=0){
 const fragment=$('case-template').content.cloneNode(true),card=fragment.querySelector('.case-card');
 reveal(card,index%4);
 card.dataset.case=String(item.number);const caseName='CASE '+String(item.number).padStart(2,'0');
 const find=s=>card.querySelector(s),main=find('.result-video'),cloud=find('.cloud-video'),source=find('.source-video'),videos=[main,cloud,source];
 const play=find('.case-play'),seek=find('.case-seek'),clock=find('.case-time'),status=find('.case-status');
 const layers=[['.main-layer',item.poster,`${caseName}: generated view`],['.cloud-pip',item.cloudPoster,`${caseName}: 3D point cloud with camera trajectories`],['.source-pip',item.sourcePoster,`${caseName}: original video`]];
 for(const [selector,url,alt] of layers){const image=find(selector+' img');image.dataset.src=url;image.alt=alt;posterObserver.observe(image);}
 find('.case-number').textContent=caseName;
 play.setAttribute('aria-label',`Play ${caseName}`);
 seek.setAttribute('aria-label',`Case ${item.number} synchronized playback position`);
 let playing=false,starting=false,requested=false,userPaused=false,loading=null,loaded=false,loadedQuality=null,quality='inline',version=0,raf=0,lastSync=0,duration=item.duration,resumeAfterSeek=false;
 videos.forEach(v=>{v.muted=true;v.defaultMuted=true;v.volume=0;});
 function update(t=main.currentTime){seek.value=Math.min(t,duration);seek.style.setProperty('--p',`${duration?Math.min(t,duration)/duration*100:0}%`);clock.textContent=`${timeLabel(t)} / ${timeLabel(duration)}`;}
 function pause(){version++;playing=false;starting=false;requested=false;cancelAnimationFrame(raf);videos.forEach(v=>v.pause());play.textContent='▶ Play';play.setAttribute('aria-label',`Play ${caseName}`);play.disabled=false;}
 async function load(){
  if(loaded&&loadedQuality===quality)return;
  if(loading){await loading;return load();}
  const target=quality,urls=target==='inline'?(item.inline||item):item,t=main.currentTime;
  loading=scheduleMedia(async()=>{
   if(!requested&&target==='inline')return;
   loaded=false;card.classList.remove('has-media');
   await Promise.all([ready(main,urls.result),ready(cloud,urls.cloud),ready(source,urls.source)]);
   duration=Math.min(item.duration,...videos.map(v=>v.duration));loaded=true;loadedQuality=target;card.dataset.quality=target;
   videos.forEach(v=>{v.currentTime=Math.min(t,duration-.001);});await Promise.all(videos.map(waitForSeek));
   card.classList.add('has-media');seek.max=duration;seek.disabled=false;status.textContent='';update(t);
  }).finally(()=>{loading=null;});
  await loading;
  if(quality!==target)return load();
 }
 function tick(now=0){
  if(!playing)return;const t=main.currentTime;
  if(main.ended||t>=duration-.035){void restartLoop();return;}
  if(now-lastSync>120){for(const video of [cloud,source])if(!video.seeking&&Math.abs(video.currentTime-t)>.08)video.currentTime=Math.min(t,duration-.001);update(t);lastSync=now;}
  raf=requestAnimationFrame(tick);
 }
 async function restartLoop(){
  // Keep the playing UI stable while all three existing streams return to zero.
  const token=++version;videos.forEach(v=>{v.pause();v.currentTime=0;});update(0);
  try{
   await Promise.all(videos.map(waitForSeek));if(token!==version)return;
   await Promise.all(videos.map(v=>v.play()));if(token!==version){if(!requested)videos.forEach(v=>v.pause());return;}
   lastSync=0;tick();
  }catch(error){if(token!==version)return;pause();status.textContent='Could not load this case. Press Play to retry.';}
 }
 async function start(){
  if(playing||starting||document.hidden)return;
  starting=true;requested=true;
  const token=++version,needsLoad=!loaded||loadedQuality!==quality;play.textContent=needsLoad?'Loading…':'Starting…';play.disabled=true;status.textContent=needsLoad?'Loading synchronized views…':'';
  try{
   await load();if(token!==version)return;
   if(main.currentTime>=duration-.06)videos.forEach(v=>{v.currentTime=0;});
   await Promise.all(videos.map(waitForSeek));if(token!==version)return;
   await Promise.all(videos.map(v=>v.play()));if(token!==version){if(!requested)videos.forEach(v=>v.pause());return;}
   starting=false;playing=true;play.disabled=false;play.textContent='Ⅱ Pause';play.setAttribute('aria-label',`Pause ${caseName}`);status.textContent='';cancelAnimationFrame(raf);tick();
  }catch(error){if(token!==version)return;pause();status.textContent='Could not load this case. Press Play to retry.';}
 }
 function resumeVisible(){
  if(dialog.open)return;
  const r=find('.inline-stage').getBoundingClientRect();
  const area=Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top))*Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left));
  const visible=area>=r.width*r.height*.25;
  if(!visible){userPaused=false;pause();return;}
  if(!document.hidden&&!userPaused)start();
 }
 function setDetail(detail){pause();quality=detail?'detail':'inline';if(detail){status.textContent='Loading detailed views…';load().catch(()=>{status.textContent='Could not load this case. Press Play to retry.';});}}
 const controller={card,pause,resumeVisible,setDetail,references:item.references||[]};controllers.push(controller);
 play.addEventListener('click',()=>{userPaused=playing||starting;if(userPaused)pause();else start();});
 seek.addEventListener('input',()=>{if(playing||starting||requested)resumeAfterSeek=true;const t=Math.min(Number(seek.value),duration-.001);pause();videos.forEach(v=>{v.currentTime=t;});update(t);});
 seek.addEventListener('change',()=>{if(resumeAfterSeek)start();resumeAfterSeek=false;});
 find('.case-details').addEventListener('click',event=>openDetail(controller,event.currentTarget,item.number));
 find('.case-detail-open').setAttribute('aria-label',`Open detailed view of ${caseName}`);
 find('.case-detail-open').addEventListener('click',event=>openDetail(controller,event.currentTarget,item.number));
 new IntersectionObserver(resumeVisible,{threshold:[0,.25]}).observe(find('.inline-stage'));
 update(0);$('case-grid').append(fragment);
}
function openDetail(controller,trigger,number){
 if(dialog.open)return;
 controllers.forEach(c=>c.pause());$('hero-player').dispatchEvent(new CustomEvent('hero-suspend',{detail:true}));
 const card=controller.card,placeholder=document.createElement('div');placeholder.className='case-placeholder';placeholder.style.height=card.getBoundingClientRect().height+'px';placeholder.setAttribute('aria-hidden','true');
 card.replaceWith(placeholder);$('detail-content').append(card);detailState={controller,placeholder,trigger};
 const references=$('detail-references'),list=$('reference-list');list.replaceChildren();references.hidden=!controller.references.length;
 for(const ref of controller.references){
  const figure=document.createElement('figure'),link=document.createElement('a'),image=document.createElement('img'),caption=document.createElement('figcaption');
  const label=ref.type==='character'?`Character reference${ref.subject?' · '+ref.subject:''}`:'Scene reference';
  figure.className='reference-card '+ref.type+'-reference';image.src=ref.src;image.alt=`${label} for case ${String(number).padStart(2,'0')}`;image.width=ref.width;image.height=ref.height;image.decoding='async';
  link.href=ref.src;link.target='_blank';link.rel='noopener';link.setAttribute('aria-label',`Open full-size ${label.toLowerCase()}`);link.append(image);
  caption.textContent=label;figure.append(link,caption);list.append(figure);
 }
 $('dialog-title').textContent='CASE '+String(number).padStart(2,'0');document.body.classList.add('modal-open');dialog.showModal();controller.setDetail(true);
}
$('dialog-close').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
dialog.addEventListener('close',()=>{$('hero-player').dispatchEvent(new CustomEvent('hero-suspend',{detail:false}));if(!detailState)return;const {controller,placeholder,trigger}=detailState;controller.setDetail(false);placeholder.replaceWith(controller.card);document.body.classList.remove('modal-open');detailState=null;trigger.focus({preventScroll:true});controllers.forEach(c=>c.resumeVisible());});
document.addEventListener('visibilitychange',()=>{if(document.hidden){controllers.forEach(c=>c.pause());}else{controllers.forEach(c=>c.resumeVisible());}});
fetch('cases.json').then(r=>{if(!r.ok)throw Error('Collection unavailable');return r.json();}).then(data=>{
 cases=data.cases;if(cases.some(c=>!c.cloud||!c.cloudPoster))throw Error('3D scene renders unavailable');
 $('collection-total').textContent=cases.length;cases.forEach(createCase);$('case-count').textContent=`${cases.length} cases`;
}).catch(()=>{$('gallery-error').hidden=false;$('case-count').textContent='Collection unavailable';});
