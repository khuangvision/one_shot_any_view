// Full 768P videos in the overview and comparison. No lower-resolution video tier.
const $=id=>document.getElementById(id);
const root=$('hero-player'),stage=$('explorer-stage'),source=$('explorer-source'),focus=$('focus-card');
const play=$('explorer-play'),seek=$('explorer-seek'),clock=$('explorer-time');
const choices=[...root.querySelectorAll('[data-view]')];
const asset=name=>new URL(`assets/${name}`,import.meta.url).href;
const reduced=matchMedia('(prefers-reduced-motion: reduce)'),hover=matchMedia('(hover: hover) and (pointer: fine)');
const items=[{id:0,video:source,name:'source'}];
for(const button of choices){
 const video=document.createElement('video');video.className='view-video';video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;video.preload='none';video.disablePictureInPicture=true;video.setAttribute('aria-hidden','true');button.insertBefore(video,button.querySelector('span'));
 items.push({id:+button.dataset.view,video,button,name:`view-${button.dataset.view.padStart(2,'0')}`});
}
for(const item of items){item.state='idle';item.loaded=0;item.total=0;}
let wanted=!reduced.matches&&!navigator.connection?.saveData,visible=false,suspended=false,scrubbing=false;
let selected=0,pinned=false,map,mapLoading,intro=true,introReady=false,introTime=0,introFrame=0,mediaFrame=0;
let lastFrame=0,lastPaint=0,lastSync=0,lastSourceTime=0,overviewElapsed=0,playVersion=0;
let openTimer,closeTimer,focusAnimation,returnTimer,returning=false,loadingCount=0,queued=false;
const smooth=x=>{const u=Math.max(0,Math.min(1,x));return u*u*(3-2*u);};
const itemFor=id=>items.find(item=>item.id===id);

function waitFor(video,test){
 if(test())return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const events=['loadedmetadata','loadeddata','canplay','seeked','timeupdate'];
  const clean=()=>{clearTimeout(timer);events.forEach(e=>video.removeEventListener(e,check));video.removeEventListener('error',failed);};
  const finish=error=>{clean();error?reject(error):resolve();},check=()=>{if(test())finish();},failed=()=>finish(Error('Video unavailable'));
  const timer=setTimeout(()=>finish(Error('Video loading timed out')),25000);
  events.forEach(e=>video.addEventListener(e,check));video.addEventListener('error',failed);
 });
}
function status(message='',retry=false){$('explorer-status').textContent=message;$('explorer-retry').hidden=!retry;}
function canRun(){return wanted&&visible&&!document.hidden&&!suspended&&!scrubbing&&!returning;}
function updateLoading(){
 const ready=items.filter(i=>i.id&&i.state==='ready').length,failed=items.some(i=>i.state==='error');
 if(queued&&ready<11)status(`Loading views ${ready}/11`,failed);else status();
 if(!selected)return;
 const item=itemFor(selected),box=$('hd-status'),progress=$('hd-progress');
 $('hd-retry').hidden=item.state!=='error';
 if(item.state==='ready'){
  box.hidden=true;$('hd-label').textContent='';$('hd-percent').textContent='';progress.hidden=true;
 }else{
  box.hidden=false;progress.hidden=item.state==='error';
  $('hd-label').textContent=item.state==='error'?'HD unavailable':item.state==='decoding'?'Preparing HD…':'Loading HD…';
  if(item.total){progress.value=Math.min(1,item.loaded/item.total);$('hd-percent').textContent=`${Math.floor(progress.value*100)}%`;}
  else{progress.removeAttribute('value');$('hd-percent').textContent='';}
 }
}
async function download(item){
 item.state='loading';loadingCount++;updateLoading();
 try{
  const response=await fetch(asset(item.name+'.mp4'));if(!response.ok)throw Error('Video unavailable');
  item.total=Number(response.headers.get('content-length'))||0;item.loaded=0;
  let blob;
  if(response.body){
   const reader=response.body.getReader(),chunks=[];
   while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);item.loaded+=value.byteLength;if(selected===item.id)updateLoading();}
   blob=new Blob(chunks,{type:'video/mp4'});
  }else{blob=await response.blob();item.loaded=blob.size;item.total=blob.size;}
  item.state='decoding';updateLoading();
  if(item.url)URL.revokeObjectURL(item.url);item.url=URL.createObjectURL(blob);
  item.video.preload='auto';item.video.src=item.url;item.video.load();
  await waitFor(item.video,()=>item.video.readyState>=2);
  item.video.currentTime=intro?0:Math.min(source.currentTime,9.975);
  await waitFor(item.video,()=>!item.video.seeking&&item.video.readyState>=2);
  item.state='ready';item.button?.classList.add('is-ready');
  if(item.id===0){stage.classList.add('media-ready');if(!intro)seek.disabled=false;}
  updateLoading();if(selected===item.id)presentFocused();void playback();
 }catch{item.state='error';updateLoading();}
 finally{loadingCount--;pump();}
}
function pump(){
 while(loadingCount<3){
  const pending=items.filter(i=>i.state==='queued');
  const next=pending.find(i=>i.id===selected&&selected)||pending.find(i=>i.id===0)||pending.find(i=>i.id===11)||pending[0];
  if(!next)return;void download(next);
 }
}
function loadVideos(){
 if(queued)return;queued=true;items.forEach(i=>{if(i.state==='idle')i.state='queued';});pump();
}
function presentFocused(animate=false){
 if(!selected)return;const item=itemFor(selected);
 if(item.state!=='ready'||item.video.readyState<2)return;
 const {button,video}=item;
 const startTransform=getComputedStyle(video).transform;
 item.animation?.cancel();
 // Keep the playing video in its original DOM node and compositor surface.
 // One still frame holds its thumbnail while the native video expands.
 if(!item.still){
  const still=document.createElement('canvas');still.className='view-still';still.width=video.videoWidth;still.height=video.videoHeight;
  still.setAttribute('aria-hidden','true');still.getContext('2d',{alpha:false}).drawImage(video,0,0);button.insertBefore(still,video);item.still=still;
 }
 button.classList.add('is-presenting');
 // Layout offsets stay stable while the loading cover is still animating.
 const from=button.getBoundingClientRect(),board=stage.getBoundingClientRect();
 const x=board.left+stage.clientLeft+focus.offsetLeft+focus.clientLeft-from.left-button.clientLeft;
 const y=board.top+stage.clientTop+focus.offsetTop+focus.clientTop-from.top-button.clientTop;
 const transform=`translate(${x}px,${y}px) scale(${focus.clientWidth/button.clientWidth},${focus.clientHeight/button.clientHeight})`;
 video.style.transform=transform;focus.classList.add('has-hd');
 if(animate&&!reduced.matches)item.animation=video.animate([{transform:startTransform},{transform}],{duration:550,easing:'cubic-bezier(.2,.8,.2,1)'});
}
function restoreView(item,immediate=false){
 const transform=getComputedStyle(item.video).transform;item.animation?.cancel();
 const clean=()=>{item.button.classList.remove('is-presenting');item.video.style.removeProperty('transform');item.still?.remove();item.still=null;};
 if(immediate||reduced.matches){clean();return;}
 item.animation=item.video.animate([{transform},{transform:'none'}],{duration:330,easing:'cubic-bezier(.4,0,.3,1)'});
 item.animation.finished.then(clean).catch(()=>{});
}
function synchronize(now,t){
 if(now-lastSync<500)return;lastSync=now;
 for(const {id,state,video} of items){
  if(!id||state!=='ready'||video.seeking||video.readyState<3)continue;
  // Compare circular time across the native loop; never seek to correct drift.
  const duration=video.duration;let drift=t-video.currentTime;
  if(drift>duration/2)drift-=duration;else if(drift< -duration/2)drift+=duration;
  const rate=Math.abs(drift)<.025?1:1+Math.max(-.04,Math.min(.04,drift*.3));
  if(Math.abs(video.playbackRate-rate)>.002)video.playbackRate=rate;
 }
}
function updateTime(){
 if(intro)return;const t=source.currentTime||0;if(!scrubbing)seek.value=t;seek.style.setProperty('--p',`${Math.min(t/10,1)*100}%`);clock.textContent=`${t.toFixed(1)} / 10.0`;map?.update(selected||11,t);
}
function mediaTick(now){
 if(intro||!canRun()||itemFor(0).state!=='ready')return;
 const t=source.currentTime;
 synchronize(now,t);
 if(now-lastPaint>100){
  const elapsed=lastPaint?Math.min((now-lastPaint)/1000,.5):0;
  if(!selected)overviewElapsed+=elapsed;
  updateTime();lastPaint=now;
  if(t<lastSourceTime-5&&!selected&&overviewElapsed>=9.5&&!reduced.matches&&!navigator.connection?.saveData){cycleIntro();return;}
  lastSourceTime=t;
 }
 mediaFrame=requestAnimationFrame(mediaTick);
}
async function playback(){
 const token=++playVersion;cancelAnimationFrame(mediaFrame);
 play.textContent=wanted?'Ⅱ Pause':'▶ Play';play.setAttribute('aria-label',wanted?'Pause':'Play');
 if(intro||!canRun()||itemFor(0).state!=='ready'){items.forEach(i=>i.video.pause());if(intro)startIntroClock();return;}
 try{
  await Promise.all(items.filter(i=>i.state==='ready').map(i=>i.video.play()));
  if(token!==playVersion)return;
  if(!canRun()||intro){items.forEach(i=>i.video.pause());return;}
  lastPaint=0;lastSync=0;mediaFrame=requestAnimationFrame(mediaTick);
 }catch(error){if(token!==playVersion||error.name==='AbortError')return;wanted=false;void playback();}
}
async function scene(){
 if(mapLoading)return mapLoading;
 mapLoading=import('./scene.js').then(module=>module.createScene($('camera-map'),asset,message=>{$('map-caption').textContent=message;})).then(async instance=>{
  map=instance;await map.ready;loadVideos();
  if(intro){introReady=!!map.hasGeometry();if(!introReady)finishIntro();else{map.setIntroTime(introTime);startIntroClock();}}
  else map.overview();return map;
 }).catch(()=>{if(intro)finishIntro();$('map-caption').textContent='Camera map unavailable.';});
 return mapLoading;
}
function introVisual(){
 const t=introTime,wipe=smooth((t-.65)/2.25);
 $('intro-freeze').style.clipPath=`inset(0 0 0 ${wipe*100}%)`;
 $('intro-scan').style.left=wipe*100+'%';$('intro-scan').style.opacity=String(wipe>.01&&wipe<.99?Math.min(1,wipe*8,(1-wipe)*8):0);
 const heading=smooth((t-2.9)/.65);$('scene-heading').style.opacity=heading;$('scene-heading').style.transform=`translateY(${8*(1-heading)}px)`;
 stage.classList.toggle('source-visible',t>1.7);$('phase-label').textContent=t<3?'01 / SOURCE VIDEO':'02 / GEOMETRY';clock.textContent=`${t.toFixed(1)} / 8.0`;map?.setIntroTime(t);
}
function introTick(now){
 introFrame=0;if(!intro||!introReady||!canRun()){lastFrame=0;return;}
 if(lastFrame)introTime+=Math.min((now-lastFrame)/1000,.5);lastFrame=now;introVisual();
 if(introTime>=8){
  introTime=8;lastFrame=0;
  if(items.every(item=>item.state==='ready'||item.state==='error'))finishIntro();
  return;
 }
 introFrame=requestAnimationFrame(introTick);
}
function startIntroClock(){
 if(!intro||!introReady||!canRun()){cancelAnimationFrame(introFrame);introFrame=0;lastFrame=0;return;}
 if(!introFrame){lastFrame=0;introFrame=requestAnimationFrame(introTick);}
}
function finishIntro(){
 intro=false;cancelAnimationFrame(introFrame);introFrame=0;stage.dataset.phase='overview';
 $('skip-intro').hidden=true;$('replay-intro').hidden=false;$('phase-label').textContent='ALL VIEWS';
 overviewElapsed=0;lastSourceTime=source.currentTime;seek.disabled=itemFor(0).state!=='ready';map?.overview();loadVideos();void playback();updateTime();
}
function replayIntro(manual=true){
 if(map&&!map.hasGeometry()){status('3D preview unavailable.');return;}
 clearTimeout(returnTimer);returning=false;stage.classList.remove('is-returning');closeView(true);
 intro=true;introTime=0;introReady=!!map?.hasGeometry();
 items.filter(i=>i.state==='ready').forEach(i=>{i.video.pause();i.video.playbackRate=1;i.video.currentTime=0;});
 stage.dataset.phase='intro';stage.classList.remove('source-visible');$('skip-intro').hidden=false;$('replay-intro').hidden=true;seek.disabled=true;if(manual)wanted=true;
 introVisual();void scene();void playback();
}
function cycleIntro(){
 if(!map?.hasGeometry()){overviewElapsed=0;return;}
 returning=true;stage.classList.add('is-returning');void playback();
 returnTimer=setTimeout(()=>replayIntro(false),650);
}
function clearHover(){clearTimeout(openTimer);clearTimeout(closeTimer);}
function openView(id,lock=false){
 clearHover();if(returning){clearTimeout(returnTimer);returning=false;stage.classList.remove('is-returning');void playback();}
 if(intro)finishIntro();if(selected===id){pinned=pinned||lock;return;}
 const first=!selected;if(selected)restoreView(itemFor(selected),true);selected=id;pinned=lock;overviewElapsed=0;
 const item=itemFor(id),button=item.button;
 choices.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 $('view-number').textContent=String(id).padStart(2,'0');$('view-name').textContent=button.dataset.label;$('focus-poster').src=asset(item.name+'.webp');
 focusAnimation?.cancel();
 stage.classList.add('inspecting');focus.hidden=false;focus.classList.remove('has-hd');$('back-to-views').hidden=false;updateLoading();presentFocused(true);map?.update(id,source.currentTime);pump();
 if(!reduced.matches){
  if(first){const from=button.getBoundingClientRect(),to=focus.getBoundingClientRect();focusAnimation=focus.animate([{transform:`translate(${from.left-to.left}px,${from.top-to.top}px) scale(${from.width/to.width},${from.height/to.height})`,opacity:.35},{transform:'none',opacity:1}],{duration:550,easing:'cubic-bezier(.2,.8,.2,1)'});}
  else focus.animate([{opacity:.7},{opacity:1}],{duration:180});
 }
}
function closeView(immediate=false){
 clearHover();if(!selected)return;const old=selected;selected=0;pinned=false;overviewElapsed=0;
 stage.classList.remove('inspecting');$('back-to-views').hidden=true;choices.forEach(b=>b.setAttribute('aria-pressed','false'));map?.update(11,source.currentTime);focusAnimation?.cancel();
 restoreView(itemFor(old),immediate);
 if(immediate||reduced.matches){focus.hidden=true;return;}
 const to=itemFor(old).button.getBoundingClientRect(),from=focus.getBoundingClientRect();
 focusAnimation=focus.animate([{transform:'none',opacity:1},{transform:`translate(${to.left-from.left}px,${to.top-from.top}px) scale(${to.width/from.width},${to.height/from.height})`,opacity:0}],{duration:330,easing:'cubic-bezier(.4,0,.3,1)'});
 focusAnimation.finished.then(()=>{if(!selected)focus.hidden=true;}).catch(()=>{});
}
function scheduleClose(){clearTimeout(closeTimer);if(!pinned)closeTimer=setTimeout(()=>closeView(),220);}
choices.forEach(button=>{
 button.addEventListener('pointerenter',()=>{if(pinned||!hover.matches||intro||returning)return;clearHover();openTimer=setTimeout(()=>openView(+button.dataset.view),selected?70:140);});
 button.addEventListener('pointerleave',()=>{clearTimeout(openTimer);if(hover.matches)scheduleClose();});
 button.addEventListener('focus',()=>{if(!intro)openView(+button.dataset.view,true);});
 button.addEventListener('click',()=>openView(+button.dataset.view,true));
});
for(const element of [focus,$('source-card'),root.querySelector('.explorer-controls')]){element.addEventListener('pointerenter',()=>clearTimeout(closeTimer));element.addEventListener('pointerleave',()=>{if(hover.matches)scheduleClose();});}
root.addEventListener('pointerleave',()=>{if(hover.matches)scheduleClose();});
root.addEventListener('keydown',event=>{if(event.key==='Escape'&&selected){event.preventDefault();closeView();return;}const i=choices.indexOf(document.activeElement);if(i<0||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();choices[(i+(event.key==='ArrowRight'?1:-1)+choices.length)%choices.length].focus({preventScroll:true});});
$('back-to-views').addEventListener('click',()=>closeView());$('skip-intro').addEventListener('click',finishIntro);$('replay-intro').addEventListener('click',()=>replayIntro());
play.addEventListener('click',()=>{wanted=!wanted;if(!intro)loadVideos();void playback();});
function retry(id){const item=itemFor(id);if(item.state==='error'){item.state='queued';item.loaded=0;item.total=0;pump();updateLoading();}}
$('hd-retry').addEventListener('click',()=>{if(selected)retry(selected);});$('explorer-retry').addEventListener('click',()=>items.filter(i=>i.state==='error').forEach(i=>retry(i.id)));
seek.addEventListener('input',()=>{scrubbing=true;void playback();const t=Math.min(+seek.value,9.975);items.filter(i=>i.state==='ready').forEach(i=>{i.video.playbackRate=1;i.video.currentTime=t;});overviewElapsed=0;lastSourceTime=t;updateTime();});
seek.addEventListener('change',async()=>{try{await Promise.all(items.filter(i=>i.state==='ready').map(i=>waitFor(i.video,()=>!i.video.seeking&&i.video.readyState>=2)));}catch{status('Could not seek.',true);}scrubbing=false;void playback();});
new ResizeObserver(()=>{if(selected){focusAnimation?.cancel();presentFocused();}}).observe(stage);
source.addEventListener('timeupdate',()=>{if(!intro&&!canRun())updateTime();});
root.addEventListener('hero-suspend',event=>{suspended=!!event.detail;void playback();});document.addEventListener('visibilitychange',()=>void playback());
reduced.addEventListener('change',()=>{if(reduced.matches){wanted=false;if(intro)finishIntro();void playback();}});
new IntersectionObserver(entries=>{const latest=entries.at(-1);visible=latest.isIntersecting&&latest.intersectionRatio>.1;if(visible){if(!mapLoading)void scene();if(!intro)loadVideos();}void playback();},{threshold:[0,.1,.3]}).observe(stage);
if(reduced.matches||navigator.connection?.saveData)finishIntro();void playback();
