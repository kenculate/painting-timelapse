/* OpenCV runs in a worker: source pixels never leave this browser. */
let cv, frames = new Map(), prepared = null;
const ready = new Promise((resolve, reject) => {
  try {
    importScripts('./vendor/opencv.js');
    cv = self.cv;
    if (cv.Mat) resolve();
    else cv.onRuntimeInitialized = () => resolve();
    cv.onAbort = () => reject(new Error('راه‌اندازی پردازش تصویر ناموفق بود. صفحه را دوباره باز کنید.'));
  } catch (e) { reject(e); }
});

function validCorners(points) {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p => !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v) || v < -.3 || v > 1.3))) return false;
  let area = 0;
  for (let i=0;i<4;i++) {
    const a=points[i], b=points[(i+1)%4], c=points[(i+2)%4];
    if ((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]) <= .0001) return false;
    area += a[0]*b[1]-b[0]*a[1];
  }
  return area/2 > .05 && area/2 < 1.8;
}

function matrix(frame, corners, width, height) {
  if (!validCorners(corners)) throw new Error('گوشه‌ها باید به ترتیب بالا چپ، بالا راست، پایین راست و پایین چپ یک چهارضلعی بسازند.');
  const a=cv.matFromArray(4,1,cv.CV_32FC2,corners.flatMap(p=>[p[0]*frame.mat.cols,p[1]*frame.mat.rows]));
  const b=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,width,0,width,height,0,height]);
  try { return cv.getPerspectiveTransform(a,b); } finally { a.delete();b.delete(); }
}

function guessCorners(mat) {
  const gray=new cv.Mat(), edges=new cv.Mat(), contours=new cv.MatVector(), hierarchy=new cv.Mat();
  let best=null, bestArea=0;
  try {
    cv.cvtColor(mat,gray,cv.COLOR_RGBA2GRAY);cv.GaussianBlur(gray,gray,new cv.Size(5,5),0);
    cv.Canny(gray,edges,35,110);cv.findContours(edges,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_SIMPLE);
    for (let i=0;i<contours.size();i++) {
      const contour=contours.get(i), poly=new cv.Mat();
      try {
        cv.approxPolyDP(contour,poly,.025*cv.arcLength(contour,true),true);
        const area=Math.abs(cv.contourArea(poly));
        if(poly.rows!==4 || !cv.isContourConvex(poly) || area<mat.cols*mat.rows*.35 || area>mat.cols*mat.rows*.98 || area<=bestArea) continue;
        let points=[];
        for(let j=0;j<4;j++) points.push([poly.data32S[j*2]/mat.cols,poly.data32S[j*2+1]/mat.rows]);
        const cx=points.reduce((s,p)=>s+p[0],0)/4,cy=points.reduce((s,p)=>s+p[1],0)/4;
        points.sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));
        let start=points.reduce((b,p,j)=>p[0]+p[1]<points[b][0]+points[b][1]?j:b,0);
        points=[...points.slice(start),...points.slice(0,start)];
        if(validCorners(points)){best=points;bestArea=area;}
      } finally {contour.delete();poly.delete();}
    }
  } finally {gray.delete();edges.delete();contours.delete();hierarchy.delete();}
  return best || [[.05,.05],[.95,.05],[.95,.95],[.05,.95]];
}

function feature(frame, corners) {
  const gray=new cv.Mat(),mask=cv.Mat.zeros(frame.mat.rows,frame.mat.cols,cv.CV_8UC1),polygon=new cv.MatVector();
  const p=cv.matFromArray(4,1,cv.CV_32SC2,corners.flatMap(v=>[Math.round(v[0]*frame.mat.cols),Math.round(v[1]*frame.mat.rows)]));
  const kp=new cv.KeyPointVector(),des=new cv.Mat(),orb=new cv.ORB();
  try {
    polygon.push_back(p);cv.fillPoly(mask,polygon,new cv.Scalar(255));
    const kernel=cv.Mat.ones(13,13,cv.CV_8U);cv.erode(mask,mask,kernel);kernel.delete();
    cv.cvtColor(frame.mat,gray,cv.COLOR_RGBA2GRAY);orb.setMaxFeatures(6500);orb.setFastThreshold(8);
    orb.detectAndCompute(gray,mask,kp,des);return {kp,des};
  } catch(e){kp.delete();des.delete();throw e;}
  finally{gray.delete();mask.delete();polygon.delete();p.delete();orb.delete();}
}

function match(source, reference, a, b, refCorners, ratio) {
  if(a.des.rows<15||b.des.rows<15) return null;
  const matches=new cv.DMatchVectorVector(),matcher=new cv.BFMatcher(cv.NORM_HAMMING,false);
  const from=[],to=[];
  let src,dst,inliers,h,refH,composed,inv,unit,projected;
  try {
    matcher.knnMatch(a.des,b.des,matches,2);
    const seen=new Set();
    for(let i=0;i<matches.size();i++){
      const row=matches.get(i);
      if(row.size()>=2){const x=row.get(0),y=row.get(1);if(x.distance<.72*y.distance&&!seen.has(x.trainIdx)){seen.add(x.trainIdx);const p=a.kp.get(x.queryIdx).pt,q=b.kp.get(x.trainIdx).pt;from.push(p.x,p.y);to.push(q.x,q.y);}}
      row.delete();
    }
    if(from.length<28)return null;
    src=cv.matFromArray(from.length/2,1,cv.CV_32FC2,from);dst=cv.matFromArray(to.length/2,1,cv.CV_32FC2,to);inliers=new cv.Mat();
    h=cv.findHomography(src,dst,cv.RANSAC,3,inliers,4000,.995);
    if(h.empty())return null;
    const pts=[],errors=[];
    for(let i=0;i<inliers.rows;i++)if(inliers.data[i])pts.push(from[i*2],from[i*2+1]);
    if(pts.length<28 || pts.length/from.length<.28)return null;
    const pointMat=cv.matFromArray(pts.length/2,1,cv.CV_32FC2,pts),hull=new cv.Mat();
    cv.convexHull(pointMat,hull);const coverage=cv.contourArea(hull)/(source.mat.cols*source.mat.rows);pointMat.delete();hull.delete();
    if(coverage<.08)return null;
    refH=matrix(reference,refCorners,1000,1000/ratio);composed=new cv.Mat();const empty=new cv.Mat();cv.gemm(refH,h,1,empty,0,composed);empty.delete();
    inv=composed.inv(cv.DECOMP_LU);unit=cv.matFromArray(4,1,cv.CV_32FC2,[0,0,1000,0,1000,1000/ratio,0,1000/ratio]);projected=new cv.Mat();cv.perspectiveTransform(unit,projected,inv);
    const corners=[];for(let i=0;i<4;i++)corners.push([projected.data32F[i*2]/source.mat.cols,projected.data32F[i*2+1]/source.mat.rows]);
    if(!validCorners(corners))return null;
    return {corners,inliers:pts.length/2,coverage,score:pts.length/2*coverage};
  } finally {
    matches.delete();matcher.delete();for(const m of [src,dst,inliers,h,refH,composed,inv,unit,projected])if(m)m.delete();
  }
}

async function align(data,id) {
  const features=new Map(), results=data.photos.map(p=>({...p,corners:p.corners.map(q=>[...q])}));
  try {
    for(let i=0;i<results.length;i++){
      const p=results[i];features.set(p.id,feature(frames.get(p.id),p.corners));
      postMessage({id,progress:.25*(i+1)/results.length,message:'یافتن جزئیات مشترک…'});
    }
    const pending=results.filter(p=>p.status!=='manual').reverse();
    for(let pass=0;pass<2;pass++)for(let i=0;i<pending.length;i++){
      const p=pending[i];if(p.status==='auto')continue;
      const idx=results.indexOf(p);
      const refs=results.filter(r=>r.id!==p.id&&['manual','auto'].includes(r.status)).sort((a,b)=>Math.abs(results.indexOf(a)-idx)-Math.abs(results.indexOf(b)-idx)).slice(0,3);
      const anchor=results.find(r=>r.id===data.reference);if(anchor&&anchor.id!==p.id&&!refs.includes(anchor))refs.push(anchor);
      let best=null;
      for(const ref of refs){const found=match(frames.get(p.id),frames.get(ref.id),features.get(p.id),features.get(ref.id),ref.corners,data.ratio);if(found&&(!best||found.score>best.score))best=found;}
      if(best){p.corners=best.corners;p.status='auto';p.matches=best.inliers;}else p.status='pending';
      postMessage({id,progress:.25+.75*((pass*pending.length+i+1)/(2*Math.max(1,pending.length))),message:'هم‌ترازی عکس‌ها…'});
    }
    return results;
  } finally {for(const f of features.values()){f.kp.delete();f.des.delete();}}
}

function prepare(data) {
  const width=480,height=Math.round(480/data.ratio),valid=new Uint8Array(width*height).fill(1);
  for(const p of data.photos){
    if(!['manual','auto'].includes(p.status))throw new Error('ابتدا عکس‌های نیازمند تنظیم را اصلاح کنید.');
    const f=frames.get(p.id),h=matrix(f,p.corners,width,height),mask=new cv.Mat(f.mat.rows,f.mat.cols,cv.CV_8UC1,new cv.Scalar(255)),warped=new cv.Mat();
    try{cv.warpPerspective(mask,warped,h,new cv.Size(width,height),cv.INTER_NEAREST,cv.BORDER_CONSTANT,new cv.Scalar(0));for(let i=0;i<valid.length;i++)if(warped.data[i]!==255)valid[i]=0;}
    finally{h.delete();mask.delete();warped.delete();}
  }
  const margin=Math.max(3,Math.round(Math.min(width,height)*.012)),stride=width+1,integral=new Uint32Array((width+1)*(height+1));
  for(let y=0;y<height;y++){let sum=0;for(let x=0;x<width;x++){sum+=(!valid[y*width+x]||x<margin||x>=width-margin||y<margin||y>=height-margin)?1:0;integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;}}
  let crop=null;
  for(let w=width-margin*2;w>=width*.60&&!crop;w-=2){
    const h=Math.round(w/data.ratio);if(h>height-margin*2)continue;
    let best=Infinity;
    for(let y=margin;y<=height-margin-h;y++)for(let x=margin;x<=width-margin-w;x++){
      const sum=integral[(y+h)*stride+x+w]-integral[y*stride+x+w]-integral[(y+h)*stride+x]+integral[y*stride+x];
      const distance=(x+w/2-width/2)**2+(y+h/2-height/2)**2;
      if(sum===0&&distance<best){best=distance;crop=[x/width,y/height,(x+w)/width,(y+h)/height];}
    }
  }
  if(!crop)throw new Error('بخش مشترک عکس‌ها خیلی کوچک است. چهار گوشهٔ عکس‌های نامطمئن را اصلاح کنید یا عکس خیلی بسته را حذف کنید.');
  prepared={...data,crop};return {crop,retained:Math.round((crop[2]-crop[0])*(crop[3]-crop[1])*100)};
}

async function frameImage(data) {
  if(!prepared)throw new Error('ابتدا هم‌ترازی را آماده کنید.');
  const p=prepared.photos.find(p=>p.id===data.photo),f=frames.get(data.photo);if(!p||!f)throw new Error('عکس یافت نشد.');
  const t=Math.min(1,Math.max(0,data.reveal||0)),full=[.008,.008,.992,.992];
  const crop=prepared.crop.map((v,i)=>v*(1-t)+full[i]*t);
  const h=matrix(f,p.corners,1,1),arr=h.data64F;
  const sx=data.width/(crop[2]-crop[0]),sy=data.height/(crop[3]-crop[1]);
  const adjusted=cv.matFromArray(3,3,cv.CV_64F,[sx*(arr[0]-crop[0]*arr[6]),sx*(arr[1]-crop[0]*arr[7]),sx*(arr[2]-crop[0]*arr[8]),sy*(arr[3]-crop[1]*arr[6]),sy*(arr[4]-crop[1]*arr[7]),sy*(arr[5]-crop[1]*arr[8]),arr[6],arr[7],arr[8]]);
  const warped=new cv.Mat();
  try{
    cv.warpPerspective(f.mat,warped,adjusted,new cv.Size(data.width,data.height),cv.INTER_LINEAR,cv.BORDER_CONSTANT,new cv.Scalar(20,25,22,255));
    const image=new ImageData(new Uint8ClampedArray(warped.data),data.width,data.height);
    return await createImageBitmap(image);
  }finally{h.delete();adjusted.delete();warped.delete();}
}

let queue=Promise.resolve();
self.onmessage=event=>{
  const {id,type,data}=event.data;
  queue=queue.then(async()=>{
    try{
      await ready;let result;
      if(type==='init')result={ready:true};
      else if(type==='add'){
        const mat=cv.matFromImageData(data.image);if(frames.has(data.id))frames.get(data.id).mat.delete();
        frames.set(data.id,{mat});result={corners:guessCorners(mat)};prepared=null;
      }else if(type==='remove'){frames.get(data.id)?.mat.delete();frames.delete(data.id);prepared=null;result=true;}
      else if(type==='clear'){for(const f of frames.values())f.mat.delete();frames.clear();prepared=null;result=true;}
      else if(type==='align'){prepared=null;result=await align(data,id);}
      else if(type==='prepare')result=prepare(data);
      else if(type==='frame'){result=await frameImage(data);postMessage({id,result},[result]);return;}
      else if(type==='validate'){result=validCorners(data.corners);}
      else throw new Error('Unknown operation');
      postMessage({id,result});
    }catch(e){postMessage({id,error:typeof e==='number'?'پردازش این عکس ناموفق بود؛ گوشه‌ها را دستی تنظیم کنید.':e.message||String(e)});}
  });
};
