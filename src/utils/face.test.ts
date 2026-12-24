import test from 'node:test';
import assert from 'node:assert/strict';
import {learnFace, locateFace} from './face';

const w = 240, h = 320;
function frame(plate: boolean, x: number, y: number, tilt: number) {
  const data = new Uint8ClampedArray(w*h*4);
  for (let j=0; j<h; j++) {
    for (let i=0; i<w; i++) {
      const dx=i-x, dy=j-y;
      const distance=Math.hypot(dx,dy);
      const lettering=Math.sin(Math.atan2(dy,dx)*12+tilt*3)>-0.45;
      let color = [90,90,95];
      if (distance<52) color = [22,22,22];
      if (plate && distance<47) color = [200,40,58];
      if (!plate && distance>23 && distance<42 && lettering) color=[210,210,210];
      // The end of the shaft crosses the hub as it passes camera height.
      if (Math.abs(dx)<9 && Math.abs(dy-tilt*34)<=Math.abs(tilt*34)+8) color=[30,30,30];
      if (Math.hypot(dx,dy-tilt*68)<8) color=[135,135,135];
      data.set(color,(j*w+i)*4);
    }
  }
  return data;
}

for (const plate of [true,false]) {
  test(`face stays centered as the shaft changes direction on a ${plate?'colored plate':'lettered log'}`,()=>{
    const model=learnFace(frame(plate,120,230,1),w,h,120,230,104);
    assert.ok(model);
    for (const tilt of [0.6,0.1,0,-0.45,-1]) {
      const y=160+tilt*60;
      const result=locateFace(frame(plate,110,y,tilt),w,h,model,118,y+18,35);
      assert.ok(result);
      assert.ok(Math.hypot(result.xPx-110,result.yPx-y)<3);
    }
    assert.equal(locateFace(new Uint8ClampedArray(w*h*4),w,h,model,120,140,35),undefined);
  });
}
