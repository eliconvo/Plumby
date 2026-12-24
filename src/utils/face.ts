// A projecting sleeve can sweep across the plate as the implement passes
// camera height. Track the face in its own plane when it has a distinct
// color or a band of bright markings surrounding a darker hub.
export interface FaceModel {
  radius: number;
  chroma?: [number,number,number];
  edge: number;
  quality: number;
}

export function learnFace(data: Uint8ClampedArray, w: number, h: number,
  x: number, y: number, diameter: number): FaceModel | undefined {
  const r = diameter/2;
  if (r < 18 || Math.min(x,y,w-x,h-y) < 0.95*r) return;
  let red = 0, green = 0, blue = 0, n = 0;
  for (let j=-Math.floor(r); j<=r; j+=2) {
    for (let i=-Math.floor(r); i<=r; i+=2) {
      const d = (j*j+i*i)/(r*r);
      if (d < 0.17 || d > 0.63) continue;
      const k = (Math.round(y+j)*w+Math.round(x+i))*4;
      const mean = (data[k]+data[k+1]+data[k+2])/3;
      red += data[k]-mean;
      green += data[k+1]-mean;
      blue += data[k+2]-mean;
      n++;
    }
  }
  const length = Math.hypot(red,green,blue);
  const chroma: FaceModel['chroma'] = length/n > 32
    ? [red/length,green/length,blue/length] : undefined;
  const model = { radius:r, chroma, edge:r*(chroma ? 0.90 : 0.81), quality:0 };
  const result = locateFace(data,w,h,model,x,y,Math.ceil(r*0.16),true);
  if (!result || result.score < (chroma ? 0.48 : 0.22) ||
      Math.hypot(result.xPx-x,result.yPx-y) > 0.16*r) return;
  return {...model,edge:result.edge,quality:result.score};
}

export function locateFace(data: Uint8ClampedArray,w: number,h: number,model: FaceModel,
  px: number,py: number,search: number,initial=false) {
  const {radius:r,chroma,edge} = model;
  const pad = Math.ceil(search+1.4*r+6);
  const x0 = Math.max(0,Math.floor(px)-pad), y0 = Math.max(0,Math.floor(py)-pad);
  const x1 = Math.min(w,Math.ceil(px)+pad), y1 = Math.min(h,Math.ceil(py)+pad);
  if (x1<=x0 || y1<=y0) return;
  // Prefix sums per row let us integrate complete disks cheaply. Letters
  // rotating within an annulus do not change the aggregate response.
  const stride = x1-x0+1;
  const rows = new Float32Array(stride*(y1-y0));
  for (let y=y0;y<y1;y++) {
    let sum = 0;
    for (let x=x0,k=(y*w+x0)*4;x<x1;x++,k+=4) {
      const a=data[k], b=data[k+1], c=data[k+2];
      const value = chroma
        ? (a*chroma[0]+b*chroma[1]+c*chroma[2]-20)/46
        : ((a+2*b+c)*0.25-50)/128;
      sum += Math.min(1,Math.max(0,value));
      rows[(y-y0)*stride+x-x0+1] = sum;
    }
  }
  const disk = (radius: number) => {
    const size=Math.floor(radius);
    const offsets=new Int32Array(size*2+1);
    let area=0;
    for (let j=-size;j<=size;j++) {
      const half=Math.floor(Math.sqrt(radius*radius-j*j));
      offsets[j+size]=half;
      area+=2*half+1;
    }
    return {area, sum:(base:number)=>{
      let total=0;
      for (let i=0,k=base-size*stride;i<offsets.length;i++,k+=stride) {
        total+=rows[k+offsets[i]+1]-rows[k-offsets[i]];
      }
      return total;
    }};
  };
  const scorer = (size:number) => {
    const outer=disk(size*(chroma?1.21:1.24)), mid=disk(size);
    const inner=chroma ? undefined : disk(size*0.54);
    return (x:number,y:number)=>{
      if (Math.min(x-x0,y-y0,x1-1-x,y1-1-y)<size*(chroma?1.21:1.24)) return -1;
      const base=(y-y0)*stride+x-x0;
      const m=mid.sum(base);
      const surround=(outer.sum(base)-m)/(outer.area-mid.area);
      if (!inner) return m/mid.area - surround;
      const center=inner.sum(base);
      return (m-center)/(mid.area-inner.area) - 0.5*(surround+center/inner.area);
    };
  };
  const coarse=scorer(edge);
  const step=Math.max(3,Math.round(r*0.10));
  let bx=0,by=0,peak=-Infinity;
  const penalty=(x:number,y:number)=>0.07*Math.hypot(x-px,y-py)/r;
  for (let y=Math.round(py-search);y<=py+search;y+=step) {
    for (let x=Math.round(px-search);x<=px+search;x+=step) {
      const merit=coarse(x,y)-penalty(x,y);
      if(merit>peak){peak=merit;bx=x;by=y;}
    }
  }
  if(peak < 0.04) return;
  let best=-Infinity,score=0,cx=bx,cy=by,scale=edge;
  const range=Math.ceil(r*(initial?0.12:0.065));
  for(let s=Math.round(edge)-range;s<=edge+range;s+=2){
    if(s < r*0.62 || s > r*1.08) continue;
    const fine=scorer(s);
    for(let y=by-step;y<=by+step;y+=2){
      for(let x=bx-step;x<=bx+step;x+=2){
        const value=fine(x,y);
        const merit=value-penalty(x,y)-0.003*Math.abs(s-edge);
        if(merit>best){best=merit;score=value;cx=x;cy=y;scale=s;}
      }
    }
  }
  if(score < Math.max(chroma?0.33:0.135, model.quality*0.38)) return;
  const fine=scorer(scale);
  let dx=0,dy=0,weight=0;
  for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++){
    const v=Math.exp((fine(cx+i,cy+j)-score)*100);
    dx+=i*v;dy+=j*v;weight+=v;
  }
  return {xPx:cx+dx/weight,yPx:cy+dy/weight,score,edge:scale,
    confidence:Math.min(0.99,0.55+score*(chroma?0.52:1.05))};
}
