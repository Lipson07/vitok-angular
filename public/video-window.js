// One persistent window around the application's existing media element.
export function createVideoWindow({getMedia,toggle,onChange}){
 const $=s=>document.querySelector(s),stage=$('#stage'),handle=$('#video-drag');
 let mode='closed',position=null,drag=null,formDocked=false;
 const mobile=()=>matchMedia('(max-width:760px)').matches;
 function bounds(x,y){
  const rect=stage.getBoundingClientRect(),style=getComputedStyle(document.documentElement);
  const bottom=parseFloat(style.getPropertyValue('--player'))+parseFloat(style.getPropertyValue('--mobile'));
  return {x:Math.max(8,Math.min(x,innerWidth-rect.width-8)),y:Math.max(8,Math.min(y,innerHeight-bottom-rect.height-10))};
 }
 function place(x,y){
  if(mode!=='mini'||mobile())return;
  position=bounds(x,y);stage.style.left=position.x+'px';stage.style.top=position.y+'px';stage.style.right='auto';stage.style.bottom='auto';
 }
 function resetPosition(){for(const key of ['left','top','right','bottom'])stage.style.removeProperty(key);}
 function setMode(next){
  if(!['closed','mini','theater'].includes(next)||getMedia()?.tagName!=='VIDEO')next='closed';
  mode=next;stage.dataset.mode=mode;stage.hidden=mode==='closed';resetPosition();
  $('#video-open').setAttribute('aria-expanded',String(mode!=='closed'));
  $('#minimize').hidden=mode!=='theater';$('#expand-video').hidden=mode!=='mini';handle.hidden=mode!=='mini'||mobile();
  if(mode==='mini'&&position&&!mobile())place(position.x,position.y);
  if(mode==='closed'&&getMedia()?.tagName==='VIDEO')getMedia()?.pause();
  onChange?.();
 }
 function sync(){
  const media=getMedia(),playing=media&&!media.paused&&!media.ended;
  $('#video-toggle').textContent=playing?'Ⅱ':'▶';$('#video-toggle').setAttribute('aria-label',playing?'Пауза видео':'Воспроизвести видео');
  const stamp=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00';
  $('#video-time').textContent=stamp(media?.currentTime)+' / '+stamp(media?.duration);
  const seek=$('#video-seek');seek.disabled=!Number.isFinite(media?.duration);seek.max=Number.isFinite(media?.duration)?media.duration:1;seek.value=media?.currentTime||0;seek.setAttribute('aria-valuetext',$('#video-time').textContent);
  $('#video-pip').hidden=!(media?.tagName==='VIDEO'&&document.pictureInPictureEnabled&&media.requestPictureInPicture);
  $('#video-fullscreen').hidden=!document.fullscreenEnabled;
 }
 $('#minimize').addEventListener('click',()=>{setMode('mini');if(!mobile())handle.focus();});
 $('#expand-video').addEventListener('click',()=>{setMode('theater');$('#minimize').focus();});
 $('#close-video').addEventListener('click',()=>{setMode('closed');$('#video-open').focus();});
 $('#video-toggle').addEventListener('click',toggle);
 $('#video-seek').addEventListener('input',e=>{const m=getMedia();if(m&&Number.isFinite(m.duration)){m.currentTime=Number(e.target.value);sync();onChange?.();}});
 $('#video-fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen();}catch{$('#notice').textContent='Полноэкранный режим недоступен в этом браузере. Можно развернуть видео внутри приложения.';}});
 $('#video-pip').setAttribute('aria-label','Картинка в картинке (PiP)');$('#video-pip').title='Системное окно «Картинка в картинке»';
 document.addEventListener('fullscreenchange',()=>{$('#video-fullscreen').setAttribute('aria-label',document.fullscreenElement?'Выйти из полноэкранного режима':'На весь экран');});
 $('#video-pip').addEventListener('click',async()=>{try{if(document.pictureInPictureElement)await document.exitPictureInPicture();else await getMedia()?.requestPictureInPicture();}catch{const note=$('#notice');note.textContent='Браузер не разрешил PiP. Используйте встроенный мини-плеер.';}});
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||mode!=='mini'||mobile())return;
  const rect=stage.getBoundingClientRect();drag={x:e.clientX,y:e.clientY,left:rect.left,top:rect.top};handle.setPointerCapture(e.pointerId);handle.classList.add('dragging');e.preventDefault();
 });
 handle.addEventListener('pointermove',e=>{if(drag)place(drag.left+e.clientX-drag.x,drag.top+e.clientY-drag.y);});
 const finish=()=>{if(drag){drag=null;handle.classList.remove('dragging');onChange?.();}};
 handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);handle.addEventListener('lostpointercapture',finish);
 handle.addEventListener('keydown',e=>{
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta||mobile()||mode!=='mini')return;
  e.preventDefault();const rect=stage.getBoundingClientRect(),step=e.shiftKey?48:16;place(rect.left+delta[0]*step,rect.top+delta[1]*step);onChange?.();
 });
 addEventListener('resize',()=>{resetPosition();handle.hidden=mode!=='mini'||mobile();if(position&&mode==='mini'&&!mobile())place(position.x,position.y);});
 return {setMode,sync,dockBesideForm(){if(mobile()||mode==='closed')return;formDocked=true;setMode('mini');const side=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar'));place(side+30,innerHeight-stage.getBoundingClientRect().height-parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--player'))-20);},releaseFormDock(){if(!formDocked)return;formDocked=false;position=null;resetPosition();if(mode==='mini')setMode('mini');},get mode(){return mode;},get position(){return position;},restorePosition(value){if(value&&Number.isFinite(value.x)&&Number.isFinite(value.y))position=value;}};
}
