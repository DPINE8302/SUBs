// DOM formatting only. Values come from the running worker, never demo counts.
import type {DepartureEstimate,InspectorSnapshot} from './inspector-telemetry';
type Id=number|string;
export type InspectorTelemetry=InspectorSnapshot;
type RouteLabel={name:string;badge:string;color:string};
type Labels={station:(id:Id)=>string;route:(id:Id)=>RouteLabel|null};
type HeldDeparture={trainId:number;lineId:Id;toward:Id;heldAt:Id};
type LiveStation=NonNullable<InspectorTelemetry['station']>&{heldDepartures?:readonly HeldDeparture[]};
const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const n=(value:number)=>number.format(Math.max(0,Number.isFinite(value)?value:0));
function esc(v:unknown){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));}
function color(value:string){return /^#[\da-f]{6}$/i.test(value)?value:'#70869e';}
function badge(route:RouteLabel|null){return route?`<span class="ai-badge" style="--ai-route:${color(route.color)}">${esc(route.badge)}</span>`:'';}
function actualTime(seconds:number){
    const t=Math.max(0,Math.floor(seconds))%86400;
    return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function when(at:number,now:number){
    const mins=Math.ceil((at-now)/60);
    return mins<=0?'Due':mins+' min';
}
export function stationQueueHeadline(el:HTMLElement,station:LiveStation|null){
    const count=el.querySelector<HTMLElement>('[data-station-queue]');
    const label=el.querySelector<HTMLElement>('[data-station-queue-label]');
    if(!count||!label)return;
    const waiting=station?.waiting;
    const known=typeof waiting==='number'&&Number.isFinite(waiting)&&waiting>=0;
    const value=known?n(waiting):'';
    if(count.textContent!==value)count.textContent=value;
    count.hidden=!known;
    const caption=known?'waiting':'Count pending';
    if(label.textContent!==caption)label.textContent=caption;
}
export function stationLive(el:HTMLElement,info:LiveStation|null,at:number,labels:Labels,ended?:'Replay ended'|'Rush Hour ended'){
    if(!info){
        const html='<p class="mode-hint">Waiting for the simulation to report station activity.</p>';
        if(el.dataset.telemetrySnapshot!==html){el.innerHTML=html;el.dataset.telemetrySnapshot=html;}
        return;
    }
    const byLine=Object.entries(info?.byLine??{});
    const max=Math.max(1,...byLine.map(([,c])=>c.boarded+c.alighted));
    const boarded=byLine.reduce((s,[,c])=>s+c.boarded,0),alighted=byLine.reduce((s,[,c])=>s+c.alighted,0);
    const transfers=byLine.reduce((s,[,c])=>s+c.transfersBoarded,0);
    const transferWait=byLine.reduce((s,[,c])=>s+c.transferWaitSeconds,0);
    const row=(k:string,v:string)=>`<div class="ai-stat"><span>${k}</span><strong>${v}</strong></div>`;
    const held=info?.heldDepartures??[],autoSpace=ended?undefined:info.autoDepartureSpace;
    const autoWait=autoSpace&&Number.isSafeInteger(autoSpace.count)&&autoSpace.count>0?autoSpace.count:0;
    const autoRoute=autoSpace?.lineId===undefined?null:labels.route(autoSpace.lineId);
    const heldIds=new Set(held.map(train=>train.trainId));
    const upcoming=(ended?[]:info.upcoming??[]).filter(train=>!heldIds.has(train.trainId)),departures=info?.recent.filter(x=>x.kind==='departure').slice(0,3)??[];
    const actual=departures.map(d=>({
        service:labels.route(d.lineId)?.name??'Service '+d.lineId,
        toward:labels.station(d.toward),clock:actualTime(d.at),trainId:d.trainId
    }));
    const history=actual.map(d=>{
        const needsTrain=actual.filter(x=>x.service===d.service&&x.toward===d.toward&&x.clock===d.clock).length>1;
        const label=esc(d.service)+' · Toward '+esc(d.toward)+(needsTrain?' · Train '+n(d.trainId):'');
        return row(label,`<time datetime="${d.clock}">${d.clock}</time>`);
    }).join('');
    const groups=new Map<Id,Map<Id,DepartureEstimate[]>>();
    for(const event of upcoming){
        if(event.at<at)continue;
        const route=groups.get(event.lineId)??new Map<Id,DepartureEstimate[]>();
        if(!groups.has(event.lineId))groups.set(event.lineId,route);
        const direction=route.get(event.toward)??[];
        if(!route.has(event.toward))route.set(event.toward,direction);
        if(direction.length<2)direction.push(event);
    }
    // Station identity stays in the inspector header. Put live operations before totals.
    const html=`<section aria-label="Departures"><h4>Departures</h4>${ended?`<p class="mode-hint" data-station-ended>${esc(ended)}.</p>`:''}
      ${held.length?`<div class="ai-departures ai-held-departures" aria-label="Trains held by signals"><strong>Signal holds</strong>${held.map(train=>{
        const route=labels.route(train.lineId);
        const name=esc(route?.name??'Line '+train.lineId);
        const label=String(train.heldAt)===String(info?.id)?'Held at signal':'Held upstream';
        return row(badge(route)+' '+name+' · Train '+n(train.trainId),label);
      }).join('')}${ended?'':'<p class="mode-hint">Release time is not known.</p>'}</div>`:''}
      ${autoWait?`<p class="mode-hint" data-auto-departure-space>${autoRoute?badge(autoRoute)+' '+esc(autoRoute.name)+' · ':''}<strong>Waiting for space to depart</strong> · ${n(autoWait)} ${autoWait===1?'Auto train':'Auto trains'}${autoSpace?.toward===undefined?'':' toward '+esc(labels.station(autoSpace.toward))}.</p>`:''}
      ${groups.size?[...groups].map(([id,dirs])=>`<div class="ai-departures"><strong>${badge(labels.route(id))} ${esc(labels.route(id)?.name??'Line '+id)}</strong>${[...dirs].map(([toward,events])=>row(esc(labels.station(toward)),events.map(e=>when(e.at,at)).join(', '))).join('')}</div>`).join(''):ended||held.length||autoWait?'':'<p class="mode-hint">No departures to estimate yet.</p>'}
      ${groups.size?'<p class="mode-hint">Estimated from active trains. Signals, dwell and capacity may change times.</p>':''}
      ${history?`<details><summary>Recent actual departures</summary><p class="mode-hint">Recorded game time</p>${history}</details>`:''}</section>
      <section aria-label="Station ridership"><h4>Ridership</h4>
      ${byLine.length?byLine.sort((a,b)=>b[1].boarded+b[1].alighted-a[1].boarded-a[1].alighted).map(([id,c])=>`<div class="ai-bar" style="--ai-share:${Math.round(100*(c.boarded+c.alighted)/max)}%"><span>${badge(labels.route(id))}${esc(labels.route(id)?.name??'Line '+id)}</span><strong>${n(c.boarded+c.alighted)}</strong></div>`).join(''):'<p class="mode-hint">No riders counted yet.</p>'}
      ${row('Recorded boardings',n(boarded))}${row('Recorded alightings',n(alighted))}<p class="mode-hint">Station activity counts reset at midnight or when trains restart after a rebuild or reload.</p></section>
      <section aria-label="Transfer activity"><h4>Current usage</h4>${row('Waiting now',n(info?.waiting??0))}${row('Waiting after a transfer',n(info?.waitingTransfers??0))}${row('Transfer boardings',n(transfers))}${row('Platform wait after walking',transfers?n(transferWait/transfers)+' s':'—')}${row('Left-behind boarding attempts',n(byLine.reduce((v,[,c])=>v+c.denied,0)))}</section>`;
    const detailsOpen=el.querySelector('details')?.open||false;
    const summary=el.querySelector('details > summary');
    const restoreFocus=!!summary&&el.ownerDocument.activeElement===summary;
    if(el.dataset.telemetrySnapshot!==html){
        el.innerHTML=html;el.dataset.telemetrySnapshot=html;
        const details=el.querySelector('details');if(details)details.open=detailsOpen;
        if(restoreFocus)details?.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});
    }
}
export function serviceLive(el:HTMLElement,info:InspectorTelemetry['line'],labels:Labels,showArlCapacity=false,paused=false,showWithdrawing=false){
    const entries=Object.entries(info?.byStation??{}).sort((a,b)=>b[1].boarded+b[1].alighted-a[1].boarded-a[1].alighted);
    let blocked:{id:string;count:number}|undefined;
    if(showArlCapacity)for(const [id,{denied}] of entries){
        if(Number.isSafeInteger(denied)&&denied>0&&(!blocked||denied>blocked.count||denied===blocked.count&&id<blocked.id))
            blocked={id,count:denied};
    }
    const capacity=blocked?`<div class="ai-stat" data-arl-capacity-bottleneck><span>Most boarding attempts blocked by full trains</span><strong>${esc(labels.station(blocked.id))} · ${n(blocked.count)}</strong></div>
        <p class="mode-hint">A rider can count more than once.</p>`:'';
    const max=Math.max(1,...entries.map(([,c])=>c.boarded+c.alighted));
    const rows=entries.map(([id,c])=>`<div class="ai-bar" style="--ai-share:${Math.round(100*(c.boarded+c.alighted)/max)}%"><span>${esc(labels.station(id))}</span><strong>${n(c.boarded+c.alighted)}</strong></div>`).join('');
    const trainTitle=paused&&info?.trains.length?'Trains · paused snapshot':'Active trains';
    const totals=rows||`<p class="mode-hint">${info?'No boardings or alightings recorded yet.':'Waiting for station totals.'}</p>`;
    const html=`<section aria-label="Station totals"><h4>Boardings and alightings</h4>${totals}${capacity}</section>
      <section aria-label="${trainTitle}"><h4>${trainTitle}</h4>${info?.trains.length?info.trains.map(t=>`<div class="ai-departures ai-vehicle"><div><strong>Train ${n(t.id)}</strong><small>Toward ${esc(labels.station(t.toward))} · ${t.state==='moving'?n(t.speedKmh)+' km/h':'At platform'}${showWithdrawing&&t.withdrawing===true?' · Withdrawing · no new boarding':''}</small></div><strong>${n(t.load)} / ${n(t.capacity)}</strong></div>`).join(''):info?'<p class="mode-hint">No trains present.</p>':'<p class="mode-hint">Waiting for train data.</p>'}</section>`;
    if(el.dataset.telemetrySnapshot!==html){el.innerHTML=html;el.dataset.telemetrySnapshot=html;}
}

type CohortTract={id:string;coords:number[];label:string;jobs:number};
type CohortMode='rail'|'car'|'walk';
type CohortCounts={denominator:number;counts:Record<CohortMode,number>;percentages:Record<CohortMode,number>|null};
export type CohortInspector={home:CohortTract;works:readonly CohortTract[];work:CohortTract|null;jobs:number;
    year:number;reverse:boolean;origin:number[];destination:number[];modeled:CohortCounts|null;sampled:CohortCounts|null;
    walkMeters?:number;driveMeters?:number;driveSeconds?:number;railSeconds?:number;railLegs?:number;plannedAt?:number;};
type CohortActions={select:(workId:string,reverse:boolean)=>void;overlay:(mode:CohortMode)=>void;plan:(origin:number[],destination:number[],event:MouseEvent)=>void};
export function renderCohortInspector(el:HTMLElement,d:CohortInspector|null,action:CohortActions){
    if(!d){el.innerHTML='<h3>Travel demand</h3><p class="mode-hint">Select a New York Census demand point on the map.</p>';return;}
    const row=(label:string,v:string)=>`<div class="ai-stat"><span>${label}</span><strong>${v}</strong></div>`;
    const modes=[['rail','Transit','#378be5'],['car','Driving','#eb6d70'],['walk','Walking','#49bf7b']] as const;
    const model=d.modeled?.percentages?d.modeled:null;
    const sample=d.sampled?.percentages?d.sampled:null;
    const asOf=typeof d.plannedAt==='number'&&Number.isFinite(d.plannedAt)&&d.plannedAt>=0?actualTime(d.plannedAt):null;
    const table=(stats:CohortCounts)=>modes.map(([id,label,c])=>{
        const percent=stats.percentages?.[id]??0;
        return `<div class="ai-mode-row"><span>${label}</span><strong>${n(stats.counts[id])} · ${percent.toFixed(1)}%</strong>
            <progress max="100" value="${percent}" style="--ai-mode-color:${c}" aria-label="${label} share"></progress></div>`;
    }).join('');
    const dist=(v:number|undefined)=>typeof v==='number'&&Number.isFinite(v)?(v/1000).toFixed(2)+' km':'—';
    const time=(v:number|undefined)=>typeof v==='number'&&Number.isFinite(v)?Math.round(v/60)+' min':'—';
    el.innerHTML=`<h3>Commute details</h3><div class="ai-observed">
        <section aria-label="Commute cohort"><strong>${n(d.jobs)} Census primary-job links</strong>
        <p class="mode-hint">Home/work areas from ${n(d.year).replaceAll(',','')} data. Not measured travel or individual addresses.</p>
        <label class="ai-cohort-label">Home area <span>${esc(d.home.label)}</span></label>
        <label class="ai-cohort-label" for="ai-cohort-work">Work area</label>
        <select id="ai-cohort-work">${d.works.map(w=>`<option value="${esc(w.id)}"${w.id===d.work?.id?' selected':''}>${esc(w.label)} · ${n(w.jobs)}</option>`).join('')}</select>
        <label class="ai-cohort-label" for="ai-cohort-direction">Trip direction</label>
        <select id="ai-cohort-direction"><option value="out"${d.reverse?'':' selected'}>Home → work</option><option value="return"${d.reverse?' selected':''}>Work → home</option></select></section>
        <section aria-label="Transportation choices"><h4>Transportation choices</h4>
        ${asOf?`<p class="mode-hint" data-cohort-as-of>Estimate as of ${asOf} (game time).</p>`:''}
        ${model?table(model):'<p class="mode-hint">Mode shares cannot be inferred for this pair.</p>'}
        ${model?`<p class="mode-hint">${asOf?'Projection for this estimate’s network and fares':'Projection under the current network and fares'}, not surveyed mode shares.</p>`:''}
        ${sample?`<details><summary>${n(sample.denominator)} mode choices sampled in this game</summary>${table(sample)}</details>`:''}</section>
        <section aria-label="Trip alternatives"><h4>Travel options</h4>
        ${row('Transit estimate',time(d.railSeconds)+(d.railLegs?' · '+d.railLegs+' trains':''))}
        ${row('Mapped drive',dist(d.driveMeters)+' · '+time(d.driveSeconds))}
        ${row('Mapped walk',dist(d.walkMeters))}
        <div class="ai-cohort-modes" aria-label="Shown on map">${modes.map(([id,label])=>`<button type="button" data-cohort-mode="${id}" aria-pressed="false">${label}</button>`).join('')}</div>
        <p class="mode-hint" data-cohort-overlay role="status"></p>
        <button type="button" data-cohort-journey ${!d.work||d.home.id===d.work.id?'disabled':''}>Show trip options on the map</button></section>
    </div>`;
    const select=el.querySelector<HTMLSelectElement>('#ai-cohort-work')!,direction=el.querySelector<HTMLSelectElement>('#ai-cohort-direction')!;
    const next=()=>{if(select.value)action.select(select.value,direction.value==='return');};
    select.onchange=next;direction.onchange=next;
    el.querySelectorAll<HTMLButtonElement>('[data-cohort-mode]').forEach(btn=>btn.onclick=()=>{
        el.querySelectorAll('[data-cohort-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===btn)));
        action.overlay(btn.dataset.cohortMode as CohortMode);
    });
    el.querySelector<HTMLButtonElement>('[data-cohort-journey]')!.onclick=event=>action.plan(d.origin,d.destination,event);
}
