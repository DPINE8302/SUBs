import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const root=resolve(process.argv[2]);
const search=process.argv[3];
const oldWindow=globalThis.window,oldLocation=globalThis.location;
globalThis.window={location:{search},localStorage:{getItem:()=>null,setItem(){}}};globalThis.location=window.location;
const load=n=>import(pathToFileURL(root+'/'+n+'.ts').href);
const saves=await load('scenario-storage'),city=await load('city-profile'),nyc=await load('nyc-corridor'),
    blue=await load('blue-corridor'),finance=await load('career-finance'),progress=await load('first-service'),
    manual=await load('save-shortcut'),layer=await load('layers-focus'),fare=await load('fare-policy'),construction=await load('career-stop-command');
if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
if(oldLocation===undefined)delete globalThis.location;else globalThis.location=oldLocation;
const ts=createRequire(root+'/package.json')('typescript');
const read=n=>readFileSync(resolve(root,n),'utf8'),source=read('index.tsx');
const tree=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const get=n=>{const fn=tree.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n);assert.ok(fn,n);return fn.getText(tree);};
const decl=n=>tree.statements.find(x=>ts.isVariableStatement(x)&&x.declarationList.declarations.some(d=>d.name.getText(tree)===n))?.getText(tree);
const storageListener=source.match(/window\.addEventListener\('storage', event => \{[\s\S]*?\n    \}\);/)?.[0];
assert.ok(storageListener,'actual shared-save listener');
const demoBinding=name=>{
    const binding=source.match(new RegExp('^    '+name+'\\.onclick\\s*=.*;','m'))?.[0];
    assert.ok(binding,name+' actual activation');
    return binding;
};
const demoOwner=source.match(/^    const runDemoFromBuild=[\s\S]*?^    \};/m)?.[0];
const withBlueprint=search.includes('fixture=blueprint');
const blueprint=withBlueprint?await load('blueprint-memory'):null;
const draftEditor=withBlueprint?await load('track-blueprint'):null;
const intro=read('first-dispatch.ts').replace(/^import .*$/gm,'').replace('export function installFirstDispatch','function installFirstDispatch');
const raw=ts.transpile([
    ...['RUSH_MODE','ARL_MODE','NYC_MODE','simulationProgress','BANGKOK_STARTER_SAVE_CONFLICT','demoCoordinates'].map(decl),
    ...['main','storeLayout','runManualSave','showStarterSaveReceipt','showBanner','initSimulationWorker','startNewYork','startBlueCorridor','startDemo','bangkokDemoBuildCost','turfDistance','formatLedger','canStartBlueCorridor','setPlaying','payForConstruction',
        'loadScenario','paintStationQueueHalos','replaceStationQueueObservation','currentStationQueues','updateSimulationNetwork','renderFirstService',
        'showPanel','draftOptionsOpen','updateDraftOptionsToggle'].map(get),
    ...(withBlueprint?['setMode','practicePinsAreDecorative','onMapClick','handleUndoPointClick','handleCancelDrawClick'].map(get):[]),
    intro,storageListener,
    demoOwner,demoBinding('demoButton'),demoBinding('expressDemoButton'),
    'globalThis.openBuild=()=>showPanel(true);',
    'globalThis.startup=main();globalThis.state=()=>({progress:simulationProgress,built:lines.features.length,stops:stations.features.length,playing:isPlaying,panelOpen,revision:simulationRevision,note:draftStatus.textContent,guard:draftWriteGuard?.revisionStatus()});',
].filter(Boolean).join('\n').replaceAll('import.meta.url',JSON.stringify(pathToFileURL(root+'/index.tsx').href)),{target:ts.ScriptTarget.ES2022});
async function run(mode){
    const ledger=new Map(),writes=[],worker=[],mounts=[],focusCalls=[],storageEvents=new Map(),timers=[];
    const peer=JSON.stringify({version:2,savedAt:1,layout:{lines:[],stations:[]},progress:{simTime:25240,budget:4e9}});
    const late=['late-peer','late-event','dismissed'].includes(mode);
    const demo=mode.startsWith('demo-')?mode.slice(5):null;
    if(demo==='raced')ledger.set(saves.DRAFT_KEY,JSON.stringify({version:2,savedAt:1,layout:{lines:[],stations:[]},progress:{simTime:25200,budget:5e9}}));
    let quota=['persistent','transient','focused','saved-peer'].includes(mode)||late||
        ['persistent','transient','focused','manual-draft','manual-later-peer'].includes(demo),active=null,doc;
    let startupDenied=mode.startsWith('startup-recovered')||demo==='guardless';
    const reads=[];
    const store={getItem:k=>{
        reads.push(k);
        if(startupDenied&&k===saves.DRAFT_KEY)throw new DOMException('Synthetic startup read denied','SecurityError');
        return ledger.get(k)??null;
    },setItem(k,v){
        writes.push({key:k,failed:quota});if(quota)throw new DOMException('Synthetic quota exceeded','QuotaExceededError');ledger.set(k,v);
    }};
    class El{
        constructor(name){
            this.name=name;this.dataset={};this.attrs={};this.style={};this.nodes=new Map();
            this.hidden=false;this.inert=false;this.textContent='';this.textWrites=0;
            this.classList={
                contains:k=>(this.className??'').split(' ').includes(k),toggle(){},
                add:k=>{this.className=(this.className??'')+' '+k;},
                replace:(a,b)=>{this.className=this.className.split(' ').map(k=>k===a?b:k).join(' ');},
            };
        }
        get ownerDocument(){return doc;}
        get isConnected(){return !this.parent||this.parent.nodes.get(this.name)===this&&this.parent.isConnected;}
        set textContent(value){this.text=value;this.textWrites=(this.textWrites??0)+1;}
        get textContent(){return this.text;}
        getAttribute(key){return this.attrs[key]??null;}
        setAttribute(key,val){this.attrs[key]=val;}
        before(node){
            const p=this.parent;if(!p||node===this)return;
            node.remove();node.parent=p;
            const ordered=new Map();
            for(const [k,child] of p.nodes){if(child===this)ordered.set(node.name,node);ordered.set(k,child);}
            p.nodes=ordered;
        }
        removeAttribute(k){delete this.attrs[k];}
        focus(){active=this;focusCalls.push(this.name);}
        contains(node){return this===node||[...this.nodes.values()].some(n=>n.contains(node));}
        child(key,name=key){const n=new El(name);n.parent=this;this.nodes.set(key,n);return n;}
        append(...nodes){for(const n of nodes){n.parent=this;this.nodes.set(n.name,n);if(n.id)mounts.push(n.id);}}
        remove(){if(this.parent)this.parent.nodes.delete(this.name);}
        findId(id){return this.id===id?this:[...this.nodes.values()].map(n=>n.findId(id)).find(Boolean)??null;}
        querySelector(key){return this.nodes.get(key)??[...this.nodes.values()].map(n=>n.querySelector(key)).find(Boolean)??null;}
        scrollTo(){}
        get visible(){return !this.hidden&&!this.inert&&(!this.parent||this.parent.visible);}
        set innerHTML(markup){
            if(!markup.includes('data-briefing'))return;
            const workflow=this.child('[data-workflow-stage]');
            workflow.dataset.workflowContext='intro';
            for(const k of ['stations','track','line'])workflow.child('[data-stage="'+k+'"]');
            workflow.child('[data-workflow-prompt]');
            const briefing=this.child('[data-briefing]'),display=this.child('[data-dispatch]');
            for(const k of ['[data-commission]','[data-manual]','#first-briefing-status'])briefing.child(k);
            for(const k of ['[data-dispatch-title]','[data-dispatch-save]','[data-dispatch-detail]','[data-dispatch-line]','progress','[data-next]','[data-inspect]'])display.child(k);
            this.child('[data-dismiss]');
        }
    }
    class Worker{
        constructor(){worker.push(this);this.posts=[];}
        postMessage(m){
            this.posts.push(structuredClone(m));
            // Simulate a peer write immediately after the legitimate starter preflight.
            if((mode==='raced'||demo==='raced')&&m.type==='BUILD_INFRASTRUCTURE')ledger.set(saves.DRAFT_KEY,peer);
        }
    }
    const rootUI=new El('ui'),inspector=rootUI.child('#inspector'),footer=inspector.child('#draft-status'),
        primary=inspector.child('#primary'),modeHint=inspector.child('#mode'),blueCorridorError=inspector.child('#bkk-error');
    const missionMarkup=inspector.child('.mission-card');
    for(const k of ['[data-first-step]','.mission-kicker','.mission-title','.mission-detail','progress'])missionMarkup.child(k);
    rootUI.dataset={tool:'none',panel:'map',network:'no',mapReady:'true'};
    inspector.hidden=true;inspector.inert=true;
    primary.disabled=false;
    const noop=()=>{};
    doc={createElement:tag=>new El(tag),querySelector:key=>key==='.right-panel'?inspector:null,
        getElementById:id=>rootUI.findId(id)??(withBlueprint&&id==='construction-options'?new El(id):null),get activeElement(){return active;}};
    const ctx={...saves,...nyc,...blue,...progress,...manual,...layer,...fare,...construction,pendingCareerStop:undefined,pendingCareerTrack:undefined,CAREER_RULES:finance.CAREER_RULES,
        ACTIVE_CITY:city.ACTIVE_CITY,Worker,URL,URLSearchParams,window:{addEventListener:(event,fn)=>storageEvents.set(event,fn)},DRAFT_KEY:saves.DRAFT_KEY,
        localStorage:store,location:{search},uiContainer:rootUI,leftPanelContainer:inspector,draftStatus:footer,
        map:{getSource:()=>true,setFeatureState:noop,fitBounds:noop},maplibregl:{LngLatBounds:class {extend(){}}},
        document:doc,MutationObserver:class{observe(){}},
        mode:'none',panelOpen:false,leftPanelMode:'construction',lines:{features:[]},stations:{features:[]},simulationRevision:0,
        simulationWorker:null,setTimeout:fn=>timers.push(fn),pendingSandboxFare:undefined,setLeftPanelMode:noop,drawingLinePoints:[],blueprintMemory:{summary:null},nycDemandState:'ready',nycFirstServiceAccess:undefined,nycFirstServiceJobs:undefined,lastSavedTimestamp:0,lastProgressSave:0,savedMinute:-1,suppressSave:false,
        draftWriteGuard:undefined,modeHint,blueCorridorError,stationService:null,selectedStationId:null,hoveredStationId:null,selectedLineId:null,
        stationQueueObservation:null,inspectorWatch:'',rushStarted:false,completedSessionTrips:0,missionSignature:null,isPlaying:false,
        nextLineId:1,nextStationId:1,estimateFare:null,pendingFareReset:undefined,catchmentDemand:{stops:0,attempts:0,rail:0,source:"loading"},inspectorWatch:'',emptyFareComparison:noop,practiceMarkers:[],mapActions:null,constructionBtn:null,plannerBtn:null,analyticsBtn:null,
        demoButton:primary,blueCorridorCard:null,expressDemoButton:inspector.child('#express-demo'),missionMarkup,practiceButton:new El('practice'),dispatchGuide:null,
        SchematicMap:class {},STARTER_LOCAL_TRAINS:2,setMode(next){ctx.mode=next;},
        playBtn:new El('Run'),pauseBtn:new El('Pause'),
        updateProgressDisplay:noop,updateDataSource:noop,
        clearStationService:()=>false,invalidateTrip:noop,watchInspector:noop,refreshTrackSpeeds:noop,refreshSix:noop,removePracticeSites:noop,
        renderRush:noop,renderArl:noop,fitCityCorridor:noop,startSchematic:noop,initMap:async()=>{},updateRidershipVisibility:noop,closeMapLayers:noop,
        offerEditionMigration:noop,addProgressReset:noop,matchMedia:q=>q==='(max-width:700px)',
        updateDrawingUIState(){rootUI.dataset.network=ctx.lines.features.length?'yes':'no';if(ctx.stations.features.length)rootUI.dataset.hasStops='yes';},
        renderUI(){
            ctx.dispatchGuide=vm.runInContext(
                "installFirstDispatch({parent:uiContainer,place:{code:NYC_MODE?'NYC':'BKK',title:'Starter',prompt:'Build line',badge:'L',origin:'A',destination:'B'},primary:demoButton,cost:'$100M',preview:()=>{},buildStarter:NYC_MODE?startNewYork:startBlueCorridor,loading:()=>'',act:()=>{}})",ctx);
            ctx.renderFirstService();
        },
    };
    if(withBlueprint)Object.assign(ctx,{
        blueprintMemory:new blueprint.BlueprintMemory(),blueprintCard:inspector.child('#held-blueprint'),editTrackDraft:draftEditor.editTrackDraft,
        draftUndo:[],draftRedo:[],moveDraftHandle:-1,trackAnchorCue:undefined,costDisplay:null,pendingDemandTap:null,
        buildTrackBtn:new El('Track'),buildStationBtn:new El('Place station'),deleteBtn:new El('Remove'),
        clearTrackAnchorCue:noop,clearStationHover:noop,startNycConstructionSurvey:noop,nearestBuildStation:()=>undefined,
        refreshDraftEditor:noop,renderBlueprintMemory:noop,showErrorBanner:noop,
        matchMedia:q=>({matches:q==='(min-width:901px)'}),
        map:{...ctx.map,getLayer:()=>true,getCanvas:()=>({style:{}})},
    });
    if(withBlueprint)ctx.blueprintCard.child('[data-blueprint-resume]');
    vm.createContext(ctx);
    vm.runInContext(raw,ctx);
    await ctx.startup;
    if(withBlueprint){
        const draft=()=>JSON.parse(JSON.stringify({points:ctx.drawingLinePoints,undo:ctx.draftUndo,redo:ctx.draftRedo}));
        ctx.openBuild();ctx.setMode('draw-track');
        assert.equal(ctx.state().panelOpen,true,'desktop Build remains open while drawing');
        const points=city.ACTIVE_CITY==='bangkok'?[[100.5,13.74],[100.505,13.746],[100.511,13.75]]:[[-74.001,40.738],[-73.995,40.739],[-73.988,40.734]];
        for(const [lng,lat] of points)ctx.onMapClick({lngLat:{lng,lat},point:{x:105,y:160}});
        ctx.handleUndoPointClick();
        const before=draft();
        assert.deepEqual(before,{points:points.slice(0,2),undo:[[],points.slice(0,1)],redo:[points]});
        if(mode==='cancel'){
            ctx.handleCancelDrawClick();
            assert.equal(ctx.blueprintMemory.summary,null);
            assert.deepEqual(draft(),{points:[],undo:[],redo:[]});
            assert.equal(writes.length,0);
            return {mode};
        }
        if(mode==='parked'||mode==='blue'){
            ctx.setMode('none','workspace');
            if(mode==='parked'){
                ctx.setMode('draw-track'); // Track offers Resume; it does not open a competing draft.
                assert.equal(active,ctx.blueprintCard.querySelector('[data-blueprint-resume]'));
            }
            assert.equal(ctx.mode,'none');
            assert.deepEqual(ctx.blueprintMemory.summary,{points:2,canUndo:true,canRedo:true});
        }
        if(mode==='refused')ledger.set(saves.DRAFT_KEY,peer);
        const button=search.includes('variant=express')?ctx.expressDemoButton:ctx.demoButton;
        assert.equal(button.visible,true);
        if(mode==='blue')assert.equal(ctx.startBlueCorridor().built,true);
        else button.onclick({currentTarget:button,detail:1,isTrusted:true});
        const commands=worker[0].posts.filter(m=>['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START'].includes(m.type));
        if(mode==='refused'){
            assert.equal(ctx.mode,'draw-track');
            assert.deepEqual(draft(),before);
            assert.deepEqual(commands,[]);
            assert.equal(ledger.get(saves.DRAFT_KEY),peer);
            assert.equal(writes.length,0);
            return {mode};
        }
        const after=ctx.state();
        assert.equal(after.playing,true);
        assert.equal(ctx.mode,'none');
        assert.deepEqual(ctx.blueprintMemory.summary,{points:2,canUndo:true,canRedo:true});
        assert.deepEqual(commands.map(m=>m.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
        const cost=city.ACTIVE_CITY==='new-york'?nyc.NYC_CORRIDOR_COST:mode==='blue'?blue.BLUE_CORRIDOR_COST:ctx.bangkokDemoBuildCost();
        assert.equal(commands[1].payload.cost,cost);
        const saved=saves.loadDraft(store);
        assert.equal(saved.progress.budget,5e9-cost);
        assert.equal(saved.layout.lines.length,after.built);
        assert.equal(saved.layout.stations.length,after.stops);
        assert.equal(writes.length,1);
        ctx.openBuild();ctx.setMode('draw-track','resume');
        assert.equal(ctx.mode,'draw-track');
        assert.deepEqual(draft(),before);
        assert.equal(ctx.blueprintMemory.summary,null);
        assert.equal(writes.length,1);
        assert.equal(worker[0].posts.filter(m=>m.type==='BUILD_INFRASTRUCTURE').length,1);
        return {mode,cost,stops:after.stops};
    }
    if(mode==='skipped')ctx.suppressSave=true;
    const brief=rootUI.querySelector('section'),start=brief.querySelector('[data-commission]');
    const title=brief.querySelector('[data-dispatch-title]');
    const receipt=()=>doc.getElementById('metro-starter-save');
    const receiptText=()=>receipt()?.querySelector('span').textContent??null;
    if(demo){
        if(startupDenied){
            assert.equal(ctx.state().guard,undefined);
            startupDenied=false;
        }
        const button=search.includes('variant=express')?ctx.expressDemoButton:ctx.demoButton;
        ctx.openBuild();
        assert.equal(button.visible,true);
        let old=null,oldDismiss=null,oldText='';
        const manualNotice=()=>doc.getElementById('metro-manual-save');
        if(demo.startsWith('older-')){
            if(demo==='older-detail')ctx.blueprintMemory.summary={points:2};
            if(demo==='older-two'){
                quota=true;
                ctx.showStarterSaveReceipt('unavailable');
            }
            ctx.runManualSave();
            old=manualNotice();oldDismiss=old.querySelector('button');oldText=old.querySelector('span').textContent;
            assert.equal(timers.length,1);
            if(demo==='older-detail')assert.match(oldText,/Unfinished drawing was not saved/);
            oldDismiss.focus();quota=true;
        }else button.focus();
        const before=ctx.state(),postedAt=worker[0].posts.length,wroteAt=writes.length;
        button.onclick({detail:1,isTrusted:true,currentTarget:button});
        const after=ctx.state();
        const posts=worker[0].posts.slice(postedAt).filter(m=>['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START'].includes(m.type));
        const demoCost=100_296_720.30799754;
        assert.equal(after.playing,true);
        assert.equal(after.stops,3);assert.equal(after.built,2);
        assert.equal(after.progress.simTime,before.progress.simTime);
        assert.equal(after.progress.budget,before.progress.budget-demoCost);
        assert.deepEqual(posts.map(m=>m.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
        assert.equal(posts[1].payload.cost,demoCost);
        assert.equal(inspector.visible,false);assert.equal(rootUI.querySelector('section').visible,false);
        const first=receipt();
        const text=receiptText(),mayWrite=demo!=='raced'&&demo!=='guardless';
        assert.equal(writes.length-wroteAt,Number(mayWrite));
        if(demo==='healthy'){
            assert.equal(first,null);
        }else{
            assert.equal(first?.dataset.demoSaveReceipt,'pending');
            assert.equal(first.attrs.role,'status');
            assert.equal(first.visible,true);
            assert.match(text,/built, but it was not saved/);
            assert.equal(manualNotice(),null);
            if(demo==='raced')assert.match(text,/Another tab changed this save/);
            else if(demo==='guardless'){
                assert.match(text,/This tab can’t save.*Export tracks and stations before reloading/);
                assert.doesNotMatch(text,/Use Save now/);
            }else assert.match(text,/Use Save now in Build/);
        }
        if(old){
            assert.strictEqual(first,old);
            assert.strictEqual(first.querySelector('button'),oldDismiss);
            assert.strictEqual(active,oldDismiss);
            assert.equal(text.includes('Earlier Save now: '),demo==='older-detail');
            if(demo==='older-detail')assert.ok(text.includes(oldText));
            timers[0]();
            assert.strictEqual(receipt(),old,'previous manual timer cannot retire the promoted notice');
        }
        const checkpoint=revision=>worker[0].onmessage({data:{type:'CHECKPOINT',payload:{revision,progress:after.progress,reason:'build'}}});
        checkpoint(after.revision-1);
        assert.equal(receiptText(),text);
        if(demo==='focused'||demo==='manual-draft'||demo==='manual-later-peer')first.querySelector('button').focus();
        if(['focused','transient','manual-draft','manual-later-peer'].includes(demo))quota=false;
        if(demo!=='healthy'){
            if(demo==='manual-draft'){
                ctx.blueprintMemory.summary={points:2};
                ctx.pendingSandboxFare={owner:ctx.simulationWorker,revision:after.revision,choices:[60]};
            }
            if(!['transient','focused','manual-later-peer'].includes(demo))ctx.runManualSave();
            assert.equal(manualNotice(),null);
            if(demo==='manual-draft'){
                assert.match(receiptText(),/Unfinished drawing was not saved/);
                assert.match(receiptText(),/selected \$0\.60 fare is still pending/);
                assert.strictEqual(active,first.querySelector('button'));
            }else assert.equal(receiptText(),text);
        }
        checkpoint(after.revision);
        if(demo==='transient'||demo==='healthy'){
            assert.equal(receipt(),null);
            assert.equal(JSON.parse(ledger.get(saves.DRAFT_KEY)).progress.budget,after.progress.budget);
        }else if(demo==='focused'||demo==='manual-draft'||demo==='manual-later-peer'){
            assert.strictEqual(receipt(),first);
            assert.equal(first.dataset.demoSaveReceipt,'resolved');
            assert.strictEqual(active,first.querySelector('button'));
            assert.match(receiptText(),demo==='manual-draft'?/Unfinished drawing was not saved/:/Demo layout saved on this device/);
            if(demo==='manual-later-peer'){
                const saved=JSON.parse(ledger.get(saves.DRAFT_KEY));
                const afterPeer=JSON.stringify({...saved,progress:{...saved.progress,budget:saved.progress.budget+0.01}});
                ledger.set(saves.DRAFT_KEY,afterPeer);
                const earlierWrites=writes.length;
                ctx.runManualSave();
                checkpoint(after.revision);
                assert.equal(writes.length,earlierWrites);
                assert.equal(ledger.get(saves.DRAFT_KEY),afterPeer);
                assert.equal(manualNotice(),null);
                assert.strictEqual(receipt(),first);
                assert.strictEqual(active,first.querySelector('button'));
                assert.match(receiptText(),/Save stopped: this mode’s save changed in another tab/);
                assert.doesNotMatch(receiptText(),/demo was built, but it was not saved/);
            }
        }else if(demo==='raced'){
            assert.equal(ledger.get(saves.DRAFT_KEY),peer);
            assert.equal(writes.length,wroteAt);
        }else assert.equal(receiptText(),text);
        if(demo==='persistent'||demo==='guardless')assert.equal(ledger.has(saves.DRAFT_KEY),false);
        assert.ok(writes.every(w=>w.key===saves.DRAFT_KEY));
        return {mode,receipt:text,final:receiptText(),writeAttempts:writes.length-wroteAt};
    }
    if(startupDenied){
        const initial=ctx.state();
        assert.equal(initial.guard,undefined);
        assert.match(initial.note,/This tab won’t save/);
        const other=saves.CAREER_MODE?saves.SANDBOX_DRAFT_KEY:'unrelated-mode';
        const peerText=JSON.stringify({
            version:2,savedAt:1000,layout:blue.blueCorridorLayout(),progress:{simTime:25200,budget:3e9},
        });
        ledger.set(other,peerText);
        if(mode==='startup-recovered-existing')ledger.set(saves.DRAFT_KEY,peerText);
        startupDenied=false;
        reads.length=0;
        start.focus();start.onclick();
        const after=ctx.state();
        assert.equal(after.guard,undefined);
        assert.equal(ledger.get(other),peerText);
        assert.ok(!reads.includes(other));
        assert.deepEqual(writes,[]);
        const commands=worker[0].posts.filter(m=>['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START'].includes(m.type)).map(m=>m.type);
        if(mode==='startup-recovered-existing'){
            assert.ok(saves.CAREER_MODE&&city.ACTIVE_CITY==='bangkok');
            assert.equal(saves.DRAFT_KEY,'metro-atlas.bangkok.career.v1');
            assert.equal(after.stops,0);
            assert.equal(after.built,0);
            assert.equal(after.progress.budget,initial.progress.budget);
            assert.equal(after.playing,false);
            assert.equal(active,start);
            assert.deepEqual(commands,[]);
            assert.equal(ledger.get(saves.DRAFT_KEY),peerText);
            assert.equal(receipt(),null);
            const message='A layout is already saved for this mode. Reload to restore it. It has not been replaced.';
            assert.equal(blueCorridorError.textContent,message);
            assert.equal(brief.querySelector('#first-briefing-status').textContent,message);
            return {mode,slot:saves.DRAFT_KEY,notice:message,writeAttempts:writes.length,commands};
        }
        assert.equal(after.playing,true);
        assert.equal(after.stops,6);
        assert.equal(active,title);
        assert.deepEqual(commands,['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
        const label=receipt().querySelector('span');
        const message='The starter was built, but it was not saved. This tab can’t save. Export tracks and stations before reloading.';
        assert.equal(label.textContent,message);
        assert.equal(receipt().attrs.role,'status');
        ctx.runManualSave();
        assert.match(doc.getElementById('metro-manual-save').querySelector('span').textContent,/Save failed/);
        worker[0].onmessage({data:{type:'CHECKPOINT',payload:{revision:after.revision,progress:after.progress,reason:'build'}}});
        assert.equal(active,title);
        assert.equal(label.textContent,message);
        assert.equal(label.textWrites,1);
        assert.equal(mounts.filter(id=>id==='metro-starter-save').length,1);
        assert.equal(ledger.has(saves.DRAFT_KEY),false);
        assert.deepEqual(writes,[]);
        return {mode,slot:saves.DRAFT_KEY,notice:message,writeAttempts:writes.length,commands};
    }
    assert.equal(ctx.state().guard,'current');assert.equal(writes.length,0);
    start.focus();start.onclick();
    const after=ctx.state();
    assert.equal(after.playing,true);assert.equal(after.stops,6);assert.equal(inspector.visible,false);
    assert.equal(title.visible,true);assert.match(title.textContent,/running|service/i);
    assert.equal(active,title);assert.deepEqual(focusCalls,['[data-commission]','[data-dispatch-title]']);
    const initialReceipt=receiptText(),initialLabel=receipt()?.querySelector('span');
    const failed=['persistent','transient','focused','raced','saved-peer'].includes(mode)||late;
    assert.equal(!!receipt(),failed);
    if(failed){
        assert.match(initialReceipt,/built, but it was not saved/);
        assert.equal(receipt().attrs.role,'status');assert.equal(receipt().visible,true);
        assert.equal(receipt().querySelector('button').attrs['aria-label'],'Dismiss notice');
        assert.equal(writes.length,mode==='raced'?0:1);
        if(mode==='raced'){
            assert.match(initialReceipt,/Another tab changed this save/);
            assert.doesNotMatch(initialReceipt,/Save now/);
        }else{
            assert.match(initialReceipt,/Save now in Build or export tracks and stations/);
            assert.doesNotMatch(initialReceipt,/Another tab/);
        }
    }
    const owned=['focused','saved-peer','late-peer','late-event'].includes(mode);
    const expectedFocus=owned?receipt().querySelector('button'):title;
    if(owned)expectedFocus.focus();
    if(['transient','focused','saved-peer'].includes(mode)||late)quota=false;
    const revision=after.revision;
    const callback=r=>worker[0].onmessage({data:{type:'CHECKPOINT',payload:{revision:r,progress:after.progress,reason:'build'}}});
    callback(revision-1);
    assert.equal(receiptText(),initialReceipt,'outdated Worker checkpoint must not clear or replace the receipt');
    if(late){
        ledger.set(saves.DRAFT_KEY,peer);
        if(mode==='late-event'){
            storageEvents.get('storage')({key:'other-mode'});
            assert.equal(receiptText(),initialReceipt,'unrelated storage event must not change notice');
            storageEvents.get('storage')({key:saves.DRAFT_KEY});
            assert.match(receiptText(),/Another tab changed this save/);
            assert.equal(receipt().querySelector('button'),expectedFocus);
        }
        if(mode==='dismissed')receipt().querySelector('button').onclick();
    }
    callback(revision);callback(revision);
    assert.equal(active,expectedFocus);
    assert.equal(focusCalls.length,owned?3:2);
    assert.equal(mounts.filter(id=>id==='metro-starter-save').length,Number(failed));
    assert.equal(ledger.size,late||mode==='raced'||['healthy','transient','focused','saved-peer'].includes(mode)?1:0);
    assert.ok(writes.every(w=>w.key===saves.DRAFT_KEY));
    const finalText=receiptText(),final=ctx.state();
    if(initialLabel)assert.equal(initialLabel.textWrites,['late-peer','late-event','focused','saved-peer'].includes(mode)?2:1);
    if(mode==='persistent'||mode==='raced')assert.equal(finalText,initialReceipt);
    else if(mode==='focused'||mode==='saved-peer'){
        assert.equal(finalText,'Starter saved on this device.');
        assert.equal(receipt().classList.contains('error-banner'),false);
        assert.equal(receipt().classList.contains('info-banner'),true);
        assert.equal(receipt().querySelector('button'),expectedFocus);
    }else if(late&&mode!=='dismissed'){
        assert.match(finalText,/Another tab changed this save/);
        assert.doesNotMatch(finalText,/Save now/);
        assert.equal(receipt().querySelector('button'),expectedFocus);
        assert.match(final.note,/changed in another tab/);
    }else assert.equal(finalText,null);
    if(mode==='raced'||late)assert.equal(ledger.get(saves.DRAFT_KEY),peer);
    const expectedSaved=['healthy','transient','focused','saved-peer'].includes(mode);
    if(expectedSaved){
        const saved=JSON.parse(ledger.get(saves.DRAFT_KEY));
        assert.equal(saved.layout.lines.length,1);assert.equal(saved.layout.stations.length,6);
        assert.equal(saved.progress.budget,after.progress.budget);
        assert.match(final.note,/saved on this device/);
    }
    if(mode==='saved-peer'){
        ledger.set(saves.DRAFT_KEY,peer);
        storageEvents.get('storage')({key:saves.DRAFT_KEY});
        callback(revision);
        assert.equal(ledger.get(saves.DRAFT_KEY),peer);
        assert.equal(receiptText(),finalText,'a completed saved receipt must not be rewritten as unsaved');
        assert.equal(active,expectedFocus);
    }
    assert.equal(writes.length,late?1:['persistent','transient','focused','saved-peer','healthy'].includes(mode)?3:0);
    const commands=worker[0].posts.filter(m=>['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START'].includes(m.type)).map(m=>m.type);
    assert.deepEqual(commands,['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
    return {mode,play:after.playing,stops:after.stops,cost:worker[0].posts.find(m=>m.type==='BUILD_INFRASTRUCTURE').payload.cost,
        saved:expectedSaved,writeAttempts:writes.length,receipt:initialReceipt,lastReceipt:finalText,focus:active.name,mounts,commands,slot:saves.DRAFT_KEY};
}
const result=[];
if(withBlueprint){
    for(const mode of ['active','parked','refused','cancel',...(city.ACTIVE_CITY==='bangkok'?['blue']:[])])result.push(await run(mode));
}else if(search.includes('fixture=demo')){
    for(const mode of ['healthy','persistent','transient','focused','raced','guardless','older-basic','older-detail','older-two','manual-draft','manual-later-peer'])
        result.push(await run('demo-'+mode));
}else if(search.includes('fixture=recovered')){
    result.push(await run('startup-recovered'));
    if(saves.CAREER_MODE&&city.ACTIVE_CITY==='bangkok')result.push(await run('startup-recovered-existing'));
}else for(const mode of ['healthy','persistent','transient','focused','raced','skipped','late-peer','late-event','dismissed','saved-peer'])result.push(await run(mode));
console.log(JSON.stringify({city:city.ACTIVE_CITY,scope:'actual first-dispatch, app persistence and checkpoint handlers; synthetic DOM, browser store and Worker event delivery',result},null,2));
