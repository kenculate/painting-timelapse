import {Output, BufferTarget, CanvasSource, Mp4OutputFormat, WebMOutputFormat, Quality, canEncodeVideo} from './vendor/mediabunny.js';
import {t,initLanguage,number} from './i18n.js';

const $=id=>document.getElementById(id);
const worker=new Worker(new URL('./worker.js',import.meta.url));
const pending=new Map();let requestId=0;
let photos=[],selected=-1,reference=null,mode='edit',activeCorner=0,busy=false,engineReady=false;
let revision=0,preparedRevision=-1,previewCache=new Map(),viewToken=0,playing=false,playToken=0;
let outputURL=null,cancelled=false,drag=null,editorGeometry=null,dirty=false;
const fa={format:number};
const settings=['ratio','ratioW','ratioH','resolution','hold','transition','endHold','reveal'];
const nextPaint=()=>new Promise(resolve=>setTimeout(resolve,0));

function rpc(type,data={},progress=null){
  const id=++requestId;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error(t('پردازش بیش از حد طول کشید. پروژه را ذخیره کنید و صفحه را دوباره باز کنید.')));},180000);
    pending.set(id,{resolve,reject,progress,timer});worker.postMessage({id,type,data});
  });
}
worker.onmessage=({data})=>{
  const task=pending.get(data.id);if(!task)return;
  if(data.progress!==undefined){task.progress?.(data);return;}
  clearTimeout(task.timer);pending.delete(data.id);data.error?task.reject(new Error(data.error)):task.resolve(data.result);
};
worker.onerror=()=>{for(const task of pending.values()){clearTimeout(task.timer);task.reject(new Error(t('پردازشگر تصویر متوقف شد. پروژه را ذخیره و صفحه را دوباره باز کنید.')));}pending.clear();engineReady=false;update();};

function status(message,error=false,progress=null){$('status').textContent=t(message);$('statusBox').classList.toggle('error',error);$('progress').hidden=progress===null;if(progress!==null)$('progress').value=progress;}
function stop(){playing=false;playToken++;$('play').textContent=t('پخش پیش‌نمایش');}
function lock(value){busy=value;stop();$('workspace').disabled=value;$('language').disabled=value;document.body.classList.toggle('busy',value);$('loadProject').disabled=value;$('saveProject').disabled=value||!photos.length;update();}
function invalidate(){revision++;preparedRevision=-1;for(const b of previewCache.values())b.close();previewCache.clear();stop();dirty=true;$('result').hidden=true;$('video').pause();}
function aspect(){const r=$('ratio').value==='custom'?Number($('ratioW').value)/Number($('ratioH').value):Number($('ratio').value);if(!Number.isFinite(r)||r<.25||r>4)throw new Error(t('نسبت عرض به ارتفاع باید بین ۱:۴ و ۴:۱ باشد.'));return r;}
function options(){
  const hold=Number($('hold').value),end=Number($('endHold').value),transition=Number($('transition').value);
  if(!Number.isFinite(hold)||hold<.2||hold>10||!Number.isFinite(end)||end<0||end>10)throw new Error(t('زمان هر عکس باید بین ۰٫۲ تا ۱۰ ثانیه و مکث پایان بین ۰ تا ۱۰ باشد.'));
  const ratio=aspect(),long=Number($('resolution').value);
  return {hold,end,transition,ratio,width:Math.round((ratio>=1?long:long*ratio)/2)*2,height:Math.round((ratio>=1?long/ratio:long)/2)*2,reveal:$('reveal').checked};
}
function photoData(){return photos.map(p=>({id:p.id,corners:p.corners,status:p.status}));}
function duration(o){return photos.length*Math.round(o.hold*30)/30+Math.max(0,photos.length-1)*Math.round(o.transition*30)/30+Math.round(o.end*30)/30+(o.reveal?1.2:0);}

function update(){
  $('count').textContent=t(`${fa.format(photos.length)} عکس`);
  const ready=photos.length>=2&&photos.every(p=>['manual','auto'].includes(p.status));
  const anchor=photos.find(p=>p.id===reference);
  $('autoAlign').disabled=busy||!engineReady||photos.length<2||anchor?.status!=='manual';
  $('previewMode').disabled=busy||!ready;
  $('export').disabled=busy||!ready||!('VideoEncoder'in window);
  $('saveProject').disabled=busy||!photos.length;
  for(const id of ['sort','reverse'])$(id).disabled=busy||photos.length<2;
  $('earlier').disabled=busy||selected<=0;$('later').disabled=busy||selected<0||selected>=photos.length-1;
  $('photoActions').hidden=selected<0;$('reference').checked=photos[selected]?.id===reference;
  const missing=photos.filter(p=>!['manual','auto'].includes(p.status)).length;
  $('alignmentSummary').textContent=!photos.length?t('ابتدا عکس‌ها را اضافه کنید.'):missing?t(`${fa.format(missing)} عکس نیاز به تنظیم دارد.`):t('همهٔ عکس‌ها آماده‌اند؛ پیش‌نمایش را مرور کنید.');
  $('scrub').max=Math.max(0,photos.length-1);$('scrub').value=Math.max(0,selected);
  try{$('duration').textContent=photos.length?t(`${fa.format(duration(options()))} ثانیه`):'—';}catch{$('duration').textContent=t('تنظیمات را بررسی کنید');}
  $('customRatio').hidden=$('ratio').value!=='custom';
}

function list(){
  const container=$('photoList');container.replaceChildren();
  if(!photos.length){const empty=document.createElement('div');empty.className='empty-list';empty.textContent=t('داستان با اولین عکس شروع می‌شود.');container.append(empty);}
  photos.forEach((p,i)=>{
    const button=document.createElement('button');button.className='photo-card'+(i===selected?' selected':'');button.dataset.photo=p.id;button.setAttribute('aria-pressed',String(i===selected));
    const img=document.createElement('img');img.src=p.thumb;img.alt='';
    const copy=document.createElement('span');copy.className='card-copy';const name=document.createElement('strong');name.textContent=p.name;name.title=p.name;
    const state=document.createElement('small');const accepted=['manual','auto'].includes(p.status);state.className=accepted?'accepted':'pending';
    state.textContent=(p.id===reference?t('مرجع · '):'')+(p.status==='manual'?t('گوشه‌ها تأیید شد'):p.status==='auto'?t('هم‌تراز خودکار'):t('نیاز به تنظیم'));
    const number=document.createElement('span');number.className='number';number.textContent=fa.format(i+1);
    copy.append(name,state);button.append(img,copy,number);button.onclick=()=>{if(!busy)select(i);};container.append(button);
  });update();
}

async function addFiles(files,restoring=false){
  if(busy)return;lock(true);let failures=0;
  try{
    const chosen=Array.from(files).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    if(photos.length+chosen.length>80)throw new Error(t('حداکثر ۸۰ عکس در هر پروژه قابل پردازش است.'));
    for(let i=0;i<chosen.length;i++){
      const file=chosen[i];status(t(`در حال خواندن عکس ${fa.format(i+1)} از ${fa.format(chosen.length)}…`),false,i/chosen.length);
      try{
        if(!/\.(jpe?g|png|webp)$/i.test(file.name)||file.size>30*1024*1024)throw new Error('unsupported');
        const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
        if(bitmap.width*bitmap.height>60000000){bitmap.close();throw new Error('too large');}
        const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
        const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
        const id=crypto.randomUUID(),image=ctx.getImageData(0,0,canvas.width,canvas.height);
        const result=await rpc('add',{id,image});
        const thumb=document.createElement('canvas');thumb.width=96;thumb.height=Math.round(96*canvas.height/canvas.width);thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
        photos.push({id,name:file.name,width:canvas.width,height:canvas.height,data:canvas.toDataURL('image/jpeg',.96),thumb:thumb.toDataURL('image/jpeg',.8),corners:result.corners,guess:structuredClone(result.corners),status:'pending'});
      }catch(e){failures++;console.warn('Image skipped:',file.name,e.message);}
    }
    if(!reference&&photos.length)reference=photos.at(-1).id;
    invalidate();selected=photos.findIndex(p=>p.id===reference);mode='edit';list();await select(selected);
    status(failures?t(`${fa.format(failures)} فایل خوانده نشد. JPG، PNG یا WebP زیر ۳۰ مگابایت انتخاب کنید.`):t('چهار گوشهٔ بوم در عکس مرجع را تنظیم و تأیید کنید؛ سپس هم‌ترازی خودکار را بزنید.'),!!failures);
  }catch(e){status(e.message,true);}finally{lock(false);$('fileInput').value='';}
}

async function select(index){
  selected=index;stop();list();const p=photos[index];
  $('welcome').hidden=!!p;$('editorCanvas').hidden=!p||mode!=='edit';$('previewCanvas').hidden=!p||mode!=='preview';$('cornerControls').hidden=!p||mode!=='edit';$('playback').hidden=!p||mode!=='preview';$('frameBadge').hidden=!p;
  $('editMode').classList.toggle('active',mode==='edit');$('previewMode').classList.toggle('active',mode==='preview');
  $('photoName').textContent=p?.name||t('هنوز عکسی انتخاب نشده');$('frameBadge').textContent=p?t(`مرحلهٔ ${fa.format(index+1)} از ${fa.format(photos.length)}`):'';
  if(!p)return;
  $('frameNumber').textContent=`${fa.format(index+1)} / ${fa.format(photos.length)}`;
  if(mode==='edit'){coordinateInputs();await drawEditor();}else await showPreview(index);
}

let editorImage=null;
async function drawEditor(){
  const p=photos[selected];if(!p||mode!=='edit')return;const token=++viewToken;
  if(editorImage?.id!==p.id){const image=new Image();image.src=p.data;await image.decode();if(token!==viewToken)return;editorImage={id:p.id,image};}
  const canvas=$('editorCanvas'),rect=$('stage').getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);
  const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
  const scale=Math.min((rect.width-70)/p.width,(rect.height-70)/p.height),w=p.width*scale,h=p.height*scale,x=(rect.width-w)/2,y=(rect.height-h)/2;
  editorGeometry={x,y,w,h};ctx.drawImage(editorImage.image,x,y,w,h);
  const points=p.corners.map(q=>[x+q[0]*w,y+q[1]*h]);
  ctx.fillStyle='#10171080';ctx.beginPath();ctx.rect(x,y,w,h);ctx.moveTo(...points[0]);for(let i=3;i>=0;i--)ctx.lineTo(...points[i]);ctx.fill('evenodd');
  ctx.strokeStyle='#c6f49b';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(q=>ctx.lineTo(...q));ctx.closePath();ctx.stroke();
  points.forEach((q,i)=>{ctx.beginPath();ctx.arc(q[0],q[1],i===activeCorner?10:8,0,Math.PI*2);ctx.fillStyle=i===activeCorner?'#c6f49b':'#182219';ctx.fill();ctx.lineWidth=2;ctx.stroke();ctx.fillStyle=i===activeCorner?'#14200f':'#c6f49b';ctx.font='bold 11px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),q[0],q[1]);});
}
function coordinateInputs(){
  const p=photos[selected];if(!p)return;const names=[t('بالا چپ'),t('بالا راست'),t('پایین راست'),t('پایین چپ')];$('coordinates').replaceChildren();
  p.corners.forEach((point,i)=>{const box=document.createElement('div');box.className='coordinate';const label=document.createElement('div');label.textContent=names[i];box.append(label);
    point.forEach((v,j)=>{const input=document.createElement('input');input.type='number';input.step='.1';input.min='-30';input.max='130';input.value=(v*100).toFixed(2);input.id=`point${i}${j?'y':'x'}`;input.setAttribute('aria-label',t(`${names[i]} ${j?'عمودی':'افقی'} درصد`));input.onchange=()=>{const n=Number(input.value)/100;if(Number.isFinite(n)&&n>=-.3&&n<=1.3){p.corners[i][j]=n;edited();drawEditor();}};box.append(input);});$('coordinates').append(box);});
}
function edited(){const p=photos[selected];p.status='pending';invalidate();list();}
document.querySelectorAll('[data-corner]').forEach(button=>button.onclick=()=>{activeCorner=Number(button.dataset.corner);document.querySelectorAll('[data-corner]').forEach(b=>b.classList.toggle('active',b===button));drawEditor();$('editorCanvas').focus();});
$('editorCanvas').onpointerdown=e=>{
  if(busy||!editorGeometry)return;const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,g=editorGeometry,p=photos[selected];
  let nearest=-1,distance=28; p.corners.forEach((q,i)=>{const d=Math.hypot(x-g.x-q[0]*g.w,y-g.y-q[1]*g.h);if(d<distance){distance=d;nearest=i;}});
  if(nearest<0)nearest=activeCorner;activeCorner=nearest;drag=nearest;e.currentTarget.setPointerCapture(e.pointerId);moveCorner(e);document.querySelectorAll('[data-corner]').forEach(b=>b.classList.toggle('active',Number(b.dataset.corner)===activeCorner));
};
function moveCorner(e){if(drag===null||busy)return;const r=$('editorCanvas').getBoundingClientRect(),g=editorGeometry;photos[selected].corners[drag]=[Math.max(-.3,Math.min(1.3,(e.clientX-r.left-g.x)/g.w)),Math.max(-.3,Math.min(1.3,(e.clientY-r.top-g.y)/g.h))];edited();drawEditor();}
$('editorCanvas').onpointermove=moveCorner;
$('editorCanvas').onpointerup=$('editorCanvas').onpointercancel=()=>{drag=null;coordinateInputs();};
$('editorCanvas').onkeydown=e=>{if(busy||!photos[selected])return;const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta)return;e.preventDefault();const p=photos[selected],amount=e.shiftKey?10:1;p.corners[activeCorner][0]=Math.max(-.3,Math.min(1.3,p.corners[activeCorner][0]+delta[0]*amount/p.width));p.corners[activeCorner][1]=Math.max(-.3,Math.min(1.3,p.corners[activeCorner][1]+delta[1]*amount/p.height));edited();coordinateInputs();drawEditor();};
new ResizeObserver(()=>{if(mode==='edit')drawEditor();}).observe($('stage'));

$('confirmCorners').onclick=async()=>{
  const p=photos[selected];if(!p)return;
  if(!await rpc('validate',{corners:p.corners})){status(t('گوشه‌ها نامعتبرند. ترتیب: بالا چپ، بالا راست، پایین راست، پایین چپ؛ خطوط نباید همدیگر را قطع کنند.'),true);return;}
  const wasReference=p.id===reference;
  if($('reference').checked||!reference)reference=p.id;
  if(wasReference||p.id===reference)photos.forEach(q=>{if(q.id!==p.id&&q.status==='auto')q.status='pending';});
  p.status='manual';invalidate();list();status(p.id===reference?t('عکس مرجع آماده است. حالا هم‌ترازی خودکار را اجرا کنید.'):t('گوشه‌های این عکس تأیید شد.'));
};
$('resetCorners').onclick=()=>{photos[selected].corners=structuredClone(photos[selected].guess);edited();coordinateInputs();drawEditor();};
$('autoAlign').onclick=async()=>{
  lock(true);status(t('در حال هم‌ترازی…'),false,0);
  try{
    const result=await rpc('align',{photos:photoData(),reference,ratio:aspect()},p=>status(p.message,false,p.progress));
    for(const r of result)Object.assign(photos.find(p=>p.id===r.id),r);
    invalidate();list();const missing=photos.findIndex(p=>p.status==='pending');
    if(missing>=0){mode='edit';await select(missing);status(t('عکس‌های «نیاز به تنظیم» جزئیات مشترک کافی ندارند. چهار گوشهٔ بوم را دستی تأیید کنید.'));}
    else{mode='preview';await select(selected);status(t('هم‌ترازی انجام شد. تمام مراحل را در پیش‌نمایش بررسی کنید.'));}
  }catch(e){status(e.message,true);}finally{lock(false);}
};

async function prepare(){if(preparedRevision===revision)return;const requested=revision;const result=await rpc('prepare',{photos:photoData(),ratio:aspect()});if(requested!==revision)return prepare();preparedRevision=requested;$('cornerHint').textContent=t(`کادر مشترک: ${fa.format(result.retained)}٪ از سطح بوم. برای اصلاح، گوشه‌ها را جابه‌جا کنید.`);return result;}
async function previewFrame(index){await prepare();const requested=revision,p=photos[index];if(!p)throw new Error(t('عکس یافت نشد.'));if(previewCache.has(p.id))return previewCache.get(p.id);const ratio=aspect(),h=540,w=Math.round(h*ratio);const bitmap=await rpc('frame',{photo:p.id,width:w,height:h});if(requested!==revision){bitmap.close();return previewFrame(index);}previewCache.get(p.id)?.close();previewCache.set(p.id,bitmap);return bitmap;}
async function showPreview(index){const token=++viewToken;try{const bitmap=await previewFrame(index);if(token!==viewToken||mode!=='preview')return;const canvas=$('previewCanvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);}catch(e){status(e.message,true);}}
$('editMode').onclick=()=>{mode='edit';select(selected);};
$('previewMode').onclick=()=>{mode='preview';select(selected);};
$('scrub').oninput=()=>{stop();select(Number($('scrub').value));};
$('play').onclick=async()=>{
  if(playing){stop();return;}const token=++playToken;playing=true;$('play').textContent=t('توقف');
  try{
    const o=options();for(let i=0;i<photos.length;i++){if(!playing||token!==playToken)return;status(t('آماده‌سازی پیش‌نمایش…'),false,(i+1)/photos.length);await previewFrame(i);}
    status(t('پیش‌نمایش کادر مشترک؛ نمای باز پایان در فایل خروجی اضافه می‌شود.'));
    const start=performance.now(),period=o.hold+o.transition,total=photos.length*period;
    const tick=now=>{
      if(!playing||token!==playToken)return;const time=((now-start)/1000)%total,index=Math.min(photos.length-1,Math.floor(time/period));
      if(selected!==index){selected=index;list();$('photoName').textContent=photos[index].name;}
      const a=previewCache.get(photos[index].id),b=previewCache.get(photos[Math.min(index+1,photos.length-1)].id),canvas=$('previewCanvas');
      if(canvas.width!==a.width){canvas.width=a.width;canvas.height=a.height;}const ctx=canvas.getContext('2d');ctx.globalAlpha=1;ctx.drawImage(a,0,0);
      const local=time-index*period;if(o.transition&&local>o.hold){ctx.globalAlpha=(local-o.hold)/o.transition;ctx.drawImage(b,0,0);ctx.globalAlpha=1;}
      $('scrub').value=index;$('frameNumber').textContent=`${fa.format(index+1)} / ${fa.format(photos.length)}`;$('frameBadge').textContent=t(`مرحلهٔ ${fa.format(index+1)}`);requestAnimationFrame(tick);
    };requestAnimationFrame(tick);
  }catch(e){stop();status(e.message,true);}
};

$('export').onclick=async()=>{
  let output=null;lock(true);cancelled=false;$('cancel').disabled=false;$('cancel').hidden=false;status(t('آماده‌سازی ویدیو…'),false,0);
  try{
    const o=options();await prepare();let codec='avc',extension='mp4';
    if(!await canEncodeVideo('avc',{width:o.width,height:o.height})){codec='vp9';extension='webm';if(!await canEncodeVideo(codec,{width:o.width,height:o.height})){codec='vp8';if(!await canEncodeVideo(codec,{width:o.width,height:o.height}))throw new Error(t('مرورگر امکان ساخت ویدیو ندارد. این سایت را در Chrome یا Edge به‌روز باز کنید.'));}}
    const canvas=document.createElement('canvas');canvas.width=o.width;canvas.height=o.height;const ctx=canvas.getContext('2d',{alpha:false});
    output=new Output({format:extension==='mp4'?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target:new BufferTarget()});
    const source=new CanvasSource(canvas,{codec,quality:new Quality('high')});output.addVideoTrack(source,{frameRate:30});await output.start();
    const hold=Math.round(o.hold*30),transition=Math.round(o.transition*30),ending=Math.round(o.end*30),reveal=o.reveal?36:0,total=photos.length*hold+(photos.length-1)*transition+ending+reveal;
    let count=0,current=await rpc('frame',{photo:photos[0].id,width:o.width,height:o.height});
    try{
      for(let i=0;i<photos.length;i++){
        ctx.globalAlpha=1;ctx.drawImage(current,0,0);
        for(let j=0;j<hold;j++){if(cancelled)throw new Error(t('ساخت ویدیو لغو شد.'));await source.add(count++/30,1/30);if(count%15===0){status(t(`ساخت ویدیو · ${fa.format(count/total*100)}٪`),false,count/total);await nextPaint();}}
        if(i<photos.length-1){const next=await rpc('frame',{photo:photos[i+1].id,width:o.width,height:o.height});try{for(let j=0;j<transition;j++){if(cancelled)throw new Error(t('ساخت ویدیو لغو شد.'));ctx.globalAlpha=1;ctx.drawImage(current,0,0);ctx.globalAlpha=(j+1)/(transition+1);ctx.drawImage(next,0,0);ctx.globalAlpha=1;await source.add(count++/30,1/30);if(count%15===0){status(t(`ساخت ویدیو · ${fa.format(count/total*100)}٪`),false,count/total);await nextPaint();}}}catch(e){next.close();throw e;}current.close();current=next;}
      }
      for(let j=0;j<reveal;j++){if(cancelled)throw new Error(t('ساخت ویدیو لغو شد.'));let t=(j+1)/reveal;t=t*t*(3-2*t);const full=await rpc('frame',{photo:photos.at(-1).id,width:o.width,height:o.height,reveal:t});ctx.globalAlpha=1;ctx.drawImage(full,0,0);full.close();await source.add(count++/30,1/30);}
      for(let j=0;j<ending;j++){if(cancelled)throw new Error(t('ساخت ویدیو لغو شد.'));await source.add(count++/30,1/30);if(j%15===0)await nextPaint();}
    }finally{current.close();}
    source.close();status(t('نهایی‌سازی فایل…'),false,.99);await output.finalize();
    if(cancelled)throw new Error(t('ساخت ویدیو لغو شد.'));
    const blob=new Blob([output.target.buffer],{type:extension==='mp4'?'video/mp4':'video/webm'});if(outputURL)URL.revokeObjectURL(outputURL);outputURL=URL.createObjectURL(blob);
    $('download').href=outputURL;$('download').download=`painting-timelapse.${extension}`;$('download').textContent=t(`دانلود ${extension.toUpperCase()}`);$('video').src=outputURL;
    $('resultInfo').textContent=t(`${fa.format(count/30)} ثانیه · ${o.width} × ${o.height} · ${fa.format(blob.size/1048576)} مگابایت`);
    $('result').hidden=false;status(extension==='mp4'?t('ویدیوی شما آماده است. برای ذخیره، دانلود MP4 را بزنید.'):t('مرورگر از MP4 پشتیبانی نکرد؛ خروجی WebM آماده است.'));$('result').scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(e){if(output)try{await output.cancel();}catch{}status(e.message,true);}finally{$('cancel').hidden=true;lock(false);}
};
$('cancel').onclick=()=>{cancelled=true;$('cancel').disabled=true;status(t('در حال لغو…'));};

function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('saveProject').onclick=()=>{
  const config=Object.fromEntries(settings.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
  const project={format:'painting-timelapse',version:1,reference:photos.findIndex(p=>p.id===reference),settings:config,photos:photos.map(({name,data,corners,status})=>({name,data,corners,status}))};
  saveBlob(new Blob([JSON.stringify(project)],{type:'application/json'}),'painting-timelapse.project.json');dirty=false;status(t('پروژه شامل عکس‌ها و تنظیمات ذخیره شد؛ بعداً با «باز کردن پروژه» ادامه دهید.'));
};
$('loadProject').onclick=()=>$('projectInput').click();
$('projectInput').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;if(photos.length&&!confirm(t('پروژهٔ فعلی جایگزین می‌شود. اگر لازم است، ابتدا آن را ذخیره کنید. ادامه می‌دهید؟'))){e.target.value='';return;}
  lock(true);
  try{
    if(file.size>150*1048576)throw new Error(t('حجم پروژه بیشتر از ۱۵۰ مگابایت است.'));const project=JSON.parse(await file.text());
    if(project.format!=='painting-timelapse'||project.version!==1||!Array.isArray(project.photos)||!project.photos.length||project.photos.length>80||!Number.isInteger(project.reference)||project.reference<0||project.reference>=project.photos.length)throw new Error(t('فایل پروژه معتبر نیست.'));
    const decoded=[];
    // Validate all content before replacing the current project.
    for(const p of project.photos){
      const bounded=Array.isArray(p.corners)&&p.corners.length===4&&p.corners.every(q=>Array.isArray(q)&&q.length===2&&q.every(v=>Number.isFinite(v)&&v>=-.3&&v<=1.3));
      if(typeof p.name!=='string'||p.name.length>500||typeof p.data!=='string'||p.data.length>20*1048576||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.data)||!['manual','auto','pending'].includes(p.status)||!bounded||(p.status!=='pending'&&!await rpc('validate',{corners:p.corners})))throw new Error(t('عکس یا مختصات داخل پروژه معتبر نیست.'));
      const img=new Image();img.src=p.data;await img.decode();if(img.width>1600||img.height>1600)throw new Error(t('اندازهٔ عکس پروژه پشتیبانی نمی‌شود.'));decoded.push(img);
    }
    await rpc('clear');photos=[];reference=null;invalidate();
    for(let i=0;i<project.photos.length;i++){
      const p=project.photos[i],img=decoded[i],canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const id=crypto.randomUUID();const result=await rpc('add',{id,image:ctx.getImageData(0,0,img.width,img.height)});
      const thumb=document.createElement('canvas');thumb.width=96;thumb.height=Math.round(96*img.height/img.width);thumb.getContext('2d').drawImage(img,0,0,thumb.width,thumb.height);
      photos.push({...p,id,width:img.width,height:img.height,thumb:thumb.toDataURL('image/jpeg',.8),guess:result.corners});status(t('باز کردن پروژه…'),false,(i+1)/project.photos.length);
    }
    for(const id of settings)if(project.settings&&Object.hasOwn(project.settings,id)){const el=$(id),v=project.settings[id];if(el.type==='checkbox')el.checked=v===true;else if(el.tagName==='SELECT'){if([...el.options].some(o=>o.value===v))el.value=v;}else if(Number.isFinite(Number(v))&&Number(v)>=Number(el.min)&&Number(v)<=Number(el.max))el.value=v;}
    reference=photos[project.reference].id;mode='edit';selected=project.reference;editorImage=null;dirty=false;list();await select(selected);status(t('پروژه باز شد. عکس‌ها و تنظیمات آماده‌اند.'));
  }catch(err){status(t('باز کردن پروژه ناموفق بود: ')+err.message,true);}finally{lock(false);e.target.value='';}
};

for(const id of ['addFiles','start'])$(id).onclick=()=>$('fileInput').click();
$('fileInput').onchange=e=>addFiles(e.target.files);
for(const event of ['dragenter','dragover'])$('addFiles').addEventListener(event,e=>{e.preventDefault();$('addFiles').classList.add('dragging');});
for(const event of ['dragleave','drop'])$('addFiles').addEventListener(event,e=>{e.preventDefault();$('addFiles').classList.remove('dragging');if(event==='drop'&&!busy)addFiles(e.dataTransfer.files);});
$('sort').onclick=()=>{const id=photos[selected]?.id;photos.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));invalidate();select(photos.findIndex(p=>p.id===id));};
$('reverse').onclick=()=>{const id=photos[selected]?.id;photos.reverse();invalidate();select(photos.findIndex(p=>p.id===id));};
for(const [id,delta]of [['earlier',-1],['later',1]])$(id).onclick=()=>{const other=selected+delta;if(other<0||other>=photos.length)return;[photos[selected],photos[other]]=[photos[other],photos[selected]];invalidate();select(other);};
$('remove').onclick=async()=>{const p=photos[selected];if(!p)return;await rpc('remove',{id:p.id});photos.splice(selected,1);if(p.id===reference){reference=photos.at(-1)?.id||null;photos.forEach(q=>{if(q.status==='auto')q.status='pending';});}invalidate();mode='edit';editorImage=null;select(Math.min(selected,photos.length-1));};
for(const id of settings)$(id).addEventListener('change',()=>{invalidate();update();if(mode==='preview')showPreview(selected);});
$('help').onclick=()=>$('guide').showModal();$('closeHelp').onclick=()=>$('guide').close();
window.addEventListener('beforeunload',e=>{if(dirty||busy){e.preventDefault();e.returnValue='';}});
if(!('VideoEncoder'in window))$('codecNote').textContent=t('برای ساخت ویدیو از Chrome یا Edge به‌روز استفاده کنید.');
if(location.protocol==='file:')status(t('این ابزار باید از GitHub Pages یا سرور محلی باز شود؛ بازکردن مستقیم فایل HTML کافی نیست.'),true);
initLanguage(()=>{update();list();if(selected>=0)select(selected);});
rpc('init').then(()=>{engineReady=true;update();status(t('آماده است. عکس‌های مراحل نقاشی را اضافه کنید.'));}).catch(e=>status(e.message,true));
