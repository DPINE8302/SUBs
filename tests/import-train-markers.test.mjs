import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout,normalizeProgress,MAX_IMPORT_BYTES} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {emptyFareComparison} from '../fare-policy.ts';
import {normalizeFunding,fundingEarned} from '../city-funding.ts';

const index=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',index,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const node=name=>{const n=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);assert.ok(n,name);return n;};
const seed=node('setupMapLayers').body.statements.find(s=>s.getText(ast).startsWith("map.addSource('trains',"));
assert.ok(seed);
const start=index.indexOf("        } else if (type === 'TICK') {");
const end=index.indexOf("        } else if (type === 'INCIDENT_EVENT') {",start);
assert.ok(start>0&&end>start);
const appCode=new vm.Script(ts.transpile([
    'let latestImportSelection=0;',
    ...['handleImportScenario','loadScenario','updateSimulationNetwork','updateDataSource'].map(name=>node(name).getText(ast)),
    'function seedTrains(){'+seed.getText(ast)+'}',
    'function receive(e){const {type,payload}=e.data;if(false){'+index.slice(start,end)+'}}',
    'globalThis.ctxHandlers={handleImportScenario,loadScenario,updateSimulationNetwork,seedTrains,receive};',
].join('\n'),{target:ts.ScriptTarget.ES2022}));

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:name} of ts.preProcessFile(raw).importedFiles){
    if(!name.startsWith('.'))continue;
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerUrl);
    deps.set(name,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const ids=fc=>[...fc.features].map(feature=>feature.properties.id);
const stock=blueCorridorLayout();
const imported=arlCorridorLayout();
const file=layout=>{const text=JSON.stringify(layout);return {text,size:Buffer.byteLength(text)};};

async function fixture({store='saved',rush=false}={}){
    let frame,workerService,timer,ready,random=627;
    const workers=[],inputs=[],reads=[],stores=[],noop=()=>{};
    const math=Object.create(Math);math.random=()=>((random=(Math.imul(1664525,random)+1013904223)>>>0)/4294967296);
    const packaged=new Promise(resolve=>ready=resolve);
    const self={
        setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},
        postMessage(data){if(data.type==='TICK')frame=structuredClone(data);
            if(data.type==='SERVICE_STATE')workerService=structuredClone(data);
            if(data.type==='PLACEMAP_DATA')ready();},
        async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));},
    };
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:name=>deps.get(name)});
    const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
    send('SET_CITY',{city:'bangkok'});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...stock,revision:1,persist:false});
    send('GET_DEMAND_GRID');await packaged;
    send('START');for(let i=0;i<110;i++)timer();
    send('PAUSE');assert.equal(timer,undefined);
    assert.equal(frame.payload.simTime,26520);assert.deepEqual(ids(frame.payload.trains),[1,2,3,4]);
    const prior=frame;
    const fc=features=>({type:'FeatureCollection',features:structuredClone(features)});
    const stop=stock.stations[1];
    const ctx={lines:fc(stock.lines),stations:fc(stock.stations),trains:fc([]),simulationRevision:1,map:null,
        stationService:null,selectedLineId:1,selectedStationId:stop.id,hoveredStationId:stop.id,leftPanelMode:'station-details',panelOpen:true,mode:'none',
        nextStationId:7,nextLineId:2,simulationProgress:{simTime:25200,budget:5e9,fareCents:60},draftStatus:{},
        CAREER_MODE:false,ARL_MODE:false,NYC_MODE:false,RUSH_MODE:rush,isPlaying:false,rushStarted:false,rushState:{done:false},
        Error,MAX_IMPORT_BYTES,normalizeLayout,normalizeProgress,normalizeFunding,fundingEarned,emptyFareComparison,
        estimateFare:{},pendingFareReset:undefined,catchmentDemand:{source:'mapped'},inspectorWatch:'',
        rushResetErased:false,stationRidership:{},lineRidership:{},serviceCounts:{},confirmedServiceRevision:-1,
        transfersDelivered:0,fareReceipts:0,operatingSpend:0,stationOverhead:0,lineAccounts:{},servicePayments:0,
        sandboxModes:{},nycConnectedChoices:false,completedSessionTrips:0,savedMinute:Math.floor(prior.payload.simTime/60),lastProgressSave:Date.now(),
        trainsCountDisplay:{},ridershipDisplay:{},cashflowDisplay:{},waitTimeDisplay:{},
        clearStationService(){return false;},clearStationHover(){ctx.hoveredStationId=null;},
        selectStationForInspection(id){ctx.selectedStationId=id;},showPanel(open){ctx.panelOpen=open;},
        simulationWorker:{postMessage({type,payload}){
            if(ctx.rejectNetwork&&type==='UPDATE_NETWORK')throw Error('Could not apply layout in fixture');
            workers.push({type,payload:structuredClone(payload)});send(type,payload);
        }},
        document:{querySelector:()=>null,createElement(tag){assert.equal(tag,'input');return {click(){inputs.push(this);}};}},
        FileReader:class{readAsText(blob){reads.push(({fail=false}={})=>{
            if(fail)this.onerror?.({target:this});else this.onload?.({target:{result:blob.text}});
        });}},
        serviceScheduleFeedback:{observe:noop},formatNumber:String,formatLedger:String,formatCashflow:String,formatTime:String,
        stationServiceStop:()=>null,renderRouteDetailsPanel:noop,renderStationDetails:noop,setSelectedLine:noop,
        refreshTrackSpeeds:noop,refreshSix:noop,renderFirstService:noop,renderRush:noop,
        watchInspector:noop,replaceStationQueueObservation:noop,updateProgressDisplay:noop,updateJourneyAge:noop,invalidateTrip:noop,
        storeLayout(){stores.push(store);return store;},
        prepareRush(){ctx.rushStarted=false;ctx.ctxHandlers.updateSimulationNetwork(false);},showErrorBanner:noop,setPlaying:noop,
    };
    vm.createContext(ctx);appCode.runInContext(ctx);
    const controls=ctx.ctxHandlers;
    const receive=packet=>controls.receive({data:structuredClone(packet)});
    class Renderer{
        constructor(ready){this.sources=new Map();if(ready){ctx.map=this;controls.seedTrains();}}
        addSource(id,{data}){
            const source={data:structuredClone(data),writes:[],setData(next){this.data=structuredClone(next);this.writes.push(this.data);}};
            this.sources.set(id,source);
        }
        getSource(id){return this.sources.get(id);}
    }
    const original=new Renderer(true);ctx.map=original;
    receive(prior);assert.deepEqual(ids(ctx.trains),[1,2,3,4]);assert.deepEqual(ids(original.getSource('trains').data),[1,2,3,4]);
    stores.length=0;
    const select=blob=>{
        controls.handleImportScenario();
        inputs.at(-1).onchange({target:{files:blob?[blob]:[]}});
    };
    const replace=ready=>{const renderer=new Renderer(ready);ctx.map=renderer;return renderer;};
    return {ctx,controls,original,workers,reads,stores,prior,select,replace,receive,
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
    }
});
