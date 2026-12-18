import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout,normalizeProgress,MAX_IMPORT_BYTES} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {emptyFareComparison} from '../fare-policy.ts';
import {connectedTrackCount} from '../first-service.ts';
import {connectedStopCount} from '../shared-service.ts';
import {isPersistableExpressParentId} from '../scenario-storage.ts';
import {fleetSize,MAX_FLEET} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {normalizeFunding,fundingEarned} from '../city-funding.ts';

const index=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',index,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const node=name=>{const n=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);assert.ok(n,name);return n;};
const seed=node('setupMapLayers').body.statements.find(s=>s.getText(ast).startsWith("map.addSource('trains',"));
assert.ok(seed);
const scope=index.slice(index.indexOf('    type ServiceRenderScope='),index.indexOf('    simulationWorker.onmessage ='));
const start=index.indexOf("        } else if (type === 'SERVICE_STATE') {");
const ridershipRow=index.match(/setText\('\[data-line-riders\]'[^\n]+/)?.[0];
assert.ok(ridershipRow);
const end=index.indexOf("        } else if (type === 'INCIDENT_EVENT') {",start);
assert.ok(start>0&&end>start);
const expressCurrent=index.slice(index.indexOf('        const displayedId=line?.id,'),index.indexOf('        const fleetCard='));
const expressBindingStart=index.indexOf("        const expressAction=container.querySelector<HTMLButtonElement>('button[data-express-action]');");
const expressBind=index.slice(expressBindingStart,index.indexOf('        const intervalPicker=',expressBindingStart));
const appCode=new vm.Script(ts.transpile([
    'let latestImportSelection=0,pendingExpressMarkerReset;',scope,
    ...['handleImportScenario','loadScenario','updateSimulationNetwork','updateDataSource',
        'takeExpressMarkerReset','clearTrainsFromCurrentServiceSnapshot','applyCatchmentObservation','onMapClick','removableMapHit','setPlaying','createExpress','removeExpress','changeFleet','payForConstruction','turfDistance'].map(name=>node(name).getText(ast)),
    'function seedTrains(){'+seed.getText(ast)+'}',
    'const currentFixtureOwner=owner;function receive(e,source=currentFixtureOwner){const owner=source,{type,payload}=e.data;if(false){'+index.slice(start,end)+'}}',
    'function mountExpress(container){const line=lines.features.find(f=>f.id===selectedLineId);'+expressCurrent+expressBind+'}',
    'function lineLegs(id){const line={id};let text;const setText=(_key,value)=>{text=value;};'+ridershipRow+'return text;}',
    'globalThis.ctxHandlers={handleImportScenario,loadScenario,updateSimulationNetwork,seedTrains,receive,onMapClick,setPlaying,lineLegs,mountExpress,changeFleet};',
].join('\n'),{target:ts.ScriptTarget.ES2022}));

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:name} of ts.preProcessFile(raw).importedFiles){
    if(!name.startsWith('.'))continue;
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerUrl);
    deps.set(name,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const audit='self.trainMarkerAudit=()=>({trains:trains.map(t=>[t.id,t.lineId,t.passengers.length]),queues:JSON.stringify(stationQueues),simTime,budget});';
const workerCode=new vm.Script(ts.transpile(raw.replace('function updateNetwork(',audit+'function updateNetwork(').replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const ids=fc=>[...fc.features].map(feature=>feature.properties.id);
const stock=blueCorridorLayout();
const imported=arlCorridorLayout();
const file=layout=>{const text=JSON.stringify(layout);return {text,size:Buffer.byteLength(text)};};

async function fixture({store='saved',rush=false,layout=stock,opening=25200,legacyImport=false,city='bangkok'}={}){
    let frame,workerService,timer,ready,random=627;
    const workers=[],inputs=[],reads=[],stores=[],plans=[],noop=()=>{};
    const math=Object.create(Math);math.random=()=>((random=(Math.imul(1664525,random)+1013904223)>>>0)/4294967296);
    const packaged=new Promise(resolve=>ready=resolve);
    const self={
        setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
        postMessage(data){if(data.type==='TICK')frame=structuredClone(data);
            if(data.type==='SERVICE_STATE')workerService=structuredClone(data);
            if(data.type==='JOURNEY_PLAN_RESULT')plans.push(structuredClone(data.payload));
            if(data.type==='PLACEMAP_DATA'||city==='new-york'&&data.type==='NYC_DATA_STATE'&&data.payload.state==='ready')ready();},
        async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));},
    };
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:name=>deps.get(name)});
    const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
    send('SET_CITY',{city});
    send('RESTORE_PROGRESS',{simTime:opening,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('GET_DEMAND_GRID');await packaged;
    send('START');for(let i=0;i<110;i++)timer();
    send('PAUSE');assert.equal(timer,undefined);
    assert.equal(frame.payload.simTime,opening+1320);
    if(layout===stock)assert.deepEqual(ids(frame.payload.trains),[1,2,3,4]);
    const prior=frame;
    const fc=features=>({type:'FeatureCollection',features:structuredClone(features)});
    const stop=layout.stations[1];
    const ctx={lines:fc(layout.lines),stations:fc(layout.stations),trains:fc([]),simulationRevision:1,map:null,
        stationService:null,selectedLineId:1,selectedStationId:stop.id,hoveredStationId:stop.id,leftPanelMode:'station-details',panelOpen:true,mode:'none',
        nextStationId:Math.max(...layout.stations.map(s=>s.id))+1,nextLineId:Math.max(...layout.lines.map(l=>l.id))+1,simulationProgress:{simTime:opening,budget:5e9,fareCents:60},draftStatus:{},
        CAREER_MODE:false,ARL_MODE:false,NYC_MODE:city==='new-york',RUSH_MODE:rush,suppressSave:false,isPlaying:false,rushStarted:false,rushState:{done:false},
        Error,MAX_IMPORT_BYTES,normalizeLayout,normalizeProgress,normalizeFunding,fundingEarned,emptyFareComparison,connectedTrackCount,connectedStopCount,isPersistableExpressParentId,fleetSize,MAX_FLEET,
        pendingDemandTap:null,pendingRetainedFare:undefined,pendingRetainedCatchment:undefined,tracksToggle:{checked:true},stationsToggle:{checked:true},modeHint:{},mapHint:{dataset:{}},STATION_BUILD_COST:25e6,updateDrawingUIState:noop,constructionPanel:{scrollTop:0},
        estimateFare:{},pendingFareReset:undefined,pendingImportedLineRidership:undefined,catchmentDemand:{source:'mapped'},inspectorWatch:'',
        rushResetErased:false,stationRidership:{},lineRidership:{},serviceCounts:{},confirmedServiceRevision:-1,
        transfersDelivered:0,fareReceipts:0,operatingSpend:0,stationOverhead:0,lineAccounts:{},servicePayments:0,
        sandboxModes:{},nycConnectedChoices:false,nycDemandState:'ready',nycFirstServiceJobs:124492,nycFirstServiceAccess:undefined,completedSessionTrips:0,savedMinute:Math.floor(prior.payload.simTime/60),lastProgressSave:Date.now(),
        trainsCountDisplay:{},ridershipDisplay:{},cashflowDisplay:{},waitTimeDisplay:{},
        clearStationService(){return false;},clearStationHover(){ctx.hoveredStationId=null;},
        selectStationForInspection(id){ctx.selectedStationId=id;},showPanel(open){ctx.panelOpen=open;},
        simulationWorker:{postMessage({type,payload}){
            if(ctx.rejectNetwork&&type==='UPDATE_NETWORK')throw Error('Could not apply layout in fixture');
            workers.push({type,payload:structuredClone(payload)});
            if(legacyImport&&payload?.fileLayoutReplacement){const {fileLayoutReplacement,...legacy}=payload;send(type,legacy);}
            else send(type,payload);
        }},
        document:{querySelector:()=>null,createElement(tag){assert.equal(tag,'input');return {click(){inputs.push(this);}};}},
        FileReader:class{readAsText(blob){reads.push(({fail=false}={})=>{
            if(fail)this.onerror?.({target:this});else this.onload?.({target:{result:blob.text}});
        });}},
        serviceScheduleFeedback:createServiceScheduleFeedback(),formatNumber:String,formatLedger:String,formatCashflow:String,formatTime:String,
        inspectorTelemetry:null,mapRidership:false,stationServiceStop:()=>null,renderRouteDetailsPanel:noop,renderStationDetails:noop,setSelectedLine:noop,
        refreshTrackSpeeds:noop,refreshSix:noop,renderFirstService:noop,renderRush:noop,renderArl:noop,
        playBtn:{style:{}},pauseBtn:{style:{}},matchMedia:()=>({matches:false}),
        watchInspector:noop,replaceStationQueueObservation:noop,updateProgressDisplay:noop,updateJourneyAge:noop,invalidateTrip:noop,
        fareFleetRequest:0,pendingCareerStop:undefined,pendingCareerTrack:undefined,fleetChangeMessage:'',
        storeLayout(){stores.push(store);return store;},
        prepareRush(){ctx.rushStarted=false;ctx.ctxHandlers.updateSimulationNetwork(false);},showErrorBanner:noop,
        setLeftPanelMode(mode){ctx.leftPanelMode=mode;},
    };
    vm.createContext(ctx);appCode.runInContext(ctx);
    const controls=ctx.ctxHandlers;
    const receive=(packet,worker)=>controls.receive({data:structuredClone(packet)},worker);
    class Renderer{
        constructor(ready){this.sources=new Map();if(ready){ctx.map=this;controls.seedTrains();}}
        addSource(id,{data}){
            const source={data:structuredClone(data),writes:[],setData(next){this.data=structuredClone(next);this.writes.push(this.data);}};
            this.sources.set(id,source);
        }
        getSource(id){return this.sources.get(id);}
        getLayer(id){return ['lines-main','stations-points'].includes(id);}
        queryRenderedFeatures(){return this.hit===undefined?[]:[{source:'lines',properties:{id:this.hit}}];}
    }
    ctx.SchematicMap=Renderer;
    const original=new Renderer(true);ctx.map=original;
    receive(prior);assert.deepEqual(ids(ctx.trains),ids(prior.payload.trains));
    assert.deepEqual(ids(original.getSource('trains').data),ids(prior.payload.trains));
    stores.length=0;
    const select=blob=>{
        controls.handleImportScenario();
        inputs.at(-1).onchange({target:{files:blob?[blob]:[]}});
    };
    const replace=ready=>{const renderer=new Renderer(ready);ctx.map=renderer;return renderer;};
    return {ctx,controls,original,workers,inputs,reads,stores,prior,select,replace,receive,send,plans,
        removeLine(id){
            const feature=ctx.lines.features.find(l=>l.id===id),[lng,lat]=feature.geometry.coordinates[1];
            ctx.map.hit=id;ctx.mode='delete';controls.onMapClick({point:{x:100,y:100},lngLat:{lng,lat}});
            ctx.mode='none';ctx.map.hit=undefined;
        },
        express(id){
            ctx.selectedLineId=id;ctx.leftPanelMode='route-details';ctx.panelOpen=true;
            const button={disabled:false};
            controls.mountExpress({querySelector:()=>button});
            assert.equal(typeof button.onclick,'function');
            button.onclick();
        },
        audit:()=>structuredClone(self.trainMarkerAudit()),
        stepRunning(){assert.ok(timer);timer();return frame;},
        paintReady(){controls.seedTrains();},tick(){assert.equal(timer,undefined);send('START');timer();send('PAUSE');return frame;},
        service:()=>workerService};
}

test('latest accepted full import clears remembered trains and the current ready source until the new real Worker tick',async()=>{
    for(const [renderer,store] of [['original','saved'],['replaced ready','updated-elsewhere'],['not yet ready','unavailable']]){
        const f=await fixture({store}),{ctx}=f,original=f.original.getSource('trains');
        const previousProgress=structuredClone(ctx.simulationProgress);
        f.select(file(stock));f.select(file(imported));
        const active=renderer==='original'?f.original:f.replace(renderer==='replaced ready');
        const writesBefore=active.getSource('trains')?.writes.length??0;
        f.reads[1]();
        assert.equal(ctx.simulationRevision,2);
        assert.equal(ctx.draftStatus.textContent,undefined,'the production accepted load completed');
        assert.deepEqual(f.workers.map(m=>m.type),['UPDATE_NETWORK']);
        assert.equal(f.workers[0].payload.additive,false);
        assert.equal(f.workers[0].payload.fileLayoutReplacement,true);
        assert.equal(f.service().revision,2);
        assert.equal(ctx.selectedStationId,null);assert.equal(ctx.hoveredStationId,null);
        assert.equal(ctx.stations.features[1].properties.name,imported.stations[1].properties.name);
        assert.deepEqual(ctx.simulationProgress,previousProgress);
        assert.deepEqual(f.stores,[store]);
        assert.deepEqual(ids(ctx.trains),[]);
        if(renderer==='not yet ready'){
            assert.equal(active.getSource('trains'),undefined);
            f.paintReady();
            assert.deepEqual(ids(active.getSource('trains').data),[]);
            assert.equal(active.getSource('trains').writes.length,0);
        }else{
            assert.equal(active.getSource('trains').writes.length,writesBefore+1);
            assert.deepEqual(ids(active.getSource('trains').data),[]);
        }
        if(active!==f.original){assert.deepEqual(ids(original.data),[1,2,3,4]);assert.equal(original.writes.length,1);}
        const after=active.getSource('trains').writes.length;
        f.reads[0]();f.receive(f.prior);
        assert.equal(ctx.simulationRevision,2);
        assert.equal(active.getSource('trains').writes.length,after,'stale FileReader and real old Worker TICK do not repaint');
        assert.deepEqual(ids(ctx.trains),[]);
        const current=f.tick();
        assert.equal(current.payload.revision,2);assert.equal(current.payload.simTime,26532);
        assert.deepEqual(ids(current.payload.trains),[5,6,7,8]);
        f.receive(current);
        assert.deepEqual(ids(ctx.trains),[5,6,7,8]);assert.deepEqual(ids(active.getSource('trains').data),[5,6,7,8]);
        assert.equal(active.getSource('trains').writes.length,after+1);
    }
});

test('a canceled or rejected import never clears live markers, and a failing apply does not acknowledge them',async()=>{
    for(const kind of ['cancel','invalid','oversize','read-error','new invalid supersedes old','apply failure']){
        const f=await fixture(),{ctx}=f,source=f.original.getSource('trains');
        if(kind==='cancel')f.select(undefined);
        if(kind==='invalid'){f.select({size:2,text:'[]'});f.reads[0]();}
        if(kind==='oversize')f.select({size:MAX_IMPORT_BYTES+1,text:''});
        if(kind==='read-error'){f.select(file(imported));f.reads[0]({fail:true});}
        if(kind==='new invalid supersedes old'){f.select(file(imported));f.select({size:2,text:'[]'});f.reads[1]();f.reads[0]();}
        if(kind==='apply failure'){ctx.rejectNetwork=true;f.select(file(imported));f.reads[0]();assert.match(ctx.draftStatus.textContent,/Could not apply/);}
        else assert.equal(ctx.simulationRevision,1);
        assert.deepEqual(ids(ctx.trains),[1,2,3,4]);assert.deepEqual(ids(source.data),[1,2,3,4]);
        assert.equal(source.writes.length,1);
        assert.deepEqual(f.stores,[]);assert.deepEqual(f.workers,[]);
    }
});

test('cold restore, stock scenario helpers, additive edits and Rush restarts do not use file marker clearing',async()=>{
    for(const kind of ['cold','stock','additive','rush']){
        const f=await fixture({rush:kind==='rush'}),source=f.original.getSource('trains');
        if(kind==='cold')f.controls.loadScenario(arlCorridorLayout(),true);
        if(kind==='stock')f.controls.loadScenario(blueCorridorLayout());
        if(kind==='additive')f.controls.updateSimulationNetwork(true,true);
        if(kind==='rush'){f.ctx.rushStarted=true;f.select(file(imported));f.reads[0]();}
        assert.equal(f.ctx.simulationRevision,2);
        assert.deepEqual(ids(f.ctx.trains),[1,2,3,4]);assert.deepEqual(ids(source.data),[1,2,3,4]);
        assert.equal(source.writes.length,1);
        assert.equal(f.workers[0].payload.additive,kind==='additive');
        assert.ok(!Object.hasOwn(f.workers[0].payload,'fileLayoutReplacement'));
    }
});


function acceptLayout(f,layout){
    f.ctx.leftPanelMode='route-details';f.select(file(layout));f.reads.at(-1)();
    assert.equal(f.ctx.draftStatus.textContent,undefined);
    assert.equal(f.workers.at(-1).payload.fileLayoutReplacement,true);
    return f.service();
}
function splitBlue(){
    const network=structuredClone(stock),first=network.lines[0],second=structuredClone(first);
    const pivot=network.stations[2].geometry.coordinates;
    const idx=first.geometry.coordinates.findIndex(([x,y])=>x===pivot[0]&&y===pivot[1]);assert.ok(idx>0);
    first.geometry.coordinates=first.geometry.coordinates.slice(0,idx+1);
    second.geometry.coordinates=second.geometry.coordinates.slice(idx);
    second.id=second.properties.id=2;second.properties.color='#C44E25';
    first.properties.interval=second.properties.interval=180;
    network.lines.push(second);return network;
}
function replaceOnlyFirst(old){
    const next=structuredClone(imported);
    next.lines.push(structuredClone(old.lines[1]));
    next.stations.forEach(s=>{s.id+=6;s.properties.id=s.id;});
    next.stations.push(...structuredClone(old.stations).slice(2));
    return next;
}
test('a paused import clears only the reused, physically unrelated line; the retained sibling and all other ledgers agree',async()=>{
    const layout=splitBlue(),f=await fixture({layout}),legacy=await fixture({layout,legacyImport:true});
    const incoming=replaceOnlyFirst(layout),old=f.prior.payload;
    assert.deepEqual(old,legacy.prior.payload);
    assert.equal(old.totalRidership,702);assert.deepEqual(old.dailyLineRidership,{1:635,2:177});
    assert.deepEqual([f.controls.lineLegs(1),f.controls.lineLegs(2)],['635','177']);
    const receipt=acceptLayout(f,incoming),previous=acceptLayout(legacy,incoming);
    assert.equal(receipt.revision,2);assert.deepEqual(receipt.importedLineRidership,{1:0,2:177});
    const {importedLineRidership,...sameService}=receipt;assert.deepEqual(previous,sameService);
    assert.equal(f.ctx.simulationProgress.simTime,26520);assert.equal(f.ctx.simulationProgress.budget,old.budget);
    assert.deepEqual([f.controls.lineLegs(1),f.controls.lineLegs(2)],['—','—']);
    f.receive(f.prior);f.receive({...receipt,revision:1});f.receive({...receipt,revision:3});
    assert.deepEqual([f.controls.lineLegs(1),f.controls.lineLegs(2)],['—','—']);
    f.receive(receipt);
    assert.deepEqual([f.controls.lineLegs(1),f.controls.lineLegs(2)],['0','177']);
    const now=f.tick(),oldNext=legacy.tick();
    const {dailyLineRidership:observed,...unchanged}=now.payload;
    const {dailyLineRidership:was,...legacyUnchanged}=oldNext.payload;
    assert.deepEqual(unchanged,legacyUnchanged,'every non-line-ridership field, including fares, line accounts, stations and bank');
    assert.deepEqual(observed,{2:177});assert.deepEqual(was,{1:635,2:177});
    f.receive(now);f.receive(f.prior);f.receive({...receipt,importedLineRidership:{1:100,2:100}});
    assert.deepEqual([f.controls.lineLegs(1),f.controls.lineLegs(2)],['0','177'],'one receipt cannot replace a newer real tick');
});
test('unchanged, renamed, partly shared and unserved file routes keep their existing daily legs',async()=>{
    for(const mode of ['unchanged','renamed','shared anchors','one calling station']){
        const f=await fixture();
        const next=structuredClone(mode==='one calling station'?imported:stock);
        if(mode==='renamed')next.stations[0].properties.name='Hua Lamphong · West access';
        if(mode==='shared anchors'){
            const point=next.stations[2].geometry.coordinates;
            const vertices=next.lines[0].geometry.coordinates;
            const end=vertices.findIndex(([x,y])=>x===point[0]&&y===point[1]);assert.ok(end>0);
            next.lines[0].geometry.coordinates=vertices.slice(0,end+1);
        }
        if(mode==='one calling station')next.stations=next.stations.slice(0,1);
        const current=acceptLayout(f,next);f.receive(current);
        assert.equal(f.controls.lineLegs(1),'633',mode);
        assert.equal(current.importedLineRidership[1],633,mode);
        assert.equal(f.ctx.simulationProgress.budget,f.prior.payload.budget,mode);
    }
});
test('rounded, slightly offset, and replatformed imports retain the same real Bangkok Blue service history',async()=>{
    for(const mode of ['six decimal export','small translation with reindexed stops','replatformed on same track']){
        const f=await fixture(),next=structuredClone(stock);
        if(mode==='replatformed on same track'){
            const path=next.lines[0].geometry.coordinates;
            [2,12,21,45,68,87].forEach((i,j)=>{next.stations[j].geometry.coordinates=path[i].slice();});
            assert.deepEqual(next.lines[0].geometry,stock.lines[0].geometry);
        }else{
            const move=mode==='six decimal export'
                ?c=>c.map(n=>Math.round(n*1e6)/1e6)
                :([lng,lat])=>[lng+0.000001,lat];
            for(const s of next.stations)s.geometry.coordinates=move(s.geometry.coordinates);
            next.lines[0].geometry.coordinates=next.lines[0].geometry.coordinates.map(move);
            if(mode!=='six decimal export'){
                next.stations.forEach(s=>{s.id+=40;s.properties.id=s.id;});
                next.lines[0].geometry.coordinates.reverse();
            }
        }
        const originals=new Set(stock.stations.map(s=>s.geometry.coordinates.join(',')));
        assert.ok(next.stations.every(s=>!originals.has(s.geometry.coordinates.join(','))),mode);
        const current=acceptLayout(f,next);
        assert.equal(current.payload[1].active,4,mode);
        assert.equal(current.importedLineRidership[1],633,mode);
        f.receive(current);assert.equal(f.controls.lineLegs(1),'633',mode);
        const tick=f.tick();f.receive(tick);
        assert.equal(tick.payload.simTime,26532,mode);
        assert.equal(f.controls.lineLegs(1),'633',mode);
        assert.equal(f.ctx.completedSessionTrips,633,mode);
    }
});
test('a missing or no-longer-operating old line cannot establish unrelated route identity',async()=>{
    for(const old of ['missing','one calling station']){
        const f=await fixture();
        const interim=old==='missing'?{lines:[],stations:[]}:{lines:structuredClone(stock.lines),stations:stock.stations.slice(0,1)};
        f.controls.loadScenario(interim,false);
        assert.ok(!Object.hasOwn(f.service(),'importedLineRidership'),old);
        const receipt=acceptLayout(f,imported);
        assert.equal(receipt.revision,3,old);
        f.receive(receipt);assert.equal(f.controls.lineLegs(1),'633',old);
    }
});
test('a later unmarked build never reveals the older import snapshot; only its own current tick clears pending',async()=>{
    const f=await fixture();
    const accepted=acceptLayout(f,imported);
    f.controls.updateSimulationNetwork(true,true);
    const beforeTick=f.service();assert.equal(beforeTick.revision,3);assert.ok(!Object.hasOwn(beforeTick,'importedLineRidership'));
    assert.ok(!Object.hasOwn(f.workers.at(-1).payload,'fileLayoutReplacement'));
    f.receive(accepted);f.receive(beforeTick);f.receive(f.prior);
    assert.equal(f.controls.lineLegs(1),'—');
    const now=f.tick();f.receive(now);assert.equal(now.payload.revision,3);assert.equal(f.controls.lineLegs(1),'0');
});
test('normal non-import updates, noon and the existing midnight boundary do not change their daily scope',async()=>{
    for(const [opening,clock,count,session] of [[25200,26532,633,633],[41868,43200,450,450],[85068,86400,10,116]]){
        const f=await fixture({opening});
        if(opening===25200){
            f.controls.updateSimulationNetwork(true,true);const current=f.service();f.receive(current);
            assert.ok(!Object.hasOwn(current,'importedLineRidership'));assert.equal(f.controls.lineLegs(1),'633');
        }
        const now=f.tick();f.receive(now);
        assert.equal(now.payload.simTime,clock);
        assert.equal(f.controls.lineLegs(1),String(count));
        assert.equal(f.ctx.completedSessionTrips,session);
    }
});
test('a paused last-route Remove clears old train positions only after the current Worker confirms zero',async()=>{
    for(const spare of [false,true]){
        const f=await fixture(),{ctx}=f,source=f.original.getSource('trains');
        if(spare){
            const spare=structuredClone(stock.lines[0]);spare.id=97;spare.properties.id=97;
            spare.geometry.coordinates=[[100.601,13.701],[100.609,13.705]];
            ctx.lines.features.push(spare);
            f.controls.updateSimulationNetwork(false,true);
            f.receive(f.service());
            assert.equal(f.service().payload['1'].active,4);
            assert.equal(f.service().payload['97'].active,0);
            assert.deepEqual(ids(source.data),[1,2,3,4]);
        }
        const before=structuredClone(ctx.simulationProgress),tick=f.prior,oldRevision=ctx.simulationRevision;
        const sent=f.workers.length,oldWrites=source.writes.length;
        f.removeLine(1);
        const current=f.service();
        assert.equal(current.type,'SERVICE_STATE');assert.equal(current.revision,oldRevision+1);
        assert.deepEqual(Object.keys(current.payload),spare?['97']:[]);
        if(spare)assert.deepEqual([current.payload['97'].active,current.payload['97'].retiring],[0,0]);
        assert.deepEqual(ids(source.data),[1,2,3,4],'app waits for authoritative Worker state');
        const unknowns=[
            undefined,null,[],new Date(0),new Map(),{other:{active:0,retiring:0}},
            ...(spare?[{}, {'97':{}},{'97':{active:'0',retiring:0}},{'97':{active:0,retiring:1}},
                       {'97':{active:0,retiring:0},other:{active:0,retiring:0}}]:[]),
        ];
        for(const payload of unknowns){
            // Existing non-marker consumers still expect an ordinary Worker record.
            try{f.receive({...current,payload});}catch(error){assert.equal(error.name,'TypeError');}
            assert.equal(source.writes.length,oldWrites,'unknown state never clears physical markers');
        }
        f.receive({...current,revision:oldRevision});f.receive(tick);
        assert.equal(source.writes.length,oldWrites);
        f.receive(current);
        assert.deepEqual(ids(ctx.trains),[]);assert.deepEqual(ids(source.data),[]);
        assert.equal(source.writes.length,oldWrites+1);
        f.receive(current);f.receive(tick);
        assert.equal(source.writes.length,oldWrites+1,'one erase, no old TICK restore');
        assert.equal(ctx.trainsCountDisplay.textContent,'0');
        assert.deepEqual(f.workers.slice(sent).map(m=>m.type),['UPDATE_NETWORK']);
        f.controls.setPlaying(true);
        assert.deepEqual(f.workers.slice(sent).map(m=>m.type),['UPDATE_NETWORK'],'the existing Run guard refuses unserved track');
        assert.deepEqual(ctx.simulationProgress,before);
    }
});

test('real current fleet withdrawal and an unseen renderer preserve the correct train availability',async()=>{
    const f=await fixture(),old=f.original.getSource('trains');
    f.send('SET_FLEET',{id:1,count:3,revision:1,request:1});
    const withdrawing=f.service();
    assert.deepEqual([withdrawing.payload['1'].active,withdrawing.payload['1'].retiring],[4,1]);
    f.receive(withdrawing);
    assert.deepEqual(ids(old.data),[1,2,3,4]);assert.equal(old.writes.length,1);
    const replacement=f.replace(false);
    f.removeLine(1);
    assert.equal(replacement.getSource('trains'),undefined);
    f.receive(f.service());
    assert.deepEqual(ids(f.ctx.trains),[]);
    assert.deepEqual(ids(old.data),[1,2,3,4],'retired surface is untouched');
    f.paintReady();
    assert.deepEqual(ids(replacement.getSource('trains').data),[]);
    assert.equal(replacement.getSource('trains').writes.length,0);
});


test('a terminal reload lock ignores both queued file reads and a still-open old chooser without altering map or service',async()=>{
    for(const rush of [false,true]){
        const f=await fixture({rush}),{ctx}=f,source=f.original.getSource('trains');
        f.select(file(stock));f.select(file(imported));
        f.controls.handleImportScenario(); // A third chooser is open but no file was picked yet.
        const openChooser=f.inputs.at(-1),inputCount=f.inputs.length,previousLayout=ctx.stations.features;
        const previousFrame=structuredClone(source.data),previousService=f.service();
        ctx.draftStatus.textContent='Reload to start fresh.';
        ctx.suppressSave=true;
        f.controls.handleImportScenario();
        assert.equal(f.inputs.length,inputCount);
        openChooser.onchange({target:{files:[file(imported)]}});
        assert.equal(f.reads.length,2);
        f.reads[1]({fail:true});f.reads[0]();f.reads[1]();
        assert.equal(ctx.draftStatus.textContent,'Reload to start fresh.');
        assert.equal(ctx.stations.features,previousLayout);
        assert.equal(ctx.simulationRevision,1);
        assert.equal(f.service(),previousService);
        assert.deepEqual(source.data,previousFrame);
        assert.equal(source.writes.length,1);
        assert.deepEqual(f.workers,[]);assert.deepEqual(f.stores,[]);
    }
});


const finderSource=readFileSync(new URL('../station-finder.ts',import.meta.url),'utf8').replace(/export (?=(type|function) )/g,'');
const finderStart=index.indexOf('finder=createStationFinder({host:masthead,'),finderEnd=index.indexOf('    // Left Panel Container',finderStart);
assert.ok(finderStart>0&&finderEnd>finderStart);
const finderCode=new vm.Script(ts.transpile([finderSource,node('planJourney').getText(ast),index.slice(finderStart,finderEnd)].join('\n'),{target:ts.ScriptTarget.ES2022}));

function openDirectory(f,purpose,target,mate){
    const {ctx}=f;
    let active=null;
    class Elem{
        constructor(tag,selector){Object.assign(this,{tag,selector,id:'',attributes:{},dataset:{},children:[],value:'',open:false});}
        querySelector(key){return this.children.find(node=>node.selector===key||node.tag===key)??null;}
        contains(node){return node===this||this.children.some(child=>child.contains(node));}
        setAttribute(k,v){this.attributes[k]=v;}
        removeAttribute(k){delete this.attributes[k];}
        scrollIntoView(){}
        insertBefore(node){this.append(node);}
        append(node){this.children.push(node);}
        replaceChildren(){this.children=[];}
        focus(){active=this;}
        showModal(){this.open=true;this.opener=active;}
        close(){this.open=false;active=this.opener;}
        set innerHTML(_markup){
            if(this.tag==='dialog')this.children=[new Elem('h2'),new Elem('button','.sf-close'),new Elem('input'),new Elem('div','[role=listbox]'),new Elem('p','.sf-status')];
        }
    }
    const body=new Elem('body'),masthead=new Elem('header'),journey=new Elem('div'),stationPanel=new Elem('section'),doc=ctx.document;
    const originalCreate=doc.createElement;
    Object.assign(doc,{body,createElement:tag=>tag==='input'?originalCreate(tag):new Elem(tag),addEventListener(){}});
    Object.defineProperty(doc,'activeElement',{get:()=>active});
    Object.assign(ctx,{masthead,journeyPlannerPanel:journey,stationDetailsPanel:stationPanel,finder:null,navigator:{platform:'Linux'},
        ordinaryResetComplete:false,journeyRequest:30,dispatchRevision:9,HTMLElement:Elem,
        visibleLayerControl:()=>true,getComputedStyle:()=>({visibility:'visible'}),
        journeyOrigin:purpose==='destination'?mate:null,journeyDestination:purpose==='origin'?mate:null,
        tripAutoRetry:true,tripChecking:false,tripNeedsRefresh:false,tripRefreshFocus:null,syncGroundComparisonPair(){},
        renderJourneyPlannerPanel(){},captureMapView:()=>null,requestAnimationFrame(){},handleLayerToggle(){}});
    ctx.leftPanelMode=purpose==='inspect'?'station-details':'journey-planner';ctx.selectedStationId=null;ctx.panelOpen=true;
    ctx.map.addSource('stations',{data:ctx.stations});
    finderCode.runInContext(ctx);
    const opener=new Elem('button');opener.focus();
    if(purpose==='inspect')ctx.finder.trigger.onclick();else assert.equal(ctx.finder.open(purpose),true);
    const dialog=body.querySelector('dialog'),input=dialog.querySelector('input'),list=dialog.querySelector('[role=listbox]'),status=dialog.querySelector('.sf-status');
    assert.equal(active,input);
    function key(key,repeat=false){input.onkeydown({key,repeat,isTrusted:true,isComposing:false,preventDefault(){},stopPropagation(){}});}
    function query(text){input.value=text;input.oninput();}
    function locate(name){
        const i=list.children.findIndex(row=>row.textContent===name);
        assert.ok(i>=0,name);
        for(let x=0;x<i;x++)key('ArrowDown');
        return list.children[i];
    }
    query(target);
    return {dialog,input,list,status,key,query,locate,active:()=>active,opener,
        pins:()=>JSON.stringify([ctx.journeyOrigin,ctx.journeyDestination])};
}

async function confirmsWorkerPlan(f,purpose,exact){
    const req=f.workers.filter(p=>p.type==='PLAN_JOURNEY').at(-1)?.payload;
    assert.ok(req);
    assert.deepEqual(req[purpose],Array.from(exact));
    for(let i=0;i<300&&!f.plans.some(reply=>reply.request===req.request);i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(f.plans.some(reply=>reply.request===req.request&&reply.dispatchRevision===req.dispatchRevision),'actual current packaged Worker reply');
    return req;
}

test('a real accepted Bangkok import never lets an old named Finder row silently choose different coordinates',async()=>{
    const old=stock.stations[1],current=imported.stations[1];
    for(const purpose of ['inspect','origin','destination']){
        const f=await fixture();
        f.select(file(imported));
        const ui=openDirectory(f,purpose,'a',imported.stations.at(-1).geometry);
        const offered=ui.locate(old.properties.name),pins=ui.pins(),before=structuredClone(f.ctx.simulationProgress);
        f.reads[0]();assert.deepEqual(f.workers.map(p=>p.type),['UPDATE_NETWORK']);
        assert.equal(f.ctx.stations.features.find(s=>s.id===old.id).properties.name,current.properties.name);
        if(purpose==='inspect')offered.onclick();else ui.key('Enter');
        assert.equal(ui.dialog.open,true);
        assert.equal(ui.input.value,'a');
        assert.equal(ui.active(),ui.input);
        assert.equal(ui.pins(),pins);
        assert.equal(f.ctx.selectedStationId,null);
        assert.match(ui.status.textContent,/station list changed.*Choose a station again/);
        assert.ok(ui.list.children.length&&ui.list.children[0]!==offered);
        ui.key('Enter',true);offered.onclick();
        assert.equal(ui.dialog.open,true,'held Enter and a retired row cannot choose the refreshed first option');
        assert.deepEqual(f.workers.map(p=>p.type),['UPDATE_NETWORK']);
        assert.deepEqual(f.stores,['saved']);
        assert.deepEqual(f.ctx.simulationProgress,before);
        ui.query(current.properties.name);
        ui.key('Enter');
        assert.equal(ui.dialog.open,false);
        if(purpose==='inspect'){
            assert.equal(f.ctx.selectedStationId,current.id);
            assert.deepEqual(f.workers.map(p=>p.type),['UPDATE_NETWORK']);
        }else{
            assert.deepEqual(f.workers.map(p=>p.type),['UPDATE_NETWORK','PLAN_JOURNEY']);
            await confirmsWorkerPlan(f,purpose,current.geometry.coordinates);
        }
    }
});

test('moved or renamed row alone is rechecked; unchanged identity and failed reads keep ordinary selection',async()=>{
    const before=stock.stations[1];
    for(const kind of ['move','rename','same','read-error','superseded','removed']){
        const newer=structuredClone(stock),station=newer.stations[1];
        if(kind==='move'){
            const [lng,lat]=station.geometry.coordinates,moved=[lng+.004,lat+.002];
            station.geometry.coordinates=moved;
            for(const line of newer.lines)line.geometry.coordinates=line.geometry.coordinates.map(p=>p[0]===lng&&p[1]===lat?moved:p);
        }
        if(kind==='rename')station.properties.name='Wat Mangkon renamed';
        if(kind==='removed')newer.stations.splice(1,1);
        const f=await fixture();f.select(file(newer));
        const ui=openDirectory(f,'origin',before.properties.name,stock.stations.at(-1).geometry);
        const offered=ui.locate(before.properties.name);
        if(kind==='superseded')f.select({text:'[]',size:2});
        f.reads[0]({fail:kind==='read-error'});
        if(kind==='superseded')f.reads[1]();
        ui.key('Enter');
        if(['move','rename','removed'].includes(kind)){
            assert.equal(ui.dialog.open,true,kind);
            assert.equal(f.workers.some(p=>p.type==='PLAN_JOURNEY'),false,kind);
            assert.match(ui.status.textContent,/station list changed/);
            assert.equal(ui.input.value,before.properties.name);
            ui.key('Escape');assert.equal(ui.dialog.open,false);assert.equal(ui.active(),ui.opener);
            assert.equal(f.ctx.finder.open('origin'),true);
            assert.equal(ui.input.value,'');
            offered.onclick();assert.equal(ui.dialog.open,true,'prior open row does not select after reopen');
            ui.key('Escape');
        }else{
            assert.equal(ui.dialog.open,false,kind);
            await confirmsWorkerPlan(f,'origin',before.geometry.coordinates);
        }
    }
});

test('ordinary NYC refuses file Import and preserves the current native-shaped Finder selection',async()=>{
    const layout=nycCorridorLayout(),before=layout.stations[1],f=await fixture({city:'new-york',layout});
    f.controls.handleImportScenario();
    assert.deepEqual(f.inputs,[]);
    const ui=openDirectory(f,'destination',before.properties.name,layout.stations.at(-1).geometry);
    ui.locate(before.properties.name).onclick();
    assert.equal(ui.dialog.open,false);
    assert.deepEqual(f.stores,[]);
    assert.deepEqual(f.workers.map(p=>p.type),['PLAN_JOURNEY']);
    await confirmsWorkerPlan(f,'destination',before.geometry.coordinates);
});

function expressBoard(city,operation){
    const board=normalizeLayout(city==='new-york'?nycCorridorLayout():blueCorridorLayout());
    const parent=board.lines[0];
    if(operation==='remove')board.lines.push({...parent,id:2,
        properties:{...parent.properties,id:2,sharedWith:1,color:'#C44E25',cost:0,fleet:2,interval:0}});
    return board;
}

for(const city of ['bangkok','new-york'])for(const operation of ['add','remove']){
    test(city+' paused '+operation+' Express clears only its authoritative rebuilt positions',{timeout:15000},async()=>{
        const f=await fixture({city,layout:expressBoard(city,operation)}),{ctx}=f;
        const old=f.original.getSource('trains'),oldIds=ids(old.data),writeCount=old.writes.length,prior=f.audit();
        assert.ok(prior.trains.some(t=>t[2]>0),'only meaningful loaded fleets');
        const start=f.workers.length,oldState=f.service();
        f.express(operation==='add'?1:2);
        const rebuilt=f.service(),newAudit=f.audit();
        assert.equal(rebuilt.revision,2);
        assert.equal(f.workers.length,start+1);
        const cmd=f.workers.at(-1);assert.equal(cmd.type,'UPDATE_NETWORK');assert.equal(cmd.payload.additive,false);
        assert.deepEqual(Object.keys(cmd.payload).sort(),['additive','lines','persist','revision','stations']);
        assert.ok(Object.values(rebuilt.payload).some(row=>row.active>0),'staged trains are real, not a false zero');
        assert.ok(newAudit.trains.length>0&&newAudit.trains.every(t=>!oldIds.includes(t[0])&&!t[2]));
        assert.equal(newAudit.simTime,prior.simTime);assert.equal(newAudit.budget,prior.budget);
        assert.deepEqual(ids(ctx.trains),oldIds,'wait for source authority');
        f.receive(oldState);f.receive(f.prior);
        f.receive(rebuilt,{});
        assert.deepEqual(ids(old.data),oldIds,'a foreign owner cannot consume the positive receipt');
        try{f.receive({...rebuilt,payload:{foreign:{active:5,retiring:0}}});}catch(error){assert.equal(error.name,'TypeError');}
        assert.deepEqual(ids(ctx.trains),oldIds);
        const replacement=f.replace(operation==='add');
        const seeded=replacement.getSource('trains');
        if(seeded)assert.deepEqual(ids(seeded.data),oldIds);
        f.receive(rebuilt);
        assert.deepEqual(ids(ctx.trains),[]);
        assert.deepEqual(ids(old.data),oldIds);assert.equal(old.writes.length,writeCount);
        if(!seeded)f.paintReady();
        const current=replacement.getSource('trains'),clears=current.writes.length;
        assert.deepEqual(ids(current.data),[]);
        assert.equal(clears,seeded?1:0);
        assert.equal(ctx.trainsCountDisplay.textContent,String(newAudit.trains.length),'positive physical roster stays positive');
        f.receive(rebuilt);f.receive(f.prior);
        assert.equal(current.writes.length,clears);
        const newTick=f.tick();f.receive(newTick);
        assert.deepEqual(ids(current.data),newAudit.trains.map(t=>t[0]));
        f.receive(rebuilt);
        assert.deepEqual(ids(current.data),newAudit.trains.map(t=>t[0]),'a duplicate rebuild receipt cannot remove observed trains');
    });
}

test('running Express rebuild handles immediate Run and a queued real current frame before the Service reply',{timeout:15000},async()=>{
    for(const [city,operation,tickFirst] of [['bangkok','add',false],['new-york','remove',true]]){
        const f=await fixture({city,layout:expressBoard(city,operation)}),{ctx}=f;
        const source=f.original.getSource('trains'),sent=f.workers.length;
        f.controls.setPlaying(true);
        const oldTick=f.stepRunning();
        f.express(operation==='add'?1:2);
        const ack=f.service(),freshIds=f.audit().trains.map(t=>t[0]);
        f.controls.setPlaying(true);
        assert.deepEqual(f.workers.slice(sent).map(m=>m.type),['START','PAUSE','UPDATE_NETWORK','START']);
        const current=f.stepRunning();
        assert.notEqual(current.payload.revision,oldTick.payload.revision);
        f.receive(oldTick);
        assert.deepEqual(ids(source.data),ids(oldTick.payload.trains));
        if(tickFirst){
            // The data are real Worker frames. Intentionally deliver this display frame first.
            f.receive(current);
            assert.deepEqual(ids(source.data),freshIds);
            const writes=source.writes.length;
            f.receive(ack);
            assert.equal(source.writes.length,writes);
        }else{
            f.receive(ack);
            assert.equal(ctx.isPlaying,true);assert.deepEqual(ids(source.data),[]);
            f.receive(current);
            assert.deepEqual(ids(source.data),freshIds);
        }
        f.receive(ack);
        assert.deepEqual(ids(source.data),freshIds);
    }
});

test('failed Express post and newer owning topology do not claim a marker reset',{timeout:15000},async()=>{
    for(const reject of [true,false]){
        const f=await fixture(),{ctx}=f,source=f.original.getSource('trains'),old=ids(source.data),writes=source.writes.length;
        const previous=f.service();
        if(reject){
            ctx.rejectNetwork=true;
            assert.throws(()=>f.express(1),/Could not apply layout/);
            assert.equal(f.workers.length,0);
            assert.equal(f.service().revision,previous.revision);
        }else{
            f.express(1);
            const oldAck=f.service();
            f.controls.updateSimulationNetwork(false,true);
            const newAck=f.service();assert.equal(newAck.revision,3);
            f.receive(oldAck);f.receive(newAck);
        }
        assert.deepEqual(ids(source.data),old);assert.equal(source.writes.length,writes);
    }
});

test('ordinary loaded fleet withdrawal and an additive paid off-track Stop do not erase current positions',{timeout:15000},async()=>{
    const f=await fixture({city:'new-york',layout:expressBoard('new-york','add')}),{ctx}=f,source=f.original.getSource('trains');
    const initial=f.audit(),old=ids(source.data),writes=source.writes.length;
    ctx.leftPanelMode='route-details';ctx.selectedLineId=1;
    f.controls.changeFleet(ctx.lines.features[0],-1);
    const detail=f.service();
    assert.deepEqual(detail.fleetAck,{id:1,request:1,count:2});
    assert.equal(detail.payload[1].retiring,1);
    f.receive(detail);
    assert.deepEqual(f.audit(),initial,'roster, queues, bank, and time preserved by staged withdrawal');
    assert.deepEqual(ids(source.data),old);assert.equal(source.writes.length,writes);
    ctx.mode='place-station';f.controls.onMapClick({point:{x:100,y:100},lngLat:{lng:-73.92,lat:40.77}});
    const added=f.service();assert.equal(added.revision,2);
    assert.equal(f.workers.at(-1).payload.additive,true);
    f.receive(added);
    const now=f.audit();assert.equal(now.simTime,initial.simTime);assert.equal(now.budget,initial.budget-25e6);
    assert.deepEqual(now.trains,initial.trains);
    const nextQueues=JSON.parse(now.queues);delete nextQueues[7];
    assert.deepEqual(nextQueues,JSON.parse(initial.queues));
    assert.deepEqual(ids(source.data),old);assert.equal(source.writes.length,writes);
});
