/* Geometric and semantic label extraction. All OCR-derived values are review candidates. */
(function(root){
'use strict';
const normalize=s=>String(s||'').normalize('NFKC').replace(/[‐‑‒–—―−]/g,'-');
const code=s=>normalize(s).toUpperCase().replace(/\s/g,'').replace(/ー/g,'-');
const jp=/[ぁ-んァ-ヶ一-龯]/g;
const partPattern=/^[A-Z0-9]{1,10}-[A-Z0-9][A-Z0-9-]{2,20}$/;
const median=a=>{a=a.filter(n=>Number.isFinite(n)&&n>0).sort((x,y)=>x-y);return a.length?a[Math.floor((a.length-1)/2)]:0;};
function tidyName(s){
 return normalize(s).replace(/^\s*(?:品名|部品名|商品名|NAME|DESCRIPTION)\s*[:：]?\s*/i,'').replace(/^[\s|:;.,・]+|[\s|:;.,・]+$/g,'').replace(/\s*\/\s*/g,'／').replace(/([ァ-ヶ一-龯ぁ-ん])\s+(?=[ァ-ヶ一-龯ぁ-ん])/g,'$1').replace(/／\s+/g,'／').replace(/\s+／/g,'／').trim();
}
function readLines(text,tsv){
 const groups=new Map();
 for(const row of String(tsv||'').split(/\r?\n/)){
  const a=row.split('\t');if(a.length<12||a[0]!=='5')continue;const word=a.slice(11).join('\t').trim();if(!word)continue;
  const key=a.slice(1,6).slice(0,4).join(':');const list=groups.get(key)||[];
  list.push({text:word,x:+a[6],y:+a[7],w:+a[8],h:+a[9],confidence:+a[10]});groups.set(key,list);
 }
 const lines=[...groups.values()].map(words=>{
  const meaningful=words.filter(w=>/[A-Za-z0-9ぁ-んァ-ヶ一-龯]/.test(w.text));
  const left=Math.min(...words.map(w=>w.x)),right=Math.max(...words.map(w=>w.x+w.w)),top=Math.min(...words.map(w=>w.y)),bottom=Math.max(...words.map(w=>w.y+w.h));
  const confidence=meaningful.length?meaningful.reduce((s,w)=>s+Math.max(0,w.confidence)*w.text.length,0)/meaningful.reduce((s,w)=>s+w.text.length,0):0;
  return {text:normalize(words.map(w=>w.text).join(' ')).trim(),height:median(meaningful.filter(w=>w.confidence>=30).map(w=>w.h))||median(meaningful.map(w=>w.h)),confidence,x:left,y:top,w:right-left,h:bottom-top};
 }).filter(l=>l.text);
 if(lines.length)return lines;
 return normalize(text).split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(text=>({text,height:0,confidence:null}));
}
const manufacturer=/^(?:DUPLO|デュプロ(?:株式会社)?|株式会社デュプロ|TEST\s*LABEL|CANON|キヤノン|キャノン|RICOH|リコー|EPSON|エプソン|FUJIFILM|富士フイルム|KONICA\s*MINOLTA|コニカミノルタ|BROTHER|ブラザー|SHARP|シャープ|XEROX|KYOCERA|京セラ|HP|OKI|MADE\s+IN\s+JAPAN|JAPAN|CHINA|JP|CN|USA)[\s.®™]*$/i;
function distance(a,b){const d=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const old=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return d[b.length];}
function knownBrand(s){const value=s.toUpperCase().replace(/[^A-Z]/g,'');return manufacturer.test(s)||(/^[A-Za-z]{4,8}[.®™]*$/.test(s)&&['DUPLO','CANON','RICOH','EPSON','BROTHER','SHARP','XEROX','KYOCERA'].some(b=>distance(value,b)<=1));}
function classifyName(line,part,barcodes){
 const s=tidyName(line.text),compact=code(s),j=(s.match(jp)||[]).length,a=(s.match(/[A-Za-z]/g)||[]).length,nums=(s.match(/\d/g)||[]).length;
 if(!s||knownBrand(s)||/^(?:品番|ロット|数量|製造番号|製造日|原産国|メーカー|型番|LOT\b|PART\s*(?:NO\.?|NUMBER)|Q\s*['’]?\s*TY\b|DATE\b|S\/N\b|SERIAL\b)/i.test(s))return null;
 if(/\bQ\s*['’\x60.]?\s*TY\b/i.test(s)||/^\d+\s*(?:個|本|枚|箱|台|袋|PCS|PC|SET|EA)\b/i.test(s))return null;
 if(partPattern.test(compact)||(part&&compact.includes(part))||barcodes.some(b=>code(b.value)===compact)||/^[A-Z]{0,4}\d{4,}$/.test(compact))return null;
 if(line.confidence!==null&&line.confidence<42)return null;
 if(j>=2&&j+nums+a>=3&&j>=Math.min(3,s.replace(/\s/g,'').length*.3))return {text:s,height:Math.round(line.height||0),confidence:line.confidence,language:'ja'};
 if(j===0&&a>=4&&nums<=a&&/^[A-Za-z][A-Za-z0-9\s／/.()_-]*$/.test(s)&&!/^\w{1,3}\s+\d{4,}$/.test(s)&&(!line.height||line.confidence>=62))return {text:s,height:Math.round(line.height||0),confidence:line.confidence,language:'en'};
 return null;
}
function parse(text,barcodes=[],tsv=''){
 const lineData=readLines(text,tsv),lines=lineData.map(l=>l.text);
 const top=barcodes.find(b=>b.zone==='upper'&&partPattern.test(code(b.value)));
 const partLine=lines.find(s=>partPattern.test(code(s.replace(/^(?:品番|PART(?:\s*NO\.?)?)\s*[:：]?\s*/i,''))));
 const token=lines.slice(0,12).map(s=>normalize(s).replace(/ー/g,'-').toUpperCase().match(/(?:^|\s)([A-Z0-9]{1,10}-[A-Z0-9][A-Z0-9-]{2,20})(?=\s|$)/)).find(Boolean);
 const printed=partLine?code(partLine.replace(/^(?:品番|PART(?:\s*NO\.?)?)\s*[:：]?\s*/i,'')):token?code(token[1]):'';
 const candidate=barcodes.find(b=>b.zone!=='lower'&&partPattern.test(code(b.value)));
 const part=top?code(top.value):printed||(candidate?code(candidate.value):'');
 // Text size is measured by median glyph/word bounding-box height, not a whole tilted line.
 // Exclude number/code/brand lines before ranking; Japanese wins only near a tie.
 const names=lineData.map(l=>classifyName(l,part,barcodes)).filter(Boolean);
 names.sort((a,b)=>{const sa=a.height*(a.language==='ja'?1.035:1),sb=b.height*(b.language==='ja'?1.035:1);return sb-sa||(a.language===b.language?0:a.language==='ja'?-1:1)||(b.confidence??0)-(a.confidence??0);});
 const unique=names.filter((n,i)=>names.findIndex(x=>x.text===n.text)===i);
 const name=unique[0]?.text||'';
 const english=unique.find(n=>n.language==='en')?.text||'';
 const qtyText=lines.join(' ');
 const qtyMatch=qtyText.match(/(?:^|\s)(\d{1,5})\s*Q\s*['’\x60.‘]?\s*ty\b/i)||qtyText.match(/(?:Q\s*['’\x60.‘]?\s*ty|数量)\s*[:：]?\s*(\d{1,5})\b/i);
 // Short purely numeric lower barcodes (such as 1) are not lot identifiers.
 const lower=barcodes.find(b=>b.zone==='lower'&&code(b.value)!==part&&/^(?=.*[A-Z])[A-Z0-9-]{4,25}$/.test(code(b.value)));
 const explicitLot=qtyText.match(/(?:\bLOT(?:\s*NO\.?)?|ロット(?:番号)?)\s*[:：]?\s*([A-Z0-9-]{4,})/i);
 const lotLine=lines.map(s=>normalize(s).match(/(?:^|\s)([A-Z][A-Z0-9]{0,3}\d{3,12}(?:\s+\d{1,4})?)(?:\s|$)/i)).find(m=>m&&code(m[1]).replace(/[^0-9]/g,'').length>=5&&code(m[1])!==part);
 const lot=explicitLot?code(explicitLot[1]):lower?code(lower.value):lotLine?code(lotLine[1]):'';
 const dateLine=lines.map(s=>s.match(/(?:^|\s)(\d{6})(?:\s|$)/)).find(Boolean);
 const dateCode=dateLine?dateLine[1]:'';
 const warnings=[];
 if(!part)warnings.push('品番候補を特定できませんでした');
 if(top&&printed&&code(top.value)!==printed)warnings.push('バーコードと印字品番が一致しません');
 if(!name)warnings.push('品名を特定できませんでした');
 if(unique[0]&&unique[0].confidence!==null&&unique[0].confidence<70)warnings.push('品名候補の文字認識を確認してください');
 if(!qtyMatch)warnings.push('包装数量を特定できませんでした');
 if(lot)warnings.push('ロット／識別番号の意味はラベル仕様に従って確認');
 return {fields:{part,name,english,lot,dateCode,packageQty:qtyMatch?qtyMatch[1]:'',actualQty:'',note:''},warnings,printedPart:printed,nameCandidates:unique.slice(0,6)};
}
if(typeof module!=='undefined')module.exports={parse,readLines};else root.LabelParser={parse,readLines};
})(typeof self!=='undefined'?self:globalThis);
