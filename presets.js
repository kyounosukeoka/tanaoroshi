/* Local, normalized OCR region presets. Reference pictures never leave this browser. */
(function(root){
'use strict';
const specs=[['part','品番','#2563eb'],['name','英語品名','#15803d'],['lot','ロット／識別番号','#9333ea'],['dateCode','日付等コード','#db2777'],['packageQty','包装数量','#d97706']];
const key='inventory-ocr-presets-v1';
const keys=specs.map(s=>s[0]);
function validRect(r){return r&&[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.w>=.005&&r.h>=.005&&r.x+r.w<=1.00001&&r.y+r.h<=1.00001;}
function makeRect(a,b){const clamp=n=>Math.min(1,Math.max(0,n));const x=clamp(Math.min(a.x,b.x)),y=clamp(Math.min(a.y,b.y));return {x,y,w:clamp(Math.max(a.x,b.x))-x,h:clamp(Math.max(a.y,b.y))-y};}
function compatible(p,m){return !!p&&p.cropped===!!m.cropped&&Math.abs(Math.log((m.canvas.width/m.canvas.height)/p.aspect))<.22;}
function regionCanvas(canvas,p){const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);for(const k of keys){const r=p.regions[k];if(!validRect(r))continue;const x=Math.floor(r.x*c.width),y=Math.floor(r.y*c.height),w=Math.min(c.width-x,Math.ceil(r.w*c.width)),h=Math.min(c.height-y,Math.ceil(r.h*c.height));ctx.drawImage(canvas,x,y,w,h,x,y,w,h);}return c;}
function regionWords(tsv,width,height,regions){
 const words=Object.fromEntries(keys.map(k=>[k,[]]));
 for(const line of String(tsv||'').split(/\r?\n/)){const a=line.split('\t');if(a.length<12||a[0]!=='5')continue;const text=a.slice(11).join('\t').trim(),conf=Number(a[10]);if(!text||!Number.isFinite(conf)||conf<30)continue;const x=(+a[6]+ +a[8]/2)/width,y=(+a[7]+ +a[9]/2)/height;if(!Number.isFinite(x)||!Number.isFinite(y))continue;
 const match=keys.filter(k=>{const r=regions[k];return validRect(r)&&x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h;}).sort((k,l)=>regions[k].w*regions[k].h-regions[l].w*regions[l].h)[0];
 if(match)words[match].push({text,conf,line:a.slice(1,5).join(':'),y:+a[7],x:+a[6]});
 }
 return Object.fromEntries(keys.map(k=>[k,words[k].sort((a,b)=>a.line===b.line?a.x-b.x:a.y-b.y).map(v=>v.text).join(' ')]));
}
function parseRegions(tsv,w,h,p,codes){
 const values=regionWords(tsv,w,h,p.regions),fields={part:'',name:'',english:'',lot:'',dateCode:'',packageQty:''},warnings=[];
 const normalized=s=>String(s||'').normalize('NFKC').replace(/[‐‑‒–—―−]/g,'-').trim();
 const compact=s=>normalized(s).toUpperCase().replace(/\s/g,'');
 const codeOK=s=>/^(?=.*\d)[A-Z0-9-]{3,30}$/.test(s);
 let printed='';
 for(const [k,label] of specs){if(!validRect(p.regions[k]))continue;let v=normalized(values[k]);
  if(k==='part'){v=compact(v.replace(/^PART\s*(?:NO\.?|NUMBER)?\s*[:：]?\s*/i,''));printed=codeOK(v)?v:'';const barcode=codes.find(c=>c.zone==='upper'&&codeOK(compact(c.value)));fields.part=barcode?compact(barcode.value):printed;if(barcode&&printed&&fields.part!==printed)warnings.push('バーコードと品番枠の文字が一致しません');}
  if(k==='name'){v=v.replace(/^(?:NAME|DESCRIPTION)\s*:\s*/i,'');if(/[A-Za-z]{2}/.test(v)&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(v)&&/^[A-Za-z0-9 .&+/'()_#-]+$/.test(v))fields.name=fields.english=v;}
  if(k==='lot'){v=compact(v.replace(/^LOT(?:\s*NO\.?)?\s*[:：]?\s*/i,''));if(codeOK(v))fields.lot=v;}
  if(k==='dateCode'){v=compact(v);if(/^\d{4,8}$/.test(v))fields.dateCode=v;}
  if(k==='packageQty'){const n=v.match(/^\d{1,5}(?=\s|$)/)||v.match(/(?:Q\s*['’]?\s*TY|QTY)\s*:?\s*(\d{1,5})/i);if(n)fields.packageQty=n[1]||n[0];}
  if(!fields[k])warnings.push(label+'：指定枠から読み取れませんでした');
 }
 if(!fields.part&&!validRect(p.regions.part))warnings.push('品番の枠が未登録です。手入力してください');
 return {fields,warnings,printedPart:printed,nameCandidates:fields.name?[{text:fields.name,language:'en',height:0,confidence:null}]:[]};
}
function init(api){
 const $=id=>document.getElementById(id),dialog=$('presetDialog'),canvas=$('presetCanvas'),ctx=canvas.getContext('2d');
 let data={items:[],active:''},draft=null,photo=null,selected='part',start=null,preview=null,loadId=0;
 try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved&&Array.isArray(saved.items))data=saved;}catch(_){}
 const note=s=>{$('presetMessage').textContent=s;};
 function commit(next){localStorage.setItem(key,JSON.stringify(next));data=next;}
 function options(){const fill=(el,first)=>{el.replaceChildren(new Option(first,''));for(const p of data.items)el.add(new Option(p.name,p.id));};fill($('scanPreset'),'通常OCR（プリセットなし）');$('scanPreset').value=data.active||'';fill($('presetExisting'),'＋ 新規作成');$('presetExisting').value=draft?.id||'';}
 function redraw(){
  if(!photo){canvas.hidden=true;return;}canvas.hidden=false;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(photo,0,0,canvas.width,canvas.height);
  for(const [k,label,color] of specs){const r=k===selected&&preview?preview:draft.regions[k];if(!validRect(r))continue;const x=r.x*canvas.width,y=r.y*canvas.height,w=r.w*canvas.width,h=r.h*canvas.height;ctx.strokeStyle=color;ctx.lineWidth=k===selected?4:2;ctx.fillStyle=color+'28';ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);ctx.fillStyle=color;ctx.font='bold '+Math.max(14,canvas.width/45)+'px sans-serif';ctx.fillText(label,x+4,Math.max(18,y-4));}
 }
 function fields(){for(const [k] of specs){const b=$('presetField-'+k);b.setAttribute('aria-pressed',String(k===selected));b.querySelector('small').textContent=validRect(draft?.regions[k])?'設定済':'未設定';}$('clearPresetRegion').disabled=!validRect(draft?.regions[selected]);}
 async function loadPhoto(url,revision){const img=new Image();img.src=url;await img.decode();if(revision!==loadId)return;photo=img;canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;redraw();}
 function openItem(id){const revision=++loadId;const p=data.items.find(x=>x.id===id);draft=p?JSON.parse(JSON.stringify(p)):{id:'',name:'',regions:{},photo:'',aspect:0,cropped:false};photo=null;preview=null;start=null;selected='part';$('presetName').value=draft.name;$('presetFile').value='';$('deletePreset').disabled=!p;canvas.hidden=true;options();fields();note(p?'設定する項目を選んで枠を引き直せます。':'基準写真を選択してください。');if(draft.photo)loadPhoto(draft.photo,revision).catch(()=>note('基準写真を表示できません'));}
 $('openPresets').onclick=()=>{openItem(data.active);dialog.showModal();};
 $('closePresets').onclick=()=>{++loadId;dialog.close();};
 dialog.addEventListener('close',()=>{++loadId;});
 $('presetExisting').onchange=()=>openItem($('presetExisting').value);
 $('scanPreset').onchange=()=>{try{commit({...data,active:$('scanPreset').value});}catch(e){api.toast('プリセット選択を保存できません');options();}};
 $('presetFile').onchange=async()=>{const file=$('presetFile').files[0];if(!file)return;const rev=++loadId;note('基準写真を準備しています…');try{const ref=await api.reference(file);if(rev!==loadId)return;draft.photo=ref.url;draft.aspect=ref.aspect;draft.cropped=ref.cropped;draft.regions={};await loadPhoto(ref.url,rev);if(rev!==loadId)return;fields();note(ref.cropped?'ラベル領域を補正しました。項目を選び枠を指定してください。':'ラベル外周を検出できませんでした。撮影時も同じ向き・余白でラベルを枠いっぱいに写してください。');}catch(e){if(rev===loadId)note('写真を読み込めません：'+e.message);}};
 for(const [k] of specs)$('presetField-'+k).onclick=()=>{selected=k;start=null;preview=null;fields();redraw();};
 const point=e=>{const r=canvas.getBoundingClientRect();return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};};
 canvas.onpointerdown=e=>{if(!photo||!draft||start||e.button!==0)return;e.preventDefault();start={...point(e),id:e.pointerId};canvas.setPointerCapture(e.pointerId);preview=null;};
 canvas.onpointermove=e=>{if(!start||start.id!==e.pointerId)return;preview=makeRect(start,point(e));redraw();};
 canvas.onpointerup=e=>{if(!start||start.id!==e.pointerId)return;const r=makeRect(start,point(e));start=null;preview=null;if(validRect(r)){draft.regions[selected]=r;note('枠を設定しました。別の項目も選択できます。');}else note('四角い範囲になるようにドラッグしてください。');fields();redraw();};
 canvas.onpointercancel=()=>{start=null;preview=null;redraw();};
 $('clearPresetRegion').onclick=()=>{delete draft.regions[selected];fields();redraw();};
 $('savePreset').onclick=()=>{const name=$('presetName').value.trim();if(!name||!draft.photo||!keys.some(k=>validRect(draft.regions[k]))){note('名前・基準写真・少なくとも1つの読み取り枠を設定してください。');return;}const p={...draft,name,id:draft.id||(crypto.randomUUID?crypto.randomUUID():String(Date.now()))};try{commit({items:[...data.items.filter(x=>x.id!==p.id),p],active:p.id});draft=p;options();dialog.close();api.toast('プリセットを保存・選択しました');}catch(e){note('保存できませんでした。端末の保存容量を確認してください。');}};
 $('deletePreset').onclick=()=>{if(!draft?.id||!confirm('このプリセットを削除しますか？ 登録済み棚卸記録は残ります。'))return;try{commit({items:data.items.filter(p=>p.id!==draft.id),active:data.active===draft.id?'':data.active});openItem('');note('プリセットを削除しました。');}catch(e){note('削除できませんでした。');}};
 options();
 return {snapshot(){const p=data.items.find(x=>x.id===data.active);if(!p)return null;const {photo,...rest}=p;return JSON.parse(JSON.stringify(rest));}};
}
const exports={init,validRect,makeRect,compatible,regionCanvas,regionWords,parseRegions};if(typeof module!=='undefined')module.exports=exports;else root.InventoryPresets=exports;
})(typeof self!=='undefined'?self:globalThis);
