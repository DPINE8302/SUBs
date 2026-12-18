import './atlas-appearance.css';
import {TOGGLE_LAYERS,DISMISS_LAYERS} from './layers-focus';

const ink={
 map:'<path d="m3 5 6-2 6 2 6-2v15l-6 3-6-3-6 3zM9 3v15m6-13v16"/>',
 search:'<circle cx="10" cy="10" r="6.4"/><path d="m15 15 5.4 5.4"/>',
 sun:'<circle cx="12" cy="12" r="4.1"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
 moon:'<path d="M20 15a8.4 8.4 0 0 1-11-11A9 9 0 1 0 20 15Z"/>',
 speaker:'<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8m2-11a10 10 0 0 1 0 14"/>',
 silent:'<path d="M3 9h4l5-5v16l-5-5H3zm13-.8 5 5m0-5-5 5"/>',
 menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',
 coin:'<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M5.5 9h1m11 6h1"/>',
 train:'<rect x="5" y="2.8" width="14" height="15.5" rx="3"/><path d="M5 11h14M12 3v8m-4.5 3.4h1M15.5 14.4h1m-8 3.6L6 21m9.5-3L18 21"/>',
 people:'<circle cx="9" cy="8" r="3"/><path d="M3 20c0-7 12-7 12 0m1-15a3 3 0 0 1 0 6m1 3c3 .5 4 2 4 5"/>',
} as const;
const svg=(key:keyof typeof ink)=>'<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75">'+ink[key]+'</svg>';

type ShellOptions={parent:HTMLElement; skin:HTMLButtonElement;city:HTMLButtonElement;mode:string};

/** Add peripheral map controls. All business actions still go through the game's original controls. */
export function installAtlasAppearance({parent,skin,city,mode}:ShellOptions){
 const html=document.documentElement, dock=parent.querySelector<HTMLElement>('.transit-dock')!;
 const top=document.createElement('nav');top.className='ap-utilities';top.setAttribute('aria-label','Map utilities');parent.append(top);
 const tip=(b:HTMLButtonElement,text:string)=>{b.title=text;b.dataset.tip=text;};
 for(const b of dock.querySelectorAll<HTMLButtonElement>('button')){
   const label=b.querySelector('span')?.textContent||b.textContent||'Tool';tip(b,label);b.setAttribute('aria-label',label);
 }
 const make=(id:string,label:string,symbol:keyof typeof ink,act:()=>void)=>{
   const b=document.createElement('button');b.type='button';b.className='ap-util';b.id='ap-'+id;b.setAttribute('aria-label',label);
   b.innerHTML=svg(symbol);tip(b,label);b.onclick=act;top.append(b);return b;
 };
 const find=parent.querySelector<HTMLButtonElement>('.station-find-trigger')!;
 find.classList.add('ap-util');find.insertAdjacentHTML('afterbegin',svg('search'));top.append(find);tip(find,'Find station · Ctrl / ⌘ K');
 const layers=parent.querySelector<HTMLButtonElement>('#layers-trigger')!;
 const layer=make('layers','Map layers','map',()=>layers.dispatchEvent(new CustomEvent(TOGGLE_LAYERS,{detail:layer})));layer.setAttribute('aria-controls','network-layers');
 const syncLayer=()=>layer.setAttribute('aria-expanded',String(layers.getAttribute('aria-expanded')==='true'));
 syncLayer();new MutationObserver(syncLayer).observe(layers,{attributes:true,attributeFilter:['aria-expanded']});
 // User-activated optional UI sounds, synthesized locally. No network/audio files, looping or autoplay.
 let audio:AudioContext|undefined,enabled=false;
 function ping(on=true){if(!enabled||!audio||audio.state!=='running')return;const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();
   o.type='sine';o.frequency.setValueAtTime(on?523:392,t);o.frequency.exponentialRampToValueAtTime(on?698:330,t+.06);
   g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.045,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+.11);
   o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+.115);o.onended=()=>{o.disconnect();g.disconnect();};
 }
 const sound=make('audio','Interface sounds','silent',async()=>{
   if(enabled){enabled=false;void audio?.suspend().catch(()=>{});}else{
      try {audio??=new AudioContext();await audio.resume();enabled=audio.state==='running';}catch{enabled=false;}
   }
   sound.setAttribute('aria-pressed',String(enabled));sound.innerHTML=svg(enabled?'speaker':'silent');tip(sound,'Interface sounds: '+(enabled?'on':'off'));ping();
 });
 sound.setAttribute('aria-pressed','false');sound.title='Interface sounds: off';
 if(typeof AudioContext==='undefined')sound.hidden=true;
 parent.addEventListener('click',e=>{if(enabled&&e.target instanceof Element&&e.target.closest('.transit-dock button, #ap-layers, #play-btn, #pause-btn, [data-map-finish]'))ping(!e.target.closest('#pause-btn'));});
 const theme=make('theme','Day or night map','moon',()=>skin.click());theme.setAttribute('aria-pressed','false');
 const syncTheme=()=>{const day=html.dataset.mapPaper==='day';theme.setAttribute('aria-pressed',String(day));theme.innerHTML=svg(day?'sun':'moon');tip(theme,day?'Switch to night map':'Switch to day map');};
 syncTheme();new MutationObserver(syncTheme).observe(html,{attributes:true,attributeFilter:['data-map-paper']});
 const menu=document.createElement('section');menu.className='ap-menu';menu.id='ap-main-menu';menu.hidden=true;menu.setAttribute('aria-label','Game menu');parent.append(menu);
 const trigger=make('menu','Game menu','menu',()=>setMenu(menu.hidden));trigger.setAttribute('aria-controls',menu.id);trigger.setAttribute('aria-expanded','false');
 const setMenu=(open:boolean,restore=false)=>{
   if(open){if(layers.getAttribute('aria-expanded')==='true')layers.dispatchEvent(new Event(DISMISS_LAYERS));menu.hidden=false;trigger.setAttribute('aria-expanded','true');menu.querySelector('button')?.focus({preventScroll:true});}
   else {menu.hidden=true;trigger.setAttribute('aria-expanded','false');if(restore)trigger.focus({preventScroll:true});}
 };
 const head=document.createElement('header');head.innerHTML='<strong>Metro Atlas</strong><small></small>';head.querySelector('small')!.textContent=mode;menu.append(head);
 const menuAction=(label:string,marker:string,fn:()=>void)=>{const a=document.createElement('button');a.type='button';a.textContent=label;const meta=document.createElement('small');meta.textContent=marker;a.append(meta);a.onclick=()=>{setMenu(false);fn();};menu.append(a);};
 menuAction('Choose city','↗',()=>city.click());
 menuAction('Export network map','SVG / PNG',()=>parent.querySelector<HTMLButtonElement>('.network-print-open')?.click());
 const originals=parent.querySelectorAll<HTMLButtonElement>('#network-layers .header-buttons button');
 if(originals[1])menuAction('Map connection','Settings',()=>originals[1].click());
 if(originals[0])menuAction('About this game','Info',()=>originals[0].click());
 const dismiss=(e:PointerEvent)=>{if(!menu.hidden&&!menu.contains(e.target as Node)&&!trigger.contains(e.target as Node))setMenu(false);};document.addEventListener('pointerdown',dismiss);
 menu.addEventListener('keydown',e=>{const keys=[...menu.querySelectorAll('button')],i=keys.indexOf(document.activeElement as HTMLButtonElement);
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setMenu(false,true);}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();keys[(i+(e.key==='ArrowDown'?1:-1)+keys.length)%keys.length].focus();}
 });
 // Do not keep the ledger stretched across the whole desktop: group existing live readout nodes.
 const hud=parent.querySelector<HTMLElement>('.hud')!, original=[...hud.children];const mq=matchMedia('(min-width:701px)');
 function group(name:string,selector:string[],symbol?:keyof typeof ink){
   const g=document.createElement('div');g.className='ap-pod ap-'+name;
   if(symbol){const i=document.createElement('i');i.className='ap-pod-icon';i.innerHTML=svg(symbol);g.append(i);}
   for(const s of selector){const el=hud.querySelector(s);if(el)g.append(el);}hud.append(g);return g;
 }
 function adapt(){
   // Moving DOM nodes preserves all worker subscriptions, event handlers, and speed/focus state.
   for(const n of original)hud.append(n);hud.querySelectorAll('.ap-pod').forEach(g=>g.remove());
   if(!mq.matches)return;
   group('time',['.play-controls','.ac-day','#time-display','.playback-control']);group('capital',['#budget-display','#cashflow-display'],'coin');
   const train=parent.querySelector('#trains-count')?.parentElement;if(train)train.classList.add('ap-train-count');group('fleet',['.ap-train-count'],'train');group('riders',['#ridership-display','#wait-time-display'],'people');
 }
 adapt();mq.addEventListener('change',adapt);
}
