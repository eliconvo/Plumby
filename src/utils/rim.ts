// A visible rim can still locate the axis when the sleeve is obscured.
// Require edges around the circle, not a single high-contrast rack post.
const rays = Array.from({ length: 48 }, (_, i) => {
  const angle = (i + 0.5) * Math.PI / 24;
  return { u: Math.cos(angle), v: Math.sin(angle) };
});

export function findRim(
  data: Uint8ClampedArray, width: number, height: number,
  predictedX: number, predictedY: number, radius: number, search: number,
) {
  if (radius < 12) return null;
  const sample = (x: number, y: number) => {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
  };
  const margin = Math.max(2, Math.min(4, radius * 0.06));
  const edge = (x: number, y: number, u: number, v: number, r: number, gap: number) => {
    const ox = x + (r + gap) * u, oy = y + (r + gap) * v;
    if (ox < 0 || oy < 0 || ox > width - 1 || oy > height - 1) return 0;
    return Math.abs(sample(ox, oy) - sample(x + (r-gap)*u, y + (r-gap)*v));
  };

  const score = (x: number, y: number, r: number, stride: number) => {
    let sum = 0;
    for (let i = 0; i < rays.length; i += stride) {
      const {u,v} = rays[i];
      const contrast = edge(x,y,u,v,r,margin);
      // Discount texture that continues on either side of the proposed rim.
      const clutter = edge(x,y,u,v,r - 2*margin,margin) + edge(x,y,u,v,r + 2*margin,margin);
      sum += Math.max(0, Math.min(1, (contrast - 0.4*clutter - 10) / 42));
    }
    return sum * stride / rays.length;
  };
  const step = Math.max(2, Math.round(margin));
  const distance = (x: number, y: number) => Math.hypot(x-predictedX, y-predictedY);
  const penalty = 0.12 / radius;
  let peak = -Infinity, cx = 0, cy = 0;
  const left = Math.max(0, Math.round(predictedX-search));
  const top = Math.max(0, Math.round(predictedY-search));
  for (let y = top; y <= Math.min(height-1,predictedY+search); y += step) {
    for (let x = left; x <= Math.min(width-1,predictedX+search); x += step) {
      const merit = score(x,y,radius,3) - penalty*distance(x,y);
      if (merit > peak) { peak = merit; cx = x; cy = y; }
    }
  }
  if (peak < 0.14) return null;

  let best = 0, bx = cx, by = cy, br = radius;
  for (let r = radius - margin; r <= radius + margin; r++) {
    for (let y = cy-step; y <= cy+step; y++) {
      for (let x = cx-step; x <= cx+step; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const merit = score(x,y,r,1) - 0.01*Math.abs(r-radius) - penalty*distance(x,y);
        if (merit > best) { best = merit; bx = x; by = y; br = r; }
      }
    }
  }
  if (best < 0.32) return null;

  // Fit a center correction to the strongest local edge on each ray.
  // Opposing rays cancel small errors in the assumed diameter.
  let xx = 0, xy = 0, yy = 0, dx = 0, dy = 0, pairs = 0;
  const offset = (u: number, v: number) => {
    let strongest = 24, shift = 0, weight = 0;
    for (let d = -Math.ceil(margin); d <= margin; d += 0.5) {
      const strength = edge(bx,by,u,v,br+d,1) - Math.abs(d)*2;
      if (strength > strongest) { strongest = strength; shift = d; weight = 1; }
      else if (strength === strongest && weight) { shift += d; weight++; }
    }
    return weight ? shift/weight : null;
  };
  for (const {u,v} of rays.slice(0,24)) {
    const a = offset(u,v), b = offset(-u,-v);
    if (a === null || b === null) continue;
    const delta = (a-b)/2;
    xx += u*u; xy += u*v; yy += v*v;
    dx += u*delta; dy += v*delta;
    pairs++;
  }
  const det = xx*yy - xy*xy;
  if (pairs < 10 || det < 0.12*pairs*pairs) return null;
  return {
    xPx: bx + (yy*dx-xy*dy)/det, yPx: by + (xx*dy-xy*dx)/det,
    confidence: Math.min(0.93,0.55 + 0.4*best),
  };
}
