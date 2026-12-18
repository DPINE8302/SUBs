import {STATION_BUILD_COST} from '../career-stop-command.ts';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import maplibre from 'maplibre-gl';
import ts from 'typescript';
import {CityCamera,fitGroundBox,fitGroundPoints} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {corridorMetrics,speedPath,trackPath} from '../city-track-render.ts';
import {connectedTrackCount} from '../first-service.ts';
import {schematicScaleForZoom} from '../map-handoff.ts';
import {STARTER_LOCAL_TRAINS} from '../operating-lab.ts';
import {createDraftWriteGuard,DRAFT_KEY,normalizeLayout,normalizeProgress} from '../scenario-storage.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const part=(source,start,end)=>{
    const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
    assert.ok(from>=0&&to>from,start);return source.slice(from,to);
};
const app=read('index.tsx'),atlas=read('schematic-map.ts'),css=read('atlas-appearance.css');
const region=part(css,'@media(min-width:540px) and (max-width:700px) and (max-height:500px){',
    '@media(min-width:701px) and (max-width:790px)');
assert.match(region,/--atlas-short-panel:clamp\(246px,44vw,306px\)/);
assert.match(region,/#map\{\s*left:calc\(var\(--atlas-short-panel\) \+ 15px\);right:0;bottom:var\(--atlas-stack\)/);
assert.match(css,/--atlas-status-h:48px;--atlas-tools-h:54px/);

const program=new vm.Script(ts.transpile([
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    atlas.match(/const MAP_LABEL_TOP\s*=[^;]+;/)[0],
    part(atlas,'function segment(', '\nexport '),
    'class SchematicMap {draw(){} getLayer(id){return this.layers.get(id)} getSource(id){return this.sources.get(id)}',
    'getCanvas(){return this.canvas}',
    part(atlas,'    private syncCamera(){','    unproject('),
    part(atlas,'    setSceneView(v:', '    setCityBuildings('),
    part(atlas,'    private consoleObstacles(', '    addMarker('),
    part(atlas,'    private features(', '    private displayedStationHeading('),'}',
    'globalThis.Simple=SchematicMap;',
    app.match(/const demoCoordinates=[^;]+;/)[0],
    `const STATION_BUILD_COST=${STATION_BUILD_COST};`,
    part(app,'function turfDistance(', 'function updateDataSource('),
    part(app,'function storeLayout(', 'function runManualSave('),
    part(app,'function payForConstruction(', 'function removePracticeSites('),
    part(app,'const BANGKOK_STARTER_SAVE_CONFLICT=', 'function startNewYork('),
    part(app,'function paintStationQueueHalos(', 'function renderBlueprintMemory('),
    part(app,'function loadScenario(', '// --- UI RENDERING'),
    part(app,'function showPanel(', 'function selectStationForInspection('),
    part(app,'function setPlaying(', 'function setPlayingFromHud('),
    read('layers-focus.ts').slice(read('layers-focus.ts').indexOf('export function visibleLayerControl(')).replace('export function','function'),
    'function bindControls(){'+part(app,'    const runDemoFromBuild=', '    const demoActions=')+'}',
    'globalThis.playDemo=startDemo;globalThis.bindControls=bindControls;',
].join('\n'),{target:ts.ScriptTarget.ES2022}));

const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
const contains=(rect,p)=>p.x>=rect.left&&p.x<=rect.right&&p.y>=rect.top&&p.y<=rect.bottom;
const state=s=>[...s.center,s.scale,s.bearing,s.pitch];
const startProgress={simTime:25200,budget:5e9};
const DEBIT=100_296_720.30799754;
const selectorDock='.transit-dock',selectorCamera='[aria-label="Map camera"]';
function fixture({width,height,safe=0,turn=0,pitch=0,renderer='simple',experience='sandbox',obstructed=false,
        onStart,ready=true,budget=5e9,skipMeasured=false,worker:backend,hidePause=false}){
    const focus={id:'outside-focus'},messages=[],writes=[],fits=[],banners=[],focusChanges=[];
    class Button{
        constructor(id,parent=null){this.id=id;this.parent=parent;this.style={};this.isConnected=true;this.disabled=false;this.hidden=false;}
        getClientRects(){return this.hidden||this.style.display==='none'||this.closest('[hidden],[inert]')?[]:[{}];}
        closest(){return this.hidden||this.parent?.hidden||this.parent?.inert?this.parent??this:null;}
        focus(options){document.activeElement=this;focusChanges.push({id:this.id,options});}
    }
    const playBtn=new Button('Run'),pauseBtn=new Button('Pause');
    pauseBtn.style.display='none';pauseBtn.hidden=hidePause;
    const phone=width<=700,short=width>=540&&phone&&height<=500;
    const values=new Map([[DRAFT_KEY,JSON.stringify({version:2,savedAt:1000,layout:{lines:[],stations:[]},progress:{...startProgress,budget}})],
        ['other-save','unchanged']]);
    const storage={getItem:k=>values.get(k)??null,setItem(k,v){writes.push(k);values.set(k,v);}};
    const guard=createDraftWriteGuard(storage);guard.load();
    const noop=()=>{},plain=value=>JSON.parse(JSON.stringify(value));
    const matchMedia=query=>({matches:query==='(max-width:700px)'?phone:query==='(min-width:1100px)'?width>=1100:false});
    const canvas=()=>ctx.panelOpen&&short?box(Math.min(306,Math.max(246,width*.44))+15,0,width,height-102-safe):box(0,0,width,height);
    const dock=box(0,height-102-safe,width,height-48-safe);
    const top=Math.max(7,safe),camera=obstructed?box(1,50,width-1,dock.top):
        short?box(width-top-92,top+50,width-top,top+142):box(width-top-44,top+50,width-top,top+238);
    const masthead=box(top,top,Math.min(width-160,top+183),top+44),utilities=box(width-top-134,top,width-top,top+42);
    const nodes=new Map([[selectorDock,dock],[selectorCamera,camera],['.subway-masthead',masthead],['.ap-utilities',utilities]]);
    const uiContainer={dataset:{panel:'open',inspector:'construction',mapReady:String(ready)},querySelector:selector=>
        nodes.has(selector)?{getBoundingClientRect:()=>nodes.get(selector)}:null};
    const body={id:'BODY'};
    const leftPanelContainer={hidden:false,parked:false,get inert(){return this.parked;},
        set inert(value){this.parked=value;if(value&&document.activeElement?.parent===this)document.activeElement=body;}};
    const document={activeElement:focus,body,getElementById:id=>id==='ui-container'?uiContainer:null,
        createElement:tag=>{assert.equal(tag,'button');return new Button('Build demo',leftPanelContainer);},
        defaultView:{matchMedia,getComputedStyle:()=>({visibility:'visible'})}};
    const ctx={CityCamera,fitGroundBox,fitGroundPoints,schematicScaleForZoom,corridorMetrics,speedPath,trackPath,
        CITY:CITY_PROFILES.bangkok,STARTER_LOCAL_TRAINS,maplibregl:maplibre,document,uiContainer,matchMedia,
        HTMLButtonElement:Button,getComputedStyle:document.defaultView.getComputedStyle,demoButton:null,expressDemoButton:null,
        pendingCareerStop:undefined,pendingCareerTrack:undefined,pendingArlOpeningCamera:null,earlyArlRun:null,NYC_MODE:false,CAREER_MODE:experience==='career',RUSH_MODE:experience==='rush',ARL_MODE:experience==='arl',
        rushState:{done:false},arlState:{done:false},rushStarted:experience==='rush',rushCapitalBudget:5e9,
        rushCapitalAfterBuild:(money,cost)=>money-cost,rushOpeningProgress:money=>({...startProgress,budget:money}),prepareRush:noop,
        panelOpen:true,leftPanelMode:'construction',mode:'none',isPlaying:false,simulationRevision:1,
        lines:{type:'FeatureCollection',features:[]},stations:{type:'FeatureCollection',features:[]},
        selectedLineId:null,selectedStationId:null,hoveredStationId:null,stationService:null,stationQueueObservation:null,
        catchmentDemand:{source:'ready'},simulationProgress:{...startProgress,budget},draftWriteGuard:guard,
        lastSavedTimestamp:1000,suppressSave:false,draftStatus:{textContent:''},normalizeLayout,normalizeProgress,
        connectedTrackCount,playBtn,pauseBtn,constructionBtn:null,leftPanelContainer,
        showErrorBanner:text=>banners.push(text),manualSaveMessage:()=>'',updateProgressDisplay:noop,
        invalidateTrip:noop,emptyFareComparison:noop,removePracticeSites:noop,renderFirstService:noop,renderRush:noop,
        renderArl:noop,renderRouteDetailsPanel:noop,clearStationService:()=>false,refreshTrackSpeeds:noop,refreshSix:noop,
        updateRidershipVisibility:noop,updateDraftOptionsToggle:noop,watchInspector:noop,requestAnimationFrame:noop,
        updateDataSource:(id,data)=>{if(scene.sources.has(id))scene.sources.get(id).data=data;},
        simulationWorker:{postMessage(message){messages.push(plain(message));backend?.send(message.type,plain(message).payload);if(message.type==='START')onStart?.(ctx,scene,nodes);}},
        setMode:mode=>{ctx.mode=mode;},
    };
    program.runInNewContext(ctx);
    const scene=Object.assign(new ctx.Simple(),{
        camera:new CityCamera(),center:[...ctx.CITY.center],scale:ctx.CITY.scale,scaleMin:1700,scaleMax:370000,pitch,bearing:turn,
        canvas:{get clientWidth(){return Math.round(canvas().width);},get clientHeight(){return canvas().height;},getBoundingClientRect:canvas},
        credit:{getBoundingClientRect:()=>box(top,top+50,top+116,top+72)},host:{ownerDocument:document},speedParents:new Map(),states:new Map(),
        layers:new Map([['stations-points',{id:'stations-points',source:'stations',layout:{visibility:'visible'}}],
            ['lines-main',{id:'lines-main',source:'lines',layout:{visibility:'visible'}}]]),
        sources:new Map([['stations',{data:ctx.stations}],['lines',{data:ctx.lines}]]),
    });
    scene.syncCamera();
    const before=state(scene),fitBox=scene.fitBounds.bind(scene),fitShape=scene.fitRoutePath.bind(scene);
    scene.fitBounds=(bounds,opts)=>{fits.push(['box',plain(opts),ctx.panelOpen]);return fitBox(bounds,opts);};
    scene.fitRoutePath=(...args)=>{
        const fitted=fitShape(...args);fits.push(['shape',plain(args),ctx.panelOpen,fitted]);return fitted;
    };
    if(skipMeasured&&scene.hasPaddedFitViewport)scene.hasPaddedFitViewport=()=>true;
    ctx.map=renderer==='street'?{getSource:id=>scene.getSource(id),fitBounds:scene.fitBounds}:scene;
    function run(express){
        ctx.playDemo(express);scene.syncCamera();const rect=canvas();
        assert.equal(document.activeElement,focus);
        const stops=[...ctx.stations.features].map(s=>{
            const p=scene.project(s.geometry.coordinates),point={x:p.x+rect.left,y:p.y+rect.top};
            return {name:s.properties.name,point,visible:contains(rect,point)&&point.y<dock.top-1&&
                ![camera,masthead,utilities].some(obstacle=>contains(obstacle,point))};
        });
        const visible=stops.filter(s=>s.visible).map(s=>s.name).join('|');
        return {visible,stops,pose:state(scene),network:plain({lines:ctx.lines.features,stations:ctx.stations.features})};
    }
    function invoice(expectCharge=DEBIT){
        assert.deepEqual(messages.map(x=>x.type),['PAUSE','BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);
        assert.equal(messages[1].payload.cost,expectCharge);
        assert.equal(ctx.simulationProgress.budget,budget-expectCharge);
        assert.equal(ctx.simulationProgress.simTime,25200);
        assert.equal(ctx.isPlaying,true);assert.equal(playBtn.style.display,'none');assert.equal(pauseBtn.style.display,'block');
        assert.deepEqual(writes,[DRAFT_KEY]);assert.equal(values.get('other-save'),'unchanged');
        return JSON.parse(values.get(DRAFT_KEY));
    }
    function activate(express,{trusted=true,detail=0,external=false}={}){
        ctx.bindControls();
        const button=express?ctx.expressDemoButton:ctx.demoButton;button.disabled=false;
        document.activeElement=external?focus:button;
        button.onclick({isTrusted:trusted,detail,currentTarget:button});
        return {button,active:document.activeElement,focusChanges,body,focus,pauseBtn};
    }
    return {fits,before,ctx,run,activate,invoice,messages,writes,banners,document,focus};
}

test('only an impossible old Simple fit reveals all three Demo/Express stops after real compact Run',t=>{
    for(const express of [false,true])for(const options of [{width:667,height:390},{width:667,height:390,safe:34,turn:24,pitch:27},
            {width:390,height:520},{width:390,height:520,safe:34}]){
        const stock=fixture({...options,skipMeasured:true}),next=fixture(options);
        const old=stock.run(express),now=next.run(express);
        const stamp=JSON.stringify({express,...options});
        assert.equal(now.visible,'Wang Burapha|Sam Yan|Lumphini',stamp);
        assert.notEqual(old.visible,now.visible,stamp);assert.deepEqual(old.pose,stock.before);
        assert.deepEqual(now.network,old.network);assert.deepEqual(now.pose.slice(3),[options.turn??0,options.pitch??0]);
        assert.deepEqual(next.fits.map(([kind,,open,fitted])=>[kind,open,fitted]),[['box',true,undefined],['shape',false,true]]);
        const saved=next.invoice(),control=stock.invoice();
        assert.deepEqual(saved.layout,control.layout);assert.deepEqual(saved.progress,control.progress);
        assert.equal(next.ctx.leftPanelContainer.hidden,true);assert.equal(next.ctx.leftPanelContainer.inert,true);
        if(!express)t.diagnostic(stamp+' '+old.stops.filter(s=>s.visible).length+'→3; after '+
            now.stops.map(({point:{x,y}})=>'('+x.toFixed(1)+','+y.toFixed(1)+')').join(' '));
    }
});

test('old accepted frames, Street, non-Sandbox and denied payment retain exact preexisting fit behavior',()=>{
    for(const options of [{width:390,height:740},{width:844,height:390},{width:1280,height:740},
        {width:667,height:390,renderer:'street'},{width:390,height:520,experience:'career'},{width:390,height:520,experience:'arl'}]){
        const a=fixture(options),b=fixture({...options,skipMeasured:true});
        assert.deepEqual(a.run(true),b.run(true));assert.deepEqual(a.fits,b.fits);assert.equal(a.fits.length,1);
        a.invoice(options.experience==='career'?100_296_720.31:DEBIT);
    }
    const denied=fixture({width:667,height:390,budget:DEBIT-.01});
    assert.deepEqual(denied.run(false).pose,denied.before);assert.deepEqual(denied.fits,[]);
    assert.deepEqual(denied.messages,[]);assert.deepEqual(denied.writes,[]);assert.match(denied.banners[0],/cannot fund/);
});

test('closing cannot recenter a replacement renderer/layout or workspace, nor fit a fully blocked viewport',()=>{
    for(const options of [{ready:false},{obstructed:true},{onStart:(c,s)=>{c.map={getSource:id=>s.getSource(id)};}},
        {onStart:(c,s)=>{s.sources.set('lines',{data:c.lines});}}, {onStart:c=>{c.simulationRevision++;}},
        {onStart:(c,s)=>{s.canvas=Object.create(s.canvas);}}, {onStart:c=>{c.leftPanelContainer.hidden=false;}},
        {onStart:c=>{c.lines.features=[...c.lines.features];}}, {onStart:c=>{c.leftPanelMode='journey-planner';}},
        {onStart:c=>{c.mode='set-origin';}},{onStart:c=>{c.selectedStationId=2;}},
        {onStart:(c,s,nodes)=>{nodes.delete(selectorDock);}}]){
        const f=fixture({width:667,height:390,...options}),result=f.run(false);
        assert.deepEqual(result.pose,f.before,String(options.onStart??JSON.stringify(options)));
        assert.ok(!f.fits.some(([kind,,,worked])=>kind==='shape'&&worked));f.invoice();
    }
});


const workerPath=new URL('../simulation.worker.ts',import.meta.url),workerText=readFileSync(workerPath,'utf8'),workerImports=new Map();
for(const {fileName:name} of ts.preProcessFile(workerText).importedFiles){
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerPath);
    workerImports.set(name,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const demoEngine=new vm.Script(ts.transpile(workerText.replaceAll('import.meta.url',JSON.stringify(workerPath.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
function realWorker(){
    let timer,tick;
    const self={setInterval(cb){timer=cb;return 1;},clearInterval(){timer=undefined;},
        postMessage(m){if(m.type==='TICK')tick=structuredClone(m.payload);}};
    demoEngine.runInNewContext({self,URL,exports:{},require:name=>workerImports.get(name)});
    const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
    send('SET_CITY',{city:'bangkok'});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9});
    return {send,tick(){timer();return tick;}};
}

test('native-keyboard-shaped activation of either owned compact Demo ends on live HUD Pause, with the actual Worker running',()=>{
    for(const [width,height] of [[390,520],[667,390]])for(const express of [false,true]){
        const worker=realWorker(),f=fixture({width,height,worker}),r=f.activate(express);
        assert.strictEqual(r.active,r.pauseBtn);
        assert.equal(r.button.getClientRects().length,0);
        assert.deepEqual(JSON.parse(JSON.stringify(r.focusChanges)),[{id:'Pause',options:{preventScroll:true}}]);
        f.invoice();
        const current=worker.tick();
        assert.equal(current.revision,2);
        assert.equal(current.simTime,25212);
        assert.equal(current.trains.features.length,express?8:4);
    }
});

test('failed, hidden Pause, external, stale renderer/layout, pointer and desktop activations get no new focus handoff',()=>{
    const run=(options={},events={})=>{const f=fixture({width:390,height:520,...options});return {f,...f.activate(false,events)};};
    const low=run({budget:DEBIT-.01});
    assert.strictEqual(low.active,low.button);
    assert.equal(low.button.getClientRects().length,1);
    assert.deepEqual(low.f.messages,[]);assert.deepEqual(low.f.writes,[]);
    const ext=run({},{external:true});
    assert.strictEqual(ext.active,ext.focus);ext.f.invoice();
    for(const r of [run({},{detail:1}),run({},{trusted:false}),run({width:1280,height:740}),run({hidePause:true}),
        run({onStart:c=>{c.simulationRevision++;}}),run({onStart:(c,scene)=>{c.map={getSource:id=>scene.getSource(id)};}})]){
        assert.strictEqual(r.active,r.body);
        assert.deepEqual(r.focusChanges,[]);
        r.f.invoice();
    }
    const outsideAfter={id:'Layer controls'};
    const moved=run({onStart:c=>{c.document.activeElement=outsideAfter;}});
    assert.strictEqual(moved.active,outsideAfter);
    assert.deepEqual(moved.focusChanges,[]);moved.f.invoice();
});
