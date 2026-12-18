import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout,normalizeProgress,createDraftWriteGuard} from '../scenario-storage.ts';
import {departureInterval} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {emptyFareComparison} from '../fare-policy.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),input=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName:name} of ts.preProcessFile(input).importedFiles){
    if(!name.startsWith('.'))continue;
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerUrl);
    deps[name]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(input.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)).replace('function updateNetwork(',
    'self.read=()=>({trains,stationQueues,allPassengers,simTime,budget,fareReceipts});function updateNetwork('),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const appSource=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
function part(a,b){
    const start=appSource.indexOf(a),end=appSource.indexOf(b,start+a.length);
    assert.ok(start>=0&&end>start,a);return appSource.slice(start,end);
}
const controls=ts.transpile(part('function currentLayout()','function runManualSave()')+
    part('function changeInterval(','function updateFundingDisplay(')+
    '\nfunction bind(container,line,currentService){'+part('        const intervalPicker=','        for (const btn of container.querySelectorAll<HTMLButtonElement>')+
    '\n} bind(container,line,()=>line);',{target:ts.ScriptTarget.ES2022});
const setups=[['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]];
const progress=()=>normalizeProgress({simTime:25200,budget:5e9,fareCents:60});

async function boot(city,layout,{mode,packed=true,opening=progress()}={}){
    let timer,seed=627,ready;
    const messages=[],math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const assets=new Promise(resolve=>ready=resolve);
    const self={postMessage(raw){
        const m=structuredClone(raw);messages.push(m);
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready();
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    if(packed)self.fetch=async(url)=>new Response(gunzipSync(readFileSync(url)));
    vm.runInNewContext(worker,{self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    if(mode==='CAREER')send('SET_CAREER');
    send('SET_CITY',{city});
    if(mode&&mode!=='CAREER')send('SET_'+mode,{enabled:true});
    send('RESTORE_PROGRESS',opening);
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    if(packed){send('GET_DEMAND_GRID');await assets;}
    return {send,messages,live:self.read,tick(){assert.ok(timer);timer();return messages.findLast(x=>x.type==='TICK').payload;}};
}

function action(w,board,opening=progress()){
    const records=new Map(),writes=[],posts=[],storage={getItem:k=>records.get(k)??null,
        setItem(k,v){records.set(k,v);writes.push(v);}};
    const draftWriteGuard=createDraftWriteGuard(storage);
    draftWriteGuard.load();
    const line=board.lines[0],picker={},container={querySelector:()=>picker};
    vm.runInNewContext(controls,{container,line,lines:{features:board.lines},stations:{features:board.stations},
        normalizeLayout,departureInterval,createServiceScheduleFeedback,emptyFareComparison,
        CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,rushStarted:false,
        suppressSave:false,draftStatus:{},draftWriteGuard,lastSavedTimestamp:undefined,lastProgressSave:undefined,
        savedMinute:undefined,simulationProgress:opening,simulationRevision:1,leftPanelMode:'route-details',estimateFare:{},
        pendingRetainedFare:undefined,pendingFareReset:undefined,serviceScheduleFeedback:createServiceScheduleFeedback(),
        simulationWorker:{postMessage(m){posts.push(structuredClone(m));w.send(m.type,m.payload);}},
        renderRush(){},renderRouteDetailsPanel(){},invalidateTrip(){}});
    return {edit(value){picker.value=String(value);picker.onchange();},
        draft:()=>draftWriteGuard.load(),writes,posts};
}

for(const [city,layout] of setups){
    for(const [before,after,edits] of [[0,120,[120]],[120,0,[0]],[0,120,[120,0,120]]]){
        test(city+' pristine '+before+' → '+edits.join(' → ')+' matches its cold save exactly',{timeout:15000},async()=>{
            const board=normalizeLayout(layout());
            Object.assign(board.lines[0].properties,{interval:before,fleet:4});
            const live=await boot(city,board),shown=action(live,board);
            const physical=[...live.live().trains],money=live.live().budget;
            const ids=physical.map(t=>t.id),stop=board.stations[0].id,rif=board.lines[0].id;
            live.send('WATCH_INSPECTOR',{stationId:stop,lineId:rif});
            for(const value of edits)shown.edit(value);
            const saved=shown.draft();
            assert.equal(saved.layout.lines[0].properties.interval,after);
            assert.equal(shown.writes.length,edits.length);
            assert.deepEqual(shown.posts.map((m,i)=>m.payload),edits.map((interval,i)=>({id:rif,interval,revision:1,request:i+1})));
            assert.equal(saved.progress.simTime,25200);
            assert.equal(saved.progress.budget,money);
            assert.deepEqual(Array.from(live.live().trains,t=>t.id),ids);
            live.live().trains.forEach((t,i)=>assert.equal(t,physical[i],'no replacement train'));
            assert.equal(live.live().budget,money);
            assert.equal(live.live().fareReceipts,0);
            assert.equal(Object.keys(live.live().allPassengers).length,0);
            const reload=await boot(city,saved.layout,{opening:saved.progress});
            reload.send('WATCH_INSPECTOR',{stationId:stop,lineId:rif});
            assert.deepEqual(structuredClone(live.live()),structuredClone(reload.live()));
            assert.deepEqual(live.messages.findLast(m=>m.type==='INSPECTOR_TELEMETRY'),
                reload.messages.findLast(m=>m.type==='INSPECTOR_TELEMETRY'));
            live.send('START');reload.send('START');
            for(let i=0;i<120;i++)assert.deepEqual(live.tick(),reload.tick());
            const final=live.messages.findLast(m=>m.type==='TICK').payload;
            assert.ok(final.fareReceipts>0&&final.totalRidership>0);
        });
    }

    test(city+' first processed tick and loaded Pause preserve exact train and rider placement',{timeout:15000},async()=>{
        for(const ticks of [1,60]){
            const board=normalizeLayout(layout());board.lines[0].properties.interval=0;
            const w=await boot(city,board);w.send('START');
            for(let step=0;step<ticks;step++)w.tick();
            w.send('PAUSE');const prior=structuredClone(w.live());
            if(ticks>1)assert.ok(Object.keys(prior.allPassengers).length>0);
            w.send('SET_INTERVAL',{id:board.lines[0].id,interval:120,revision:1,request:1});
            assert.deepEqual(structuredClone(w.live()),prior);
            w.send('START');assert.equal(w.tick().simTime,prior.simTime+12);
        }
    });
}

test('legacy, active timer, adjusted fleets, stale revisions and nonoperating layouts do not re-place trains',async()=>{
    const full=normalizeLayout(blueCorridorLayout());Object.assign(full.lines[0].properties,{interval:0,fleet:4});
    const fleetAdjusted=normalizeLayout(blueCorridorLayout());Object.assign(fleetAdjusted.lines[0].properties,{interval:120,fleet:4});
    const noOperatingLine={...full,stations:full.stations.slice(0,1)};
    const f=async board=>boot('bangkok',structuredClone(board),{packed:false});
    for(const [i,board] of [full,full,fleetAdjusted,full,noOperatingLine,full,full].entries()){
        const w=await f(board);
        if(i===1)w.send('START');
        if(i===2)w.send('SET_FLEET',{id:1,count:5,revision:1,request:1});
        if(i===5)w.send('UPDATE_NETWORK',{...full,stations:[...full.stations,{type:'Feature',id:99,
            geometry:{type:'Point',coordinates:[100.65,13.75]},properties:{id:99,name:'Detached',cost:0}}],
            revision:2,persist:false,additive:true});
        const before=structuredClone(w.live()),n=w.messages.length;
        w.send('SET_INTERVAL',i===0?{id:1,interval:120}:
            {id:i===6?99:1,interval:i===2?0:120,revision:i===3?0:i===5?2:1,request:1});
        assert.deepEqual(structuredClone(w.live()),before,'control '+i);
        if(i===3||i===6)assert.equal(w.messages.length,n,'stale or absent target received no acknowledgement');
    }
});

test('shared-service and protected caller formations are not changed before play',async()=>{
    const shared=normalizeLayout(blueCorridorLayout()),local=shared.lines[0];
    local.properties.interval=120;
    shared.lines.push({...local,id:2,properties:{...local.properties,id:2,sharedWith:1,interval:120,fleet:2}});
    for(const [mode,board] of [[undefined,shared],['CAREER',normalizeLayout(blueCorridorLayout())],
        ['ARL',normalizeLayout(arlCorridorLayout(4,360))],['RUSH',normalizeLayout(rushStarterLayout())]]){
        const line=board.lines[0];line.properties.interval=120;
        const w=await boot('bangkok',board,{mode,packed:false});
        const before=structuredClone(w.live());
        w.send('SET_INTERVAL',{id:line.id,interval:0,revision:1,request:1});
        assert.deepEqual(structuredClone(w.live()),before);
        if(mode===undefined){
            w.send('SET_INTERVAL',{id:2,interval:0,revision:1,request:2});
            assert.deepEqual(structuredClone(w.live()),before);
        }
    }
});
