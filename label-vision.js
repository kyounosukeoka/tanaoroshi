/* Locate bar patterns using directional edge density, independently of successful decoding.
   Returns small rectangular bands instead of a single large rectangle for tilted codes. */
(function(root){
'use strict';
function barcodeMasks(rgba,w,h){
 if(w<80||h<40)return [];
 const scale=Math.min(1,1000/Math.max(w,h)),W=Math.round(w*scale),H=Math.round(h*scale);
 const g=new Uint8Array(W*H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(Math.min(h-1,Math.floor(y*h/H))*w+Math.min(w-1,Math.floor(x*w/W)))*4;
  g[y*W+x]=(rgba[i]*77+rgba[i+1]*150+rgba[i+2]*29)>>8;
 }
 const iw=W+1,ix=new Float32Array(iw*(H+1)),iy=new Float32Array(ix.length),ie=new Uint32Array(ix.length);
 for(let y=1;y<H-1;y++){
  let sx=0,sy=0,se=0;
  for(let x=1;x<W-1;x++){
   const p=y*W+x,dx=Math.abs(g[p+1]-g[p-1]),dy=Math.abs(g[p+W]-g[p-W]);
   sx+=dx;sy+=dy;se+=dx>=17&&dx>=dy*1.4?1:0;
   const k=(y+1)*iw+(x+1);
   ix[k]=ix[k-iw]+sx;iy[k]=iy[k-iw]+sy;ie[k]=ie[k-iw]+se;
  }
 }
 const sum=(a,x,y,x1,y1)=>a[y1*iw+x1]-a[y*iw+x1]-a[y1*iw+x]+a[y*iw+x];
 const tw=26,th=12,stepX=10,stepY=5,cols=Math.max(0,Math.floor((W-tw-3)/stepX)+1),rows=Math.max(0,Math.floor((H-th-3)/stepY)+1);
 const grid=new Uint8Array(cols*rows),strength=new Float32Array(grid.length);
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const x=1+i*stepX,y=1+j*stepY,area=tw*th,sx=sum(ix,x,y,x+tw,y+th),sy=sum(iy,x,y,x+tw,y+th),edge=sum(ie,x,y,x+tw,y+th);
  if(sx/area>=10&&edge/area>=.20&&sx>=2.45*(sy+area*1.2)){grid[j*cols+i]=1;strength[j*cols+i]=edge/area;}
 }
 const components=[];
 for(let k=0;k<grid.length;k++)if(grid[k]===1){
  const cells=[],queue=[k];grid[k]=2;
  for(let q=0;q<queue.length;q++){
   const a=queue[q],i=a%cols,j=Math.floor(a/cols);cells.push({i,j,a});
   for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){const ni=i+di,nj=j+dj;if(ni<0||nj<0||ni>=cols||nj>=rows)continue;const b=nj*cols+ni;if(grid[b]===1){grid[b]=2;queue.push(b);}}
  }
  if(cells.length<8)continue;
  const minI=Math.min(...cells.map(c=>c.i)),maxI=Math.max(...cells.map(c=>c.i)),minJ=Math.min(...cells.map(c=>c.j)),maxJ=Math.max(...cells.map(c=>c.j));
  const width=(maxI-minI)*stepX+tw,height=(maxJ-minJ)*stepY+th;
  const density=cells.length/((maxI-minI+1)*(maxJ-minJ+1));
  if(width<Math.max(48,W*.043)||height<16||width/height<2.6||density<.28||maxI-minI<5||cells.length<35)continue;
  // Require a long contiguous run rather than isolated letters or picture edges.
  const uniqueRows=new Map();for(const c of cells)uniqueRows.set(c.j,(uniqueRows.get(c.j)||0)+1);
  if(Math.max(...uniqueRows.values())<4)continue;
  const stripes=new Map();
  for(const c of cells){const v=stripes.get(c.i)||[c.j,c.j];v[0]=Math.min(v[0],c.j);v[1]=Math.max(v[1],c.j);stripes.set(c.i,v);}
  const rects=[];
  for(let i=minI;i<=maxI;i++){
   const v=stripes.get(i);if(!v)continue;
   // Tight y envelope; overlap neighboring strips to cover the same tilted bars.
   const center=1+i*stepX+tw/2;
   const x0=i===minI?1+i*stepX-1:center-stepX/2-1,x1=i===maxI?1+i*stepX+tw+1:center+stepX/2+1;
   const xa=Math.max(1,Math.floor(center-tw/2)),xb=Math.min(W-1,Math.ceil(center+tw/2));
   const ya=Math.max(1,1+v[0]*stepY-3),yb=Math.min(H-1,1+v[1]*stepY+th+3);
   const measures=[];
   for(let y=ya;y<yb;y++){
    const xEdge=sum(ie,xa,y,xb,y+1),dx=sum(ix,xa,y,xb,y+1),dy=sum(iy,xa,y,xb,y+1);
    measures.push({y,edge:xEdge,valid:dx>=1.4*(dy+(xb-xa))});
   }
   const peak=Math.max(...measures.map(a=>a.edge));
   const good=measures.filter(a=>a.valid&&a.edge>=Math.max(4,peak*.50)).map(a=>a.y);
   let y0=ya+2,y1=yb-2;
   if(good.length){
    let start=good[0],end=good[0],best=[start,end];
    for(const y of good.slice(1)){if(y-end>3){if(end-start>best[1]-best[0])best=[start,end];start=y;}end=y;}
    if(end-start>best[1]-best[0])best=[start,end];
    if(best[1]-best[0]>=5){y0=best[0]-1;y1=best[1]+2;}
   }
   rects.push({x:Math.max(0,Math.floor(x0/scale)),y:Math.max(0,Math.floor(y0/scale)),w:Math.min(w,Math.ceil(x1/scale))-Math.max(0,Math.floor(x0/scale)),h:Math.min(h,Math.ceil(y1/scale))-Math.max(0,Math.floor(y0/scale))});
  }
  const left=Math.min(...rects.map(r=>r.x)),top=Math.min(...rects.map(r=>r.y)),right=Math.max(...rects.map(r=>r.x+r.w)),bottom=Math.max(...rects.map(r=>r.y+r.h));
  components.push({x:left,y:top,w:right-left,h:bottom-top,rects,source:'pattern'});
 }
 return components.sort((a,b)=>a.y-b.y).slice(0,16);
}
function rectOverlap(a,b){return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));}
function backgroundColor(rgba,w,h,box){
 const hist=new Uint32Array(256);let total=0;
 const a=Math.max(0,box.x),b=Math.min(w,box.x+box.w),c=Math.max(0,box.y),d=Math.min(h,box.y+box.h);
 for(let y=c;y<d;y+=2)for(let x=a;x<b;x+=2){const p=(y*w+x)*4;hist[(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8]++;total++;}
 let q=0,k=0;for(;q<255;q++){k+=hist[q];if(k>=total*.76)break;}
 let r=0,g=0,bl=0,n=0;
 for(let y=c;y<d;y+=2)for(let x=a;x<b;x+=2){const p=(y*w+x)*4;if(((rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8)>=q){r+=rgba[p];g+=rgba[p+1];bl+=rgba[p+2];n++;}}
 return n?[Math.round(r/n),Math.round(g/n),Math.round(bl/n)]:[255,255,255];
}
function estimateAngle(masks){
 const best=masks.filter(m=>m.rects?.length>=9).sort((a,b)=>b.w-a.w)[0];if(!best)return 0;
 const r=best.rects,n=r.length,xx=r.reduce((s,m)=>s+m.x+m.w/2,0)/n,yy=r.reduce((s,m)=>s+m.y+m.h/2,0)/n;
 let cov=0,varx=0;for(const m of r){const x=m.x+m.w/2-xx,y=m.y+m.h/2-yy;cov+=x*y;varx+=x*x;}
 const angle=Math.atan(cov/Math.max(1,varx));return Math.abs(angle)>.014&&Math.abs(angle)<.24?angle:0;
}
// Only crop if a large, nearly rectangular colored label surface contains all barcodes.
// Neutral/uncertain labels are left uncropped.
function surfaceCrop(rgba,w,h,color,anchors){
 const mean=color.reduce((a,b)=>a+b,0)/3;
 const v=color.map(x=>x-mean),mag=Math.hypot(...v);
 if(mag<6||!anchors.length)return null;
 const unit=v.map(x=>x/mag),step=Math.max(3,Math.ceil(Math.max(w,h)/350)),W=Math.ceil(w/step),H=Math.ceil(h/step),S=W+1;
 const integral=new Float32Array(S*(H+1));
 for(let j=0;j<H;j++){let row=0;for(let i=0;i<W;i++){
  const x=Math.min(w-1,i*step+Math.floor(step/2)),y=Math.min(h-1,j*step+Math.floor(step/2)),p=(y*w+x)*4;
  row+=rgba[p]*unit[0]+rgba[p+1]*unit[1]+rgba[p+2]*unit[2];
  integral[(j+1)*S+i+1]=row+integral[j*S+i+1];
 }}
 const cells=new Uint8Array(W*H),threshold=Math.max(3,mag*.38),radius=3;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const x0=Math.max(0,x-radius),x1=Math.min(W,x+radius+1),y0=Math.max(0,y-radius),y1=Math.min(H,y+radius+1);
  const avg=(integral[y1*S+x1]-integral[y1*S+x0]-integral[y0*S+x1]+integral[y0*S+x0])/((x1-x0)*(y1-y0));
  if(avg>threshold)cells[y*W+x]=1;
 }
 let best=null;
 for(let k=0;k<cells.length;k++)if(cells[k]===1){
  const queue=[k];cells[k]=2;let minX=W,maxX=0,minY=H,maxY=0;
  for(let q=0;q<queue.length;q++){const a=queue[q],x=a%W,y=Math.floor(a/W);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=W||ny>=H)continue;const b=ny*W+nx;if(cells[b]===1){cells[b]=2;queue.push(b);}}
  }
  if(queue.length<cells.length*.17||queue.length/((maxX-minX+1)*(maxY-minY+1))<.64)continue;
  const box={x:minX*step,y:minY*step,w:(maxX-minX+1)*step,h:(maxY-minY+1)*step};
  if(box.w*box.h>w*h*.94||box.w<.27*w||box.h<.2*h)continue;
  if(!anchors.every(a=>rectOverlap(a,box)/(a.w*a.h)>=.82))continue;
  if(!best||queue.length>best.n)best={...box,n:queue.length};
 }
 if(!best)return null;
 // Move slightly inside the detected label edge only if safe for barcodes.
 const inset=Math.max(3,Math.round(Math.min(best.w,best.h)*.026));
 const x=best.x+inset,y=best.y+inset,right=best.x+best.w-inset,bottom=best.y+best.h-inset;
 return {x:Math.max(0,Math.floor(x)),y:Math.max(0,Math.floor(y)),w:Math.min(w,Math.ceil(right))-Math.max(0,Math.floor(x)),h:Math.min(h,Math.ceil(bottom))-Math.max(0,Math.floor(y))};
}
if(typeof module!=='undefined')module.exports={barcodeMasks,rectOverlap,backgroundColor,estimateAngle,surfaceCrop};else root.LabelVision={barcodeMasks,rectOverlap,backgroundColor,estimateAngle,surfaceCrop};
})(typeof self!=='undefined'?self:globalThis);
