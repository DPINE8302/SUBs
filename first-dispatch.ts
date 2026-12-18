import type {FirstDispatchEvent,FirstDispatchOptions,FirstManualLine} from './first-dispatch.types';
import './first-dispatch.css';
import {visibleLayerControl} from './layers-focus';

export function installFirstDispatch(c:FirstDispatchOptions){
    const {parent,place,primary,preview,buildStarter,act}=c;
    const intro=document.createElement('section');
    intro.className='ac-start first-dispatch';intro.setAttribute('aria-label','First service briefing');
    intro.innerHTML=`<div class="ac-start-head"><div data-workflow-stage data-workflow-context="intro" role="group" aria-label="First line progress"><span data-stage="stations" aria-current="step">Stations</span><span data-stage="track">Track</span><span data-stage="line">Line</span><small data-workflow-prompt hidden></small></div><button type="button" data-dismiss aria-label="Dismiss first service briefing">×</button></div>
    <div data-briefing><h1>Build your first line</h1>
    <div class="ac-start-actions"><button type="button" data-manual>Place stations</button><button type="button" data-commission data-start aria-describedby="first-starter-cost first-briefing-status">Build &amp; run starter</button></div>
    <p class="ac-itinerary-caption" id="first-starter-cost">${place.badge} · ${place.origin} → ${place.destination} · ${c.cost} in-game</p>
    <p id="first-briefing-status" role="status"></p></div>
    <div data-dispatch hidden><h2 tabindex="-1" data-dispatch-title role="status">Ready to run</h2><p data-dispatch-save role="status"></p><p data-dispatch-detail></p><p data-dispatch-line hidden></p>
    <progress max="100" value="0" aria-label="First service and commuter milestones"></progress>
    <div class="ac-start-actions"><button type="button" data-next></button><button type="button" data-inspect>Inspect service</button></div></div>`;
    parent.append(intro);
    const $=<T extends HTMLElement>(q:string)=>intro.querySelector<T>(q)!;
    const dismiss=$<HTMLButtonElement>('[data-dismiss]'), commission=$<HTMLButtonElement>('[data-commission]'), manual=$<HTMLButtonElement>('[data-manual]');
    const status=$<HTMLElement>('#first-briefing-status'), briefing=$<HTMLElement>('[data-briefing]'), dispatch=$<HTMLElement>('[data-dispatch]');
    const title=$<HTMLElement>('[data-dispatch-title]'), detail=$<HTMLElement>('[data-dispatch-detail]'),progress=$<HTMLProgressElement>('progress');
    const saveDetail=$<HTMLElement>('[data-dispatch-save]');
    const lineDetail=$<HTMLElement>('[data-dispatch-line]');
    const next=$<HTMLButtonElement>('[data-next]'),inspect=$<HTMLButtonElement>('[data-inspect]');
    const workflow=$<HTMLElement>('[data-workflow-stage]'), workflowPrompt=$<HTMLElement>('[data-workflow-prompt]');
    const stages=['stations','track','line'].map(key=>[key,$<HTMLElement>('[data-stage="'+key+'"]')] as const);
    const moveWorkflow=(before:HTMLElement,context:'intro'|'map'|'build')=>{
        if(workflow.dataset.workflowContext===context)return;
        before.before(workflow);
        workflow.dataset.workflowContext=context;
    };
    let state:FirstDispatchEvent|undefined;
    let phase:'offer'|'live'|'closed'='offer';
    let manualSelected=false;
    let manualLine:FirstManualLine|undefined;
    let refusal='';
    let previousPreview=false;
    const content=(el:HTMLElement,text:string)=>{if(el.textContent!==text)el.textContent=text;};
    const refresh=()=>{
        const mapReady=parent.dataset.mapReady==='true';
        const layerPanel=parent.querySelector('#network-layers');
        const blocked=parent.dataset.tool!=='none'||parent.dataset.panel==='open'||layerPanel?.classList.contains('open');
        intro.hidden=phase==='closed'||!!blocked||(phase==='offer'&&!!(parent.dataset.hasStops||parent.dataset.network==='yes'));
        briefing.hidden=phase!=='offer';dispatch.hidden=phase!=='live';
        dismiss.setAttribute('aria-label',phase==='live'?'Dismiss first service progress':'Dismiss first service briefing');
        const showPreview=!intro.hidden&&phase==='offer';
        if(showPreview!==previousPreview||showPreview&&mapReady){preview(showPreview);previousPreview=showPreview;}
        commission.disabled=primary.disabled;
        manual.disabled=!mapReady;
        if(phase==='offer')content(status,refusal||(!mapReady?'Loading the map…':primary.disabled?c.loading():''));
        const tool=parent.dataset.tool;
        const step=state?.step.action;
        const stage=step==='track'?'track':!step||step==='stop'?'stations':'line';
        const guidedTool=phase==='live'&&manualSelected&&mapReady&&!state?.connected&&
            (tool==='place-station'||tool==='draw-track')&&!layerPanel?.classList.contains('open');
        const mapGuide=guidedTool&&parent.dataset.panel!=='open'?parent.querySelector<HTMLElement>('[data-map-hint]'):null;
        const buildGuide=guidedTool&&parent.dataset.panel==='open'&&parent.dataset.inspector==='construction'
            ?parent.querySelector<HTMLElement>('#construction-panel > .mode-hint'):null;
        if(mapGuide)moveWorkflow(mapGuide,'map');
        else if(buildGuide)moveWorkflow(buildGuide,'build');
        else moveWorkflow(dismiss,'intro');
        workflowPrompt.hidden=!mapGuide&&!buildGuide;
        if(!workflowPrompt.hidden){
            const prompt=tool==='draw-track'?'Start and end on a station.':
                stage==='track'?(state?.stationCount??2)+' stations placed. Choose Track.':(state?.stationCount??0)+' / 2 stations placed';
            content(workflowPrompt,prompt);
        }
        for(const [key,node] of stages){
            if(key===stage){if(node.getAttribute('aria-current')!=='step')node.setAttribute('aria-current','step');}
            else if(node.getAttribute('aria-current')!==null)node.removeAttribute('aria-current');
        }
        if(phase==='live'&&state){
            intro.dataset.phase=state.step.action;content(detail,state.step.detail);content(next,state.step.button);
            progress.value=state.progress;
            const relinquishNext=state.step.action==='inspect';
            inspect.hidden=!state.connected;
            const line=!intro.hidden?manualLine?.read():null;
            if(!intro.hidden&&manualLine&&!line)manualLine=undefined;
            const waitingForMap=!!line&&(!mapReady||manualLine?.mapReady()!==true);
            content(title,waitingForMap?'Map isn’t ready':state.step.status);
            lineDetail.hidden=!line;
            content(lineDetail,line?line.name+' · '+line.stops+' stops · '+line.fleet+' assigned '+(line.fleet===1?'train':'trains')+
                ' · '+(line.interval?'Every '+line.interval/60+' min':'Auto departures'):'');
            content(inspect,line?'Inspect line':'Inspect service');
            if(waitingForMap)inspect.setAttribute('aria-disabled','true');
            else inspect.removeAttribute('aria-disabled');
            if(relinquishNext&&document.activeElement===next)inspect.focus({preventScroll:true});
            next.hidden=relinquishNext;
            if((waitingForMap&&step==='run')||(state.step.action==='retry-bangkok-demand'&&state.step.pending))next.setAttribute('aria-disabled','true');
            else next.removeAttribute('aria-disabled');
        }
    };
    const changes=new MutationObserver(refresh);
    changes.observe(primary,{attributes:true,attributeFilter:['disabled']});
    changes.observe(parent,{attributes:true,attributeFilter:['data-network','data-tool','data-panel','data-inspector','data-has-stops','data-map-ready','data-nyc-commute']});
    const layerPanel=parent.querySelector('#network-layers');
    if(layerPanel)changes.observe(layerPanel,{attributes:true,attributeFilter:['class']});
    commission.onclick=()=>{
        const result=buildStarter();
        if(result.built===false){refusal=result.message;refresh();return;}
        phase='live';refresh();title.focus({preventScroll:true});
    };
    manual.onclick=event=>{
        const owned=event.detail===0&&document.activeElement===manual;
        const action=state?.step.action??'stop';
        const previousTool=parent.dataset.tool;
        phase='live';refresh();act(action);
        manualSelected=action==='stop'&&parent.dataset.tool==='place-station';
        refresh();
        if(!owned||!briefing.hidden||action!=='stop'||previousTool==='place-station'||parent.dataset.tool!=='place-station')return;
        const active=document.activeElement;
        if(active!==manual&&active!==document.body&&active!==null)return;
        const stop=parent.querySelector<HTMLButtonElement>('button[data-dock-tool="place-station"]');
        if(stop?.getAttribute('aria-pressed')==='true'&&visibleLayerControl(stop)&&getComputedStyle(stop).visibility==='visible')
            stop.focus({preventScroll:true});
    };
    next.onclick=event=>{
        const action=state?.step.action;
        if(!action)return;
        if(action==='run'&&manualLine&&(parent.dataset.mapReady!=='true'||!manualLine.mapReady()||!manualLine.read())){
            refresh();return;
        }
        if(action==='retry-bangkok-demand'&&(!event.isTrusted||event.currentTarget!==next||phase!=='live'||intro.hidden||
            next.getAttribute('aria-disabled')==='true'||!visibleLayerControl(next)||getComputedStyle(next).visibility!=='visible'))return;
        const tool=action==='stop'?'place-station':action==='track'?'draw-track':null;
        const owned=tool!==null&&phase==='live'&&!intro.hidden&&event.isTrusted&&event.detail===0&&
            event.currentTarget===next&&document.activeElement===next&&visibleLayerControl(next)&&getComputedStyle(next).visibility==='visible';
        const previousTool=parent.dataset.tool;
        act(action);
        if(!owned||previousTool===tool||parent.dataset.tool!==tool)return;
        // This accepted tool hides the card. Move only the focus it just owned.
        refresh();
        const active=document.activeElement;
        if(!intro.hidden||parent.dataset.tool!==tool||(active!==next&&active!==document.body&&active!==null))return;
        const dock=parent.querySelector<HTMLButtonElement>('button[data-dock-tool="'+tool+'"]');
        if(dock?.getAttribute('aria-pressed')==='true'&&visibleLayerControl(dock)&&getComputedStyle(dock).visibility==='visible')
            dock.focus({preventScroll:true});
    };
    inspect.onclick=event=>{
        if(manualLine){
            if(intro.hidden||!event.isTrusted||event.currentTarget!==inspect)return;
            if(parent.dataset.mapReady==='true'&&manualLine.mapReady()&&manualLine.read())manualLine.inspect();
            else refresh();
        }else act('inspect');
    };
    dismiss.onclick=()=>{const focused=intro.contains(document.activeElement);phase='closed';refresh();if(focused)parent.querySelector<HTMLElement>('#ac-build')?.focus();};
    refresh();
    return {
        update(value:FirstDispatchEvent){state=value;refresh();},
        setTrackSaveDetail(message:string){content(saveDetail,message);},
        completeManualTrack(line:FirstManualLine){
            if(phase!=='live'||!manualSelected||manualLine?.read()||!line.read())return;
            manualLine=line;refresh();
        }
    };
}
