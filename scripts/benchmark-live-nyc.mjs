/** Real bundled expanded NYC commute sample in production worker code.
 * node --experimental-strip-types scripts/benchmark-live-nyc.mjs [baseline git ref]
 * Optional NY_BENCH_TICKS=60, NY_BENCH_SIZES=16,757, NY_BENCH_WARMUP=16, NY_BENCH_PROGRESS=1.
 * NY_BENCH_PROFILE_BOUND=1 classifies actual solver calls without changing their result.
 * No browser/FPS or real-world ridership claims.
 */
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {performance} from 'node:perf_hooks';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {createRailTransferBound} from '../rail-transfer-bound.ts';

const root=new URL('../',import.meta.url),worker=new URL('simulation.worker.ts',root);
const read=(name,ref)=>ref?execFileSync('git',['show',ref+':'+name],{cwd:root,encoding:'utf8'}):readFileSync(new URL(name,root),'utf8');
const ticks=Number(process.env.NY_BENCH_TICKS??96);
if(!Number.isSafeInteger(ticks)||ticks<1||ticks>360)throw Error('NY_BENCH_TICKS must be 1–360');
const warmup=Number(process.env.NY_BENCH_WARMUP??16);
if(!Number.isSafeInteger(warmup)||warmup<0||warmup>120)throw Error('NY_BENCH_WARMUP must be 0–120');
const sizes=(process.env.NY_BENCH_SIZES??'16').split(',').map(Number);
const profileBound=process.env.NY_BENCH_PROFILE_BOUND==='1';
if(sizes.some(size=>size!==16&&size!==757))throw Error('NY_BENCH_SIZES must consist of 16 and/or 757');
const progress=(stage,evidence)=>{if(process.env.NY_BENCH_PROGRESS==='1')console.error(JSON.stringify({stage,...evidence}));};

function network(expanded){
    const l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const lines=[...l.lines,...six.lines],stations=[...l.stations,...six.stations];
    if(!expanded)return {lines,stations};
    // Retain the actual MTA starter and its mapped Union Square transfer.
    // Other lines are hypothetical player-built connected corridors, not MTA routes.
    const addedLines=12,extraCoords=757-stations.length+addedLines-1;
    let shared;
    for(let j=0;j<addedLines;j++){
        const count=Math.floor(extraCoords/addedLines)+Number(j<extraCoords%addedLines),id=j+3;
        const coords=Array.from({length:count},(_,i)=>[-74.08+i*.0032,40.691+j*.004+Math.sin(i*.11)*.0004]);
        if(shared)coords[32]=shared;
        shared=coords[31];
        for(const [i,c] of coords.entries()){
            if(j&&i===32)continue;
            const k=stations.length+1;
            stations.push({type:'Feature',id:k,geometry:{type:'Point',coordinates:c},properties:{id:k,name:'Synthetic stop '+k}});
        }
        lines.push({type:'Feature',id,geometry:{type:'LineString',coordinates:coords},properties:{id,interval:240,fleet:8}});
    }
    if(stations.length!==757)throw Error('Unexpected stress network size');
    return normalizeLayout({lines,stations});
}

// Roll up nested path timing. Times overlap by design, do not sum them.
const named=['nearbyServedStops','nycStationAccess','scheduledProfileJourney','spawnPassengers','updateTrains'];
async function compileWorker(ref){
    let source=read('simulation.worker.ts',ref);const deps={};
    for(const {fileName} of ts.preProcessFile(source).importedFiles){
        if(!fileName.startsWith('.'))continue;
        const p=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',worker);
        deps[fileName]=await import(p.href,p.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
    }
    for(const name of named){
        const declaration='function '+name+'(';
        if(!source.includes(declaration))throw Error('Profile boundary not found: '+name);
        source=source.replace(declaration,`function ${name}(...args){return benchProfile('${name}',()=>${name}Raw(...args));}\nfunction ${name}Raw(`);
    }
    if(profileBound)source=source.replace('function updateNetwork(',
        'self.readBoundFixture=()=>({lines:Object.values(simLines),transfers:stationTransfers}); function updateNetwork(');
    source=source.replaceAll('import.meta.url',JSON.stringify(worker.href));
    return {deps,script:new vm.Script(ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{filename:'simulation.worker.ts'})};
}
const quantile=(a,q)=>[...a].sort((x,y)=>x-y)[Math.floor(a.length*q)];
const n=x=>+x.toFixed(3);
async function run(compiled,size){
    let seed=627,tick,last,route,ready=Promise.withResolvers(),profileOn=false,topologyBound;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const fetches=new Set(),profiles=new Map();
    const benchProfile=(key,f)=>{
        if(!profileOn)return f();
        const start=performance.now(),result=f(),elapsed=performance.now()-start;
        const stats=profiles.get(key)??{calls:0,ms:0};stats.calls++;stats.ms+=elapsed;profiles.set(key,stats);
        return result;
    };
    const self={
        setInterval:f=>(tick=f,1),clearInterval:()=>{tick=null;},
        fetch:async url=>{fetches.add(url.pathname.split('/').at(-1));return new Response(gunzipSync(readFileSync(url)));},
        postMessage({type,payload}){
            if(type==='TICK')last=payload;
            if(type==='NYC_DATA_STATE'&&payload.state==='ready'&&payload.extended)ready.resolve(payload);
            if(type==='NYC_EXTENDED_UNAVAILABLE')ready.reject(Error('Could not load the shipped extended commute pack.'));
            if(type==='JOURNEY_PLAN_RESULT')route=payload;
        }
    };
    const modules={...compiled.deps};
    const tt=modules['./timetable-profile'];
    modules['./timetable-profile']={...tt,forecastRuns:(...args)=>benchProfile('forecastRuns',()=>tt.forecastRuns(...args)),
        chooseTimetableJourney:(...args)=>{
            const possible=topologyBound?.(args[0],args[1])??true;
            const key=profileBound?(possible?'chooseWithinBound':'chooseOutsideBound'):'chooseTimetableJourney';
            const trip=benchProfile(key,()=>tt.chooseTimetableJourney(...args));
            if(!possible&&trip)throw Error('An apparently impossible trip returned a real itinerary');
            return trip;
        }};
    compiled.script.runInNewContext({self,URL,Math:math,TextDecoder,Response,Blob,DecompressionStream,benchProfile,exports:{},require:f=>modules[f]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const layout=network(size===757);
    send('SET_CITY',{city:'new-york'});send('GET_DEMAND_GRID');send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    if(profileBound){const observed=self.readBoundFixture();topologyBound=createRailTransferBound(observed.lines,observed.transfers);}
    const pack=await Promise.race([ready.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Extended NYC sample did not become active')),8000).unref())]);
    if(pack.jobs!==306779)throw Error('Unexpected census job pack');
    send('RESTORE_PROGRESS',{simTime:8*3600,budget:5e9});
    progress('census ready',{stations:layout.stations.length,jobs:pack.jobs});
    // Fetch and decode the shipped pedestrian network and plan an actual mapped trip before timing regular ticks.
    const origin=layout.stations.find(s=>s.id===6).geometry.coordinates,destination=layout.stations.find(s=>s.id===7).geometry.coordinates;
    const planStart=performance.now();send('PLAN_JOURNEY',{origin,destination,request:1});
    for(let i=0;i<300&&!route;i++)await new Promise(resolve=>setTimeout(resolve,10));
    if(!route?.route||!fetches.has('nyc-walk.pack.gz'))throw Error('Cannot check a local journey on the packaged walk graph');
    progress('walk+route ready',{stations:layout.stations.length,wallMs:n(performance.now()-planStart)});
    const tape=createHash('sha256');tape.update(JSON.stringify(route));
    send('START');for(let i=0;i<warmup;i++)tick();
    progress('running',{stations:layout.stations.length,warmup,ticks});
    const timing=[];profileOn=true;
    for(let i=0;i<ticks;i++){
        const start=performance.now();tick();timing.push(performance.now()-start);
        tape.update(JSON.stringify(last));
        if(i===0||i===ticks-1||(i+1)%12===0)progress('sample',{stations:layout.stations.length,tick:i+1,ms:n(timing[i])});
    }
    profileOn=false;
    if(!last.nycDemand.mappedAlternatives||last.sandboxModes.rail<1||last.trains.features.length<2)throw Error('Fixture not running actual modeled service');
    return {stations:layout.stations.length,lines:layout.lines.length,trains:last.trains.features.length,jobs:pack.jobs,ticks,warmup,
        elapsedGameSeconds:last.simTime-8*3600,lookupAssets:[...fetches].sort(),arrivals:last.totalRidership,
        transfers:last.transfersDelivered,modeCounts:last.sandboxModes,budget:last.budget,tickP50:n(quantile(timing,.5)),tickP95:n(quantile(timing,.95)),
        tickMax:n(Math.max(...timing)),tickTotalMs:n(timing.reduce((s,x)=>s+x,0)),
        parts:Object.fromEntries([...profiles].map(([k,v])=>[k,{calls:v.calls,totalMs:n(v.ms)}])),traceSHA256:tape.digest('hex')};
}
const original=process.argv[2]?await compileWorker(process.argv[2]):null,active=await compileWorker();
for(const size of sizes){
    const before=original?await run(original,size):null,after=await run(active,size);
    const equalTrace=before?before.traceSHA256===after.traceSHA256:null;
    console.log(JSON.stringify({baseline:process.argv[2]??null,before,after,equalTrace}));
    if(equalTrace===false)throw Error('A route or fixed worker outcome changed');
}
