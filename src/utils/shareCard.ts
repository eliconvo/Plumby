import type { LiftAnalysis, LiftType } from '../types/lift';
import { IMPLEMENT_SPECS } from './biomechanics';
import { velocityToStrokeColor } from './videoExport';

export const LIFT_LABELS: Record<LiftType, string> = {
  deadlift: 'Deadlift', squat: 'Squat', bench: 'Bench Press',
  ohp: 'Overhead Press', clean_press: 'Clean & Press', clean_jerk: 'Clean & Jerk',
};

export function repLabel(a: LiftAnalysis) {
  const n = a.reps?.length;
  if (!n) return '';
  if (a.expectedReps && n !== a.expectedReps) return `${n} of ${a.expectedReps} reps detected`;
  return `${n} ${n === 1 ? 'rep' : 'reps'}`;
}

export type CardKind = 'results' | 'form';

export function renderShareCard(a: LiftAnalysis, kind: CardKind = 'results') {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const orange = '#fb923c', white = '#f8fafc', muted = '#b2c1d6';
  const text = (value: string, x: number, y: number, size: number, color = white, weight = 700, width = 876) => {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.fillText(value, x, y, width);
  };
  const box = (x: number,y: number,w: number,h: number,r: number,color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
    ctx.fill();
  };
  const bg = ctx.createLinearGradient(0,0,1080,1920);
  bg.addColorStop(0,'#192941');
  bg.addColorStop(1,'#020617');
  ctx.fillStyle = bg;
  ctx.fillRect(0,0,1080,1920);

  // Leave space for social app controls above and below the data.
  [28,52,78,52,28].forEach((h,i) => box(90+i*17,217-h/2,12,h,6,orange));
  text('PlumbY',192,234,50);
  if (kind === 'form') {
    text('Form & mechanics',86,354,88,white,800);
    text([LIFT_LABELS[a.liftType],IMPLEMENT_SPECS[a.implement].label,a.loadKg+' kg',repLabel(a)]
      .filter(Boolean).join('  /  '),90,425,39,orange);
    const styles = {
      optimal: ['OPTIMAL','#6ee7b7'], caution: ['WATCH','#fcd34d'], issue: ['BREAKDOWN','#fda4af'],
    };
    const wrap = (value:string, size:number, weight:number) => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      const lines: string[] = [];
      for (const word of value.split(/\s+/)) {
        const prev = lines.at(-1);
        if (prev && ctx.measureText(prev+' '+word).width <= 813) lines[lines.length-1] += ' '+word;
        else lines.push(word);
      }
      return lines;
    };
    // Allocate more space to longer cues. Keep the same type size across findings.
    const layout = (size:number) => a.feedback.map(item => {
      const heading = wrap(item.title,size+8,750);
      // Keep the personal height calibration out of social exports.
      const description = item.id === 'vbt-summary' ? item.detail.split(' Vertical ROM')[0] : item.detail;
      const detail = a.feedback.length <= 2 ? wrap(description,size-3,450) : [];
      const cue = wrap(item.cue,size,550);
      const height = 112 + heading.length*(size+15) + cue.length*(size+9)
        + (detail.length ? detail.length*(size+5)+18 : 0);
      return {item,heading,detail,cue,height};
    });
    let size = 38;
    let rows = layout(size);
    while (size > 20 && rows.reduce((sum,r)=>sum+r.height+20,0)>1250) rows = layout(--size);
    let top = 490;
    for (const {item,heading,detail,cue,height} of rows) {
      const [label,color] = styles[item.severity];
      box(76,top,928,height,30,'#0a1527');
      box(111,top+31,12,26,5,color);
      text(label,139,top+55,28,color);
      text(item.metricLabel,465,top+55,28,muted,600,487);
      let y = top+65;
      for (const line of heading) text(line,111,y+=size+15,size+8,white,750,813);
      if (detail.length) {
        y+=18;
        for (const line of detail) text(line,111,y+=size+5,size-3,muted,450,813);
      }
      y+=17;
      box(111,y+9,5,cue.length*(size+9)-2,2,orange);
      for (const line of cue) text(line,138,y+=size+9,size,'#ffdfbf',550,813);
      top+=height+20;
    }
    return canvas;
  }
  text([IMPLEMENT_SPECS[a.implement].label,repLabel(a)].filter(Boolean).join('   /   ').toUpperCase(),90,338,32,orange);
  text(LIFT_LABELS[a.liftType],84,456,104,white,800);
  text(`${a.loadKg} kg`,80,614,158,orange,900);

  box(76,688,430,718,36,'#081121');
  text('BAR PATH',118,762,31,muted);
  const pts = a.points;
  if (pts.length > 1) {
    const lo = Math.min(...pts.map(p => p.yCm)), hi = Math.max(...pts.map(p => p.yCm));
    // Use the same px/cm on both axes to preserve lateral drift.
    const scale = Math.min(462/Math.max(1,hi-lo),163/Math.max(1,...pts.map(p => Math.abs(p.xCm))));
    const x = (i:number) => 291 + pts[i].xCm*scale;
    const y = (i:number) => 1055 - (pts[i].yCm-(lo+hi)/2)*scale;
    for(let i=-2;i<=2;i++){
      box(116,1055+i*112,350,2,1,'#1e3048');
    }
    for(let j=812;j<1300;j+=24) box(289,j,4,11,2,'#64748b');
    ctx.lineCap = 'round';
    for(let i=1;i<pts.length;i++){
      const p = pts[i];
      const estimated = p.estimated || pts[i-1].estimated;
      ctx.strokeStyle = estimated ? '#fbbf24' : velocityToStrokeColor(p.vyMs,p.phase);
      ctx.setLineDash(estimated ? [6,10] : []);
      ctx.lineWidth = estimated ? 5 : 10;
      ctx.beginPath();
      ctx.moveTo(x(i-1),y(i-1));
      ctx.lineTo(x(i),y(i));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  text(`${a.verticalRomCm.toFixed(1)} cm range`,118,1360,32,white,600,350);
  const metrics = [
    ['MEAN VELOCITY',a.meanConcentricVelocityMs.toFixed(2)+' m/s'],
    ['PEAK SPEED',a.peakConcentricVelocityMs.toFixed(2)+' m/s'],
    ['MAX DRIFT',a.maxDeviationCm.toFixed(1)+' cm'],
    ['PATH EFFICIENCY',a.pathEfficiencyPct.toFixed(0)+'%'],
  ];
  metrics.forEach(([label,value],i)=>{
    const top = 688+184*i;
    box(526,top,478,166,28,'#1c2c43');
    text(label,562,top+52,28,muted);
    text(value,560,top+128,68,white,750,380);
  });
  text(`${Math.round(a.peakPowerWatts)} W peak   /   ${a.concentricDurationSec.toFixed(2)} s concentric`,90,1490,38);
  text(a.vbtZone,90,1550,36,orange);
  const cue = a.feedback[0]?.cue;
  if (cue) {
    const lines: string[] = [];
    ctx.font = '500 32px system-ui, sans-serif';
    let line = '';
    for (const word of cue.split(/\s+/)) {
      const next = line ? line+' '+word : word;
      if (line && ctx.measureText(next).width > 852) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    if (lines.length <= 3) lines.forEach((v,i)=>text(v,90,1622+i*43,32,muted,500));
  }
  return canvas;
}
