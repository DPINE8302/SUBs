import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {CityCamera} from '../city-camera.ts';
import {editTrackDraft} from '../track-blueprint.ts';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=read('index.tsx'),ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const body=name=>{const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(fn,name);return fn.getText();};
const controller=ts.transpile(['nearestBuildStation','inspectMapHit','onMapClick','requestCohort'].map(body).join('\n'),{target:ts.ScriptTarget.ES2022});
const phra=[100.50369,13.747482],rak=[100.52898,13.723084],brooklyn=[-73.9303436,40.7171351];

function fixture({nyc=false,open=false,workspace='construction',send=()=>{},sample,compact=false}={}){
    const CITY=CITY_PROFILES[nyc?'new-york':'bangkok'],network=nyc?nycCorridorLayout():blueCorridorLayout(),camera=new CityCamera();
    camera.update(CITY.center,CITY.scale,CITY.longitudeScale,0,0,390,740);
    const query=[],frames=[],history=[],packets=[],sampled=[];
    const source={data:[]},demandDetailsPanel={innerHTML:'unchanged'};
    let tapped,owner;
    const overlay={dialog:false,layers:false,layersInert:false};
    function surface(){
        return {source,getLayer:id=>id==='lines-main'||id==='demand-bubbles'?{}:null,
            getSource(id){return id==='demand-grid'?this.source:undefined;},
            project:coord=>camera.project(coord),
            queryRenderedFeatures(_point,{layers}){
                query.push([...layers]);
                // A cohort may intentionally hide demand dots; a raw tap remains valid.
                if(!layers.includes('demand-bubbles')||ctx.cohortOverlayActive||!sample)return [];
                const feature=sample(tapped);if(feature)sampled.push(feature);return feature?[{geometry:{coordinates:feature}}]:[];
            }};
    }
    const ctx={map:owner=surface(),mode:'none',panelOpen:open,leftPanelMode:workspace,pendingDemandTap:null,
        selectedDemandPointCoords:open?[-74,40.7]:null,selectedStationId:null,selectedLineId:null,
        NYC_MODE:nyc,cohortOverlayActive:nyc&&open,cohortRequest:20,cohortRequestRevision:undefined,simulationRevision:1,demandDetailsPanel,
        tracksToggle:{checked:false},stationsToggle:{checked:false},demandToggle:{checked:true},
        tracks:{features:network.lines},lines:{features:network.lines},stations:{features:network.stations},
        SNAP_THRESHOLD:15,matchMedia:q=>({matches:compact&&q==='(max-width:700px)'}),editTrackDraft,
        document:{querySelector(selector){
            if(selector==='dialog[open],.modal-backdrop[style*="flex"]')return overlay.dialog?{}:null;
            if(selector==='#network-layers.open:not([inert],[hidden])')return overlay.layers&&!overlay.layersInert?{}:null;
            return null;
        }},
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,refreshDraftEditor(){history.push('draft-edited');},
        setLeftPanelMode(next){history.push(next);ctx.leftPanelMode=next;ctx.panelOpen=true;},
        showPanel(value){ctx.panelOpen=value;},requestAnimationFrame:fn=>frames.push(fn),
        simulationWorker:{postMessage(msg){const record=JSON.parse(JSON.stringify(msg));packets.push(record);send(record);}}};
    vm.runInNewContext(controller,ctx);
    function tap(coords){tapped=coords;const point=camera.project(coords);ctx.onMapClick({point,lngLat:{lng:coords[0],lat:coords[1]}});}
    return {ctx,network,tap,frames,history,query,packets,sampled,owner,surface,overlay,
        flush(){for(const fn of frames.splice(0))fn(11);}};
}

test('a deferred Bangkok Demand tap cannot reclaim a changed map, source, workspace, selected target, or tool',()=>{
    const changed={
        workspace:f=>{f.ctx.leftPanelMode='journey-planner';},
        pane:f=>{f.ctx.panelOpen=true;},
        station:f=>{f.ctx.selectedStationId=3;},
        route:f=>{f.ctx.selectedLineId=1;},
        layer:f=>{f.ctx.demandToggle.checked=false;},
        renderer:f=>{f.ctx.map=f.surface();},
        source:f=>{f.owner.source={data:[]};},
        track:f=>{f.ctx.mode='draw-track';f.tap(rak);},
    };
    for(const [name,interrupt] of Object.entries(changed)){
        const f=fixture();
        f.tap(phra);assert.equal(f.frames.length,1);
        interrupt(f);const now=f.ctx.leftPanelMode,state=f.ctx.mode,open=f.ctx.panelOpen;
        f.flush();
        assert.deepEqual(f.packets,[],name);
        assert.equal(f.ctx.leftPanelMode,now,name);assert.equal(f.ctx.mode,state,name);assert.equal(f.ctx.panelOpen,open,name);
        assert.equal(f.ctx.selectedDemandPointCoords,null,name);
        if(name==='track')assert.deepEqual(Array.from(f.ctx.drawingLinePoints[0]),rak);
        assert.deepEqual(f.history,name==='track'?['draft-edited']:[],name);
        assert.equal(f.network.lines.length,1);assert.equal(f.network.stations.length,6);
    }
});

test('only the latest tap owns the deferred opening; even a newer unhandled tap invalidates a pending one',()=>{
    const two=fixture();two.tap(phra);two.tap(rak);
    assert.equal(two.frames.length,2);two.flush();
    assert.deepEqual(two.packets,[{type:'GET_DEMAND_DETAILS',payload:{coords:rak}}]);
    assert.deepEqual(two.history,['demand-details']);
    const transient=fixture();transient.tap(phra);
    const getLayer=transient.owner.getLayer;
    transient.owner.getLayer=()=>null;transient.tap(rak);transient.owner.getLayer=getLayer;
    transient.flush();assert.deepEqual(transient.packets,[]);assert.deepEqual(transient.history,[]);
});

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),workerSrc=readFileSync(workerUrl,'utf8'),dependencies={};
for(const {fileName} of ts.preProcessFile(workerSrc).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    dependencies[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const workerCode=ts.transpile(workerSrc.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
});
async function packagedWorker(city,layout,beforeReady){
    const packets=new Map(),ticks=[];
    let resolveReady,timer,seed=627;
    const random=Object.create(Math);
    random.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const ready=new Promise(resolve=>{resolveReady=resolve;});
    const self={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},postMessage(msg){
        packets.set(msg.type,msg.payload);
        if(msg.type==='TICK')ticks.push(JSON.stringify(msg));
        if(msg.type==='PLACEMAP_DATA'&&city==='bangkok'||msg.type==='NYC_DATA_STATE'&&msg.payload.state==='ready'&&city==='new-york')resolveReady(msg.payload);
    },async fetch(url){assert.equal(url.protocol,'file:');return new Response(readFileSync(url));}};
    vm.runInNewContext(workerCode,{self,Math:random,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:key=>dependencies[key]});
    const send=msg=>self.onmessage({data:msg});
    send({type:'SET_CITY',payload:{city}});send({type:'UPDATE_NETWORK',payload:{revision:1,...layout,persist:false}});
    beforeReady?.(send,packets);
    send({type:'GET_DEMAND_GRID'});
    const data=await ready;
    return {send,data,packets,grid:packets.get('DEMAND_GRID_DATA')?.features??[],
        replay(steps){
            send({type:'RESTORE_PROGRESS',payload:{simTime:25200,budget:5_000_000_000}});
            send({type:'START'});assert.equal(typeof timer,'function');
            for(let i=0;i<steps;i++)timer();
            send({type:'PAUSE'});
            assert.equal(ticks.length,steps);
            return createHash('sha256').update(ticks.join('\n')).digest('hex');
        }};
}

test('stable Bangkok tap and active NYC cohort keep using the exact local mapped Worker with visible or hidden bubbles',{timeout:10000},async()=>{
    const bkk=await packagedWorker('bangkok',blueCorridorLayout());
    assert.equal(bkk.data.footprints.length,6177);
    const first=fixture({send:bkk.send,sample:p=>bkk.grid.find(f=>f.geometry.coordinates[0]===p[0]&&f.geometry.coordinates[1]===p[1])?.geometry.coordinates});
    first.tap(phra);const oldPoint=first.ctx.selectedDemandPointCoords;assert.equal(oldPoint,null);first.flush();
    assert.deepEqual(first.packets,[{type:'GET_DEMAND_DETAILS',payload:{coords:phra,sampleCoords:phra}}]);
    const detail=bkk.packets.get('DEMAND_DETAILS_RESULT');
    assert.equal(detail.district.name,'Phra Nakhon');assert.equal(detail.hourlyDistribution.reduce((a,b)=>a+b,0),131);
    assert.deepEqual(Array.from(first.ctx.selectedDemandPointCoords),phra);
    first.tap(phra);first.tap(rak);first.flush();
    assert.deepEqual(first.packets.at(-1),{type:'GET_DEMAND_DETAILS',payload:{coords:rak,sampleCoords:rak}});
    assert.equal(first.packets.length,2);assert.equal(bkk.packets.get('DEMAND_DETAILS_RESULT').district.name,'Bang Rak');
    const nyc=await packagedWorker('new-york',nycCorridorLayout());assert.equal(nyc.data.jobs,124492);assert.equal(nyc.grid.length,151);
    const existing=fixture({nyc:true,open:true,workspace:'demand-details',send:nyc.send,
        sample:()=>assert.fail('the active cohort intentionally hides its bubble layer')});
    existing.tap(brooklyn);assert.equal(existing.frames.length,1);existing.flush();
    assert.deepEqual(existing.packets,[{type:'GET_NYC_COHORT',payload:{coords:brooklyn,request:21}}]);
    assert.deepEqual(existing.history,['demand-details']);
    assert.match(existing.ctx.demandDetailsPanel.innerHTML,/Finding the nearest Census home area/);
    assert.equal(nyc.packets.get('NYC_COHORT_RESULT').cohort.home.id,'36047044902');
});

test('a plotted Bangkok bubble uses its exact sample instead of an earlier neighbor within 25 meters',{timeout:10000},async()=>{
    const sample=[100.482798,13.757865],neighbor=[100.482778,13.758051];
    const city=await packagedWorker('bangkok',blueCorridorLayout(),(send,packets)=>{
        send({type:'GET_DEMAND_DETAILS',payload:{coords:sample,sampleCoords:sample}});
        assert.deepEqual(Array.from(packets.get('DEMAND_DETAILS_RESULT').hourlyDistribution),Array(12).fill(0));
    });
    const match=(a,b)=>a[0]===b[0]&&a[1]===b[1];
    const ownPoint=city.grid.find(f=>match(f.geometry.coordinates,sample));
    const otherPoint=city.grid.find(f=>match(f.geometry.coordinates,neighbor));
    assert.ok(ownPoint&&otherPoint&&city.grid.indexOf(otherPoint)<city.grid.indexOf(ownPoint));
    const first=fixture({send:city.send,sample:()=>ownPoint.geometry.coordinates});
    first.tap(sample);first.flush();
    assert.deepEqual(first.packets,[{type:'GET_DEMAND_DETAILS',payload:{coords:sample,sampleCoords:sample}}]);
    const picked=JSON.parse(JSON.stringify(city.packets.get('DEMAND_DETAILS_RESULT')));
    const raw=fixture({send:city.send});
    raw.tap(sample);raw.flush();
    const fallback=JSON.parse(JSON.stringify(city.packets.get('DEMAND_DETAILS_RESULT')));
    assert.deepEqual(raw.packets,[{type:'GET_DEMAND_DETAILS',payload:{coords:sample}}]);
    assert.deepEqual(fallback.hourlyDistribution,[2,2,5,15,21,12,10,14,23,17,8,2]);
    assert.deepEqual({...picked,hourlyDistribution:undefined},{...fallback,hourlyDistribution:undefined});
    assert.equal(picked.district.name,'Bangkok Noi');
    assert.match(picked.nearestRoad,/Arun Ammarin/);
    assert.equal(picked.nearbyStations[0].name,'BL31 Sanam Chai');
    assert.ok(Math.abs(picked.nearbyStations[0].distance-1978.392134)<.001);
    // Do not round a non-matching sample onto a different feature or extend the old radius.
    const get=payload=>{city.send({type:'GET_DEMAND_DETAILS',payload});return city.packets.get('DEMAND_DETAILS_RESULT');};
    const plain=data=>JSON.parse(JSON.stringify(data));
    assert.deepEqual(plain(get({coords:sample,sampleCoords:[sample[0]+1e-8,sample[1]]})),fallback);
    assert.deepEqual(plain(get({coords:sample,sampleCoords:[101,14]})).hourlyDistribution,Array(12).fill(0));
    assert.deepEqual(plain(get({coords:phra,sampleCoords:sample})).hourlyDistribution,picked.hourlyDistribution);
    const quiet=await packagedWorker('bangkok',blueCorridorLayout());
    assert.equal(city.replay(15),quiet.replay(15),'inspecting a bubble may not change any simulation packet');
    assert.deepEqual(picked.hourlyDistribution,[6,6,22,62,83,46,40,55,92,68,31,9]);
});


test('a current dialog or active compact Layers prevents a deferred Demand tap from taking over in either city',{timeout:10000},async()=>{
    for(const city of ['bangkok','new-york']){
        const nyc=city==='new-york',site=nyc?brooklyn:phra;
        const worker=await packagedWorker(city,nyc?nycCorridorLayout():blueCorridorLayout());
        const type=nyc?'GET_NYC_COHORT':'GET_DEMAND_DETAILS';
        for(const [field,compact,expected] of [
            ['dialog',true,0],['dialog',false,0],['layers',true,0],['layers',false,1],
            ['inert',true,1],['none',true,1],
        ]){
            const f=fixture({nyc,compact,send:worker.send});
            f.tap(site);assert.equal(f.frames.length,1);
            if(field==='dialog')f.overlay.dialog=true;
            if(field==='layers'||field==='inert')f.overlay.layers=true;
            if(field==='inert')f.overlay.layersInert=true;
            f.flush();
            assert.equal(f.packets.length,expected);
            assert.equal(f.ctx.leftPanelMode,expected?'demand-details':'construction');
            assert.equal(f.ctx.panelOpen,!!expected);
            if(!expected){
                assert.equal(f.ctx.selectedDemandPointCoords,null);
                assert.deepEqual(f.history,[]);
                f.overlay.dialog=false;f.overlay.layers=false;
                f.tap(site);f.flush();
                assert.equal(f.packets.length,1);assert.equal(f.ctx.leftPanelMode,'demand-details');
            }
            assert.equal(f.packets[0].type,type);
            const result=worker.packets.get(nyc?'NYC_COHORT_RESULT':'DEMAND_DETAILS_RESULT');
            assert.equal(nyc?result.cohort.home.id:result.district.name,nyc?'36047044902':'Phra Nakhon');
        }
    }
});
