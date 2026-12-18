import {CITY,ACTIVE_CITY} from './city-profile';
import './atlas-console.css';
import {installFirstDispatch} from './first-dispatch';
import type {DispatchAction,StarterResult} from './first-service';
import {installAtlasAppearance} from './atlas-appearance';
const paths={
 city:'<path d="m3 18 5-12 4 8 3-6 6 10M2 21h20"/>',down:'<path d="m7 10 5 5 5-5"/>',
 plan:'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h8"/>',
 build:'<path d="m4 20 7-7m-2-3 4-4 6 5-4 4-6-5Zm4-4 1-2 3 1 5 5-3 1"/>',
 chart:'<path d="M3 4v16h18M7 15l4-5 4 2 5-7"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',coins:'<path d="M3 6h18v12H3z"/><circle cx="12" cy="12" r="3"/>'
};
const icon=(s:keyof typeof paths)=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[s]+'</svg>';
type Config={parent:HTMLElement; openBuild:()=>void;openTrip:()=>void;hasUnfinishedTrack:()=>boolean; attachCareerTrackSaveNote?:(render:(text:string)=>void)=>()=>void; buildStarter:()=>StarterResult;starterLoading:()=>string;firstAction:(action:DispatchAction)=>void;primary:HTMLButtonElement;challenge:boolean;modeName:string; starterCost:string;preview:(visible:boolean)=>void};
export function installAtlasConsole(c:Config){
 const {parent}=c;document.documentElement.classList.add('atlas-console');
 const html=document.documentElement;html.dataset.mapPaper='night';
 const header=parent.querySelector<HTMLElement>('.subway-masthead')!,title=header.querySelector<HTMLElement>('.subway-title')!;
 title.replaceChildren();
 const city=document.createElement('button');city.type='button';city.className='ac-city-trigger';city.setAttribute('aria-label','Switch city: '+CITY.name);city.setAttribute('aria-haspopup','dialog');
 city.innerHTML='<span class="ac-mark">'+icon('city')+'</span><span class="ac-wordmark">Metro Atlas</span><i></i><b>'+CITY.name+'</b>'+icon('down');
 title.append(city);
 const dialog=document.createElement('dialog');dialog.className='ac-city-dialog';dialog.setAttribute('aria-labelledby','ac-cities-title');
 dialog.innerHTML='<div class="ac-dlg-top"><span class="ac-eyebrow">METRO ATLAS / NETWORK LIBRARY</span><button type="button" aria-label="Close city selector">'+icon('close')+'</button></div><h2 id="ac-cities-title">Choose a city</h2><p>Each city keeps its own network, budget and clock on this device.</p><p id="ac-city-unfinished" hidden>Switching cities in this tab won’t save unfinished track or its edit history.</p><div class="ac-cities"></div>';
 for(const [id,code,name,summary] of [['new-york','NYC','New York','Build the L across the East River.'],['bangkok','BKK','Bangkok','Plan the Blue Line through the historic core.']]){
  const current=id===ACTIVE_CITY;
  let el:HTMLButtonElement|HTMLAnchorElement;
  if(current){
   const stay=document.createElement('button');stay.type='button';
   stay.setAttribute('aria-current','location');stay.setAttribute('aria-label','Stay in '+name);
   stay.onclick=()=>dialog.close();el=stay;
  }else{
   const link=document.createElement('a');link.href='?city='+id;el=link;
  }
  el.innerHTML='<span class="ac-city-code">'+code+'</span><span><strong>'+name+'</strong><small>'+summary+'</small></span>'+(current?'<b>Current</b>':icon('arrow'));dialog.querySelector('.ac-cities')!.append(el);
 }
 const draftNote=dialog.querySelector<HTMLElement>('#ac-city-unfinished')!;
 const careerNote=c.attachCareerTrackSaveNote?document.createElement('p'):null;
 const describeCityNotes=()=>{
   const ids=[draftNote,careerNote].filter(n=>n&&!n.hidden).map(n=>n!.id);
   if(ids.length)dialog.setAttribute('aria-describedby',ids.join(' '));
   else dialog.removeAttribute('aria-describedby');
 };
 let refreshCareerTrackSave:(()=>void)|undefined;
 if(careerNote){
   careerNote.id='ac-city-career-track-save';
   careerNote.hidden=true;
   dialog.querySelector('.ac-cities')!.before(careerNote);
   refreshCareerTrackSave=c.attachCareerTrackSaveNote?.(text=>{
     if(careerNote.textContent!==text)careerNote.textContent=text;
     careerNote.hidden=!text;
     if(dialog.open)describeCityNotes();
   });
 }
 document.body.append(dialog);
 city.onclick=()=>{
   draftNote.hidden=!c.hasUnfinishedTrack();
   refreshCareerTrackSave?.();
   describeCityNotes();
   dialog.showModal();
 };
 dialog.querySelector('button')!.onclick=()=>dialog.close();dialog.onclose=()=>city.focus();dialog.onclick=e=>{if(e.target===dialog&&!(e.offsetX>=0&&e.offsetX<=dialog.clientWidth&&e.offsetY>=0&&e.offsetY<=dialog.clientHeight))dialog.close();};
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
 // No onboarding overlay in Career, historical replay or Rush Hour.
 if(!c.challenge){
  const place=ACTIVE_CITY==='new-york'
   ?{code:'NYC',title:'Across the East River',prompt:'Build the L between Manhattan and Brooklyn. Six mapped stops, with simulated trains and passengers.',badge:'L',origin:'8 Av',destination:'Bedford Av'}
   :{code:'BKK',title:'Across the Chao Phraya',prompt:'Build the Blue Line beneath the river. Six mapped stops, with simulated trains and passengers.',badge:'BL',origin:'Hua Lamphong',destination:'Tha Phra'};
  return installFirstDispatch({parent,place,cost:c.starterCost,primary:c.primary,preview:c.preview,buildStarter:c.buildStarter,loading:c.starterLoading,act:c.firstAction});
 }
}
/** Runs only when service layout changes, not on simulation ticks. */
export function attachLineWorkspaces(container:HTMLElement,stops:{label:string;use:(event:MouseEvent)=>void}[],color:string){
 const fleet=container.querySelector<HTMLElement>('.fleet-card'),accounts=container.querySelector<HTMLElement>('.line-account'),queues=container.querySelector<HTMLElement>('[data-queues]');
 if(!fleet||!accounts||!queues)return;
 const nodes=[{name:'Timetable',node:fleet},{name:'Accounts',node:accounts},{name:'Queues',node:queues}];
 const nav=document.createElement('nav');nav.className='ac-work-jumps';nav.setAttribute('aria-label','Selected route sections');
 const align=(node:HTMLElement)=>{container.scrollTop+=node.getBoundingClientRect().top-container.getBoundingClientRect().top-4;};
 const visible=(control:HTMLElement)=>control.isConnected&&control.getClientRects().length>0&&
    !control.closest('[hidden],[inert]')&&getComputedStyle(control).visibility==='visible';
 for(const {name,node} of nodes){
    const go=document.createElement('button');go.type='button';go.textContent=name;
    go.onclick=event=>{
        if(name==='Queues'){
            const heading=container.querySelector<HTMLElement>('[data-queues-heading]');
            if(!heading||!visible(go)||!visible(heading))return;
            const keyboard=event.isTrusted&&event.detail===0&&event.currentTarget===go&&container.ownerDocument.activeElement===go;
            align(heading);
            if(keyboard&&container.ownerDocument.activeElement===go&&visible(heading))
                heading.focus({preventScroll:true});
            return;
        }
        if(name==='Timetable'&&matchMedia('(max-width:700px)').matches){
            const picker=fleet.querySelector<HTMLElement>('.schedule-picker');
            const interval=picker?.querySelector<HTMLSelectElement>('select[aria-label="Departure interval"]');
            if(!picker||!interval||!visible(go)||!visible(picker)||!visible(interval))return;
            const keyboard=event.isTrusted&&event.detail===0&&event.currentTarget===go&&container.ownerDocument.activeElement===go;
            align(picker);
            if(keyboard&&container.ownerDocument.activeElement===go&&!interval.disabled&&visible(interval))
                interval.focus({preventScroll:true});
            return;
        }
        node.tabIndex=-1;node.focus({preventScroll:true});align(node);
    };
    nav.append(go);
 }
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
