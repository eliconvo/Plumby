import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Facebook, Instagram, Music2, Share2, X } from 'lucide-react';
import type { LiftAnalysis } from '../types/lift';
import { IMPLEMENT_SPECS } from '../utils/biomechanics';
import { type CardKind, LIFT_LABELS, renderShareCard, repLabel } from '../utils/shareCard';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  analysis: LiftAnalysis | null;
}

const destinations = [
  {name:'Instagram', icon:Instagram, style:'bg-gradient-to-r from-purple-700 via-pink-700 to-orange-700', post:'a story'},
  {name:'Facebook', icon:Facebook, style:'bg-blue-600', post:'a story'},
  {name:'TikTok', icon:Music2, style:'bg-black ring-1 ring-slate-700', post:'a photo post'},
];

export const ShareModal: React.FC<ShareModalProps> = ({isOpen,onClose,analysis}) => {
  return isOpen && analysis ? <SharePicker analysis={analysis} onClose={onClose}/> : null;
};

const labels = {results:'Results',form:'Form & mechanics'};
type Card = {file:File; url:string; source:LiftAnalysis};

function SharePicker({analysis,onClose}: {analysis:LiftAnalysis; onClose:()=>void}) {
  const [cards,setCards] = useState<Partial<Record<CardKind, Card>>>({});
  const [kind,setKind] = useState<CardKind>('results');
  const [message,setMessage] = useState('');
  const [copied,setCopied] = useState(false);
  const [busy,setBusy] = useState(false);
  const gesture = useRef<{x:number;y:number;id:number} | null>(null);
  const kinds: CardKind[] = analysis.feedback.length ? ['results','form'] : ['results'];
  const card = cards[kind];
  const select = (next:CardKind) => {
    if (busy || next === kind || !kinds.includes(next)) return;
    setKind(next);
    setMessage('');
    setCopied(false);
  };

  useEffect(() => {
    const close = (e:KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown',close);
    return () => window.removeEventListener('keydown',close);
  },[onClose]);

  useEffect(() => {
    let disposed = false;
    const urls: string[] = [];
    const prepare = (variant:CardKind) => {
      const fail = () => setMessage('Could not create the '+labels[variant]+' card. Close and reopen to retry.');
      try {
        renderShareCard(analysis,variant).toBlob(blob => {
          if (disposed) return;
          if (!blob) return fail();
          const suffix = variant === 'form' ? '-form' : '';
          const file = new File([blob],`plumby-${analysis.liftType}-${analysis.implement}-${analysis.loadKg}kg${suffix}.png`,{type:'image/png'});
          const url = URL.createObjectURL(file);
          urls.push(url);
          setCards(prev=>({...prev,[variant]:{file,url,source:analysis}}));
        },'image/png');
      } catch {
        fail();
      }
    };
    prepare('results');
    if (analysis.feedback.length) prepare('form');
    else setKind('results');
    return () => {
      disposed = true;
      urls.forEach(url=>URL.revokeObjectURL(url));
    };
  },[analysis]);

  const title = [LIFT_LABELS[analysis.liftType],IMPLEMENT_SPECS[analysis.implement].label,analysis.loadKg+' kg',repLabel(analysis)].filter(Boolean).join(' · ');
  const caption = kind === 'form' ? [
    title+' · Form & mechanics',
    ...analysis.feedback.map(item=>item.title+' ('+item.metricLabel+')\n'+item.cue),
    '#PlumbY',
  ].join('\n\n') : [
    title,
    `Mean velocity ${analysis.meanConcentricVelocityMs.toFixed(2)} m/s · ${analysis.vbtZone}`,
    `Peak speed ${analysis.peakConcentricVelocityMs.toFixed(2)} m/s · Peak power ${Math.round(analysis.peakPowerWatts)} W`,
    `Max drift ${analysis.maxDeviationCm.toFixed(1)} cm · Path efficiency ${analysis.pathEfficiencyPct.toFixed(0)}%`,
    '#PlumbY',
  ].join('\n');
  const ready = card?.source === analysis;
  const native = ready && typeof navigator.share === 'function' && navigator.canShare?.({files:[card.file]});
  const download = () => {
    if (!ready) return;
    const link = document.createElement('a');
    link.href = card.url;
    link.download = card.file.name;
    link.click();
  };
  const share = async (destination?: typeof destinations[number]) => {
    if (!ready || busy) return;
    if (!native) {
      download();
      if (destination) setMessage(`Open ${destination.name}, create ${destination.post} and select the downloaded PNG.`);
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      // Share just the prepared image so image-only destinations can receive it.
      await navigator.share({files:[card.file]});
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) {
        setMessage(`Couldn’t share the image. Download the PNG and add it in ${destination?.name ?? 'your app'}.`);
      }
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
    } catch {
      setMessage('Clipboard unavailable. Select the caption below to copy it.');
    }
  };
  const secondary = 'min-h-11 flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 text-sm font-semibold disabled:opacity-50';
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="share-results-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs sm:p-5">
      <div className="w-full max-w-2xl bg-slate-900 text-white rounded-t-3xl sm:rounded-2xl border border-slate-700 shadow-2xl max-h-[96dvh] flex flex-col">
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 id="share-results-title" className="text-xl font-bold">Share results</h2>
            <p className="text-xs text-slate-400">9:16 portrait · 1080 × 1920 PNG</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close share modal"
            className="size-11 grid place-items-center text-slate-300 hover:bg-slate-800 rounded-xl"><X size={20}/></button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto grid sm:grid-cols-[42%_1fr] items-center gap-4 sm:gap-6">
          <div className="min-w-0 space-y-2">
            <div className="touch-pan-y select-none"
              onPointerDown={e=>{
                if (!e.isPrimary || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                gesture.current = {x:e.clientX,y:e.clientY,id:e.pointerId};
              }}
              onPointerCancel={()=>{gesture.current=null;}}
              onPointerUp={e=>{
                const start = gesture.current;
                if (!start || start.id !== e.pointerId) return;
                gesture.current = null;
                const dx = e.clientX-start.x;
                if (Math.abs(dx) >= 32 && Math.abs(dx)>Math.abs(e.clientY-start.y)*1.4) {
                  select(dx<0 ? 'form' : 'results');
                }
              }}>
              <div className="mx-auto h-[min(34dvh,340px)] sm:h-auto sm:w-full aspect-[9/16] overflow-hidden rounded-xl bg-slate-950 ring-1 ring-slate-700">
                <div className="flex h-full motion-safe:transition-transform motion-safe:duration-300"
                  style={{transform:kind==='form' ? 'translateX(-100%)' : 'translateX(0)'}}>
                  {kinds.map(k=>(
                    <div key={k} className="w-full shrink-0" aria-hidden={kind!==k}>
                      {cards[k]?.source===analysis && <img draggable={false} className="w-full" src={cards[k].url} alt={title+' · '+labels[k]}/>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {kinds.length>1 && <>
              <div role="group" aria-label="Select share card" className="flex rounded-xl bg-slate-950 p-1"
                onKeyDown={e=>{
                  if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return;
                  e.preventDefault();
                  const next = e.key==='ArrowLeft' ? 'results' : 'form';
                  select(next);
                  e.currentTarget.querySelector<HTMLButtonElement>('[data-card="'+next+'"]')?.focus();
                }}>
                {kinds.map(k=><button key={k} type="button" data-card={k} disabled={busy}
                  aria-pressed={kind===k} onClick={()=>select(k)}
                  className={`rounded-lg min-h-11 grow text-sm font-semibold ${kind===k?'bg-orange-500 text-slate-950':'text-slate-300 hover:bg-slate-800'}`}>
                  {labels[k]}
                </button>)}
              </div>
              <p aria-live="polite" className="text-center text-xs text-slate-400 sm:hidden">Swipe to select · {kind==='results'?1:2} of 2</p>
            </>}
          </div>
          <div className="space-y-3 min-w-0">
            <p className="text-sm text-slate-300">
              {native ? 'Choose your app in the share sheet. If it’s missing, download the image to post manually.'
                : ready ? 'Choose a platform to download the image and see how to post it.' : 'Preparing your card…'}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-1 gap-2">
              {destinations.map(d => (
                <button key={d.name} type="button" disabled={!ready || busy} onClick={()=>share(d)}
                  className={`${d.style} hover:brightness-110 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-1.5 py-3 sm:gap-3 text-xs sm:text-base font-semibold disabled:opacity-50`}>
                  <d.icon size={22}/>{d.name}
                </button>
              ))}
            </div>
            {message && <p role="status" className="text-sm text-orange-200">{message}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!ready} onClick={download} className={secondary}><Download size={16}/>Save PNG</button>
              <button type="button" onClick={copy} className={secondary}>
                {copied ? <Check size={16}/> : <Copy size={16}/>}{copied ? 'Copied' : 'Copy caption'}
              </button>
            </div>
            <details className="text-xs text-slate-300">
              <summary className="cursor-pointer py-1">Caption and more options</summary>
              <p className="whitespace-pre-line select-text my-2">{caption}</p>
              <div className="flex items-center gap-4 min-h-10 underline">
                {native && <button type="button" disabled={busy} onClick={()=>share()} className="flex gap-1"><Share2 size={15}/>More apps</button>}
                <a href={'https://twitter.com/intent/tweet?text='+encodeURIComponent(caption)} target="_blank" rel="noreferrer">X</a>
                <a href={'https://www.reddit.com/submit?title='+encodeURIComponent(title)+'&text='+encodeURIComponent(caption)} target="_blank" rel="noreferrer">Reddit</a>
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
};
