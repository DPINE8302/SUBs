import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {ARL_START,ARL_DRAIN_END,emptyArlScore} from '../arl-cohort.ts';
import {ARL_BASE_BUDGET,arlCorridorLayout} from '../arl-corridor.ts';
import {connectedTrackCount} from '../first-service.ts';
import {departureInterval,fleetSize} from '../service-fleet.ts';
import {visibleLayerControl} from '../layers-focus.ts';
import maplibregl from 'maplibre-gl';
import {CityCamera,fitGroundBox,fitGroundPoints} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {captureMapView,sameHandoffCamera,schematicScaleForZoom,streetZoomForScale} from '../map-handoff.ts';
import {corridorMetrics,trackPath,speedPath} from '../city-track-render.ts';
import {serviceFitInsets} from '../service-fit.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(source).importedFiles){
 if(!fileName.startsWith('.'))continue;
 const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
 deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true);
const fns=['createArlPanel','renderArl','prepareArl','setPlaying','setPlayingFromHud','showPanel','setLeftPanelMode',
 'fitCompactBangkokOpening','fitArlOpeningMap','revealArlOpeningAfterRun','resetArlCorridorFromHome','fitArlCorridor','rememberEndedArlTimetable'];
const renderer=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const part=(source,a,b)=>{
 const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);
 return source.slice(start,end);
};
const cameraCode=ts.transpile([
 'const HOME=CITY.center,clamp=(v,a,b)=>Math.min(Math.max(v,a),b);',
 part(renderer,'function segment(','export class SchematicMap'),
 'class SchematicMap {camera=new CityCamera();center=[...HOME];scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=0;bearing=0;',
 'states=new Map();speedParents=new Map();host=rendererHost;canvas=fixtureCanvas;source={data:lines};stationSource={data:stations};draws=0;draw(){this.draws++;}',
 'constructor(host){this.sourcesReady=arguments.length===0;}on(){}remove(){}setFeatureState(){}',
 'getCanvas(){return this.canvas;}getSource(id){return this.sourcesReady?(id==="stations"?this.stationSource:id==="lines"?this.source:undefined):undefined;}getLayer(id){return ["stations-points","lines-main"].includes(id)?{id}:null;}',
 'features(l){return l.id==="stations-points"?stations.features:lines.features;}',
 'moving(){};bindKeys(){',
 part(renderer,"        this.canvas.addEventListener('keydown',","        this.canvas.addEventListener('pointerup',end);"),
 '}',
 part(renderer,'    invalidateCapturedTap(){','    private relative('),
 part(renderer,'    private resetView(){','    setCityBuildings('),
 part(renderer,'    private changeZoom(','    focusJourney():'),
 part(renderer,'    hasPaddedFitViewport(','    addMarker('),
 '} globalThis.testSimpleScene=()=>new SchematicMap();',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const toolbarCode=ts.transpile(part(app,"    const cameraControls=document.createElement('div');",'    trackLegend=document.createElement(')+
 '\nglobalThis.toolbar={cameraMode,north};',{target:ts.ScriptTarget.ES2022});
const startupCode=ts.transpile([
 part(app,'function restoreRendererContext(){','type RendererReloadOwner='),
 'let pendingRendererReload;',
 part(app,'async function loadPublicBasemap(', 'function initSimulationWorker()'),
].join('\n'),{target:ts.ScriptTarget.ES2022});
const tickGuard=app.match(/} else if \(type === 'TICK'\) \{\s*(if \(payload\.revision !== simulationRevision\) return;)/)?.[1];
assert.ok(tickGuard);
const finishCode=ts.transpile('(function(payload,owner){'+tickGuard+app.slice(app.indexOf('            if(ARL_MODE&&payload.arl){'),
 app.indexOf('            if(RUSH_MODE&&payload.rush){'))+'})(payload,simulationWorker)',{target:ts.ScriptTarget.ES2022});
const setupTip='Before starting, set trains and departures in Service → Line 1. Changes mid-run affect that run. To compare from 07:00, finish and choose Replay same morning.';
const runCode=ts.transpile(ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&fns.includes(s.name?.text))
 .map(s=>s.getText()).join('\n')+'\n'+app.match(/    (?:(?:play|pause)Btn\.onclick = event => setPlayingFromHud|playBtn\.onblur =)[^\n]+/g).join('\n')+'\ncreateArlPanel();renderArl();',{target:ts.ScriptTarget.ES2022});

function exercise({width=320,initial='paused',detail=0,focused=true,connected=true,
    blur='body',transferOutside=false,targetDisabled=false,targetVisible=true,correctSource=true,trusted=true,hudPause,fromHud=false,hudResume,complete,geometry}={}){
 const board=arlCorridorLayout(6,300),received=[],commands=[],focusCalls=[];
 let timer,seed=429,last,restarting=false,finishing=false,completion;
 const math=Object.create(Math);
 math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const worker={postMessage(m){received.push(m.type);if(m.type==='TICK')last=structuredClone(m.payload);},
     setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
 vm.runInNewContext(workerCode,{self:worker,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
 const send=(type,payload)=>worker.onmessage({data:{type,payload}});
 const tick=n=>{for(let i=0;i<n;i++)timer();return last;};
 send('SET_CITY',{city:'bangkok'});
 send('SET_ARL',{enabled:true});
 send('RESTORE_PROGRESS',{simTime:ARL_START,budget:ARL_BASE_BUDGET});
 send('UPDATE_NETWORK',{...board,revision:1,persist:false});
 if(initial!=='fresh'){
    send('START');
    const step=tick(initial==='finished'?525:150);
    assert.equal(step.simTime,initial==='finished'?31500:27000);
    send('PAUSE');
 }
 let viewportWidth=width,height=geometry?.height??740;
 const safeSide=geometry?.safeSide??0,safeBottom=geometry?.safeBottom??0;
 let activeElement=null,cameraEvidence,homeAction,earlyMap,lateModal=false;
 const tiltWrites=[];
 const screenBox=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
 const cameraBox=()=>geometry?.covered?screenBox(0,0,viewportWidth,height):
    screenBox(viewportWidth-7-safeSide-(height<=500?92:44),57,viewportWidth-7-safeSide,57+(height<=500?92:188));
 const insetBox=selector=>({
    '.transit-dock':screenBox(safeSide,height-102-safeBottom,viewportWidth-safeSide,height-48-safeBottom),
    '.subway-masthead':screenBox(Math.max(7,safeSide),7,148,51),
    '.ap-utilities':screenBox(viewportWidth-180,7,viewportWidth-Math.max(7,safeSide),51),
 })[selector];
 const short=()=>viewportWidth>=540&&viewportWidth<=700&&height<=500;
 const frame=()=>short()&&!sheet.hidden?screenBox(Math.min(306,Math.max(246,viewportWidth*.44))+15,0,viewportWidth,height-102-safeBottom):
    screenBox(0,0,viewportWidth,height);
 const canvasEvents=new Map(),fixtureCanvas={id:'canvas',isConnected:true,closest:()=>null,
    get clientWidth(){return frame().width;},get clientHeight(){return frame().height;},getBoundingClientRect:frame,getClientRects:()=>[frame()],
    get ownerDocument(){return document;},addEventListener(type,fn){canvasEvents.set(type,fn);}};
 const rendererHost={ownerDocument:{defaultView:{matchMedia:()=>({matches:viewportWidth<=700}),getComputedStyle:()=>({visibility:'visible'})},
    getElementById:()=>({querySelector:()=>({getBoundingClientRect:cameraBox})})}};

 const document={body:{id:'body'},querySelector:selector=>geometry?.mask||lateModal&&selector.startsWith('dialog[open]')?{}:null,
 getElementById:id=>id==='atlas-camera-mode'?cx.toolbar?.cameraMode??null:id==='map'?{append(){}}:null,
 get activeElement(){return activeElement;},set activeElement(next){
    const old=activeElement;activeElement=next;if(old!==next)old?.onblur?.();
 }};
 const external={id:'external'};
 const {lines,stations}=connected?board:{lines:[],stations:[]};
 const sheet={hidden:false,inert:false,getBoundingClientRect:()=>geometry?.tallSheet?
    screenBox(0,50,viewportWidth,height):short()?screenBox(8,55,frame().left-15,height-107-safeBottom):
    viewportWidth<=700?screenBox(8,Math.max(60,height-107-safeBottom-385),viewportWidth-8,height-107-safeBottom):
    screenBox(16,65,335,height-110)};
 const history=new Map();
 const blurButton=button=>{
    if(document.activeElement!==button)return;
    if(blur==='body')document.activeElement=document.body;
    if(blur==='null')document.activeElement=null;
 };
 class Button{
    isConnected=true;
    constructor(id,display='block'){
        this.id=id;this.style={};
        let disabled=false;
        Object.defineProperty(this,'disabled',{get:()=>disabled,set:value=>{disabled=value;if(value)blurButton(this);}});
        Object.defineProperty(this.style,'display',{get:()=>display,set:value=>{
            display=value;
            if(value==='none')blurButton(this);
        }});
    }
    focus(options){focusCalls.push([this.id,options.preventScroll]);document.activeElement=this;}
    closest(){return this.id==='card'&&(sheet.hidden||sheet.inert)?sheet:null;}
    getClientRects(){return this.style.display==='none'?[]:[{}];}
 }
 const run=new Button('card'),hudRun=new Button('Run'),pause=new Button('Pause','none');
 pause.disabled=targetDisabled;hudRun.disabled=!!hudPause?.targetDisabled;
 Object.defineProperty(sheet,'inert',{get:()=>sheet.hidden,set(value){
    if(value&&document.activeElement===run){
        if(blur==='body')document.activeElement=document.body;
        if(blur==='null')document.activeElement=null;
    }
 }});
 document.createElement=tag=>{
    if(tag==='div')return {style:{},append(){},setAttribute(){},remove(){}};
    if(tag==='button'){
        const attrs=new Map();
        return {setAttribute(k,v){attrs.set(k,v);if(this.id==='atlas-camera-mode'&&k==='aria-pressed')tiltWrites.push([k,v]);},
            getAttribute:k=>attrs.get(k)??null,
            get textContent(){return this.label;},set textContent(value){this.label=value;if(this.id==='atlas-camera-mode')tiltWrites.push(['text',value]);}};
    }
    assert.equal(tag,'section');
    return {querySelector(key){
        if(key==='[data-arl-run]')return run;
        if(!history.has(key))history.set(key,{});
        return history.get(key);
    }};
 };
 const noop=()=>{},workspace={classList:{toggle:noop},setAttribute:noop,prepend:noop,scrollTop:0};
 sheet.querySelector=()=>null;
 const cx={document,map:undefined,arlCard:null,arlState:last?.arl??emptyArlScore(),isPlaying:false,
    lines:{features:lines},stations:{features:stations},panelOpen:true,leftPanelMode:'construction',leftPanelContainer:sheet,
    constructionPanel:workspace,journeyPlannerPanel:workspace,routeDetailsPanel:workspace,demandDetailsPanel:workspace,
    stationDetailsPanel:workspace,constructionBtn:workspace,analyticsBtn:workspace,plannerBtn:workspace,
    uiContainer:{dataset:{mapReady:'true'},querySelector:selector=>geometry&&insetBox(selector)?{getBoundingClientRect:()=>insetBox(selector)}:null},
    CityCamera,fitGroundBox,fitGroundPoints,CITY:CITY_PROFILES.bangkok,maplibregl,streetZoomForScale,schematicScaleForZoom,
    corridorMetrics,trackPath,speedPath,fixtureCanvas,rendererHost,captureMapView,sameHandoffCamera,serviceFitInsets,ordinaryResetComplete:false,
    arlMapOpened:false,pendingArlOpeningCamera:null,earlyArlRun:undefined,
    pendingMapView:null,selectedStationId:null,selectedLineId:null,
    playBtn:hudRun,pauseBtn:pause,RUSH_MODE:false,ARL_MODE:true,simulationRevision:1,arlHudPauseHandoff:false,connectedTrackCount,formatNumber:x=>x.toLocaleString('en-US'),
    ARL_START,ARL_DRAIN_END,endedArlTimetable:null,ARL_BASE_BUDGET,arlCorridorLayout,emptyArlScore,fleetSize,departureInterval,completedSessionTrips:0,
    simulationProgress:{simTime:last?.simTime??ARL_START,budget:last?.budget??ARL_BASE_BUDGET},
    matchMedia:q=>({matches:q==='(min-width:701px)'?viewportWidth>=701:q==='(max-width:700px)'?viewportWidth<=700:q==='(min-width:1100px)'?viewportWidth>=1100:false}),
    getComputedStyle:target=>({visibility:target.visibility==='hidden'?'hidden':target===pause&&(!targetVisible||restarting&&hudResume?.targetHidden)||target===hudRun&&hudPause?.targetHidden||target===run&&finishing&&complete?.targetHidden?'hidden':'visible'}),visibleLayerControl,
    clearStationService:noop,selectStationForInspection:noop,setSelectedLine:noop,mode:'none',watchInspector:noop,closeMapLayers:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
    renderFirstService(){if(transferOutside||hudPause?.transferOutside&&commands.includes('START')||restarting&&hudResume?.transferOutside||finishing&&complete?.transferOutside)document.activeElement=external;},renderRush:noop,renderRouteDetailsPanel:noop,
    setMode:noop,modeHint:null,updateProgressDisplay:noop,storeLayout:noop,cashflowDisplay:null,
    loadScenario(layout){
        if(geometry){cx.lines.features=layout.lines;cx.stations.features=layout.stations;}
        send('UPDATE_NETWORK',{...layout,revision:++cx.simulationRevision,persist:false});
    },
    simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
 };
 vm.createContext(cx);
 const original=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
 try{
    if(geometry)vm.runInContext(cameraCode,cx);
    vm.runInContext(runCode,cx);
    if(geometry){
        const scene=cx.testSimpleScene();scene.bindKeys();
        cx.map=geometry.street?{fitBounds(bounds,opts){this.lastFit={bounds,opts};}}:scene;
        if(geometry.restored){
            scene.setSceneView({center:[100.54,13.72],bearing:27,pitch:21});
            cx.pendingMapView=captureMapView(scene);
        }
        if(!geometry.early){
            cx.fitArlOpeningMap(cx.map);
            if(geometry.restored){scene.jumpTo(cx.pendingMapView);cx.pendingMapView=null;}
        }else{
            let release;
            class Street{
                handlers=new Map();getSource(){return undefined;}remove(){}
                on(type,fn){this.handlers.set(type,fn);}fire(type){this.handlers.get(type)?.();}
            }
            cx.map=undefined;cx.uiContainer.dataset.mapReady='false';cx.uiContainer.children=[];
            Object.assign(cx,{maplibregl:{...maplibregl,Map:Street},location:new URL('https://qa.invalid/?challenge=arl2018&map=street'),
                URL,URLSearchParams,AbortSignal,OPENFREEMAP_STYLE:'https://qa.invalid/public-map',NYC_MODE:false,mapGeneration:0,
                practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},mapModeButton:{},preferredBasemapLoaded:false,
                mapQueueSignature:'',streetRendererHost:undefined,trackAnchorCue:undefined,pendingFittedService:null,mapRidership:false,
                rememberRendererView:noop,rememberRetiringCanvasFocus:noop,stopNycBuildingViewport:noop,removePracticeSites:noop,
                onMapClick:noop,onMapMouseMove:noop,refreshSix:noop,handleLayerToggle:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,
                watchNycBuildingViewport:noop,updateDrawingUIState:noop,syncJourneyFitCapability:noop,restoreDrawnJourneyMap:noop,
                restoreReadyCanvasFocus:noop,syncRendererButton:noop,updateApiBanner:noop,setupMapLayers(){cx.map.sourcesReady=true;},
                showMapUnavailable(){throw Error('Unexpected unavailable Canvas in fixture');},
                setTimeout:()=>1,readMapSetting:k=>k==='mapStyleUrl'&&geometry.early.custom?'https://qa.invalid/custom':null,
                fetch:()=>new Promise(resolve=>{release=resolve;})});
            vm.runInContext(startupCode,cx);
            const initial=cx.initMap();
            assert.equal(Boolean(cx.map),!!geometry.early.custom);
            earlyMap=async()=>{
                if(release)release({ok:!!geometry.early.installed,
                    json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})});
                await initial;
                if(cx.map instanceof Street)cx.map.fire('webglcontextlost');
                assert.equal(cx.uiContainer.dataset.mapReady,'true');
            };
        }
        const initialArmed=!!cx.pendingArlOpeningCamera;
        if(geometry.pan)scene.setSceneView({center:[100.548,13.72],bearing:33,pitch:28});
        if(geometry.source)scene.source={};
        if(geometry.canvas)scene.canvas={...fixtureCanvas};
        if(geometry.revision)cx.simulationRevision++;
        if(geometry.layout)cx.lines.features=structuredClone(cx.lines.features);
        if(geometry.selection)cx.selectedStationId=1;
        if(geometry.renderer)cx.map=cx.testSimpleScene();
        if(geometry.suppress)cx.pendingArlOpeningCamera=null;
        if(geometry.noSetup)cx.showPanel(false);
        cameraEvidence={initialArmed,initialPose:captureMapView(cx.map??scene),beforeRect:frame(),beforeDraws:(cx.map??scene).draws,street:!!cx.map?.lastFit};
        if(!geometry.street)cameraEvidence.drawView=()=>{
            cx.map.syncCamera();
            const visible=point=>{
                const p=cx.map.project(point),margin=5,view=frame(),x=p.x+view.left,y=p.y+view.top;
                return x>=Math.max(view.left,safeSide)+margin&&x<=view.right-safeSide-margin&&y>=64&&
                  y<=Math.min(view.bottom,height-102-safeBottom)-margin&&
                  (x+margin<cameraBox().left||x-margin>cameraBox().right||y+margin<cameraBox().top||y-margin>cameraBox().bottom);
            };
            return {stops:cx.stations.features.filter(s=>visible(s.geometry.coordinates)).map(s=>s.id),
                vertices:cx.lines.features[0].geometry.coordinates.filter(visible).length};
        };
        if(cameraEvidence.drawView&&!geometry.early)cameraEvidence.before=cameraEvidence.drawView();
        if(geometry.home)homeAction=()=>{
            const action=geometry.home;
            if(action.resize)[viewportWidth,height]=action.resize;
            if(action.rotate)scene.setSceneView({center:[100.54,13.72],bearing:37,pitch:24});
            if(action.bearing)scene.setBearing(action.bearing);
            let status,toolbar;
            if(action.toolbar){
                vm.runInContext(toolbarCode,cx);
                const {cameraMode,north}=cx.toolbar;
                status=()=>[cameraMode.textContent,cameraMode.getAttribute('aria-pressed'),scene.getPitch()];
                const initial=status();if(!action.startFlat)cameraMode.onclick();const afterTilt=status();
                if(action.useNorth)north.onclick();
                toolbar={initial,afterTilt,afterOptionalNorth:status(),northBearing:scene.getBearing()};
                tiltWrites.length=0;
            }
            if(action.ordinary){cx.ARL_MODE=false;delete scene.onOwnedKeyboardHome;}
            if(action.staleSource)scene.source={data:cx.lines};
            if(action.staleStations)scene.stationSource={data:{...cx.stations}};
            if(action.unready)cx.uiContainer.dataset.mapReady='false';
            if(action.detached)fixtureCanvas.isConnected=false;
            if(action.open)cx.showPanel(true);
            if(action.terminalReset)cx.ordinaryResetComplete=true;
            if(action.visibility)fixtureCanvas.visibility='hidden';
            const before=captureMapView(cx.map),draws=cx.map.draws;
            const source=action.wrongTarget?external:fixtureCanvas;
            document.activeElement=action.foreign?external:fixtureCanvas;
            scene.tapFrame={id:'previous captured pointer'};scene.keyboardChangedSincePaint=false;
            let prevented=false;
            canvasEvents.get('keydown')({key:action.key??'Home',isTrusted:!action.synthetic,target:source,currentTarget:fixtureCanvas,
                altKey:!!action.alt,preventDefault(){prevented=true;}});
            cameraEvidence.home={before,after:captureMapView(cx.map),draws:cx.map.draws-draws,focus:document.activeElement.id,
                prevented,keyDirty:scene.keyboardChangedSincePaint,retainedTap:!!scene.tapFrame,revision:cx.simulationRevision,view:cameraEvidence.drawView()};
            if(toolbar){
                toolbar.afterHome=status();toolbar.writes=tiltWrites.slice();
                if(action.tiltAgain){cx.toolbar.cameraMode.onclick();toolbar.afterNextPress=status();}
                cameraEvidence.home.toolbar=toolbar;
            }
        };
    }
    const start=fromHud?hudRun:run;
    document.activeElement=focused?start:external;
    start.onclick({detail,isTrusted:trusted,currentTarget:correctSource?start:pause});
    if(earlyMap)return (async()=>{
        const started=commands.slice(),runFocus=document.activeElement?.id;
        assert.deepEqual(started,['START']);
        if(width<=700){assert.equal(sheet.hidden,true);assert.equal(sheet.inert,true);}
        const prior=tick(2);
        cx.simulationProgress.simTime=prior.simTime;cx.simulationProgress.budget=prior.budget;
        if(geometry.early.pause)pause.onclick({detail:0,isTrusted:true,currentTarget:pause});
        if(geometry.early.resume)hudRun.onclick({detail:0,isTrusted:true,currentTarget:hudRun});
        if(geometry.early.revision)cx.simulationRevision++;
        if(geometry.early.route)cx.lines.features=[structuredClone(cx.lines.features[0])];
        if(geometry.early.worker)cx.simulationWorker={...cx.simulationWorker};
        if(geometry.early.restore)cx.pendingMapView={center:[100.54,13.72],zoom:15,pitch:27,bearing:14};
        if(geometry.early.reopen)cx.showPanel(true);
        if(geometry.early.modal)lateModal=true;
        const afterActions=commands.slice(),active=document.activeElement;
        await earlyMap();
        assert.deepEqual(commands,afterActions,'readiness only changes the camera');
        assert.equal(document.activeElement,active);
        const after={...cameraEvidence.drawView(),pose:captureMapView(cx.map),draws:cx.map.draws};
        const next=cx.isPlaying?tick(1):prior;
        return {after,runFocus,prior,next,commands:afterActions,token:!!cx.earlyArlRun};
    })();
    if(cameraEvidence){
        cameraEvidence.runPose=captureMapView(cx.map);cameraEvidence.runRect=frame();
        cameraEvidence.runDraws=cx.map.draws;cameraEvidence.stillPending=!!cx.pendingArlOpeningCamera;
        if(cameraEvidence.drawView)cameraEvidence.during=cameraEvidence.drawView();
        if(homeAction&&!geometry.home.afterReplay)homeAction();
    }
    if(complete){
        assert.equal(cx.isPlaying,true);
        const prev=tick((31488-(last?.simTime??ARL_START))/12);
        assert.equal(prev.simTime,31488);
        cx.payload=prev;
        vm.runInContext(finishCode,cx);
        const reached=tick(1);
        assert.equal(reached.simTime,31500);
        assert.equal(reached.arl.done,true);
        assert.equal(timer,undefined,'the Worker stops before delivering its final packet');
        if(complete.latePause){
            const late=complete.latePause;
            if(late.focusHud)document.activeElement=pause;
            if(late.foreign)document.activeElement=external;
            pause.onclick({detail:late.pointer?1:0,isTrusted:!late.untrusted,currentTarget:pause});
            assert.equal(cx.isPlaying,false);
            if(late.blurReturn){document.activeElement=external;document.activeElement=hudRun;}
            if(late.stale){
                cx.payload={...reached,revision:0};
                vm.runInContext(finishCode,cx);
                assert.equal(hudRun.disabled,false);
                assert.equal(cx.arlState.done,false);
            }
        }
        const focusBefore=document.activeElement?.id;
        if(complete.external)document.activeElement=external;
        if(complete.targetDisabled)run.disabled=true;
        cx.payload=reached;
        finishing=true;
        vm.runInContext(finishCode,cx);
        assert.equal(timer,undefined);
        // Identical trailing completed data is accepted without moving focus twice.
        vm.runInContext(finishCode,cx);
        finishing=false;
        completion={focusBefore,focus:document.activeElement?.id??null,calls:[...focusCalls],runDisabled:hudRun.disabled,
           snapshot:reached.arl,clock:reached.simTime,budget:reached.budget,stage:history.get('[data-arl-stage]').textContent,button:run.textContent,sheet:sheet.hidden};
        if(complete.manualReplay){
            document.activeElement=run;
            run.onclick({detail:0,isTrusted:true,currentTarget:run});
            if(homeAction&&geometry.home.afterReplay)homeAction();
            if(complete.redeliverAfterReplay){
                cx.payload=reached;
                vm.runInContext(finishCode,cx);
                assert.equal(cx.arlState.done,false);
                assert.equal(cx.isPlaying,true);
            }
        }
    }
    if(hudPause){
        assert.equal(cx.isPlaying,true);
        tick(1);
        if(hudPause.focus==='external')document.activeElement=external;
        if(hudPause.focus==='hud')document.activeElement=pause;
        if(hudPause.terminal)cx.arlState={...last.arl,done:true};
        pause.onclick({detail:hudPause.detail??0,isTrusted:hudPause.trusted??true,currentTarget:hudPause.wrongSource?hudRun:pause});
        assert.equal(timer,undefined,'the real worker is paused');
        if(hudResume){
            restarting=true;
            if(hudResume.external)document.activeElement=external;
            if(hudResume.targetDisabled)pause.disabled=true;
            if(hudResume.refused)cx.lines.features=[];
            if(hudResume.terminal)cx.arlState={...last.arl,done:true};
            if(hudResume.direct)cx.setPlaying(true);
            else hudRun.onclick({detail:hudResume.detail??0,isTrusted:hudResume.trusted??true,currentTarget:hudResume.wrongSource?pause:hudRun});
        }
    }
 }finally{if(original===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=original;}
 const result=cx.isPlaying?tick(1):last;
 const tip=cx.arlCard.innerHTML.match(/<p class="mode-hint">([^<]+)<\/p>/)?.[1];
 return {tip,playing:cx.isPlaying,focus:document.activeElement?.id??null,sheet:sheet.hidden,focusCalls,commands,arrived:result?.arl.arrived,
    time:result?.simTime,budget:result?.budget,camera:cameraEvidence&&{...cameraEvidence,finalPose:captureMapView(cx.map)},button:run.textContent,pause:pause.style.display,hudRun:hudRun.style.display,hudRunDisabled:hudRun.disabled,completion};
}
test('owned compact historical Resume starts actual playback and hands focus to the visible HUD Pause',()=>{
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
   const r=exercise({width,blur});
   assert.equal(r.tip,setupTip);
   assert.equal(r.time,27012);
   assert.equal(r.arrived,566);
   assert.equal(r.playing,true);
   assert.deepEqual(r.commands,['START']);
   assert.equal(r.sheet,true);
   assert.equal(r.pause,'block');
   assert.equal(r.focus,'Pause');
   assert.deepEqual(r.focusCalls,[['Pause',true]]);
 }
 const fresh=exercise({width:320,initial:'fresh'});
 assert.equal(fresh.time,25212);
 assert.equal(fresh.focus,'Pause');
 assert.deepEqual(fresh.commands,['START']);
});
test('wide ARL and refused or unowned focus stays unchanged',()=>{
 for(const width of [701,768]){
    const wide=exercise({width});
    assert.equal(wide.sheet,false);
    assert.equal(wide.button,'Pause replay');
    assert.equal(wide.focus,'card');
    assert.deepEqual(wide.focusCalls,[]);
 }
 const refused=exercise({connected:false});
 assert.equal(refused.playing,false);
 assert.equal(refused.sheet,false);
 assert.equal(refused.focus,'card');
 assert.deepEqual(refused.commands,[]);
 for(const opts of [{detail:1},{focused:false},{transferOutside:true},{correctSource:false},{trusted:false},{targetDisabled:true},{targetVisible:false}]){
    const r=exercise(opts);
    assert.equal(r.time,27012);
    assert.deepEqual(r.commands,['START']);
    assert.deepEqual(r.focusCalls,[]);
    assert.equal(r.focus,opts.focused===false||opts.transferOutside?'external':'body');
 }
});
test('an owned compact Replay hands off only after restarting; wide and externally moved focus stay',()=>{
 const compact=exercise({initial:'finished'});
 assert.equal(compact.tip,setupTip);
 assert.equal(compact.time,25212);
 assert.equal(compact.focus,'Pause');
 assert.deepEqual(compact.commands,['SET_ARL','RESTORE_PROGRESS','START']);
 const wide=exercise({initial:'finished',width:768});
 assert.equal(wide.time,25212);
 assert.equal(wide.focus,'card');
 assert.deepEqual(wide.focusCalls,[]);
 const other=exercise({initial:'finished',transferOutside:true});
 assert.equal(other.time,25212);
 assert.equal(other.arrived,0);
 assert.deepEqual(other.commands,['SET_ARL','RESTORE_PROGRESS','START']);
 assert.equal(other.focus,'external');
 assert.deepEqual(other.focusCalls,[]);
});

test('a successful owned compact HUD Pause hands focus back to visible Run and stops the historical clock',()=>{
 for(const opt of [{width:320,initial:'paused',blur:'body'},{width:700,initial:'fresh',blur:'keep'},{width:390,initial:'paused',blur:'null'}]){
    const r=exercise({...opt,hudPause:{}});
    assert.equal(r.playing,false);
    assert.equal(r.pause,'none');
    assert.equal(r.hudRun,'block');
    assert.equal(r.sheet,true);
    assert.equal(r.time,opt.initial==='fresh'?25212:27012);
    assert.equal(r.arrived,opt.initial==='fresh'?0:566);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.equal(r.focus,'Run');
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
 }
});
test('historical HUD Pause does not steal focus after unowned, pointer, wide or unavailable activation',()=>{
 const routes=[
    [{focus:'external'},'external'],[{transferOutside:true},'external'],
    [{trusted:false},'body'],[{detail:1},'body'],[{wrongSource:true},'body'],
    [{targetDisabled:true},'body'],[{targetHidden:true},'body'],[{terminal:true},'body'],
 ];
 for(const [hudPause,focus] of routes){
    const r=exercise({hudPause});
    assert.equal(r.focus,focus);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.deepEqual(r.focusCalls,[['Pause',true]]);
 }
 const wide=exercise({width:768,hudPause:{focus:'hud'}});
 assert.equal(wide.focus,'body');
 assert.equal(wide.sheet,false);
 assert.deepEqual(wide.commands,['START','PAUSE']);
 assert.deepEqual(wide.focusCalls,[]);
});

test('owned compact HUD Run keeps focus on Pause for a fresh replay and a same-attempt resume',()=>{
 const fresh=exercise({initial:'fresh',fromHud:true,width:320});
 assert.equal(fresh.time,25212);
 assert.equal(fresh.arrived,0);
 assert.equal(fresh.sheet,true);
 assert.equal(fresh.focus,'Pause');
 assert.deepEqual(fresh.focusCalls,[['Pause',true]]);
 assert.deepEqual(fresh.commands,['START']);
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
    const resumed=exercise({width,blur,hudPause:{},hudResume:{}});
    assert.equal(resumed.time,27024);
    assert.equal(resumed.arrived,566);
    assert.equal(resumed.sheet,true);
    assert.equal(resumed.pause,'block');
    assert.equal(resumed.hudRun,'none');
    assert.equal(resumed.focus,'Pause');
    assert.deepEqual(resumed.focusCalls,[['Pause',true],['Run',true],['Pause',true]]);
    assert.deepEqual(resumed.commands,['START','PAUSE','START']);
 }
});
test('historical HUD Run keeps external focus and does not hand off if playback refuses or remains wide',()=>{
 const noFocus=[
    [{external:true},'external'],[{transferOutside:true},'external'],[{trusted:false},'body'],
    [{detail:1},'body'],[{wrongSource:true},'body'],[{direct:true},'body'],
    [{targetDisabled:true},'body'],[{targetHidden:true},'body'],
 ];
 for(const [hudResume,focus] of noFocus){
    const r=exercise({hudPause:{},hudResume});
    assert.equal(r.focus,focus);
    assert.equal(r.time,27024);
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
    assert.deepEqual(r.commands,['START','PAUSE','START']);
 }
 for(const hudResume of [{refused:true},{terminal:true}]){
    const r=exercise({hudPause:{},hudResume});
    assert.equal(r.focus,'Run');
    assert.equal(r.time,27012);
    assert.equal(r.hudRun,'block');
    assert.equal(r.pause,'none');
    assert.deepEqual(r.focusCalls,[['Pause',true],['Run',true]]);
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 for(const width of [701,768]){
    const wide=exercise({initial:'fresh',fromHud:true,width});
    assert.equal(wide.focus,'body');
    assert.equal(wide.sheet,false);
    assert.equal(wide.button,'Pause replay');
    assert.deepEqual(wide.focusCalls,[]);
    assert.deepEqual(wide.commands,['START']);
 }
});

test('real compact completion disables HUD Run and focuses the revealed Replay, without restarting',()=>{
 for(const [width,blur] of [[320,'body'],[700,'keep'],[390,'null']]){
    const r=exercise({width,blur,complete:{}});
    assert.equal(r.time,31500);
    assert.equal(r.arrived,5647);
    assert.equal(r.playing,false);
    assert.equal(r.pause,'none');
    assert.equal(r.hudRun,'block');
    assert.equal(r.completion.focusBefore,'Pause');
    assert.equal(r.completion.sheet,false);
    assert.equal(r.completion.button,'Replay same morning');
    assert.equal(r.completion.stage,'REPLAY COMPLETE');
    assert.equal(r.completion.runDisabled,true);
    assert.deepEqual(r.commands,['START','PAUSE']);
    assert.equal(r.completion.focus,'card');
    assert.deepEqual(r.completion.calls,[['Pause',true],['card',true]]);
 }
});
test('completion keeps external and wide focus, and only the existing Replay restarts the morning',()=>{
 for(const [complete,target] of [[{external:true},'external'],[{transferOutside:true},'external'],
    [{targetHidden:true},'body'],[{targetDisabled:true},'body']]){
    const r=exercise({complete});
    assert.equal(r.time,31500);
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.focus,target);
    assert.deepEqual(r.completion.calls,[['Pause',true]]);
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 for(const width of [701,768]){
    const wide=exercise({width,complete:{}});
    assert.equal(wide.time,31500);
    assert.equal(wide.completion.focusBefore,'card');
    assert.equal(wide.completion.focus,'card');
    assert.equal(wide.completion.runDisabled,true);
    assert.deepEqual(wide.completion.calls,[]);
    assert.deepEqual(wide.commands,['START','PAUSE']);
 }
 const replay=exercise({complete:{manualReplay:true}});
 assert.equal(replay.time,25212);
 assert.equal(replay.arrived,0);
 assert.equal(replay.hudRunDisabled,false);
 assert.equal(replay.focus,'Pause');
 assert.deepEqual(replay.commands,['START','PAUSE','SET_ARL','RESTORE_PROGRESS','START']);
});

test('a queued final TICK rescues compact focus only from the owned late HUD Pause handoff',()=>{
 for(const [width,blur] of [[320,'body'],[390,'null'],[700,'keep']]){
    const r=exercise({width,blur,complete:{latePause:{stale:true}}});
    assert.equal(r.time,31500);
    assert.equal(r.arrived,5647);
    assert.equal(r.completion.focusBefore,'Run');
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.sheet,false);
    assert.equal(r.completion.focus,'card');
    assert.deepEqual(r.completion.calls,[['Pause',true],['Run',true],['card',true]]);
    assert.deepEqual(r.commands,['START','PAUSE'],'no extra PAUSE or restart on final delivery');
 }
 const replay=exercise({complete:{latePause:{},manualReplay:true,redeliverAfterReplay:true}});
 assert.equal(replay.time,25212);
 assert.equal(replay.hudRunDisabled,false);
 assert.equal(replay.focus,'Pause');
 assert.deepEqual(replay.commands,['START','PAUSE','SET_ARL','RESTORE_PROGRESS','START']);
});
test('a queued final TICK does not reopen a compact sheet for foreign, pointer, blurred or untrusted Pause',()=>{
 for(const [latePause,focus] of [[{foreign:true},'external'],[{pointer:true},'body'],[{blurReturn:true},'body'],[{untrusted:true},'body']]){
    const r=exercise({complete:{latePause}});
    assert.equal(r.time,31500);
    assert.equal(r.completion.runDisabled,true);
    assert.equal(r.completion.sheet,true);
    assert.equal(r.completion.focus,focus);
    assert.ok(!r.completion.calls.some(([id])=>id==='card'));
    assert.deepEqual(r.commands,['START','PAUSE']);
 }
 const wide=exercise({width:768,complete:{latePause:{focusHud:true}}});
 assert.equal(wide.completion.runDisabled,true);
 assert.equal(wide.completion.focus,'body');
 assert.equal(wide.completion.sheet,false);
 assert.deepEqual(wide.completion.calls,[]);
 assert.deepEqual(wide.commands,['START','PAUSE']);
});

test('a first owned historical Run reveals the actual compact route without changing playback or its terminal result',()=>{
 for(const [width,height,insets,shown] of [
   [320,440,{},[1,2,3,4]],[390,500,{},[1,2,3,4]],[390,520,{safeSide:35,safeBottom:34},[1,2,3,4]],
   [390,740,{},[1,2,3,4]],[667,390,{},[1,2,3,4,5,6,7,8]],[667,390,{safeSide:35,safeBottom:34},[1,2,3,4,5,6,7,8]],
 ]){
    const state={width,initial:'fresh',complete:{manualReplay:true,redeliverAfterReplay:true}};
    const geometry={height,...insets};
    const old=exercise({...state,geometry:{...geometry,suppress:true}}),next=exercise({...state,geometry});
    const tag=width+'×'+height+' '+JSON.stringify(insets);
    assert.equal(next.camera.initialArmed,true,tag);
    assert.equal(next.camera.stillPending,false,tag);
    assert.equal(next.sheet,true,tag);assert.equal(next.focus,'Pause',tag);
    assert.deepEqual(old.camera.during.stops,width<500?[]:[1,2],tag);
    assert.deepEqual(next.camera.during.stops,shown,tag);
    if(shown.length===8)assert.equal(next.camera.during.vertices,129,tag);
    assert.notDeepEqual(next.camera.initialPose,next.camera.runPose,tag);
    assert.deepEqual(next.camera.runPose,next.camera.finalPose,tag+' no replay recenter');
    assert.equal(next.camera.runDraws,next.camera.beforeDraws+1,tag+' one viewport change');
    for(const key of ['commands','focusCalls','time','budget','completion'])assert.deepEqual(next[key],old[key],tag+' '+key);
    assert.equal(next.time,25212,tag);assert.equal(next.completion.clock,31500,tag);
    assert.deepEqual(next.completion.snapshot,{released:5647,arrived:5647,waiting:0,onboard:0,unserved:0,done:true},tag);
    assert.equal(next.completion.budget,100002161.45681815,tag);
 }
});

test('historical opening does not move a healthy, restored, changed, covered, or no-longer-owned view',()=>{
 for(const variant of ['pan','source','canvas','revision','layout','selection','renderer','restored','covered','mask','street','noSetup']){
    const next=exercise({width:390,initial:'fresh',geometry:{height:740,[variant]:true}});
    const cam=next.camera;
    assert.equal(next.playing,true,variant);assert.equal(next.time,25212,variant);
    assert.deepEqual(next.commands,['START'],variant);
    assert.equal(cam.stillPending,false,variant);
    assert.deepEqual(cam.runPose,cam.initialPose,variant);
    assert.equal(cam.runDraws,cam.beforeDraws,variant);
    if(variant==='street')assert.equal(cam.street,true,variant);
 }
 for(const [width,height] of [[700,900],[844,390],[1280,900]]){
    const next=exercise({width,initial:'fresh',geometry:{height}});
    const cam=next.camera;
    assert.equal(cam.initialArmed,false);
    assert.deepEqual(cam.runPose,cam.initialPose);
    assert.equal(cam.runDraws,cam.beforeDraws);
 }
});

test('first compact Replay Run can already be running when the absent Street request falls directly back to Simple',async()=>{
 for(const [width,height,expected,vertices] of [[320,440,[1,2,3,4],38],[390,740,[1,2,3,4],38],[667,390,[1,2,3,4,5,6,7,8],129]]){
    for(const [fromHud,detail] of [[false,0],[true,0],[false,1]]){
        const r=await exercise({width,initial:'fresh',fromHud,detail,geometry:{height,early:{}}});
        assert.deepEqual(r.after.stops,expected);assert.equal(r.after.vertices,vertices);
        assert.equal(r.after.draws,1);assert.equal(r.token,false);
        if(detail===0)assert.equal(r.runFocus,'Pause');
        assert.deepEqual(r.commands,['START']);assert.equal(r.prior.simTime,25224);assert.equal(r.next.simTime,25236);
        assert.equal(r.prior.arl.waiting,37);assert.equal(r.prior.budget,99999992.33333334);
    }
 }
});

test('the early Replay framing is never queued for an installed map, lost play or a changed initial workspace',async()=>{
 for(const [label,early,controls,geometry] of [
    ['pause',{pause:true}],['pause then resume',{pause:true,resume:true}],
    ['current custom Street already installed',{custom:true}],['Street installed before eventual context loss',{installed:true}],
    ['new layout revision',{revision:true}],['changed corridor',{route:true}],['changed Worker',{worker:true}],
    ['reopened inspector',{reopen:true}],['new modal',{modal:true}],['insufficient space',{},undefined,{covered:true}],
    ['untrusted click',{},{trusted:false}],['unowned target',{},{correctSource:false}],
 ]){
    const r=await exercise({width:390,initial:'fresh',...controls,geometry:{height:740,early,...geometry}});
    assert.deepEqual(r.after.stops,[],label);assert.equal(r.after.vertices,0,label);
    assert.equal(r.after.draws,0,label);assert.equal(r.token,false,label);
    assert.deepEqual(r.commands,early.pause?early.resume?['START','PAUSE','START']:['START','PAUSE']:['START'],label);
    assert.equal(r.next.simTime,early.pause&&!early.resume?25224:25236,label);
 }
 const restored=await exercise({width:390,initial:'fresh',geometry:{height:740,early:{restore:true}}});
 assert.deepEqual(restored.after.pose.center,[100.54,13.72]);assert.equal(restored.after.pose.bearing,14);assert.equal(restored.after.pose.pitch,27);
 assert.deepEqual(restored.commands,['START']);assert.equal(restored.token,false);
});

test('actual focused ARL Home levels a manual or restored pose and retains the current opening corridor, even after resize',()=>{
 for(const [width,height,variant,expected] of [
    [320,440,{rotate:true},4],[390,740,{restored:true},4],[667,390,{rotate:true},8],[844,390,{rotate:true},8],
    [390,740,{rotate:true,resize:[667,390]},8],[667,390,{rotate:true,resize:[320,440]},4],
 ]){
    const {restored,...home}=variant;
    const r=exercise({width,initial:'fresh',geometry:{height,restored,home}}),h=r.camera.home;
    assert.equal(h.prevented,true);assert.equal(h.focus,'canvas');
    assert.equal(h.keyDirty,true);assert.equal(h.retainedTap,false,'the previous pointer cannot emit in the new projection');
    assert.equal(h.draws,1,'only the accepted stable pose draws');
    assert.notEqual(h.before.pitch,0);assert.notEqual(h.before.bearing,0);
    assert.equal(h.after.pitch,0);assert.equal(h.after.bearing,0);
    assert.deepEqual(h.view.stops,Array.from({length:expected},(_,i)=>i+1),JSON.stringify({width,height,variant,h}));
    if(expected===8&&width<=700)assert.equal(h.view.vertices,129);
    assert.deepEqual(r.commands,['START']);assert.equal(r.time,25212);assert.equal(r.budget,99999996.16666667);
 }
});

test('blocked, retired, unfocused, synthetic, and modified ARL Home leave the current viewport and captured intent alone',()=>{
 for(const [variant,opts] of [
    ['foreign',{home:{foreign:true}}],['untrusted',{home:{synthetic:true}}],['wrong target',{home:{wrongTarget:true}}],
    ['modified',{home:{alt:true}}],['retired source',{home:{staleSource:true}}],['old station source',{home:{staleStations:true}}],
    ['detached canvas',{home:{detached:true}}],['inline hidden canvas',{home:{visibility:true}}],['not ready',{home:{unready:true}}],
    ['ended reset authority',{home:{terminalReset:true}}],['mask',{mask:true,home:{}}],['covered',{covered:true,home:{}}],
    ['open sheet blocks region',{tallSheet:true,home:{open:true}}],
 ]){
    const r=exercise({width:390,initial:'fresh',geometry:{height:740,...opts,home:{rotate:true,...opts.home}}}),h=r.camera.home;
    assert.deepEqual(h.after,h.before,variant);
    assert.equal(h.draws,0,variant);assert.equal(h.keyDirty,false,variant);assert.equal(h.retainedTap,true,variant);
    assert.deepEqual(r.commands,['START'],variant);
 }
});

test('the visible Replay Tilt control reports the exact pitch after an owned successful Home',()=>{
 for(const [width,height,useNorth] of [[320,440,false],[390,740,true],[667,390,false],[844,390,true]]){
    const r=exercise({width,initial:'fresh',geometry:{height,home:{bearing:37,toolbar:true,useNorth,tiltAgain:true}}});
    const home=r.camera.home,t=home.toolbar;
    assert.deepEqual(t.initial,['3D','false',0]);
    assert.deepEqual(t.afterTilt,['2D','true',49]);
    assert.deepEqual(t.afterOptionalNorth,t.afterTilt);
    assert.equal(t.northBearing,useNorth?0:37);
    assert.deepEqual(t.afterHome,['3D','false',0]);
    assert.deepEqual(t.writes,[['text','3D'],['aria-pressed','false']]);
    assert.deepEqual(t.afterNextPress,['2D','true',49]);
    assert.equal(home.draws,1);assert.equal(home.focus,'canvas');
    assert.deepEqual(r.commands,['START']);assert.equal(r.time,25212);assert.equal(r.budget,99999996.16666667);
 }
 const flat=exercise({width:390,initial:'fresh',geometry:{height:740,home:{toolbar:true,startFlat:true}}}).camera.home.toolbar;
 assert.deepEqual(flat.afterHome,['3D','false',0]);assert.deepEqual(flat.writes,[]);
 for(const [geometry,home] of [[{covered:true},{}],[{mask:true},{}],[{},{foreign:true}],[{},{staleSource:true}],[{},{key:'+'}]]){
    const r=exercise({width:390,initial:'fresh',geometry:{height:740,...geometry,home:{...home,toolbar:true}}}),t=r.camera.home.toolbar;
    assert.deepEqual(t.afterTilt,['2D','true',49]);assert.deepEqual(t.afterHome,t.afterTilt);
    assert.deepEqual(t.writes,[]);assert.deepEqual(r.commands,['START']);
 }
});

test('warm explicit Replay can use Home with its current canonical sources without restarting again',()=>{
 const r=exercise({width:390,initial:'fresh',complete:{manualReplay:true},geometry:{height:740,
    home:{afterReplay:true,rotate:true,resize:[667,390]}}});
 const h=r.camera.home;
 assert.equal(r.completion.snapshot.done,true);assert.equal(r.completion.snapshot.arrived,5647);
 assert.deepEqual(h.view.stops,[1,2,3,4,5,6,7,8]);assert.equal(h.draws,1);
 assert.equal(h.revision,2);
 assert.equal(r.time,25212);assert.equal(r.budget,99999996.16666667);
 assert.deepEqual(r.commands,['START','PAUSE','SET_ARL','RESTORE_PROGRESS','START']);
});

test('the current ordinary Canvas Home and other ARL navigation keys retain their own camera behavior',()=>{
 const ordinary=exercise({width:390,initial:'fresh',geometry:{height:740,home:{rotate:true,ordinary:true}}}).camera.home;
 assert.deepEqual(ordinary.after.center,[100.5018,13.7563]);assert.equal(ordinary.after.pitch,0);assert.equal(ordinary.after.bearing,0);
 assert.equal(ordinary.keyDirty,true);assert.equal(ordinary.retainedTap,false);
 const zoom=exercise({width:390,initial:'fresh',geometry:{height:740,home:{rotate:true,key:'+'}}}).camera.home;
 assert.equal(zoom.after.pitch,24);assert.equal(zoom.after.bearing,37);
 assert.ok(zoom.after.zoom>zoom.before.zoom);assert.equal(zoom.keyDirty,true);
});
