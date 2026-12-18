// Child of save-flow-matrix.test.mjs. No actual browser, user storage, or network.
import vm from 'node:vm';

const spec=JSON.parse(process.argv[2]),data=new Map(Object.entries(spec.values));
const access=[];let fault=spec.fault,opening=true;
const store={
    getItem(key){access.push(['get',key]);if(fault?.op==='get'&&key===fault.key&&(!spec.startupOnly||opening))throw new DOMException('Synthetic storage permission denied','SecurityError');return data.get(key)??null;},
    setItem(key,value){
        access.push(['set',key]);
        if(fault?.op==='set'&&key===fault.key){
            if(spec.rollbackPeer)data.set(spec.rollbackPeer.key,spec.rollbackPeer.raw);
            throw new Error('Synthetic quota failure');
        }
        data.set(key,value);
    },
    removeItem(key){access.push(['remove',key]);if(fault?.op==='remove'&&key===fault.key)throw new Error('Synthetic blocked delete');data.delete(key);}
};
const location=new URL('http://127.0.0.1/isolated-fixture/'+spec.search);
const reloads=[],listeners={};
location.reload=()=>{reloads.push(location.href);if(spec.denyReload)throw new Error('Synthetic reload denied');};
globalThis.location=location;
globalThis.window={localStorage:store,location,addEventListener:(event,fn)=>{listeners[event]=fn;}};
const saves=await import('../../scenario-storage.ts');
const {ACTIVE_CITY}=await import('../../city-profile.ts');
const {NYC_OPENING_HOUR}=await import('../../nyc-corridor.ts');
const {CAREER_RULES}=await import('../../career-finance.ts');
const openingProgress=saves.CAREER_MODE?{simTime:CAREER_RULES.openingTime,budget:CAREER_RULES.openingDollars}:
    ACTIVE_CITY==='new-york'?{...saves.INITIAL_PROGRESS,simTime:NYC_OPENING_HOUR}:{...saves.INITIAL_PROGRESS};
const {manual,js,input:inputJs,helper:helperJs}=spec.ui;
const helper={exports:{}};
if(helperJs)vm.runInNewContext(helperJs,helper);
const {RUSH_START,finishedRun}=await import('../../rush-hour.ts');

const toJson=o=>JSON.parse(JSON.stringify(o));
let focused=null,focusedNode=null;
class Element {
    constructor(tag){this.tag=tag;this.dataset={};this.children=[];this.query=new Map();this.hidden=false;this.open=false;this.inert=false;this.textContent='';}
    setAttribute(key,value){this[key]=value;}
    append(...kids){for(const child of kids)child.parent=this;this.children.push(...kids);}
    contains(node){return node===this||this.children.some(child=>child.contains(node));}
    closest(){return null;}
    before(el){this.predecessor=el;}
    after(el){this.successor=el;}
    querySelector(key){
        if(!this.query.has(key))this.query.set(key,new Element(key));
        return this.query.get(key);
    }
    showModal(){this.open=true;}
    close(){this.open=false;closeTarget?.focus();this.onclose?.();}
    focus(options){focused=this.tag;focusedNode=this;this.focusOptions=options;}
}
const body=new Element('body'),draftStatus=new Element('status'),importer=new Element('importer'),uiContainer=new Element('UI'),mapHost=new Element('map'),external=new Element('external');
let closeTarget=body;body.append(uiContainer,mapHost,external);uiContainer.append(draftStatus);
const phases=[],banners=[],worker=[],fits=[],inputWrites=[],shortcuts=[],mapListeners=[];
let sourceFeatures={lines:[],stations:[]};
const maps={
    fitBounds(b,opts){fits.push({points:b.points,options:opts});},
    resize(){phases.push('resize');}, getSource(){return true;},
    getPitch(){return 35;},on(_type,fn){mapListeners.push(fn);}
};
class SchematicMap {
    getSource(name){return maps.getSource(name);}
    focusJourney(){phases.push('schematic-focus-journey');return spec.focusResult??true;}
}
const planner=new Element('journey-planner');
const vars={
    ...saves,URL,URLSearchParams,location,window:globalThis.window,localStorage:store,Error,AggregateError,
    history:{state:null,replaceState(_state,_title,next){location.href=String(next);}},
    ACTIVE_CITY,RUSH_START,
    document:{body,createElement:tag=>new Element(tag),getElementById:id=>id==='map'?mapHost:importer,get activeElement(){return focusedNode;},
        addEventListener(_type,fn){shortcuts.push(fn);},querySelector(){return body.children.find(el=>el.tag==='dialog'&&el.open);}},
    formatCurrency:v=>'$'+v,
    finishedRun,rushResetErased:false,rushBaseline:null,rushBaselineObserved:undefined,rushBaselineInThisTabOnly:false,rushPlan:undefined,rushOperations:undefined,rushCompared:false,
    draftStatus,uiContainer,suppressSave:false,ordinaryResetComplete:false,pendingCareerTrack:undefined,pendingCareerStop:undefined,pendingDemandTap:null,draftWriteGuard:undefined,pendingSandboxFare:undefined,simulationProgress:openingProgress,INITIAL_PROGRESS:saves.INITIAL_PROGRESS,lastSavedTimestamp:0,lastProgressSave:0,savedMinute:0,simulationRevision:0,isPlaying:false,rushCapitalBudget:0,
    map:spec.schematic?new SchematicMap():maps,instance:maps,SchematicMap,journeyPlannerPanel:planner,Element,
    manualSaveKey:()=>false,draftOptionsOpen:()=>false,onMapClick:()=>inputWrites.push('canvas'),
    setMode(next){vars.mode=next;inputWrites.push(next);},dismissInspector:()=>inputWrites.push('dismiss'),handleFinishLineClick:()=>inputWrites.push('finish'),
    journeyResult:spec.journey,journeyOrigin:spec.journeyOrigin,journeyDestination:spec.journeyDestination,
    maplibregl:{LngLatBounds:class{constructor(){this.points=[];}extend(p){this.points.push(p);}}},
    matchMedia:q=>({matches:q.includes('min-width')?!spec.phone:!!spec.phone}),panelOpen:true,
    leftPanelContainer:{offsetWidth:290,getBoundingClientRect:()=>({right:290})},
    lines:{features:[]},stations:{features:[]},
    mode:spec.unfinished?'draw-track':'none',draftUndo:[],draftRedo:[],
    drawingLinePoints:spec.unfinished?[[-74,40.73]]:[],manualSaveMessage:helper.exports.manualSaveMessage,
    blueprintMemory:{summary:spec.suspendedDraft?{pointCount:2}:null},
    currentLayout:()=>sourceFeatures,
    renderUI:()=>{phases.push('ui');if(spec.operation==='rush-reset'||spec.operation==='rush-compare')vars.initializeRushBaseline?.();},initSimulationWorker:()=>phases.push('worker'),updateProgressDisplay:()=>{},
    simulationWorker:{postMessage:m=>worker.push(toJson(m))},
    loadScenario(layout,restoring){
        vars.lines.features=layout.lines;vars.stations.features=layout.stations;sourceFeatures=layout;
        phases.push(restoring?'layout-restored':'layout-applied');
    },
    prepareRush:prior=>phases.push(prior?'rush-restored':'rush-new'),prepareArl:()=>phases.push('historical'),
    setLeftPanelMode:mode=>phases.push(mode),
    initMap:async()=>phases.push('map'),startSchematic:()=>phases.push('map'),
    showErrorBanner:message=>banners.push({message,kind:'error-banner'}),
    showBanner:(message,id,kind,timeout)=>banners.push({message,id,kind,timeout}),
    setPlaying:value=>{vars.isPlaying=value;phases.push(value?'playing':'paused');if(value)inputWrites.push('run');}
};
vm.createContext(vars);
vm.runInContext(js,vars);
await vars.main();
opening=false;
const dialog=body.children.find(e=>e.tag==='dialog');
const card=draftStatus.predecessor;
const button=card?.querySelector('button');
const fixtureBefore=Object.fromEntries(data),startupAccess=access.slice();
access.length=0;
if(spec.operation==='fit'){
    vars.fitCityCorridor?.();
}else if(spec.operation==='journey-fit'){
    vars.fitJourney?.();
}else if(spec.operation==='manual'){
    if(spec.attach!==undefined)data.set(saves.DRAFT_KEY,spec.attach);
    if(spec.liveProgress)vars.simulationProgress=spec.liveProgress;
    if(manual)vars.runManualSave();else vars.storeLayout();
    if(spec.pagehide)listeners.pagehide?.();
}else if(spec.operation==='pagehide'){
    if(spec.attach!==undefined)data.set(saves.DRAFT_KEY,spec.attach);
    if(spec.liveProgress)vars.simulationProgress=spec.liveProgress;
    if(spec.exitRevision!==undefined)vars.simulationRevision=spec.exitRevision;
    if(spec.exitLayout)vars.loadScenario(spec.exitLayout,false);
    if(spec.setBeforeHide){vars.storeLayout();fault=undefined;}
    if(spec.exitSuppressed)vars.suppressSave=true;
    listeners.pagehide?.();
}else if(spec.operation==='reset'){
    if(spec.running)vars.isPlaying=true;
    if(spec.openFault)fault=spec.openFault;
    if(!dialog?.open)draftStatus.successor?.children[0]?.onclick();
    if(spec.openFault)fault=undefined;
    if(spec.choice==='cancel')dialog?.querySelector('[data-reset-cancel]').onclick();
    if(spec.choice==='confirm'){
        if(spec.confirmFault)fault=spec.confirmFault;
        if(spec.attach!==undefined)data.set(saves.DRAFT_KEY,spec.attach);
        if(spec.siblingPeer){
            if(spec.siblingPeer.raw===null)data.delete(spec.siblingPeer.key);
            else data.set(spec.siblingPeer.key,spec.siblingPeer.raw);
        }
        if(spec.liveProgress){vars.simulationProgress=spec.liveProgress;vars.storeLayout();}
        const confirm=dialog?.querySelector('[data-reset-confirm]');
        confirm.focus();confirm.onclick();
        if(spec.reopen){
            dialog?.querySelector('[data-reset-cancel]').onclick();
            draftStatus.successor?.children[0]?.onclick();
            confirm.focus();confirm.onclick();
        }
        if(spec.repeatConfirm){
            confirm.onclick();
            dialog?.querySelector('[data-reset-cancel]').onclick();
            draftStatus.successor?.children[0]?.onclick();
            confirm.onclick();
        }
    }
    if(spec.closeTerminal){
        const closedBy=spec.closeTerminal;
        if(closedBy==='external')closeTarget=external;
        if(closedBy==='escape')dialog?.close();else dialog?.querySelector('[data-reset-cancel]').onclick();
        const terminal=body.children.find(el=>el.id==='ordinary-reset-recovery');
        if(spec.keyboard&&inputJs){
            vm.runInContext(inputJs,vars);
            for(const key of ['s','b','r','Enter','Escape','Tab']){
                const event={key,target:body,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
                for(const fn of shortcuts)fn(event);
                if(event.defaultPrevented)inputWrites.push('intercept:'+key);
            }
            for(const fn of mapListeners)fn({lngLat:{lng:100.5,lat:13.7}});
        }
        if(spec.retryReload)terminal?.children[0]?.children[2]?.onclick();
    }
    if(spec.pagehide)listeners.pagehide?.();
}else if(spec.operation==='rush-compare'){
    if(spec.baselineAttach!==undefined)data.set(saves.RUSH_BASELINE_KEY,spec.baselineAttach);
    const titles=[];
    for(const score of spec.scores){
        vars.recordRushResult(score);
        titles.push(vars.rushBaselineLabel(vars.rushCompared));
    }
    phases.push(...titles);
}else if(spec.operation==='rush-reset'){
    if(spec.attach!==undefined)data.set(saves.DRAFT_KEY,spec.attach);
    if(spec.baselineAttach!==undefined)data.set(saves.RUSH_BASELINE_KEY,spec.baselineAttach);
    if(spec.score)vars.recordRushResult(spec.score);
    vars.resetRushChallenge();
    if(spec.pagehide)listeners.pagehide?.();
}else if(spec.operation==='migration'){
    if(spec.unsavedLayout)vars.loadScenario(spec.unsavedLayout,false);
    if(!button?.hidden)button?.onclick();
    if(spec.choice==='confirm'){
        if(spec.attach!==undefined)data.set(saves.DRAFT_KEY,spec.attach);
        if(spec.legacyAttach!==undefined)data.set(saves.SECOND_EDITION_KEY,spec.legacyAttach);
        if(!button?.hidden)button?.onclick();
    }
    if(spec.pagehide)listeners.pagehide?.();
}
const terminalNotice=body.children.find(el=>el.id==='ordinary-reset-recovery');
const terminalNodes=terminalNotice?.children[0]?.children;
console.log(JSON.stringify({
    key:saves.DRAFT_KEY,city:ACTIVE_CITY,career:saves.CAREER_MODE,phases,manual,
    state:vars.simulationProgress,installed:vars.stations.features.map(s=>s.properties.name),status:draftStatus.textContent,
    prior:fixtureBefore,after:Object.fromEntries(data),startupAccess,access,worker,banners,fits,reloads,focused,search:location.search,
    migration:card?{open:card.open,hidden:button.hidden,button:button.textContent,info:card.querySelector('p').textContent}:null,
    reset:dialog?{open:dialog.open,error:dialog.querySelector('[data-reset-error]').textContent,hidden:dialog.querySelector('[data-reset-error]').hidden,disabled:!!dialog.querySelector('[data-reset-confirm]').disabled}:null,
    terminal:terminalNotice?{hidden:terminalNotice.hidden,title:terminalNodes?.[0].textContent,subtitle:terminalNodes?.[1].textContent,
        reloadLabel:terminalNodes?.[2].textContent,focus:focusedNode===terminalNodes?.[2],noticeOutside:terminalNotice.parent===body,
        dialogOutside:dialog?.parent===body,uiInert:uiContainer.inert,mapInert:mapHost.inert}:null,
    inputWrites,registeredMapInputs:mapListeners.length,suppress:vars.suppressSave,importerDisabled:!!importer.disabled,
    journeyFitStatus:planner.querySelector('[data-journey-fit-state]').textContent
}));
