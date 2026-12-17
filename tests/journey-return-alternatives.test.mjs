import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function engine(city,layout={lines:[],stations:[]}){
    const pending=new Map(),self={postMessage(m){pending.get(m.type)?.(m.payload);},
        async fetch(url){assert.equal(url.protocol,'file:');return new Response(gunzipSync(readFileSync(url)));}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
    return (type,result,payload)=>new Promise(resolve=>{pending.set(result,resolve);send(type,payload);});
}
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return app.slice(i,j);};
const lifecycle=ts.transpile([
    part('function mapFullWalk(', 'function requestFullWalk('),
    part('function clearDrive(', 'function requestDrive('),
    part('function hideTripMap(', 'function clearJourney('),
    part('function planJourney(', 'function invalidateTrip('),
    part('function resumeTripView(', 'type JourneyFocusMap'),
    part('function showJourneyOnMap(', 'function nearestBuildStation('),
    'function renderJourneyPlannerPanel(){let resultHtml="";const hasBoth=!!journeyOrigin&&!!journeyDestination;',
    part('    if(hasBoth&&journeyResult&&!RUSH_MODE){', '    const example=demoCoordinates'),
    'witness.html=resultHtml;}',
    'function receive(type,payload){if(false){',
    part("        } else if(type==='FULL_WALK_RESULT'){","        } else if(type==='NYC_COHORT_RESULT'){"),'}}',
    'globalThis.harness={hideTripMap,resumeTripView,planJourney,receive};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function view({city,journey,drive,walk,origin,destination,lines=[]}){
    const layers={},witness={},requests=[],ny=city==='new-york';
    const ctx={journeyResult:journey,tripNeedsRefresh:false,tripChecking:false,tripAutoRetry:true,
        journeyRequest:5,dispatchRevision:0,journeyOrigin:{coordinates:origin},journeyDestination:{coordinates:destination},
        driveResult:drive,driveVisible:!!drive,drivePending:false,fullWalk:walk,fullWalkVisible:!!walk,fullWalkPending:false,
        RUSH_MODE:false,NYC_MODE:ny,CITY:{name:ny?'New York':'Bangkok'},WALK_SPEED_MPS:1.4,lines:{features:lines},
        leftPanelMode:'journey-planner',journeyPlannerPanel:{querySelector:()=>null},witness,
        simulationWorker:{postMessage:m=>requests.push(m)},formatJourneyTime:n=>n+'s',
        updateDataSource:(id,fc)=>{layers[id]=fc.features;}};
    vm.runInNewContext(lifecycle,ctx);
    return {...ctx.harness,ctx,witness,layers,requests,counts:()=>({
        road:layers['journey-road']?.length??0,walk:layers['journey-full-walk']?.length??0,rail:layers['journey-route']?.length??0,
    })};
}
async function options(city,origin,destination,network){
    const request=engine(city,network),data={request:5,dispatchRevision:0,origin,destination};
    const journey=await request('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',data);
    const drive=(await request('PLAN_DRIVE','DRIVE_PLAN_RESULT',data)).road;
    const walk=city==='new-york'?(await request('PLAN_FULL_WALK','FULL_WALK_RESULT',data)).walk:null;
    assert.equal(drive.state,'routed');if(city==='new-york')assert.equal(walk.state,'routed');
    return {city,journey,drive,walk,origin,destination,lines:network?.lines};
}
test('both mapped cities remember each separately shown alternative through two returns even with no rail',{timeout:10000},async()=>{
    for(const [city,start,end] of [
        ['bangkok',[100.48708,13.7468],[100.501,13.7489]],
        ['new-york',[-74.002578,40.739777],[-73.99099,40.73448]],
    ]){
        const p=await options(city,start,end);
        assert.equal(p.journey.route,undefined);assert.match(p.journey.reason,/No connected rail trip/);
        const f=view(p),vis={road:1,walk:p.walk?1:0,rail:0};
        for(let i=0;i<2;i++){
            f.hideTripMap();assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});f.resumeTripView();
            assert.deepEqual(f.counts(),vis);
            assert.equal(f.layers['journey-road'][0].geometry.coordinates,p.drive.coords);
            assert.match(f.witness.html,/Hide car route/);
            if(p.walk){
                assert.equal(f.layers['journey-full-walk'][0].geometry.coordinates,p.walk.coords);
                assert.match(f.witness.html,/Hide walking route/);
            }else assert.doesNotMatch(f.witness.html,/WALKING · NEW YORK/);
        }
        if(p.walk){
            f.ctx.driveVisible=false;f.hideTripMap();f.resumeTripView();
            assert.deepEqual(f.counts(),{road:0,walk:1,rail:0},'driving opt-out does not affect the walking layer');
            f.ctx.driveVisible=true;f.ctx.fullWalkVisible=false;f.hideTripMap();f.resumeTripView();
            assert.deepEqual(f.counts(),{road:1,walk:0,rail:0},'walking opt-out does not affect the driving layer');
        }
        f.ctx.driveVisible=false;f.ctx.fullWalkVisible=false;f.hideTripMap();f.resumeTripView();
        assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
        assert.match(f.witness.html,/Show car route/);
        if(p.walk)assert.match(f.witness.html,/Show walking route/);
        assert.equal(f.requests.length,0,'ordinary reopen never replans');
        f.ctx.driveVisible=true;f.ctx.fullWalkVisible=!!p.walk;f.resumeTripView();
        f.ctx.journeyDestination={coordinates:[end[0]+.001,end[1]]};f.planJourney();
        f.receive('DRIVE_PLAN_RESULT',{request:5,road:p.drive});f.receive('FULL_WALK_RESULT',{request:5,walk:p.walk});
        f.resumeTripView();
        assert.deepEqual(f.counts(),{road:0,walk:0,rail:0});
        assert.equal(f.ctx.journeyRequest,6);assert.equal(f.requests.length,1);
        assert.equal(f.ctx.driveResult,undefined);assert.equal(f.ctx.fullWalk,undefined);
    }
});
test('a real positive Manhattan L trip still redraws its rail, road and walk independently after a return',{timeout:10000},async()=>{
    const L=nycCorridorLayout(),p=await options('new-york',L.stations[0].geometry.coordinates,L.stations.at(-1).geometry.coordinates,L);
    assert.ok(p.journey.route?.legs.length>0);assert.equal(p.journey.route.legs[0].lineId,1);
    const f=view(p);
    f.hideTripMap();f.resumeTripView();
    assert.deepEqual(f.counts(),{rail:1,road:1,walk:1});
    assert.equal(f.requests.length,0);
});
