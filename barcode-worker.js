importScripts('vendor/zxing.min.js');
self.onmessage=e=>{
 const {id,buffer,w,h}=e.data; const rgba=new Uint8ClampedArray(buffer);
 const results=[];
 function decode(zone,top,bottom){
  const y0=Math.floor(h*top),y1=Math.min(h,Math.ceil(h*bottom)),height=y1-y0;
  if(height<10)return;
  const pixels=new Uint8ClampedArray(w*height);
  for(let y=0,i=0;y<height;y++){for(let x=0;x<w;x++,i++){const p=((y+y0)*w+x)*4;pixels[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;}}
  try{
   const source=new ZXing.RGBLuminanceSource(pixels,w,height);
   const hints=new Map([[ZXing.DecodeHintType.TRY_HARDER,true]]);
   const reader=new ZXing.MultiFormatReader();
   const found=reader.decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source)),hints);
   const value=found.getText();
   if(!results.some(r=>r.value===value))results.push({value,zone,format:ZXing.BarcodeFormat[found.getBarcodeFormat()]||String(found.getBarcodeFormat())});
  }catch(_){}
 }
 decode('upper',0,.53);decode('lower',.49,1);if(!results.length)decode('whole',0,1);
 self.postMessage({id,results});
};
