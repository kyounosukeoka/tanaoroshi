'use strict';
const $=id=>document.getElementById(id), absolute=name=>new URL(name,location.href).href;
const state={rows:new Map(),db:null,worker:null,initializing:null,working:false,paused:false,stream:null,capturing:false,filter:'all',limit:80,editId:null,editURL:null,thumbURLs:[],initMs:null,barcode:null,barcodeSeq:0};
const statuses={queued:'未処理',processing:'認識中',review:'要確認',error:'認識失敗',confirmed:'確認済'};
const labels={heading:'品番',part:'品番',name:'品名',english:'英語品名',lot:'ロット／識別番号',dateCode:'日付等コード',packageQty:'包装数量',actualQty:'現物数量',location:'保管場所',note:'備考'};
const fieldNames=['part','name','english','lot','dateCode','packageQty','actualQty','location','note'];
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
function recordNode(r){const button=document.createElement('button');button.className='record';button.type='button';button.disabled=r.status==='queued'||r.status==='processing';button.addEventListener('click',()=>openEditor(r.id));const img=document.createElement('img');img.alt='ラベル';if(r.blob){const url=URL.createObjectURL(r.blob);state.thumbURLs.push(url);img.src=url;}img.loading='lazy';const left=document.createElement('div');left.className='rec-text';const title=document.createElement('b');title.textContent=r.fields?.part|| (r.status==='queued'||r.status==='processing'?'読み取り待ち':'品番未認識');const desc=document.createElement('span');desc.textContent=[r.fields?.name,r.fields?.location].filter(Boolean).join(' ／ ')||r.filename||'';const time=document.createElement('span');time.textContent=new Date(r.createdAt).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})+(r.isSample?' · テスト画像':'');left.append(title,desc,time);const right=document.createElement('div');right.className='rec-right';const qty=document.createElement('span');qty.textContent=r.fields?.actualQty!==''&&r.fields?.actualQty!=null?'実数 '+r.fields.actualQty:(r.fields?.packageQty?'包装 '+r.fields.packageQty:'');right.append(badge(r),qty);button.append(img,left,right);return button;}
function renderList(container,rows){container.replaceChildren();if(!rows.length){const el=document.createElement('div');el.className='empty';el.textContent='記録はありません';container.append(el);return;}const frag=document.createDocumentFragment();rows.forEach(r=>frag.append(recordNode(r)));container.append(frag);}
function render(){const rows=sorted();$('total').textContent=rows.length;$('tabCount').textContent=rows.length;$('waiting').textContent=pending().length;$('unverified').textContent=rows.filter(r=>r.status==='review'||r.status==='error').length;$('confirmed').textContent=rows.filter(r=>r.status==='confirmed').length;
 const measured=rows.filter(r=>Number.isFinite(r.processingMs)&&r.status!=='error').sort((a,b)=>(b.finishedAt||0)-(a.finishedAt||0));
 $('avg').textContent=fmtMs(measured.length?measured.reduce((a,r)=>a+r.processingMs,0)/measured.length:null);
 $('last').textContent=fmtMs(measured[0]?.processingMs);$('initTime').textContent=fmtMs(state.initMs);$('avgWait').textContent=fmtMs(measured.length?measured.reduce((a,r)=>a+(r.waitMs||0),0)/measured.length:null);
 $('resume').hidden=!pending().length||state.working;$('clear').disabled=state.working||state.capturing||!rows.length;
 const previous=state.thumbURLs;state.thumbURLs=[];
 renderList($('recent'),rows.slice(0,3));
 const q=$('search').value.normalize('NFKC').toLowerCase().trim();
 const filtered=rows.filter(r=>(state.filter==='all'||(state.filter==='check'&&['review','error'].includes(r.status))||(state.filter==='done'&&r.status==='confirmed')||(state.filter==='pending'&&['queued','processing'].includes(r.status)))&&(!q||Object.values(r.fields||{}).join(' ').normalize('NFKC').toLowerCase().includes(q)));
 if(!$('recordsView').hidden){renderList($('records'),filtered.slice(0,state.limit));$('more').hidden=filtered.length<=state.limit;}else{$('records').replaceChildren();$('more').hidden=true;}
 previous.forEach(URL.revokeObjectURL);
}
function switchTab(tab){const scan=tab==='scan';$('scanView').hidden=!scan;$('recordsView').hidden=scan;$('tabScan').classList.toggle('active',scan);$('tabRecords').classList.toggle('active',!scan);$('tabScan').setAttribute('aria-pressed',String(scan));$('tabRecords').setAttribute('aria-pressed',String(!scan));if(!scan)stopCamera();render();}
async function ensureEngine(){
 if(state.worker)return state.worker;if(state.initializing)return state.initializing;
 $('preload').disabled=true;engineStatus('起動中','日本語・英語の認識データを準備しています…',5);
 const start=performance.now();
 state.initializing=(async()=>{
  try {
   if(!window.Tesseract)throw Error('OCRライブラリを読み込めません。ファイルをすべて公開してください。');
   const worker=await Tesseract.createWorker(['eng','jpn'],1,{workerPath:absolute('vendor/worker.min.js'),corePath:absolute('vendor/'),langPath:absolute('vendor/lang').replace(/\/$/,''),workerBlobURL:false,cacheMethod:'write',logger:m=>{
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
async function barcodes(canvas){
 let native=[];
 if('BarcodeDetector' in window){try{const detector=new BarcodeDetector();const found=await detector.detect(canvas);native=found.map(b=>({value:b.rawValue,zone:b.boundingBox.y+b.boundingBox.height/2<canvas.height*.5?'upper':'lower',format:b.format}));if(native.length>=2)return native;}catch(_){}}
 try{
  if(!state.barcode)state.barcode=new Worker('barcode-worker.js');
  const worker=state.barcode,id=++state.barcodeSeq, data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
  const other=await new Promise((resolve,reject)=>{
   const clean=()=>{clearTimeout(timer);worker.removeEventListener('message',onMessage);worker.removeEventListener('error',onError);};
   const onMessage=e=>{if(e.data.id!==id)return;clean();resolve(e.data.results||[]);};
   const onError=e=>{clean();reject(Error(e.message||'バーコード処理に失敗'));};
   const timer=setTimeout(()=>{clean();worker.terminate();state.barcode=null;resolve([]);},3500);
   worker.addEventListener('message',onMessage);worker.addEventListener('error',onError);worker.postMessage({id,buffer:data.data.buffer,w:canvas.width,h:canvas.height},[data.data.buffer]);
  }); return [...native,...other.filter(b=>!native.some(n=>n.value===b.value))];
 }catch(_){return native;}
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
    const canvas=await imageToCanvas(running.blob);const barcodeTask=barcodes(canvas).catch(()=>[]);
    const blob=await canvasBlob(canvas,'image/png');let recognitionTimeout;const result=await Promise.race([worker.recognize(blob),new Promise((_,reject)=>{recognitionTimeout=setTimeout(()=>reject(Error('OCR処理が60秒を超えました')),60000);})]).finally(()=>clearTimeout(recognitionTimeout));const codes=await barcodeTask;
    const raw=result.data.text||'';const parsed=LabelParser.parse(raw,codes);
    const warnings=[...parsed.warnings];if(!raw.trim()&&!codes.length)warnings.push('認識結果が空です。画像を確認してください');
    if(Number.isFinite(result.data.confidence)&&result.data.confidence<65)warnings.push('OCRの信頼度が低い可能性があります');
    resultRow={...running,status:'review',fields:{...blank(),...parsed.fields,location:row.fields.location,note:row.fields.note||''},raw,codes,warnings,printedPart:parsed.printedPart,confidence:result.data.confidence,processingMs:performance.now()-timer,finishedAt:now()};
   }catch(e){if(safeError(e).includes('60秒')){try{await worker.terminate();}catch(_){}state.worker=null;state.paused=true;$('preload').disabled=false;$('preload').textContent='OCRを再起動';engineStatus('処理中断','OCRの応答に時間がかかっています。再起動してください。',0,'error');}resultRow={...running,status:'error',error:safeError(e),warnings:['読み取りに失敗しました。再読み取りまたは手入力してください。'],finishedAt:now(),processingMs:null};}
   await put(resultRow);
  }
  if(state.worker)engineStatus('準備完了','処理待ちがなくなりました。結果の確認へ進めます。',100,'good');
 }catch(e){state.paused=true;engineStatus('保存エラー',safeError(e),0,'error');toast('保存エラー：記録を確認してください');}
 finally{state.working=false;render();}
}
async function enqueue(blob,filename,meta={}){
 if(!state.db)throw Error('端末内の保存領域が利用できません');
 if(!blob||!blob.size)throw Error('空の画像です');
 const createdAt=now(),id=crypto.randomUUID?crypto.randomUUID():String(createdAt)+'-'+Math.random().toString(36).slice(2);
 const row={id,createdAt,queuedAt:createdAt,filename,blob,status:'queued',fields:{...blank(),location:$('location').value.trim()},raw:'',codes:[],warnings:[],isSample:!!meta.isSample,captureMs:meta.captureMs??null};
 await put(row);return row;
}
async function addFiles(files){if(!files.length)return;let ok=0;const previous=state.capturing;state.capturing=true;render();try{for(const file of files){try{await enqueue(file,file.name);ok++;state.paused=false;pump();}catch(e){toast(safeError(e));break;}}}finally{state.capturing=previous;render();toast(ok+'枚を保存しました。読み取りを継続します。');}}
async function startCamera(){
 if(state.stream)return;if(!navigator.mediaDevices?.getUserMedia){toast('HTTPS環境でカメラをご利用ください。写真の選択も可能です。');return;}
 $('startCamera').disabled=true;$('cameraState').textContent='接続中';
 try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});state.stream=stream;const v=$('video');v.srcObject=stream;v.hidden=false;await v.play();$('cameraEmpty').hidden=true;$('guide').hidden=false;$('cameraControls').hidden=false;$('cameraState').textContent='撮影中';$('cameraState').className='tag good';$('cameraHint').textContent='枠内に識別シール全体を入れて撮影してください。次の撮影を待つ必要はありません。';const track=stream.getVideoTracks()[0];$('torch').disabled=!track.getCapabilities?.().torch;$('torch').textContent='ライト';$('torch').dataset.on='false';ensureEngine().catch(()=>toast('OCR起動失敗。撮影は可能です。'));
 }catch(e){stopCamera();$('cameraHint').textContent='カメラを開始できませんでした。権限・HTTPSを確認するか、写真を選択してください。';toast(safeError(e));}
 finally{$('startCamera').disabled=false;}
}
function stopCamera(){if(state.stream){state.stream.getTracks().forEach(t=>t.stop());state.stream=null;}$('video').srcObject=null;$('video').hidden=true;$('guide').hidden=true;$('cameraEmpty').hidden=false;$('cameraControls').hidden=true;$('cameraState').textContent='停止中';$('cameraState').className='tag';}
async function capture(){
 if(state.capturing||!state.stream)return;const v=$('video'),box=$('cameraBox'),guide=$('guide');if(!v.videoWidth||v.readyState<2){toast('カメラの準備を待ってください');return;}
 state.capturing=true;$('capture').disabled=true;const start=performance.now();
 try{
 const br=box.getBoundingClientRect(),gr=guide.getBoundingClientRect();const scale=Math.max(br.width/v.videoWidth,br.height/v.videoHeight);const dx=(br.width-v.videoWidth*scale)/2,dy=(br.height-v.videoHeight*scale)/2;const sx=Math.max(0,(gr.left-br.left-dx)/scale),sy=Math.max(0,(gr.top-br.top-dy)/scale),sw=Math.min(v.videoWidth-sx,gr.width/scale),sh=Math.min(v.videoHeight-sy,gr.height/scale);
 const outScale=Math.min(1,1600/Math.max(sw,sh));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(sw*outScale));c.height=Math.max(1,Math.round(sh*outScale));c.getContext('2d').drawImage(v,sx,sy,sw,sh,0,0,c.width,c.height);const blob=await canvasBlob(c);
 await enqueue(blob,'camera-'+new Date().toISOString()+'.jpg',{captureMs:performance.now()-start});$('flash').classList.remove('on');void $('flash').offsetWidth;$('flash').classList.add('on');navigator.vibrate?.(35);toast('撮影を保存しました');state.paused=false;pump();
 }catch(e){toast('撮影を保存できません：'+safeError(e));}
 finally{state.capturing=false;$('capture').disabled=false;render();}
}
function openEditor(id){const row=state.rows.get(id);if(!row||['queued','processing'].includes(row.status))return;state.editId=id;if(state.editURL)URL.revokeObjectURL(state.editURL);state.editURL=URL.createObjectURL(row.blob);$('editImage').src=state.editURL;const form=$('editForm');for(const k of fieldNames)form.elements[k].value=row.fields?.[k]??'';$('editStatus').textContent=[statuses[row.status],row.isSample?'テスト画像':'',new Date(row.createdAt).toLocaleString('ja-JP')].filter(Boolean).join(' ／ ');const warnings=[...(row.warnings||[]),...(row.error?[row.error]:[])];$('warnings').textContent=warnings.join(' ・ ');$('warnings').hidden=!warnings.length;$('rawOcr').textContent=row.raw||'（認識原文なし）';$('rawBarcode').textContent=(row.codes||[]).map(c=>c.zone+'：'+c.value+' ('+c.format+')').join('\n')||'バーコード未認識';$('editTiming').textContent='処理 '+fmtMs(row.processingMs)+' ／ 待ち '+fmtMs(row.waitMs)+' ／ 撮影画像化 '+fmtMs(row.captureMs)+' ／ OCR信頼度 '+(Number.isFinite(row.confidence)?Math.round(row.confidence)+'%':'—');$('editDialog').showModal();}
function closeEditor(){$('editDialog').close();}
$('editDialog').addEventListener('close',()=>{state.editId=null;if(state.editURL){URL.revokeObjectURL(state.editURL);state.editURL=null;}$('editImage').removeAttribute('src');});
async function saveEdit(confirm){const row=state.rows.get(state.editId);if(!row)return;const fields={};for(const k of fieldNames)fields[k]=$('editForm').elements[k].value.trim();
 if(confirm&&(!fields.part||!/^(0|[1-9]\d*)$/.test(fields.actualQty))){toast('確認済みにするには品番と0以上の整数の現物数量が必要です。');return;}
 if(fields.packageQty&&!/^\d+$/.test(fields.packageQty)){toast('包装数量は空欄または整数で入力してください');return;}
 if(fields.actualQty&&!/^\d+$/.test(fields.actualQty)){toast('現物数量は空欄または整数で入力してください');return;}
 try{await put({...row,fields,status:confirm?'confirmed':'review',confirmedAt:confirm?now():null,updatedAt:now()});closeEditor();toast(confirm?'確認済みにしました':'修正を保存しました');}catch(e){toast('保存に失敗しました：'+safeError(e));}}
function csvCell(v){let s=String(v??'');if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function exportCSV(confirmedOnly){
 const rows=sorted().reverse().filter(r=>!confirmedOnly||r.status==='confirmed');
 if(!rows.length){toast('出力する記録がありません');return;}
 const header=['登録ID','撮影日時','確認状態','保管場所','品番','品名','英語品名','ロット・識別番号候補','日付等コード候補','包装数量','現物数量','備考','上部バーコード','下部バーコード','バーコード全件','OCR原文','OCR信頼度','処理秒','待機秒','撮影画像化秒','テスト画像','エラー'];
 const secs=v=>Number.isFinite(v)?(v/1000).toFixed(3):'';
 const data=rows.map(r=>{const f=r.fields||{};return [r.id,new Date(r.createdAt).toLocaleString('ja-JP'),statuses[r.status],f.location,f.part,f.name,f.english,f.lot,f.dateCode,f.packageQty,f.actualQty,f.note,r.codes?.find(c=>c.zone==='upper')?.value,r.codes?.find(c=>c.zone==='lower')?.value,(r.codes||[]).map(c=>c.value).join(' | '),r.raw,r.confidence,secs(r.processingMs),secs(r.waitMs),secs(r.captureMs),r.isSample?'はい':'いいえ',r.error];});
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
$('search').oninput=()=>{state.limit=80;render();};document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.filter;state.limit=80;document.querySelectorAll('[data-filter]').forEach(v=>v.classList.toggle('active',v===b));render();});$('more').onclick=()=>{state.limit+=80;render();};
$('closeEdit').onclick=closeEditor;$('editForm').onsubmit=e=>{e.preventDefault();saveEdit(true);};$('saveDraft').onclick=()=>saveEdit(false);
$('delete').onclick=async()=>{if(!confirm('この1件の写真と記録を削除しますか？'))return;try{await remove(state.editId);closeEditor();toast('削除しました');}catch(e){toast(safeError(e));}};
$('retry').onclick=async()=>{const r=state.rows.get(state.editId);if(!r||!confirm('認識候補を更新します。入力済みの現物数量は空欄に戻ります。再読み取りしますか？'))return;try{await put({...r,status:'queued',queuedAt:now(),processingMs:null,confirmedAt:null,error:null});closeEditor();state.paused=false;pump();}catch(e){toast(safeError(e));}};
$('export').onclick=()=>{$('exportSummary').textContent='確認済み '+[...state.rows.values()].filter(r=>r.status==='confirmed').length+'件 ／ 全 '+state.rows.size+'件。仮出力には未処理・要確認の候補も含まれます。';$('exportDialog').showModal();};
$('closeExport').onclick=()=>$('exportDialog').close();$('exportConfirmed').onclick=()=>exportCSV(true);$('exportAll').onclick=()=>exportCSV(false);
$('clear').onclick=async()=>{if(state.working||state.capturing||!confirm('全ての写真、読み取り結果、確認済み記録を削除します。実行しますか？'))return;try{await idbChange(s=>s.clear());state.rows.clear();render();toast('全記録を削除しました');}catch(e){toast(safeError(e));}};
window.addEventListener('pagehide',()=>stopCamera());
async function init(){
 try{state.db=await openDB();const rows=await getAll();for(let row of rows){if(row.status==='processing'){row={...row,status:'queued',queuedAt:now()};await put(row,false);}else state.rows.set(row.id,row);}try{$('location').value=localStorage.getItem('ocr-current-location')||'';}catch(_){}render();}
 catch(e){engineStatus('保存不可','端末内データベースを開けません：'+safeError(e),0,'error');toast('記録を保存できないため、このブラウザーでは撮影できません');['startCamera','files','devicePhoto','sample','preload'].forEach(id=>$(id).disabled=true);}
 if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
init();
