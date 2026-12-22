/* Heuristic label extraction. All OCR-derived values remain review candidates. */
(function(root){
const normalize=s=>String(s||'').normalize('NFKC').replace(/[‐‑‒–—―−ー]/g,m=>m==='ー'?'ー':'-');
const code=s=>normalize(s).toUpperCase().replace(/\s/g,'').replace(/ー/g,'-');
const jp=/[ぁ-んァ-ヶ一-龯]/;
const partPattern=/^[A-Z0-9]{1,10}-[A-Z0-9][A-Z0-9-]{2,20}$/;
function parse(text,barcodes=[]){
 const lines=normalize(text).split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const top=barcodes.find(b=>b.zone==='upper'&&partPattern.test(code(b.value)));
 const partLine=lines.find(s=>partPattern.test(code(s.replace(/^(?:品番|PART(?:\s*NO\.?)?)\s*[:：]?\s*/i,'')))); 
 const token=lines.slice(0,6).map(s=>normalize(s).replace(/[−ー]/g,'-').toUpperCase().match(/(?:^|\s)([A-Z0-9]{1,10}-[A-Z0-9][A-Z0-9-]{2,20})(?=\s|$)/)).find(Boolean);
 const printed=partLine?code(partLine.replace(/^(?:品番|PART(?:\s*NO\.?)?)\s*[:：]?\s*/i,'')):token?code(token[1]):'';
 const candidate=barcodes.find(b=>partPattern.test(code(b.value)));
 const part=top?code(top.value):printed|| (candidate?code(candidate.value):'');
 const nameLine=lines.find(s=>jp.test(s)&&!/^\s*(?:品番|ロット|数量|製造番号)/.test(s)&&!partPattern.test(code(s)));
 const name=nameLine?nameLine.replace(/^品名\s*[:：]?\s*/,'').replace(/\s*\/\s*/g,'／').replace(/([ァ-ヶ一-龯ぁ-ん])\s+(?=[ァ-ヶ一-龯ぁ-ん])/g,'$1').replace(/\s+([A-Z0-9]+)$/,' $1'):'';
 const englishLine=lines.find(s=>/^[A-Z][A-Z0-9 /().-]{4,}$/i.test(s)&&/\s/.test(s)&&!partPattern.test(code(s))&&!/\b(?:QTY|Q.TY|DUPLO|TEST LABEL|LOT|PART NO)\b/i.test(s)&&/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(s));
 const qtyText=lines.join(' ');
 const qtyMatch=qtyText.match(/(?:^|\s)(\d{1,5})\s*Q\s*['’\x60.‘]?\s*ty\b/i)||qtyText.match(/(?:Q\s*['’\x60.‘]?\s*ty|数量)\s*[:：]?\s*(\d{1,5})\b/i);
 const lower=barcodes.find(b=>b.zone==='lower'&&code(b.value)!==part);
 const explicitLot=qtyText.match(/(?:\bLOT(?:\s*NO\.?)?|ロット(?:番号)?)\s*[:：]?\s*([A-Z0-9-]{4,})/i);
 const lotLine=lines.map(s=>normalize(s).match(/(?:^|\s)([A-Z][A-Z0-9]{0,3}\d{5,12})(?:\s|$)/i)).find(Boolean);
 const lot=explicitLot?code(explicitLot[1]):lower?code(lower.value):lotLine?code(lotLine[1]):'';
 const dateLine=lines.map(s=>s.match(/(?:^|\s)(\d{6})(?:\s|$)/)).find(Boolean);
 const dateCode=dateLine?dateLine[1]:'';
 const warnings=[];
 if(!part)warnings.push('品番候補を特定できませんでした');
 if(top&&printed&&code(top.value)!==printed)warnings.push('バーコードと印字品番が一致しません');
 if(!name)warnings.push('日本語品名を特定できませんでした');
 if(!qtyMatch)warnings.push('包装数量を特定できませんでした');
 if(lot)warnings.push('ロット／識別番号の意味はラベル仕様に従って確認');
 return {fields:{part,name,english:englishLine||'',lot,dateCode,packageQty:qtyMatch?qtyMatch[1]:'',actualQty:'',note:''},warnings,printedPart:printed};
}
if(typeof module!=='undefined')module.exports={parse};else root.LabelParser={parse};
})(typeof self!=='undefined'?self:globalThis);
