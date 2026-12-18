import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {connectedStopCount} from '../shared-service.ts';
import {fleetSize,MAX_FLEET} from '../service-fleet.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const url=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(url,'utf8'),deps={},assets=new Map();
for(const {fileName:name} of ts.preProcessFile(source).importedFiles){
    if(!name.startsWith('.'))continue;
    const path=new URL(name.endsWith('.json')?name:name+'.ts',url);
    deps[name]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const expose=`self.spacingObservation=()=>({
    trains:trains.map(t=>({id:t.id,line:t.lineId,x:t.distanceAlongLine,state:t.state,dir:t.direction,at:t.currentStationIndex,
        range:simLines[t.lineId].length,pax:t.passengers.map(p=>p.id)})),
    queue:Object.values(stationQueues).flatMap(q=>q.map(p=>p.id)),
    active:Object.keys(allPassengers).map(Number)
});`;
const worker=new vm.Script(ts.transpile(source.replace('function updateTrains()',expose+'function updateTrains()')
    // Only for the test which activates the new behavior against an already stacked legacy live state.
    .replace('const yards=new Map<SimLine,AutoTerminalYard>();','const yards=new Map<SimLine,AutoTerminalYard>();if(!self.enableSpacing)return yards;')
    .replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=name=>ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(ast);
const bind=app.match(/        for \(const btn of container\.querySelectorAll<HTMLButtonElement>\('button\[data-fleet\]'\)\) \{[\s\S]*?\n        \}/)?.[0];
assert.ok(bind);
const fleet=new vm.Script(ts.transpile(fn('changeFleet')+'\nfunction mountFleet(container,currentService){'+bind+'\n}',
    {target:ts.ScriptTarget.ES2022}));

async function boot(city,{mode='ordinary',count=8,timed=false,shared=false,short=false,legacy=false}={}){
    const layout=mode==='arl'?arlCorridorLayout():mode==='rush'?rushStarterLayout():city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const own=layout.lines[0];
    Object.assign(own.properties,{interval:timed?120:0,fleet:count});
    if(shared)layout.lines.push({...own,id:2,properties:{...own.properties,id:2,sharedWith:1,interval:180,fleet:2,cost:0,color:'#C44E25'}});
    if(short){
        const a=own.geometry.coordinates[0],b=[a[0]+.000036,a[1]];
        own.geometry.coordinates=[a,b];layout.stations.splice(2);
        layout.stations[0].geometry.coordinates=a;layout.stations[1].geometry.coordinates=b;
    }
    let timer,seed=627,ready,tick,reply;
    const pack=new Promise(resolve=>ready=resolve),math=Object.create(Math),commands=[];
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={enableSpacing:!legacy,postMessage(m){
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready();
        if(m.type==='SERVICE_STATE')reply=structuredClone(m);
        if(m.type==='TICK')tick=structuredClone(m.payload);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},fetch:async file=>{
        assert.equal(file.protocol,'file:');
        if(!assets.has(file.href))assets.set(file.href,gunzipSync(readFileSync(file)));
        return new Response(assets.get(file.href));
    }};
    worker.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>{commands.push(structuredClone({type,payload}));self.onmessage({data:{type,payload}});};
    if(mode==='career')send('SET_CAREER');
    send('SET_CITY',{city});
    if(mode==='arl'||mode==='rush')send('SET_'+mode.toUpperCase(),{enabled:true});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...normalizeLayout(layout),revision:1,persist:false});send('GET_DEMAND_GRID');await pack;
    function addFourThroughService(){
        const button={dataset:{fleet:'1'},disabled:false},noop=()=>{};
        let writes=0;
        const ctx={CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,rushState:{done:false},fleetSize,MAX_FLEET,selectedLineId:1,
            lines:{features:layout.lines},stations:{features:layout.stations},connectedStopCount,simulationRevision:1,
            serviceCounts:{1:{active:4}},fleetChangeMessage:'',pendingRetainedFare:undefined,fareFleetRequest:0,pendingFareReset:undefined,
            estimateFare:{},emptyFareComparison:()=>({}),leftPanelMode:'route-details',invalidateTrip:noop,
            storeLayout(){writes++;},renderRush:noop,renderRouteDetailsPanel:noop,simulationWorker:{postMessage:m=>send(m.type,m.payload)}};
        fleet.runInNewContext(ctx);
        ctx.mountFleet({querySelectorAll:()=>[button]},()=>own);
        const first=commands.length;
        for(let i=0;i<4;i++)button.onclick();
        assert.equal(writes,4);
        assert.deepEqual(commands.slice(first),[5,6,7,8].map((count,i)=>({type:'SET_FLEET',
            payload:{id:1,count,revision:1,request:i+1}})));
        assert.equal(reply.payload[1].active,8);
    }
    return {send,addFourThroughService,read:()=>structuredClone(self.spacingObservation()),last:()=>tick,ack:()=>reply,
        enable(){self.enableSpacing=true;},step(){assert.equal(typeof timer,'function');timer();return tick;}};
}
function close(a,b){assert.ok(Math.abs(a-b)<.001,`${a} != ${b}`);}
function reconcile(w,frame){
    const {trains,queue,active}=w.read();
    const placed=queue.concat(trains.flatMap(t=>t.pax));
    assert.equal(new Set(placed).size,placed.length,'each booked rider is in exactly one physical place');
    assert.deepEqual(placed.sort((a,b)=>a-b),active.sort((a,b)=>a-b));
    close(Object.values(frame.lineAccounts).reduce((sum,line)=>sum+line.revenue,0),frame.fareReceipts);
    close(Object.values(frame.lineAccounts).reduce((sum,line)=>sum+line.movement+line.crew,0)+frame.stationOverhead,frame.operatingSpend);
}
function gaps(trains){
    const pairs=[];
    for(let i=0;i<trains.length;i++)for(let j=0;j<i;j++){
        const a=trains[i],b=trains[j];
        if(a.line===b.line&&a.state==='moving'&&b.state==='moving'&&Math.min(a.x,b.x)>=220&&Math.max(a.x,b.x)<=a.range-220)
            pairs.push({a,b,spacing:Math.abs(a.x-b.x)});
    }
    return pairs;
}
const cities=['bangkok','new-york'];
for(const city of cities)test(city+' independent Auto safely spaces cold and actual mounted additions in both directions',{timeout:26000},async()=>{
    for(const expand of [false,true]){
        const w=await boot(city,{count:expand?4:8});
        if(expand)w.addFourThroughService();
        w.send('START');
        let frame,opposing=0;const moving=[0,0];
        const visited=[new Set(),new Set()];
        for(let i=0;i<300;i++){
            frame=w.step();reconcile(w,frame);
            const {trains}=w.read();
            assert.equal(trains.length,8);
            for(const t of trains)if(t.state==='dwelling')visited[t.dir===1?0:1].add(t.id);
            for(const p of gaps(trains)){
                if(p.a.dir===p.b.dir){
                    moving[p.a.dir===1?0:1]++;
                    assert.ok(p.spacing>=125-1e-6,'same track and direction has actual separation');
                    const markers=frame.trains.features.filter(f=>f.properties.id===p.a.id||f.properties.id===p.b.id);
                    assert.equal(markers.length,2);assert.notDeepEqual(markers[0].geometry.coordinates,markers[1].geometry.coordinates);
                }else if(p.spacing<125)opposing++;
            }
        }
        assert.ok(moving.every(n=>n>0)&&opposing>0,'both same-direction streams are spaced without restricting opposite-direction passing');
        assert.deepEqual(visited.map(v=>v.size),[8,8]);
        assert.equal(frame.totalRidership,city==='bangkok'?(expand?3886:3897):(expand?528:506));
        close(frame.totalRidership*.6,frame.fareReceipts);
    }
});
test('very short authored calls stay usable; every consist serves both directions',async()=>{
    for(const city of cities){
        const w=await boot(city,{short:true});w.send('START');
        const reached=[Object.create(null),Object.create(null)],stages=new Map();let frame;
        for(let i=0;i<155;i++){
            frame=w.step();
            for(const t of w.read().trains){
                if(t.state==='moving'){stages.delete(t.id);continue;}
                if(stages.get(t.id)!==t.at){
                    const dir=reached[t.dir===1?0:1];
                    dir[t.id]=(dir[t.id]??0)+1;
                    stages.set(t.id,t.at);
                }
            }
        }
        assert.deepEqual(reached.map(r=>Object.keys(r).length),[8,8]);
        assert.ok(reached.every(r=>Object.values(r).every(n=>n>=2)),'all train IDs repeatedly call at both ends of the short route');
        reconcile(w,frame);
        assert.equal(frame.totalRidership,city==='new-york'?6:0);
    }
});
test('an existing live stack is never teleported; warm timetable changes also retain current riders and poses',async()=>{
    for(const city of cities){
        const w=await boot(city,{legacy:true});w.send('START');let overlap;
        for(let i=0;i<120&&!overlap;i++){
            const f=w.step(),pair=gaps(w.read().trains).find(p=>p.spacing<1e-6&&p.a.dir===p.b.dir&&p.a.pax.length+p.b.pax.length>0);
            if(pair)overlap={clock:f.simTime,before:w.read()};
        }
        assert.ok(overlap);
        w.send('PAUSE');
        w.enable();assert.deepEqual(w.read(),overlap.before);
        w.send('START');assert.deepEqual(w.read(),overlap.before);
        let frame;
        for(let i=0;i<36;i++)frame=w.step();
        assert.equal(frame.simTime,overlap.clock+36*12);
        assert.ok(gaps(w.read().trains).every(p=>p.a.dir!==p.b.dir||p.spacing>=125-1e-6));
        reconcile(w,frame);
        w.send('PAUSE');const steady=w.read();
        w.send('SET_INTERVAL',{id:1,interval:120,revision:1,request:1});assert.equal(w.ack().scheduleAck.interval,120);
        w.send('SET_INTERVAL',{id:1,interval:0,revision:1,request:2});assert.equal(w.ack().scheduleAck.interval,0);
        assert.deepEqual(w.read(),steady,'warm mode edits never restage a consist or remove bookings');
        assert.equal(w.last().simTime,frame.simTime);
        w.send('START');assert.equal(w.step().simTime,frame.simTime+12);
    }
});
test('one train keeps its measured current outcome; timed/shared/protected frames stay exact',{timeout:25000},async()=>{
    // Ordinary solo outcomes include the later close exchange. All unscoped
    // hashes are complete pre-change TICK streams of the same fixture and seed.
    const cases=[
        ['bangkok',{count:1},90,'c671930a337b8a64040cbb89f1e54585708b217ecf2e7d3df7c3def994d81cde'],
        ['new-york',{count:1},90,'d7f91149ddfe51ac1ab114c0792c55a1f0091cc8193d3809fa41bf0114c702a3'],
        ['bangkok',{timed:true},100,'9621b70aee22fc5f4255c652b9d8e098839f2cad81be601efc1f3f2eaf84922f'],
        ['new-york',{timed:true},100,'57246e3b9f96e3c1ac3ddf31585edecf62d9a657aeb372f01326673f8c99c538'],
        ['bangkok',{shared:true},100,'2f0edfd68e69767bcac131702b5002dde2536dbd0416b95b5597fb4f064dd44f'],
        ['new-york',{shared:true},100,'857a4aea13374d5d380ef16c91cc749357836eef91c478800b1258c1c2effe64'],
        ['bangkok',{mode:'career'},90,'ce35785889b052cb25d689464f1e3e1b1145b08f530d0b258d060fd867339805'],
        ['new-york',{mode:'career'},90,'768c51421dfde9130f3caf9692df5be3fc8dbaeda7bb5122dad0971c5763fde8'],
        ['bangkok',{mode:'rush'},90,'37bc4fd1edf0bfc1c5507ab6304424745f190c72cac4f91dc33c95cbc0739a37'],
        ['bangkok',{mode:'arl'},90,'cec0874847b5adafea034ade517f805609746e782695050845ec0c0f3bf7c0d7'],
    ];
    for(const [city,options,length,expected] of cases){
        const w=await boot(city,options),digest=createHash('sha256');w.send('START');
        for(let i=0;i<length;i++)digest.update(JSON.stringify(w.step()));
        assert.equal(digest.digest('hex'),expected,city+' '+JSON.stringify(options));
    }
});
