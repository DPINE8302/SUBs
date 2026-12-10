import {CITY,ACTIVE_CITY} from './city-profile';
import './atlas-console.css';
import {installAtlasAppearance} from './atlas-appearance';
const paths={
 city:'<path d="m3 18 5-12 4 8 3-6 6 10M2 21h20"/>',down:'<path d="m7 10 5 5 5-5"/>',
 plan:'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h8"/>',
 build:'<path d="m4 20 7-7m-2-3 4-4 6 5-4 4-6-5Zm4-4 1-2 3 1 5 5-3 1"/>',
 chart:'<path d="M3 4v16h18M7 15l4-5 4 2 5-7"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',coins:'<path d="M3 6h18v12H3z"/><circle cx="12" cy="12" r="3"/>'
};
const icon=(s:keyof typeof paths)=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[s]+'</svg>';
type Config={parent:HTMLElement; openBuild:()=>void;openTrip:()=>void; buildStarter:()=>void;primary:HTMLButtonElement;challenge:boolean;modeName:string; starterCost:string;preview:(visible:boolean)=>void};
export function installAtlasConsole(c:Config){
 const {parent}=c;document.documentElement.classList.add('atlas-console');
 const html=document.documentElement;html.dataset.mapPaper='night';
 const header=parent.querySelector<HTMLElement>('.subway-masthead')!,title=header.querySelector<HTMLElement>('.subway-title')!;
 title.replaceChildren();
 const city=document.createElement('button');city.type='button';city.className='ac-city-trigger';city.setAttribute('aria-label','Switch city: '+CITY.name);city.setAttribute('aria-haspopup','dialog');
 city.innerHTML='<span class="ac-mark">'+icon('city')+'</span><span class="ac-wordmark">Metro Atlas</span><i></i><b>'+CITY.name+'</b>'+icon('down');
 title.append(city);
 const dialog=document.createElement('dialog');dialog.className='ac-city-dialog';dialog.setAttribute('aria-labelledby','ac-cities-title');
 dialog.innerHTML='<div class="ac-dlg-top"><span class="ac-eyebrow">METRO ATLAS / NETWORK LIBRARY</span><button type="button" aria-label="Close city selector">'+icon('close')+'</button></div><h2 id="ac-cities-title">Choose a city</h2><p>Each city keeps its own network, budget and clock on this device.</p><div class="ac-cities"></div>';
 for(const [id,code,name,summary] of [['new-york','NYC','New York','Build the L across the East River.'],['bangkok','BKK','Bangkok','Plan the Blue Line through the historic core.']]){
  const el=document.createElement('a');el.href='?city='+id;if(id===ACTIVE_CITY)el.setAttribute('aria-current','location');
  el.innerHTML='<span class="ac-city-code">'+code+'</span><span><strong>'+name+'</strong><small>'+summary+'</small></span>'+(id===ACTIVE_CITY?'<b>Current</b>':icon('arrow'));dialog.querySelector('.ac-cities')!.append(el);
 }
 document.body.append(dialog);city.onclick=()=>dialog.showModal();dialog.querySelector('button')!.onclick=()=>dialog.close();dialog.onclose=()=>city.focus();dialog.onclick=e=>{if(e.target===dialog&&!(e.offsetX>=0&&e.offsetX<=dialog.clientWidth&&e.offsetY>=0&&e.offsetY<=dialog.clientHeight))dialog.close();};
 const dock=parent.querySelector<HTMLElement>('.transit-dock')!;
 const addTool=(before:Element|null,label:string,s:keyof typeof paths,act:()=>void,id:string)=>{
   const b=document.createElement('button');b.type='button';b.id=id;b.setAttribute('aria-controls','map-inspector');b.innerHTML=icon(s)+'<span>'+label+'</span>';b.onclick=act;dock.insertBefore(b,before);return b;
 };
 addTool(dock.firstElementChild,'Build','build',c.openBuild,'ac-build');
 addTool(dock.querySelector('#layers-trigger'),'Journey','plan',c.openTrip,'ac-journey');
 const inspect=parent.querySelector<HTMLElement>('#map-inspector')!;
 const b=document.createElement('div');b.className='ac-panel-bar';b.innerHTML='<span class="ac-signal"></span><small>NETWORK WORKSPACE</small><b></b>';inspect.prepend(b);
 const sync=()=>{
   const workspace=parent.dataset.inspector,opened=parent.dataset.panel==='open';
   b.querySelector('small')!.textContent=workspace==='journey-planner'?'Journey planner':workspace==='construction'?'Construction':workspace==='station-details'?'Station details':workspace==='demand-details'?'Area details':'Route operations';
   b.querySelector('b')!.textContent=workspace==='journey-planner'?'03 / TRIP':workspace==='construction'?'01 / BUILD':workspace==='station-details'?'04 / STOP':workspace==='demand-details'?'05 / DEMAND':'02 / SERVICE';
   parent.querySelector('#ac-build')!.setAttribute('aria-expanded',String(opened&&workspace==='construction'));
   parent.querySelector('#ac-journey')!.setAttribute('aria-expanded',String(opened&&workspace==='journey-planner'));
 };sync();new MutationObserver(sync).observe(parent,{attributes:true,attributeFilter:['data-inspector','data-panel']});
 const status=document.createElement('div');status.className='ac-status';const slot=header.querySelector<HTMLElement>('.clock-slot')!;status.append(slot);parent.append(status);
 const mode=document.createElement('span');mode.className='ac-mode';mode.innerHTML='<i></i>'+c.modeName;status.prepend(mode);
 const hud=slot.querySelector<HTMLElement>('.hud')!;const time=hud.querySelector<HTMLElement>('#time-display')!;const stamp=document.createElement('span');stamp.className='ac-day';hud.prepend(stamp);
 const refreshDay=()=>{stamp.textContent=/^Day \d+/.exec(time.title)?.[0]??'Day 1';};refreshDay();new MutationObserver(refreshDay).observe(time,{attributes:true,attributeFilter:['title']});
 const skin=document.createElement('button');skin.className='ac-map-skin';skin.type='button';skin.innerHTML=icon('sun')+'<span>Paper map</span>';skin.setAttribute('aria-pressed','false');skin.title='Switch between night and paper atlas';skin.onclick=()=>{
    const light=html.dataset.mapPaper==='night';html.dataset.mapPaper=light?'day':'night';skin.setAttribute('aria-pressed',String(light));window.dispatchEvent(new Event('metro-atlas:palette'));
 };parent.querySelector('#network-layers')!.append(skin);
 installAtlasAppearance({parent,skin,city,mode:c.modeName});
 // Put city choices on the map, not behind an unrelated Service tab. No save writes on entry.
 if(!c.challenge){
  const intro=document.createElement('section');intro.className='ac-start';intro.setAttribute('aria-label','First service briefing');const ny=ACTIVE_CITY==='new-york';
  intro.innerHTML='<div class="ac-start-head"><span class="ac-eyebrow">FIRST SERVICE / '+(ny?'NYC':'BKK')+'</span><button type="button" data-dismiss aria-label="Dismiss first service briefing">'+icon('close')+'</button></div><h1>'+(ny?'Across the East River':'Across the Chao Phraya')+'</h1><p>'+(ny?'Open the L between Manhattan and Brooklyn.':'Open the Blue Line beneath the river.')+' Start with six mapped stations, then run the service yourself.</p><div class="ac-itinerary"><b>'+(ny?'L':'BL')+'</b><span>'+(ny?'8 Av':'Hua Lamphong')+'</span><i></i><span>'+(ny?'Bedford Av':'Tha Phra')+'</span></div><div class="ac-itinerary-caption"><i></i>Proposed alignment<strong>Build cost · '+c.starterCost+'</strong></div><div class="ac-start-actions"><button type="button" data-commission>Start this line '+icon('arrow')+'</button><button type="button" data-manual>Build my own</button></div>';
  parent.append(intro);const commission=intro.querySelector<HTMLButtonElement>('[data-commission]')!;
  const check=()=>{commission.disabled=c.primary.disabled;intro.hidden=!!parent.dataset.hasStops||parent.dataset.network==='yes'||parent.dataset.tool!=='none'||parent.dataset.panel==='open'||parent.querySelector('#network-layers')?.classList.contains('open')===true||intro.dataset.dismissed==='yes';c.preview(!intro.hidden);};
  const obs=new MutationObserver(check);obs.observe(c.primary,{attributes:true,attributeFilter:['disabled']});obs.observe(parent,{attributes:true,attributeFilter:['data-network','data-tool','data-panel','data-has-stops','data-map-ready']});obs.observe(parent.querySelector('#network-layers')!,{attributes:true,attributeFilter:['class']});check();
  commission.onclick=c.buildStarter;intro.querySelector<HTMLButtonElement>('[data-manual]')!.onclick=()=>{intro.dataset.dismissed='yes';check();c.openBuild();};
  intro.querySelector<HTMLButtonElement>('[data-dismiss]')!.onclick=()=>{intro.dataset.dismissed='yes';check();};
 }
}
/** Runs only when service layout changes, not on simulation ticks. */
export function attachLineWorkspaces(container:HTMLElement,stops:{label:string;use:()=>void}[],color:string){
 const fleet=container.querySelector<HTMLElement>('.fleet-card'),accounts=container.querySelector<HTMLElement>('.line-account'),queues=container.querySelector<HTMLElement>('[data-queues]');
 if(!fleet||!accounts||!queues)return;
 const nodes=[{name:'Timetable',node:fleet},{name:'Accounts',node:accounts},{name:'Queues',node:queues}];
 const nav=document.createElement('nav');nav.className='ac-work-jumps';nav.setAttribute('aria-label','Selected route sections');
 for(const {name,node} of nodes){const go=document.createElement('button');go.type='button';go.textContent=name;go.onclick=()=>{node.tabIndex=-1;node.focus({preventScroll:true});container.scrollTop+=node.getBoundingClientRect().top-container.getBoundingClientRect().top-4;};nav.append(go);}
 const chooser=container.querySelector('.route-chooser');chooser?.after(nav);
 if(stops.length>1){
    const board=document.createElement('section');board.className='ac-stops-board';board.setAttribute('aria-label','Stops in service order');
    const head=document.createElement('header'),tag=document.createElement('small'),count=document.createElement('b');
    tag.textContent='SERVICE PATTERN';count.textContent=stops.length+' stops';head.append(tag,count);
    const chain=document.createElement('div');chain.className='ac-chain';
    const clean=/^#[a-f0-9]{6}$/i.test(color)?color:'#7c98a4';chain.style.setProperty('--ac-route',clean);
    for(const [i,stop] of stops.entries()){
        const jump=document.createElement('button');jump.type='button';jump.className='ac-stop';
        jump.title=stop.label;jump.setAttribute('aria-label','Inspect '+stop.label);jump.onclick=stop.use;
        const dot=document.createElement('i'),label=document.createElement('span');
        label.textContent=stop.label;jump.append(dot,label);if(i===0||i===stops.length-1)jump.dataset.terminal='true';chain.append(jump);
    }
    board.append(head,chain);nav.before(board);
 }

}
