'use strict';
const $=id=>document.getElementById(id), absolute=name=>new URL(name,location.href).href;
const state={rows:new Map(),db:null,worker:null,initializing:null,working:false,paused:false,stream:null,capturing:false,filter:'all',limit:80,recentLimit:30,editId:null,editURL:null,thumbURLs:[],initMs:null,barcode:null,barcodeSeq:0};
const statuses={queued:'未処理',processing:'認識中',review:'要確認',error:'認識失敗',confirmed:'確認済'};
const labels={heading:'品番',part:'品番',name:'品名',english:'英語品名',lot:'ロット／識別番号',dateCode:'日付等コード',packageQty:'包装数量',actualQty:'現物数量',location:'保管場所',note:'備考'};
const fieldNames=['part','name','english','lot','dateCode','packageQty','actualQty','location','note','condition'];
const blank=()=>Object.fromEntries(fieldNames.map(k=>[k,'']));
const now=()=>Date.now();
const fmtMs=v=>Number.isFinite(v)?(v/1000).toFixed(2)+'秒':'—';
let toastTimer;
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2800);}
function engineStatus(label,message,pct,kind=''){$('engineState').textContent=label;$('engineState').className='tag '+kind;$('engineMessage').textContent=message;$('engineBar').style.width=Math.max(0,Math.min(100,pct||0))+'%';}
function safeError(e){return (e?.message||String(e||'不明なエラー')).slice(0,350);}
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('inventory-ocr-local-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('records',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('他のタブを閉じてください'));});}
function idbChange(fn){return new Promise((resolve,reject)=>{const tx=state.db.transaction('records','readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('保存中断'));fn(tx.objectStore('records'));});}
function getAll(){return new Promise((resolve,reject)=>{const q=state.db.transaction('records').objectStore('records').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
async function put(row,renderNow=true){await idbChange(s=>s.put(row));state.rows.set(row.id,row);if(renderNow)render();return row;}
async function remove(id){await idbChange(s=>s.delete(id));state.rows.delete(id);render();}
const sorted=()=>[...state.rows.values()].sort((a,b)=>b.createdAt-a.createdAt||b.id.localeCompare(a.id));
const pending=()=>[...state.rows.values()].filter(r=>r.status==='queued'||r.status==='processing');
function badge(r){const s=document.createElement('span');s.className='tag '+(r.status==='confirmed'?'good':r.status==='error'?'error':r.status==='review'?'warn':'');s.textContent=statuses[r.status]||r.status;return s;}
function validEnglishName(value){return ![...String(value||'').normalize('NFKC')].some(c=>/\p{L}/u.test(c)&&!/\p{Script=Latin}/u.test(c));}
function englishName(fields){return [fields?.english,fields?.name].map(v=>String(v||'').normalize('NFKC').trim()).find(v=>v&&validEnglishName(v))||'';}
const partKey=v=>String(v??'').normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'');
const eligibleDuplicate=r=>!r.isSample&&['review','confirmed','error'].includes(r.status)&&!!partKey(r.fields?.part);
let duplicateCounts=new Map();
function rebuildDuplicates(rows){duplicateCounts=new Map();for(const r of rows)if(eligibleDuplicate(r)){const k=partKey(r.fields.part);duplicateCounts.set(k,(duplicateCounts.get(k)||0)+1);}}
function isDuplicate(r){return eligibleDuplicate(r)&&(duplicateCounts.get(partKey(r.fields.part))||0)>1;}
function notifyDuplicate(r){if(!isDuplicate(r))return false;try{navigator.vibrate?.([100,100,100,100,100]);}catch(_){}toast('⚠️ 同じ品番が登録されています：'+r.fields.part);return true;}
function recordNode(r){const button=document.createElement('button');button.className='record';button.type='button';button.disabled=r.status==='queued'||r.status==='processing';button.addEventListener('click',()=>openEditor(r.id));const img=document.createElement('img');img.alt='ラベル';if(r.blob){const url=URL.createObjectURL(r.blob);state.thumbURLs.push(url);img.src=url;}img.loading='lazy';const left=document.createElement('div');left.className='rec-text';const title=document.createElement('b');title.textContent=r.fields?.part|| (r.status==='queued'||r.status==='processing'?'読み取り待ち':'品番未認識');if(isDuplicate(r)){const mark=document.createElement('span');mark.textContent=' ⚠️';mark.title='同じ品番の記録あり';mark.setAttribute('aria-label','重複品番');title.append(mark);}const desc=document.createElement('span');desc.textContent=[englishName(r.fields),r.fields?.location].filter(Boolean).join(' ／ ')||r.filename||'';const time=document.createElement('span');time.textContent=new Date(r.createdAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})+(r.isSample?' · テスト画像':'');left.append(title,desc,time);const right=document.createElement('div');right.className='rec-right';const qty=document.createElement('span');qty.textContent=r.fields?.actualQty!==''&&r.fields?.actualQty!=null?'実数 '+r.fields.actualQty:(r.fields?.packageQty?'包装 '+r.fields.packageQty:'');right.append(badge(r),qty);button.append(img,left,right);const item=document.createElement('div');item.className='record-item';const qtyControls=document.createElement('div');qtyControls.className='record-qty';const minus=document.createElement('button');minus.type='button';minus.className='qty-step';minus.textContent='−';minus.setAttribute('aria-label','現物数量を1減らす');const qtyValue=document.createElement('output');qtyValue.textContent=String(r.fields?.actualQty??'0');qtyValue.setAttribute('aria-label','現物数量');const plus=document.createElement('button');plus.type='button';plus.className='qty-step';plus.textContent='＋';plus.setAttribute('aria-label','現物数量を1増やす');const changeQty=async delta=>{const current=state.rows.get(r.id);if(!current||['queued','processing'].includes(current.status))return;const base=Number.parseInt(current.fields?.actualQty,10);const next=Math.max(0,(Number.isFinite(base)?base:0)+delta);minus.disabled=true;plus.disabled=true;try{await put({...current,fields:{...current.fields,actualQty:String(next)},updatedAt:now()});render();}catch(e){minus.disabled=false;plus.disabled=false;toast('数量の保存に失敗しました：'+safeError(e));}};minus.disabled=button.disabled;plus.disabled=button.disabled;minus.addEventListener('click',e=>{e.stopPropagation();changeQty(-1);});plus.addEventListener('click',e=>{e.stopPropagation();changeQty(1);});qtyControls.append(minus,qtyValue,plus);const trash=document.createElement('button');trash.type='button';trash.className='record-trash';trash.textContent='🗑';trash.setAttribute('aria-label','記録を削除：'+title.textContent);trash.title='この記録を削除';trash.disabled=button.disabled;trash.addEventListener('click',async e=>{e.stopPropagation();const current=state.rows.get(r.id);if(!current||['queued','processing'].includes(current.status))return;if(!confirm('この1件の写真と記録を削除しますか？'))return;trash.disabled=true;try{await remove(r.id);toast('削除しました');}catch(e){trash.disabled=false;toast(safeError(e));}});item.append(button,qtyControls,trash);return item;}
function renderList(container,rows){container.replaceChildren();if(!rows.length){const el=document.createElement('div');el.className='empty';el.textContent='記録はありません';container.append(el);return;}const frag=document.createDocumentFragment();rows.forEach(r=>frag.append(recordNode(r)));container.append(frag);}
function render(){const rows=sorted();rebuildDuplicates(rows);$('total').textContent=rows.length;$('tabCount').textContent=rows.length;$('waiting').textContent=pending().length;$('unverified').textContent=rows.filter(r=>r.status==='review'||r.status==='error').length;$('confirmed').textContent=rows.filter(r=>r.status==='confirmed').length;
 const measured=rows.filter(r=>Number.isFinite(r.processingMs)&&r.status!=='error').sort((a,b)=>(b.finishedAt||0)-(a.finishedAt||0));
 $('avg').textContent=fmtMs(measured.length?measured.reduce((a,r)=>a+r.processingMs,0)/measured.length:null);
 $('last').textContent=fmtMs(measured[0]?.processingMs);$('initTime').textContent=fmtMs(state.initMs);$('avgWait').textContent=fmtMs(measured.length?measured.reduce((a,r)=>a+(r.waitMs||0),0)/measured.length:null);
 $('resume').hidden=!pending().length||state.working;$('clear').disabled=state.working||state.capturing||!rows.length;
 const previous=state.thumbURLs;state.thumbURLs=[];
 const recent=$('recent'),recentTop=recent.scrollTop;renderList(recent,rows.slice(0,state.recentLimit));recent.scrollTop=recentTop;
 const q=$('search').value.normalize('NFKC').toLowerCase().trim();
 const filtered=rows.filter(r=>(state.filter==='all'||(state.filter==='check'&&['review','error'].includes(r.status))||(state.filter==='done'&&r.status==='confirmed')||(state.filter==='pending'&&['queued','processing'].includes(r.status)))&&(!q||Object.values(r.fields||{}).join(' ').normalize('NFKC').toLowerCase().includes(q)));
 if(!$('recordsView').hidden){renderList($('records'),filtered.slice(0,state.limit));$('more').hidden=filtered.length<=state.limit;}else{$('records').replaceChildren();$('more').hidden=true;}
 previous.forEach(URL.revokeObjectURL);
}
function switchTab(tab){const scan=tab==='scan';$('scanView').hidden=!scan;$('recordsView').hidden=scan;$('tabScan').classList.toggle('active',scan);$('tabRecords').classList.toggle('active',!scan);$('tabScan').setAttribute('aria-pressed',String(scan));$('tabRecords').setAttribute('aria-pressed',String(!scan));if(!scan)stopCamera();render();}
async function ensureEngine(){
 if(state.worker)return state.worker;if(state.initializing)return state.initializing;
 $('preload').disabled=true;engineStatus('起動中','英語の認識データを準備しています…',5);
 const start=performance.now();
 state.initializing=(async()=>{
  try {
   if(!window.Tesseract)throw Error('OCRライブラリを読み込めません。ファイルをすべて公開してください。');
   const worker=await Tesseract.createWorker(['eng'],1,{workerPath:absolute('vendor/worker.min.js'),corePath:absolute('vendor/'),langPath:absolute('vendor/lang').replace(/\/$/,''),workerBlobURL:false,cacheMethod:'write',logger:m=>{
    if(m.status==='recognizing text'){engineStatus('認識中','画像を読み取り中…',Math.round(m.progress*100));}
    else if(!state.worker){const step=({'loading tesseract core':10,'initializing tesseract':25,'loading language traineddata':40,'initializing api':85})[m.status]||10;engineStatus('起動中','OCR準備中（初回は時間がかかります）',step+Math.round((m.progress||0)*10));}
   }});
   await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SPARSE_TEXT,preserve_interword_spaces:'0'});
   state.worker=worker;state.initMs=performance.now()-start;engineStatus('準備完了','撮影を継続できます。',100,'good');$('preload').textContent='OCR準備完了';render();return worker;
  }catch(e){engineStatus('起動失敗',safeError(e),0,'error');$('preload').textContent='OCRを再起動';throw e;}
  finally{state.initializing=null;$('preload').disabled=!!state.worker;}
 })();return state.initializing;
}
function canvasBlob(canvas,type='image/jpeg',quality=.92){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('画像の保存に失敗しました')),type,quality));}
async function imageToCanvas(blob){const url=URL.createObjectURL(blob);try{const img=new Image();img.src=url;await img.decode();const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)throw Error('画像サイズを取得できません');const scale=Math.min(1,1600/Math.max(w,h));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);return canvas;}finally{URL.revokeObjectURL(url);}}
function analyzeBarcodes(canvas){
 const nativeTask=typeof BarcodeDetector!=='undefined'?Promise.race([(async()=>{try{const found=await new BarcodeDetector().detect(canvas);return found.map(b=>({value:b.rawValue,zone:b.boundingBox.y+b.boundingBox.height/2<canvas.height*.5?'upper':'lower',format:b.format,box:{x:Math.floor(b.boundingBox.x),y:Math.floor(b.boundingBox.y),w:Math.ceil(b.boundingBox.width),h:Math.ceil(b.boundingBox.height)}}));}catch(_){return [];}})(),new Promise(resolve=>setTimeout(()=>resolve([]),800))]):Promise.resolve([]);
 let resolveMasks,resolveCodes;const maskTask=new Promise(r=>resolveMasks=r),codeTask=new Promise(r=>resolveCodes=r);
 try{
  if(!state.barcode)state.barcode=new Worker('barcode-worker.js?v=0.1.1');
  const worker=state.barcode,id=++state.barcodeSeq,data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
  const cleanup=()=>{clearTimeout(timer);worker.removeEventListener('message',onMessage);worker.removeEventListener('error',onError);};
  const fail=()=>{cleanup();resolveMasks([]);resolveCodes([]);worker.terminate();state.barcode=null;};
  const onMessage=e=>{if(e.data.id!==id)return;if(e.data.kind==='masks'){resolveMasks(e.data.masks||[]);return;}cleanup();resolveMasks(e.data.masks||[]);resolveCodes(e.data.results||[]);};
  const onError=()=>fail(),timer=setTimeout(fail,7000);
  worker.addEventListener('message',onMessage);worker.addEventListener('error',onError);worker.postMessage({id,buffer:data.data.buffer,w:canvas.width,h:canvas.height},[data.data.buffer]);
 }catch(_){resolveMasks([]);resolveCodes([]);}
 return {
  masks:Promise.all([maskTask,nativeTask]).then(([masks,native])=>{
   const extra=native.filter(b=>b.box.w>10&&b.box.h>10&&!masks.some(m=>LabelVision.rectOverlap(m,b.box)>b.box.w*b.box.h*.35));
   if(extra.length){const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;for(const b of extra){const q={x:Math.max(0,b.box.x),y:Math.max(0,b.box.y),w:Math.min(canvas.width-b.box.x,b.box.w),h:Math.min(canvas.height-b.box.y,b.box.h)};masks.push({...q,rects:[q],color:LabelVision.backgroundColor(data,canvas.width,canvas.height,q),source:'decoded'});}}
   return masks;
  }),
  codes:Promise.all([codeTask,nativeTask]).then(([codes,native])=>[...native.map(({box,...b})=>b),...codes.filter(b=>!native.some(n=>n.value===b.value))])
 };
}
function createCanvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c;}
function adaptiveDarkLabel(canvas){
 const ctx=canvas.getContext('2d',{willReadFrequently:true}),w=canvas.width,h=canvas.height,img=ctx.getImageData(0,0,w,h),data=img.data;
 const stride=w+1,integral=new Float32Array(stride*(h+1)),gray=new Uint8Array(w*h);
 for(let y=0;y<h;y++){let sum=0;for(let x=0;x<w;x++){let i=y*w+x,p=i*4;const g=gray[i]=(data[p]*77+data[p+1]*150+data[p+2]*29)>>8;sum+=g;integral[(y+1)*stride+x+1]=sum+integral[y*stride+x+1];}}
 const radius=Math.max(12,Math.round(Math.max(w,h)*.021));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const x0=Math.max(0,x-radius),x1=Math.min(w,x+radius+1),y0=Math.max(0,y-radius),y1=Math.min(h,y+radius+1);const avg=(integral[y1*stride+x1]-integral[y1*stride+x0]-integral[y0*stride+x1]+integral[y0*stride+x0])/((x1-x0)*(y1-y0));const val=gray[y*w+x]<avg-20?0:255,p=(y*w+x)*4;data[p]=data[p+1]=data[p+2]=val;data[p+3]=255;}
 // Remove only dark components touching the cut edge (usually background/label frame).
 const queue=new Int32Array(w*h);let head=0,tail=0;
 const push=(x,y)=>{const i=y*w+x,p=i*4;if(data[p]===0){data[p]=data[p+1]=data[p+2]=255;queue[tail++]=i;}};
 const edge=Math.min(4,Math.floor(Math.min(w,h)/4));
 for(let y=0;y<h;y++)for(let x=0;x<edge;x++){push(x,y);push(w-1-x,y);}
 for(let x=0;x<w;x++)for(let y=0;y<edge;y++){push(x,y);push(x,h-1-y);}
 while(head<tail){const i=queue[head++],x=i%w,y=Math.floor(i/w);if(x>0)push(x-1,y);if(x<w-1)push(x+1,y);if(y>0)push(x,y-1);if(y<h-1)push(x,y+1);}
 ctx.putImageData(img,0,0);
 const pad=20,out=createCanvas(w+2*pad,h+2*pad),o=out.getContext('2d');o.fillStyle='#fff';o.fillRect(0,0,out.width,out.height);o.drawImage(canvas,pad,pad);return out;
}
function prepareOCR(canvas,masks,presetMode=false){
 if(!masks.length)return {canvas,maskCount:0,cropped:false,angle:0};
 const copy=createCanvas(canvas.width,canvas.height),ctx=copy.getContext('2d');ctx.drawImage(canvas,0,0);
 for(const m of masks){
  const color=m.color||[255,255,255];ctx.fillStyle='rgb('+color.join(',')+')';
  for(const r of m.rects||[m])ctx.fillRect(r.x,r.y,r.w,r.h);
 }
 // Deskew only when long detected stripes provide a credible angle.
 const angle=LabelVision.estimateAngle(masks),theta=-angle,cos=Math.cos(theta),sin=Math.sin(theta);
 let work=copy,anchors=masks.map(({x,y,w,h})=>({x,y,w,h}));
 if(angle){
  work=createCanvas(Math.ceil(Math.abs(copy.width*cos)+Math.abs(copy.height*sin)),Math.ceil(Math.abs(copy.width*sin)+Math.abs(copy.height*cos)));
  const c=work.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,work.width,work.height);
  c.translate(work.width/2,work.height/2);c.rotate(theta);c.drawImage(copy,-copy.width/2,-copy.height/2);
  const transform=(x,y)=>({x:(x-copy.width/2)*cos-(y-copy.height/2)*sin+work.width/2,y:(x-copy.width/2)*sin+(y-copy.height/2)*cos+work.height/2});
  anchors=anchors.map(m=>{const points=[transform(m.x,m.y),transform(m.x+m.w,m.y),transform(m.x,m.y+m.h),transform(m.x+m.w,m.y+m.h)];const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));return {x,y,w:Math.max(...points.map(p=>p.x))-x,h:Math.max(...points.map(p=>p.y))-y};});
 }
 const largest=[...masks].sort((a,b)=>b.w*b.h-a.w*a.h)[0],color=largest.color||[255,255,255];
 const data=work.getContext('2d',{willReadFrequently:true}).getImageData(0,0,work.width,work.height).data;
 const crop=LabelVision.surfaceCrop(data,work.width,work.height,color,anchors);
 if(crop){const c=createCanvas(crop.w,crop.h);c.getContext('2d').drawImage(work,crop.x,crop.y,crop.w,crop.h,0,0,c.width,c.height);work=c;if(!presetMode&&color.reduce((a,b)=>a+b,0)/3<165)work=adaptiveDarkLabel(work);}else if(angle){work=copy;}
 // Keep the original photographed image unchanged; OCR uses the temporary copy.
 return {canvas:work,maskCount:masks.length,cropped:!!crop,angle:crop?Math.round(angle*180/Math.PI*10)/10:0};
}
async function preparePresetReference(file){
 const canvas=await imageToCanvas(file),data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data,masks=LabelVision.barcodeMasks(data,canvas.width,canvas.height);
 for(const m of masks)m.color=LabelVision.backgroundColor(data,canvas.width,canvas.height,m);
 const prepared=prepareOCR(canvas,masks,true),source=prepared.canvas,scale=Math.min(1,900/Math.max(source.width,source.height)),thumb=createCanvas(source.width*scale,source.height*scale);
 thumb.getContext('2d').drawImage(source,0,0,thumb.width,thumb.height);
 return {url:thumb.toDataURL('image/jpeg',.78),aspect:source.width/source.height,cropped:prepared.cropped};
}
async function pump(){
 if(state.working||!state.db||state.paused)return;state.working=true;render();
 try{
  if(![...state.rows.values()].some(r=>r.status==='queued'))return;
  let worker;
  try{worker=await ensureEngine();}catch(e){state.paused=true;toast('OCR準備に失敗しました。再起動してください。');return;}
  while(!state.paused){
   const row=[...state.rows.values()].filter(r=>r.status==='queued').sort((a,b)=>a.createdAt-b.createdAt)[0];if(!row)break;
   const started=now();const timer=performance.now();const running={...row,status:'processing',waitMs:Math.max(0,started-(row.queuedAt||row.createdAt))};await put(running);
   let resultRow;
   try{
    const canvas=await imageToCanvas(running.blob);const analysis=analyzeBarcodes(canvas);
    const masks=await analysis.masks,preset=null;
    let masked=prepareOCR(canvas,masks,!!preset),usePreset=!!preset&&InventoryPresets.compatible(preset,masked);
    if(preset&&!usePreset)masked=prepareOCR(canvas,masks);
    const ocrCanvas=usePreset?InventoryPresets.regionCanvas(masked.canvas,preset):masked.canvas;
    const blob=await canvasBlob(ocrCanvas,'image/png');let recognitionTimeout;const result=await Promise.race([worker.recognize(blob,{tessedit_pageseg_mode:usePreset?Tesseract.PSM.SPARSE_TEXT:masked.cropped&&masked.maskCount>=2?Tesseract.PSM.SINGLE_BLOCK:Tesseract.PSM.SPARSE_TEXT}, {text:true,tsv:true}),new Promise((_,reject)=>{recognitionTimeout=setTimeout(()=>reject(Error('OCR処理が60秒を超えました')),60000);})]).finally(()=>clearTimeout(recognitionTimeout));const codes=await analysis.codes;
    const raw=result.data.text||'';const parsed=usePreset?InventoryPresets.parseRegions(result.data.tsv,ocrCanvas.width,ocrCanvas.height,preset,codes):LabelParser.parse(raw,codes,result.data.tsv);
    const warnings=[...parsed.warnings];if(preset&&!usePreset)warnings.unshift('プリセットと写真の補正状態・縦横比が異なるため通常OCRで読み取りました。');if(usePreset&&!masked.cropped)warnings.unshift('ラベル位置の自動補正なし：指定枠と写真の位置が合っているか確認してください。');if(sharpness(canvas)<65)warnings.push('画像が不鮮明な可能性があります。ピントを確認してください');if(!raw.trim()&&!codes.length)warnings.push('認識結果が空です。画像を確認してください');
    if(Number.isFinite(result.data.confidence)&&result.data.confidence<65)warnings.push('OCRの信頼度が低い可能性があります');
    resultRow={...running,status:'review',fields:{...blank(),...parsed.fields,location:row.fields.location,note:row.fields.note||'',actualQty:row.fields.actualQty??'',condition:row.fields.condition??''},raw,codes,warnings,nameCandidates:parsed.nameCandidates,maskCount:masked.maskCount,cropped:masked.cropped,angle:masked.angle,ocrVersion:'0.2.2',presetApplied:usePreset,printedPart:parsed.printedPart,confidence:result.data.confidence,processingMs:performance.now()-timer,finishedAt:now()};
   }catch(e){if(safeError(e).includes('60秒')){try{await worker.terminate();}catch(_){}state.worker=null;state.paused=true;$('preload').disabled=false;$('preload').textContent='OCRを再起動';engineStatus('処理中断','OCRの応答に時間がかかっています。再起動してください。',0,'error');}resultRow={...running,status:'error',error:safeError(e),warnings:['読み取りに失敗しました。再読み取りまたは手入力してください。'],finishedAt:now(),processingMs:null};}
   await put(resultRow);notifyDuplicate(resultRow);
  }
  if(state.worker)engineStatus('準備完了','処理待ちがなくなりました。結果の確認へ進めます。',100,'good');
 }catch(e){state.paused=true;engineStatus('保存エラー',safeError(e),0,'error');toast('保存エラー：記録を確認してください');}
 finally{state.working=false;render();}
}
async function enqueue(blob,filename,meta={}){
 if(!state.db)throw Error('端末内の保存領域が利用できません');
 if(!blob||!blob.size)throw Error('空の画像です');
 if(locationIncomplete('scanLocationPicker'))throw Error('保管場所はアルファベットと数字の両方を選んでください');
 const createdAt=now(),id=crypto.randomUUID?crypto.randomUUID():String(createdAt)+'-'+Math.random().toString(36).slice(2);
 const row={id,createdAt,queuedAt:createdAt,filename,blob,preset:null,status:'queued',fields:{...blank(),actualQty:'1',condition:'新品',location:$('location').value.trim()},raw:'',codes:[],warnings:[],isSample:!!meta.isSample,captureMs:meta.captureMs??null};
 await put(row);return row;
}
async function addFiles(files){if(!files.length)return;if(locationIncomplete('scanLocationPicker')){toast('保管場所はアルファベットと数字の両方を選んでください');return;}let ok=0;const previous=state.capturing;state.capturing=true;render();try{for(const file of files){try{await enqueue(file,file.name);ok++;state.paused=false;pump();}catch(e){toast(safeError(e));break;}}}finally{state.capturing=previous;render();toast(ok+'枚を保存しました。読み取りを継続します。');}}
async function startCamera(){
 if(state.stream)return;if(!navigator.mediaDevices?.getUserMedia){toast('HTTPS環境でカメラをご利用ください。写真の選択も可能です。');return;}
 $('startCamera').disabled=true;$('cameraState').textContent='接続中';
 try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});state.stream=stream;const v=$('video');v.srcObject=stream;v.hidden=false;await v.play();$('cameraEmpty').hidden=true;$('guide').hidden=false;$('cameraControls').hidden=false;$('cameraState').textContent='撮影中';$('cameraState').className='tag good';$('cameraHint').textContent='枠内に識別シール全体を入れて撮影してください。次の撮影を待つ必要はありません。';const track=stream.getVideoTracks()[0];$('torch').disabled=!track.getCapabilities?.().torch;$('torch').textContent='ライト';$('torch').dataset.on='false';startFocus();ensureEngine().catch(()=>toast('OCR起動失敗。撮影は可能です。'));
 }catch(e){stopCamera();$('cameraHint').textContent='カメラを開始できませんでした。権限・HTTPSを確認するか、写真を選択してください。';toast(safeError(e));}
 finally{$('startCamera').disabled=false;}
}
function stopCamera(){stopFocus();if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null;}$('video').srcObject=null;$('video').hidden=true;$('guide').hidden=true;$('cameraEmpty').hidden=false;$('cameraControls').hidden=true;$('cameraState').textContent='停止中';$('cameraState').className='tag';}
async function capture(){
 if(state.capturing||!state.stream)return;if(locationIncomplete('scanLocationPicker')){toast('保管場所はアルファベットと数字の両方を選んでください');return;}const v=$('video'),box=$('cameraBox'),guide=$('guide');if(!v.videoWidth||v.readyState<2){toast('カメラの準備を待ってください');return;}
 state.capturing=true;$('capture').disabled=true;const start=performance.now();
 try{
 const br=box.getBoundingClientRect(),gr=guide.getBoundingClientRect();const scale=Math.max(br.width/v.videoWidth,br.height/v.videoHeight);const dx=(br.width-v.videoWidth*scale)/2,dy=(br.height-v.videoHeight*scale)/2;const sx=Math.max(0,(gr.left-br.left-dx)/scale),sy=Math.max(0,(gr.top-br.top-dy)/scale),sw=Math.min(v.videoWidth-sx,gr.width/scale),sh=Math.min(v.videoHeight-sy,gr.height/scale);
 const outScale=Math.min(1,1600/Math.max(sw,sh));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(sw*outScale));c.height=Math.max(1,Math.round(sh*outScale));c.getContext('2d').drawImage(v,sx,sy,sw,sh,0,0,c.width,c.height);const blob=await canvasBlob(c);
 lastShot=focusFrame()?.gray||null;stable=0;await enqueue(blob,'camera-'+new Date().toISOString()+'.jpg',{captureMs:performance.now()-start});$('flash').classList.remove('on');void $('flash').offsetWidth;$('flash').classList.add('on');navigator.vibrate?.(35);toast('撮影を保存しました');state.paused=false;pump();
 }catch(e){toast('撮影を保存できません：'+safeError(e));}
 finally{state.capturing=false;$('capture').disabled=false;render();}
}
function renderNameChoices(row){
 const el=$('nameChoices');el.replaceChildren();const names=(row.nameCandidates||[]).filter(n=>n.language==='en'&&validEnglishName(n.text));el.hidden=!names.length;if(!names.length)return;
 const cap=document.createElement('p');cap.className='hint';cap.textContent='文字の大きさ順の英語品名候補（番号・メーカー名は除外）';el.append(cap);
 const group=document.createElement('div');group.className='name-options';
 for(const n of names){const b=document.createElement('button');b.type='button';b.className='secondary name-option';b.textContent=n.text+(n.height?' · '+n.height+'px':'');b.onclick=()=>{$('editForm').elements.name.value=n.text.normalize('NFKC');};group.append(b);}el.append(group);
}
function openEditor(id){const row=state.rows.get(id);if(!row||['queued','processing'].includes(row.status))return;state.editId=id;if(state.editURL)URL.revokeObjectURL(state.editURL);state.editURL=URL.createObjectURL(row.blob);$('editImage').src=state.editURL;const form=$('editForm');for(const k of fieldNames)form.elements[k].value=row.fields?.[k]??'';form.elements.name.value=row.fields?.name||englishName(row.fields);syncQuick();syncLocationPicker('editLocationPicker');renderNameChoices(row);$('editStatus').textContent=[statuses[row.status],row.isSample?'テスト画像':'',row.preset?(row.presetApplied?'プリセット：':'プリセット未適用：')+row.preset.name:'',new Date(row.createdAt).toLocaleString('ja-JP')].filter(Boolean).join(' ／ ');const warnings=[...(row.warnings||[]),...(row.error?[row.error]:[])];$('warnings').textContent=warnings.join(' ・ ');$('warnings').hidden=!warnings.length;$('rawOcr').textContent=row.raw||'（認識原文なし）';$('rawBarcode').textContent=(row.codes||[]).map(c=>c.zone+'：'+c.value+' ('+c.format+')').join('\n')||'バーコード未認識';$('editTiming').textContent='処理 '+fmtMs(row.processingMs)+' ／ 待ち '+fmtMs(row.waitMs)+' ／ 撮影画像化 '+fmtMs(row.captureMs)+' ／ OCR信頼度 '+(Number.isFinite(row.confidence)?Math.round(row.confidence)+'%':'—')+(Number.isFinite(row.maskCount)?' ／ バーコード除外 '+row.maskCount+'箇所'+(row.cropped?' ／ ラベル領域補正あり':''):'');const editBody=$('editDialog').querySelector('.dialog-body');if(editBody)editBody.scrollTop=0;$('editDialog').showModal();if(editBody)editBody.scrollTop=0;}
function closeEditor(){$('editDialog').close();}
$('editDialog').addEventListener('close',()=>{state.editId=null;if(state.editURL){URL.revokeObjectURL(state.editURL);state.editURL=null;}$('editImage').removeAttribute('src');});
async function saveEdit(confirm){const row=state.rows.get(state.editId);if(!row)return;if(locationIncomplete('editLocationPicker')){toast('保管場所はアルファベットと数字の両方を選んでください');return;}const fields={};for(const k of fieldNames)fields[k]=$('editForm').elements[k].value.trim();
 fields.name=fields.name.normalize('NFKC');fields.english=fields.english.normalize('NFKC');if(!fields.english&&validEnglishName(fields.name))fields.english=fields.name;
 if(confirm&&(!fields.part||!/^(0|[1-9]\d*)$/.test(fields.actualQty))){toast('確認済みにするには品番と0以上の整数の現物数量が必要です。');return;}
 if(fields.packageQty&&!/^\d+$/.test(fields.packageQty)){toast('包装数量は空欄または整数で入力してください');return;}
 if(fields.actualQty&&!/^\d+$/.test(fields.actualQty)){toast('現物数量は空欄または整数で入力してください');return;}
 try{await put({...row,fields,status:confirm?'confirmed':'review',confirmedAt:confirm?now():null,updatedAt:now()});closeEditor();if(partKey(row.fields?.part)===partKey(fields.part)||!notifyDuplicate(state.rows.get(row.id)))toast(confirm?'確認済みにしました':'修正を保存しました');}catch(e){toast('保存に失敗しました：'+safeError(e));}}
function csvCell(v){let s=String(v??'');if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function exportCSV(confirmedOnly){
 const rows=sorted().reverse().filter(r=>!confirmedOnly||r.status==='confirmed');
 if(!rows.length){toast('出力する記録がありません');return;}
 const header=['登録ID','撮影日時','確認状態','保管場所','品番','品名','英語品名','ロット・識別番号候補','日付等コード候補','包装数量','現物数量','備考','上部バーコード','下部バーコード','バーコード全件','OCR原文','OCR信頼度','処理秒','待機秒','撮影画像化秒','テスト画像','エラー','商品状態'];
 const secs=v=>Number.isFinite(v)?(v/1000).toFixed(3):'';
 const data=rows.map(r=>{const f=r.fields||{};return [r.id,new Date(r.createdAt).toLocaleString('ja-JP'),statuses[r.status],f.location,f.part,f.name||'',f.english||englishName(f),f.lot,f.dateCode,f.packageQty,f.actualQty,f.note,r.codes?.find(c=>c.zone==='upper')?.value,r.codes?.find(c=>c.zone==='lower')?.value,(r.codes||[]).map(c=>c.value).join(' | '),r.raw,r.confidence,secs(r.processingMs),secs(r.waitMs),secs(r.captureMs),r.isSample?'はい':'いいえ',r.error,f.condition];});
 const csv='\uFEFF'+[header,...data].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='棚卸OCR_'+(confirmedOnly?'確認済':'仮出力')+'_'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);$('exportDialog').close();toast(rows.length+'件のCSVを作成しました');
}
$('tabScan').onclick=()=>switchTab('scan');$('tabRecords').onclick=$('goRecords').onclick=()=>switchTab('records');
$('startCamera').onclick=startCamera;$('stopCamera').onclick=stopCamera;$('capture').onclick=capture;
$('torch').onclick=async()=>{try{const track=state.stream?.getVideoTracks()[0];if(!track?.getCapabilities?.().torch)return;const on=$('torch').dataset.on!=='true';await track.applyConstraints({advanced:[{torch:on}]});$('torch').dataset.on=String(on);$('torch').textContent=on?'消灯':'ライト';}catch(e){toast('ライトを操作できません')}};
for(const id of ['files','devicePhoto'])$(id).onchange=e=>{const files=[...e.target.files];e.target.value='';addFiles(files);};
$('preload').onclick=async()=>{state.paused=false;try{await ensureEngine();pump();}catch(e){toast(safeError(e));}};
$('resume').onclick=()=>{state.paused=false;pump();};
$('sample').onclick=async()=>{try{const resp=await fetch('sample-label.png');if(!resp.ok)throw Error('試験画像の読み込みに失敗');await enqueue(await resp.blob(),'sample-label.png',{isSample:true});state.paused=false;pump();toast('試験画像を登録しました');}catch(e){toast(safeError(e));}};
$('location').addEventListener('input',()=>{try{localStorage.setItem('ocr-current-location',$('location').value);}catch(_){}});
$('recent').addEventListener('scroll',()=>{const el=$('recent');if(el.scrollHeight-el.scrollTop-el.clientHeight>152)return;const rows=sorted();if(state.recentLimit>=rows.length)return;const frag=document.createDocumentFragment();rows.slice(state.recentLimit,state.recentLimit+30).forEach(r=>frag.append(recordNode(r)));state.recentLimit+=30;el.append(frag);},{passive:true});
$('search').oninput=()=>{state.limit=80;render();};document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.filter;state.limit=80;document.querySelectorAll('[data-filter]').forEach(v=>v.classList.toggle('active',v===b));render();});$('more').onclick=()=>{state.limit+=80;render();};
$('closeEdit').onclick=closeEditor;$('editForm').onsubmit=e=>{e.preventDefault();saveEdit(true);};$('saveDraft').onclick=()=>saveEdit(false);
$('delete').onclick=async()=>{if(!confirm('この1件の写真と記録を削除しますか？'))return;try{await remove(state.editId);closeEditor();toast('削除しました');}catch(e){toast(safeError(e));}};
$('retry').onclick=async()=>{const r=state.rows.get(state.editId);if(!r||!confirm('認識候補を更新します。現物数量・商品状態・保管場所・備考は引き継ぎます。撮影画面で現在選択中のプリセットを使用します。再読み取りしますか？'))return;try{await put({...r,preset:presetUI.snapshot(),presetApplied:false,status:'queued',queuedAt:now(),processingMs:null,confirmedAt:null,error:null});closeEditor();state.paused=false;pump();}catch(e){toast(safeError(e));}};
$('export').onclick=()=>{$('exportSummary').textContent='確認済み '+[...state.rows.values()].filter(r=>r.status==='confirmed').length+'件 ／ 全 '+state.rows.size+'件。仮出力には未処理・要確認の候補も含まれます。';$('exportDialog').showModal();};
$('closeExport').onclick=()=>$('exportDialog').close();$('exportConfirmed').onclick=()=>exportCSV(true);$('exportAll').onclick=()=>exportCSV(false);
$('clear').onclick=async()=>{if(state.working||state.capturing||!confirm('全ての写真、読み取り結果、確認済み記録を削除します。実行しますか？'))return;try{await idbChange(s=>s.clear());state.rows.clear();render();toast('全記録を削除しました');}catch(e){toast(safeError(e));}};
window.addEventListener('pagehide',()=>stopCamera());
async function init(){
 try{state.db=await openDB();const rows=await getAll();for(let row of rows){if(row.status==='processing'){row={...row,status:'queued',queuedAt:now()};await put(row,false);}else state.rows.set(row.id,row);}try{$('location').value=localStorage.getItem('ocr-current-location')||'';}catch(_){}syncLocationPicker('scanLocationPicker');render();}
 catch(e){engineStatus('保存不可','端末内データベースを開けません：'+safeError(e),0,'error');toast('記録を保存できないため、このブラウザーでは撮影できません');['startCamera','files','devicePhoto','sample','preload'].forEach(id=>$(id).disabled=true);}
 if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
function renderLocationPicker(picker){
 const input=picker.querySelector('input[type=hidden]'),{letter='',number=''}=picker.dataset;
 picker.querySelectorAll('[data-location-letter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.locationLetter===letter)));
 picker.querySelectorAll('[data-location-number]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.locationNumber===number)));
 const status=picker.querySelector('output');
 status.textContent=letter&&number?letter+number:letter?letter+'・数字を選択':number?'アルファベットを選択・'+number:input.value?'既存：'+input.value:'未選択';
}
function syncLocationPicker(id){
 const picker=$(id),input=picker.querySelector('input[type=hidden]'),match=/^([A-E])([1-5])$/.exec(input.value);
 picker.dataset.letter=match?.[1]||'';picker.dataset.number=match?.[2]||'';renderLocationPicker(picker);
}
function locationIncomplete(id){const {letter,number}=$(id).dataset;return Boolean(letter)!==Boolean(number);}
function updateLocationPicker(picker,letter,number){
 picker.dataset.letter=letter;picker.dataset.number=number;
 const input=picker.querySelector('input[type=hidden]');input.value=letter&&number?letter+number:'';
 renderLocationPicker(picker);input.dispatchEvent(new Event('input',{bubbles:true}));
}
for(const id of ['scanLocationPicker','editLocationPicker']){
 const picker=$(id);
 picker.querySelectorAll('[data-location-letter]').forEach(b=>b.addEventListener('click',()=>updateLocationPicker(picker,b.dataset.locationLetter,picker.dataset.number||'')));
 picker.querySelectorAll('[data-location-number]').forEach(b=>b.addEventListener('click',()=>updateLocationPicker(picker,picker.dataset.letter||'',b.dataset.locationNumber)));
 picker.querySelector('[data-location-clear]').addEventListener('click',()=>updateLocationPicker(picker,'',''));
}
const presetUI={snapshot:()=>null};
init();

function syncQuick(){
 const f=$('editForm').elements,v=f.actualQty.value;
 document.querySelectorAll('[data-qty]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.qty===v)));
 $('otherQty').value=/^[1-5]$/.test(v)?'':v;
 document.querySelectorAll('#conditionButtons input').forEach(b=>b.checked=b.value===f.condition.value);
}
document.querySelectorAll('[data-qty]').forEach(b=>b.onclick=()=>{$('editForm').elements.actualQty.value=b.dataset.qty;syncQuick();});
$('otherQty').oninput=()=>{const v=$('otherQty').value.trim();$('editForm').elements.actualQty.value=v;document.querySelectorAll('[data-qty]').forEach(b=>b.setAttribute('aria-pressed','false'));};
document.querySelectorAll('#conditionButtons input').forEach(b=>b.onchange=()=>{$('editForm').elements.condition.value=b.checked?b.value:'';syncQuick();});
function clearEditField(key){const input=key==='otherQty'?$('otherQty'):$('editForm').elements[key];if(!input)return;if(key==='otherQty'){$('editForm').elements.actualQty.value='';syncQuick();}else{input.value='';}input.focus({preventScroll:true});}
document.querySelectorAll('#editForm [data-clear-field]').forEach(b=>b.addEventListener('click',()=>clearEditField(b.dataset.clearField)));
function measure(source,sx,sy,sw,sh){
 const c=createCanvas(320,Math.max(3,Math.round(320*sh/sw))),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,sx,sy,sw,sh,0,0,c.width,c.height);
 const d=ctx.getImageData(0,0,c.width,c.height).data,w=c.width,h=c.height,g=new Uint8Array(w*h);for(let i=0;i<g.length;i++)g[i]=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;
 let sum=0,sq=0,n=0;for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,l=4*g[i]-g[i-1]-g[i+1]-g[i-w]-g[i+w];sum+=l;sq+=l*l;n++;}
 return {score:n?sq/n-(sum/n)**2:0,gray:g};
}
function sharpness(c){return measure(c,0,0,c.width,c.height).score;}
let focusTimer=null,lastShot=null,previousFrame=null,stable=0;
function focusFrame(){const v=$('video'),br=$('cameraBox').getBoundingClientRect(),gr=$('guide').getBoundingClientRect();if(!v.videoWidth||!br.width||!gr.width||v.readyState<2)return null;const scale=Math.max(br.width/v.videoWidth,br.height/v.videoHeight),dx=(br.width-v.videoWidth*scale)/2,dy=(br.height-v.videoHeight*scale)/2,sx=Math.max(0,(gr.left-br.left-dx)/scale),sy=Math.max(0,(gr.top-br.top-dy)/scale),sw=Math.min(v.videoWidth-sx,gr.width/scale),sh=Math.min(v.videoHeight-sy,gr.height/scale);if(sw<1||sh<1)return null;return measure(v,sx,sy,sw,sh);}
function frameDiff(a,b){if(!a||!b||a.length!==b.length)return 255;let s=0,n=0;for(let i=0;i<a.length;i+=7){s+=Math.abs(a[i]-b[i]);n++;}return s/n;}
function startFocus(){stopFocus();$('focusTools').hidden=false;focusTimer=setInterval(()=>{try{const f=focusFrame();if(!f)return;const good=f.score>=100;$('guide').classList.toggle('focus-good',good);$('guide').classList.toggle('focus-bad',!good);$('focusStatus').textContent=(good?'鮮明さ良好':'ピント・距離を調整')+'（目安 '+Math.round(f.score)+'）';stable=good&&frameDiff(f.gray,previousFrame)<5?stable+1:0;previousFrame=f.gray;if($('autoCapture').checked&&!locationIncomplete('scanLocationPicker')&&stable>=4&&!state.capturing&&frameDiff(f.gray,lastShot)>18){stable=0;lastShot=f.gray;capture();}}catch(_){}},250);}
function stopFocus(){clearInterval(focusTimer);focusTimer=null;lastShot=null;previousFrame=null;stable=0;$('focusTools').hidden=true;$('autoCapture').checked=false;$('guide').classList.remove('focus-good','focus-bad');}
