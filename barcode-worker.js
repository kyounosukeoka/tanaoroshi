importScripts('vendor/zxing.min.js','label-vision.js');
self.onmessage=e=>{
 const {id,buffer,w,h,skipDecode}=e.data;const rgba=new Uint8ClampedArray(buffer);
 const masks=LabelVision.barcodeMasks(rgba,w,h);
 for(const m of masks)m.color=LabelVision.backgroundColor(rgba,w,h,m);
 self.postMessage({id,kind:'masks',masks});
 const results=[];
 function decodeRect(zone,x0,y0,x1,y1){
  const width=x1-x0,height=y1-y0;if(width<20||height<10)return;
  const pixels=new Uint8ClampedArray(width*height);
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){const p=((y+y0)*w+x+x0)*4;pixels[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;}
  try{
   const source=new ZXing.RGBLuminanceSource(pixels,width,height);
   const hints=new Map([[ZXing.DecodeHintType.TRY_HARDER,true]]);
   const found=new ZXing.MultiFormatReader().decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source)),hints);
   const value=found.getText();
   if(!results.some(r=>r.value===value))results.push({value,zone,format:ZXing.BarcodeFormat[found.getBarcodeFormat()]||String(found.getBarcodeFormat())});
  }catch(_){}
 }
 if(!skipDecode){
  // Focus on actual stripe regions first; fall back to original halves.
  for(const m of masks.slice(0,6))decodeRect(m.y+m.h/2<h*.5?'upper':'lower',Math.max(0,m.x-16),Math.max(0,m.y-6),Math.min(w,m.x+m.w+16),Math.min(h,m.y+m.h+6));
  if(!results.some(r=>r.zone==='upper'))decodeRect('upper',0,0,w,Math.ceil(h*.53));
  if(!results.some(r=>r.zone==='lower'))decodeRect('lower',0,Math.floor(h*.49),w,h);
  if(!results.length)decodeRect('whole',0,0,w,h);
 }
 self.postMessage({id,kind:'result',results,masks});
};
