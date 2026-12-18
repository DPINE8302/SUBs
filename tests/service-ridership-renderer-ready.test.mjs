import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import {indexTrackStops} from '../rail-stop-index.ts';
import ts from 'typescript';
import {CITY_PROFILES} from '../city-profile.ts';
import {DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE} from '../track-speed-style.ts';
import {TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR} from '../track-elevation.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),workerSource=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(workerSource).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const file=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps.set(fileName,await import(file.href,file.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=new vm.Script(ts.transpile(workerSource.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));

async function watchedTrips(city,layout,record=false){
    let timer,observed,tick,ready,seed=627;
    const observations=[];
    const packaged=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={
        setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
        postMessage({type,payload}){
            if(type==='INSPECTOR_TELEMETRY'){
                observed=structuredClone(payload);
                if(record&&observed.line?.id===layout.lines[0].id)observations.push(observed);
            }
            if(type==='TICK')tick=payload;
            if(type==='PLACEMAP_DATA'||type==='NYC_DATA_STATE'&&payload.state==='ready')ready();
        },
        async fetch(url){
            assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));
        },
    };
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:name=>deps.get(name)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('GET_DEMAND_GRID');await packaged;
    send('WATCH_INSPECTOR',{lineId:layout.lines[0].id});
    send('START');for(let n=0;n<110;n++)timer();
    send('PAUSE');assert.equal(timer,undefined);assert.equal(tick.simTime,26520);
    assert.equal(observed.revision,1);assert.equal(observed.line.id,layout.lines[0].id);
    return record?observations:observed;
}

const app=ts.createSourceFile('index.tsx',readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['setupMapLayers','initializeLayers','restoreRendererContext','serviceStopIndex','serviceStopPattern',
    'publishServiceRidership','updateDataSource','updateRidershipVisibility','setSelectedLine'];
const code=new vm.Script(ts.transpile(names.map(name=>{
    const fn=app.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(fn,name);
    return fn.getText(app);
}).join('\n'),{target:ts.ScriptTarget.ES2022}));
const sourceId='station-ridership-labels',focus={name:'existing Service keyboard control'};
const panel=app.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='renderRouteDetailsPanel').getText(app);
const renderNumbers=panel.split('\n').find(row=>row.includes('publishServiceRidership(line,stationsOnLine);'));
const toggleStart=panel.indexOf('        const ridershipToggle=');
const toggleEnd=panel.indexOf('        const farePicker=',toggleStart);
assert.ok(renderNumbers&&toggleStart>=0&&toggleEnd>toggleStart);
const realToggle=new vm.Script(ts.transpile([
    'function bindRidership(container){',panel.slice(toggleStart,toggleEnd),'}',
    'renderRouteDetailsPanel=()=>{const line=lines.features.find(f=>f.id===selectedLineId);if(!line)return;',
    'const {stationsOnLine}=serviceStopPattern(line);',renderNumbers,'};',
].join('\n'),{target:ts.ScriptTarget.ES2022}));

function sceneFixture(city,layout,observed){
    const camera={center:layout.stations[0].geometry.coordinates,zoom:14.5,pitch:21,bearing:19};
    const commands=[],paneWrites=[],pathCalls=[],sources=[];
    const inactive=Object.freeze({name:'closed pane'});
    let modal=false,dialogActive=false;
    class Surface {
        data=new Map();layers=new Map();states=[];view=structuredClone(camera);
        addSource(name,{data}){
            const record={data,writes:0,setData(next){this.data=next;this.writes++;}};
            this.data.set(name,record);
        }
        getSource(name){return this.data.get(name);}
        addLayer(layer){this.layers.set(layer.id,layer);}
        getLayer(id){return this.layers.get(id);}
        setLayoutProperty(id,key,value){const l=this.getLayer(id);if(l)l.layout={...l.layout,[key]:value};}
        getStyle(){return {};}
        getCanvas(){return {addEventListener(){}};}
        jumpTo(view){this.view=structuredClone(view);}
        setFeatureState(feature,state){this.states.push([feature,state]);}
    }
    class SchematicMap extends Surface {}
    class StreetReadyMock extends Surface {}
    const document={
        activeElement:focus,querySelector:selector=>{
            if(selector==='dialog[open],.modal-backdrop[style*="flex"]')return modal?inactive:null;
            return null;
        },getElementById:()=>null,createElement:()=>({getContext:()=>null}),
    };
    const noop=()=>{};
    const ctx={SchematicMap,document,indexTrackStops,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,NYC_MODE:city==='new-york',ACTIVE_CITY:city,CITY:CITY_PROFILES[city],
        ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,nycDemandState:'ready',
        mode:'none',leftPanelMode:'route-details',panelOpen:true,mapRidership:true,mapQueueSignature:'',
        selectedLineId:layout.lines[0].id,selectedStationId:null,stations:{features:layout.stations},lines:{features:layout.lines},
        simulationRevision:observed.revision,inspectorTelemetry:observed,nycCorridorLayout,blueCorridorLayout,mappedBuildings:null,trains:{type:'FeatureCollection',features:[]},
        clearStationService:noop,watchInspector(){ctx.inspectorTelemetry=null;},fleetChangeMessage:'',
        uiContainer:{dataset:{}},map:null,pendingMapView:null,pendingFittedService:null,
        practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},
        simulationWorker:{postMessage(message){commands.push(message);}},
        watchNycBuildingViewport:noop,renderFirstService:noop,fitCityCorridor:noop,refreshSix:noop,
        syncJourneyFitCapability:noop,updateDrawingUIState:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,
        rememberRendererView:noop,restoreDrawnJourneyMap:noop,restoreDrawnCohortMap:noop,
        syncRendererButton:noop,restoreReadyCanvasFocus(){ctx.duringReady?.();},mapJourneyPoints:noop,mapCurrentJourneyPaths:noop,
        renderRouteDetailsPanel(){paneWrites.push('Service');},requestAnimationFrame(fn){pathCalls.push(fn);},
        handleLayerToggle(){ctx.updateRidershipVisibility();},
    };
    vm.createContext(ctx);code.runInContext(ctx);
    function ready(surface){
        ctx.map=surface;ctx.pendingMapView=structuredClone(camera);
        const before=commands.length;
        ctx.initializeLayers();
        const source=surface.getSource(sourceId);
        sources.push(source);
        assert.ok(source);assert.deepEqual(surface.view,camera);
        assert.deepEqual(commands.slice(before).map(m=>m.type),['GET_DEMAND_GRID'],'only the pre-existing map setup message');
        assert.deepEqual(pathCalls,[]);assert.deepEqual(paneWrites,[]);
        assert.equal(document.activeElement,dialogActive?inactive:focus);
        assert.equal(ctx.uiContainer.dataset.mapReady,'true');return source;
    }
    return {ctx,camera,sources,ready,SchematicMap,StreetReadyMock,commands,
        openModal(){modal=dialogActive=true;document.activeElement=inactive;}};
}

function mappedPanel(f){
    const attrs={},button={textContent:'Show ridership map',setAttribute:(k,v)=>attrs[k]=v};
    realToggle.runInContext(f.ctx);
    f.ctx.bindRidership({querySelector:q=>q==='[data-map-ridership]'?button:null});
    return {button,attrs,toggle(){button.onclick();},deliver(observation){
        f.ctx.inspectorTelemetry=observation;f.ctx.renderRouteDetailsPanel();
    }};
}
const seen=source=>Array.from(source.data.features,r=>r.properties.riders);
const counts=observation=>Object.values(observation.line.byStation).map(s=>s.boarded+s.alighted).filter(Boolean).sort((a,b)=>a-b);
const sorted=source=>seen(source).sort((a,b)=>a-b);
const shown=map=>['station-ridership-labels','station-ridership-circles'].some(id=>map.getLayer(id)?.layout?.visibility==='visible');

test('actual Service ridership writes only while requested and Show/Hide keeps the latest genuine Worker sample', {timeout:14000},async(t)=>{
    for(const [city,layout] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]]){
        const history=await watchedTrips(city,layout,true),head=Math.floor(history.length*.57),tail=Math.floor(history.length*.81);
        assert.equal(history.length,111);
        for(const renderer of ['Simple','Street']){
            const f=sceneFixture(city,layout,history[0]);f.ctx.mapRidership=false;
            const map=renderer==='Simple'?new f.SchematicMap():new f.StreetReadyMock();
            const source=f.ready(map),controls=mappedPanel(f),journey=map.getSource('journey-route');
            const journeyBytes=JSON.stringify(journey?.data);
            for(const packet of history.slice(0,head))controls.deliver(packet);
            assert.ok(counts(history[head-1]).length>0);
            assert.equal(source.writes,0,city+renderer+' hidden worker updates');assert.equal(shown(map),false);
            controls.toggle();assert.equal(controls.button.textContent,'Hide ridership map');assert.equal(controls.attrs['aria-pressed'],'true');
            assert.equal(shown(map),true);assert.deepEqual(sorted(source),counts(history[head-1]));
            for(const packet of history.slice(head,tail)){
                controls.deliver(packet);assert.deepEqual(sorted(source),counts(packet));
            }
            assert.equal(source.writes,city==='bangkok'?8:2,city+renderer+' unchanged visible writes');
            const frozen=JSON.stringify(source.data),writes=source.writes;
            controls.toggle();assert.equal(controls.button.textContent,'Show ridership map');assert.equal(controls.attrs['aria-pressed'],'false');
            for(const packet of history.slice(tail))controls.deliver(packet);
            assert.equal(source.writes,writes);assert.equal(JSON.stringify(source.data),frozen);assert.equal(shown(map),false);
            controls.toggle();assert.equal(shown(map),true);assert.deepEqual(sorted(source),counts(history.at(-1)));
            assert.notEqual(JSON.stringify(source.data),frozen,'latest owned observation appears immediately on Show');
            assert.deepEqual(f.commands.map(message=>message.type),['GET_DEMAND_GRID']);
            assert.equal(JSON.stringify(journey?.data),journeyBytes);assert.equal(journey?.writes,0);
            t.diagnostic(city+' '+renderer+': 0+0 hidden; '+writes+' visible, latest '+seen(source).join('/')+' after re-show');
        }
    }
});

test('early toggle, ready replacement and ordinary route/other-workspace ownership stay independent', {timeout:14000},async()=>{
    const city='bangkok',layout=blueCorridorLayout(),observed=await watchedTrips(city,layout);
    for(const offBeforeReady of [false,true]){
        const f=sceneFixture(city,layout,observed),controls=mappedPanel(f),initial=new f.SchematicMap();
        f.ctx.map=initial;f.ctx.uiContainer.dataset.mapReady='false';f.ctx.mapRidership=false;
        controls.toggle();assert.equal(initial.getSource(sourceId),undefined);
        if(offBeforeReady)controls.toggle();
        assert.equal(shown(initial),false);
        const first=f.ready(initial);
        assert.equal(first.writes,offBeforeReady?0:1);
        if(offBeforeReady)controls.toggle();
        assert.equal(first.writes,1);assert.deepEqual(sorted(first),counts(observed));
        const street=new f.StreetReadyMock(),handoff=f.ready(street);
        assert.equal(handoff.writes,1);assert.equal(JSON.stringify(handoff.data),JSON.stringify(first.data));
        const journey=street.getSource('journey-route');
        const untouched=JSON.stringify(journey.data);
        f.ctx.setSelectedLine(null);
        assert.equal(shown(street),false);assert.equal(handoff.writes,1);
        f.ctx.setSelectedLine(layout.lines[0].id);
        assert.equal(shown(street),true);assert.equal(handoff.data.features.length,0,'old route observations are not restored while the watch resets');
        controls.deliver(observed);assert.equal(JSON.stringify(handoff.data),JSON.stringify(first.data));
        f.ctx.leftPanelMode='journey-planner';f.ctx.updateRidershipVisibility();
        assert.equal(shown(street),false);
        f.ctx.leftPanelMode='route-details';f.ctx.panelOpen=false;f.ctx.updateRidershipVisibility();
        assert.equal(shown(street),false);assert.equal(f.ctx.mapRidership,true,'leaving hides without opting out');
        assert.equal(JSON.stringify(journey.data),untouched);assert.equal(journey.writes,0);
    }
});

test('paused stock BKK and NYC Service ridership repopulates a new ready source and same-renderer style reload', {timeout:14000},async()=>{
    for(const [city,layout] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]]){
        const observed=await watchedTrips(city,layout);
        const f=sceneFixture(city,layout,observed),original=f.ready(new f.SchematicMap()),counts=Object.values(observed.line.byStation);
        const expected=counts.map(s=>s.boarded+s.alighted).filter(Boolean).sort((a,b)=>a-b);
        assert.ok(expected.length>=2);
        const seen=source=>[...source.data.features].map(feature=>feature.properties.riders).sort((a,b)=>a-b);
        assert.deepEqual(seen(original),expected);assert.equal(original.writes,1);
        const street=new f.StreetReadyMock();
        const restored=f.ready(street);
        assert.notEqual(restored,original);assert.deepEqual(seen(restored),expected);assert.equal(restored.writes,1);
        assert.equal(street.getLayer('station-ridership-circles').layout.visibility,'visible');
        // Stable accepted counts do not trigger another setData on the same source.
        const line=layout.lines[0];f.ctx.publishServiceRidership(line,f.ctx.serviceStopPattern(line).stationsOnLine);
        assert.equal(restored.writes,1);
        street.data.clear();street.layers.clear();
        const styleReady=f.ready(street);
        assert.notEqual(styleReady,restored);assert.deepEqual(seen(styleReady),expected);
        const fallback=f.ready(new f.SchematicMap());
        assert.deepEqual(seen(fallback),expected);assert.equal(fallback.writes,1);
        assert.equal(f.ctx.panelOpen,true);assert.equal(f.ctx.mapRidership,true);
    }
});

test('a recreated source does not restore ridership for a new modal, pane, selection, tool, or stale observation', {timeout:10000},async()=>{
    const layout=nycCorridorLayout(),obs=await watchedTrips('new-york',layout);
    for(const [name,change] of [
        ['City modal opens',f=>f.openModal()],
        ['Service closes',f=>{f.ctx.panelOpen=false;}],
        ['player enters Journey',f=>{f.ctx.leftPanelMode='journey-planner';}],
        ['player arms another tool',f=>{f.ctx.mode='set-origin';}],
        ['Show turned off',f=>{f.ctx.mapRidership=false;}],
        ['All routes',f=>{f.ctx.selectedLineId=null;}],
        ['different route',f=>{f.ctx.selectedLineId=99;}],
        ['same ID, older revision',f=>{f.ctx.simulationRevision++;}],
        ['new watch pending',f=>{f.ctx.inspectorTelemetry=null;}],
        ['old route removed',f=>{f.ctx.lines={features:[]};}],
        ['modal opens during ready',f=>{f.ctx.duringReady=()=>f.openModal();}],
        ['workspace changes during ready',f=>{f.ctx.duringReady=()=>{f.ctx.leftPanelMode='construction';};}],
        ['source changes during ready',f=>{f.ctx.duringReady=()=>{f.ctx.map.addSource(sourceId,{data:{type:'FeatureCollection',features:[]}});};}],
    ]){
        const f=sceneFixture('new-york',layout,obs);
        const initial=f.ready(new f.SchematicMap());assert.ok(initial.data.features.length>0);
        change(f);
        const after=f.ready(new f.StreetReadyMock());
        assert.equal(after.writes,0,name);assert.equal(after.data.features.length,0,name);
    }
});
