import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const url=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(url,'utf8'),modules={},packs=new Map();
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',url);
    modules[fileName]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const access='self.queueStudy=()=>({queues:stationQueues,lines:simLines});';
const code=new vm.Script(ts.transpile(source.replace('function updateNetwork(',access+'function updateNetwork(')
    .replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));

function board(city){
    const b=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    if(city==='bangkok'){
        const local=b.lines[0],end=b.stations[3].geometry.coordinates;
        local.geometry.coordinates=local.geometry.coordinates.slice(0,1+local.geometry.coordinates.findIndex(p=>String(p)===String(end)));
        Object.assign(local.properties,{fleet:4,interval:300});
        b.lines.push({...local,id:2,properties:{...local.properties,id:2,sharedWith:1,fleet:2,interval:120,color:'#C44E25',cost:0}});
    }else{
        const six=nycSixLayout(7,2);b.stations.push(...six.stations);b.lines.push(...six.lines);
        Object.assign(b.lines[0].properties,{fleet:4,interval:120});
        Object.assign(b.lines[1].properties,{fleet:4,interval:300});
    }
    return normalizeLayout(b);
}

async function boot(city,{packed=false,mode,layout=board(city)}={}){
    let timer,seed=627,ready;
    const packets=[],loaded=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(value){
        const m=structuredClone(value);packets.push(m);
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.extended)ready();
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    if(packed)self.fetch=async file=>{
        assert.equal(file.protocol,'file:');
        if(!packs.has(file.href))packs.set(file.href,gunzipSync(readFileSync(file)));
        return new Response(packs.get(file.href));
    };
    code.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>modules[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    if(mode==='CAREER')send('SET_CAREER');
    send('SET_CITY',{city});
    if(mode==='ARL'||mode==='RUSH')send('SET_'+mode,{enabled:true});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    if(packed){send('GET_DEMAND_GRID');await loaded;}
    const last=type=>packets.findLast(p=>p.type===type)?.payload;
    return {send,last,layout,packets,live:self.queueStudy,tick(){assert.ok(timer);timer();return last('TICK');},
        watch(select){send('WATCH_INSPECTOR',select);return last('INSPECTOR_TELEMETRY');}};
}
const leg=p=>p.route?.legs[p.currentLegIndex];
function oracle(w,id,at){
    const live=w.live();
    return live.lines[id].stationDistances.flatMap(st=>live.queues[st.id].filter(p=>p.readyAt<=at&&
        leg(p)?.lineId===id&&leg(p).fromStationId===st.id)).length;
}

for(const city of ['bangkok','new-york'])test(city+' packed genuine route Watch counts ready next bookings only; all real TICKs stay identical',{timeout:20000},async()=>{
    const watched=await boot(city,{packed:true}),quiet=await boot(city,{packed:true});
    const first=watched.watch({lineId:2});
    assert.equal(Object.hasOwn(first.line,'readyForService'),false,'cold geometry is not an observed queue');
    watched.send('START');quiet.send('START');
    const limit=city==='bangkok'?115:202;
    let transfer,readiness,frame;
    for(let i=0;i<limit;i++){
        frame=watched.tick();assert.deepEqual(frame,quiet.tick());
        const now=watched.last('INSPECTOR_TELEMETRY');
        assert.equal(now.at,frame.simTime);assert.equal(now.revision,frame.revision);assert.equal(now.line.id,2);
        assert.equal(now.line.readyForService,oracle(watched,2,frame.simTime));
        if(city==='new-york'){
            const q=watched.live().queues[11],r=q.find(p=>p.currentLegIndex>0&&leg(p)?.transferTime===180&&p.readyAt===frame.simTime+180);
            transfer??=r?{id:r.id,readyAt:r.readyAt}:undefined;
            if(transfer&&frame.simTime===transfer.readyAt){
                assert.ok(q.some(p=>p.id===transfer.id));readiness=now.line.readyForService;
            }
        }
        if(city==='bangkok'&&frame.simTime===25908){
            const q=watched.live().queues[1].filter(p=>p.readyAt<=frame.simTime);
            assert.deepEqual([q.filter(p=>leg(p)?.lineId===1).length,q.filter(p=>leg(p)?.lineId===2).length],[19,74]);
            assert.equal(frame.stationQueues[1],93);
        }
    }
    assert.ok(frame.fareReceipts>0);
    const clock=frame.simTime,old=watched.last('INSPECTOR_TELEMETRY');
    if(city==='new-york'){
        assert.ok(readiness>0);
        assert.equal(clock,27624);
        const q=watched.live().queues[11];
        assert.equal(frame.stationQueues[11],25);
        assert.equal(q.filter(p=>p.readyAt>clock&&leg(p)?.lineId===2&&leg(p)?.transferTime===180&&
            p.route.legs[p.currentLegIndex-1]?.toStationId===3).length,165);
    }
    watched.send('PAUSE');
    const station=watched.watch({stationId:city==='bangkok'?1:11});
    assert.equal(station.line,null);
    assert.equal(station.station.waiting,frame.stationQueues[station.station.id]);
    const other=watched.watch({lineId:1});
    assert.equal(other.line.id,1);assert.equal(other.line.readyForService,oracle(watched,1,clock));
    assert.equal(watched.watch({lineId:2}).line.readyForService,old.line.readyForService);
    assert.equal(watched.watch({lineId:2,stationId:station.station.id}).line.readyForService,undefined,'only selected-line Watch owns this field');
    watched.send('UPDATE_NETWORK',{...watched.layout,revision:2,additive:true,persist:false});
    assert.equal(watched.watch({lineId:2}).line.readyForService,undefined,'no borrowing old revision totals');
});

test('strict scan ceiling declines the entire sample; exact-cap and cached selections stay authoritative',async()=>{
    for(const count of [16_384,16_385]){
        const w=await boot('bangkok');
        w.send('START');w.tick();w.send('PAUSE');
        let accessed=0;
        const rider={currentLegIndex:0,route:{legs:[{lineId:2,fromStationId:1}]},
            get readyAt(){accessed++;return 0;}};
        // Disposable synthetic boundary: actual accepted flows are covered above.
        w.live().queues[1]=Array(count).fill(rider);
        const frame=w.watch({lineId:2});
        if(count===16_384){
            assert.equal(frame.line.readyForService,count);assert.equal(accessed,count);
            assert.equal(w.watch({lineId:2}).line.readyForService,count);
            w.send('SET_INTERVAL',{id:2,interval:360,request:1,revision:1});
            assert.equal(w.last('INSPECTOR_TELEMETRY').line.readyForService,count);
            assert.equal(accessed,count,'same tick snapshot is not counted twice');
            assert.equal(w.watch({lineId:1}).line.readyForService,0,'the other service has an independent measurement');
            const afterSwitch=accessed;
            assert.equal(w.watch({lineId:2}).line.readyForService,count);
            assert.equal(accessed,afterSwitch,'returning to a previously measured service in the same snapshot does not rescan');
        }else{
            assert.equal(frame.line.readyForService,undefined);assert.equal(accessed,0,'decline before inspecting any rider');
            assert.equal(Object.hasOwn(frame.line,'readyForService'),false);
        }
    }
    const measuredEmpty=await boot('bangkok');
    measuredEmpty.send('START');measuredEmpty.tick();
    assert.equal(measuredEmpty.watch({lineId:2}).line.readyForService,0);
});

test('protected simulations retain their original Inspector line shape',async()=>{
    for(const [mode,layout] of [['CAREER',blueCorridorLayout()],['RUSH',rushStarterLayout()],['ARL',arlCorridorLayout()]]){
        const w=await boot('bangkok',{mode,layout});
        w.send('START');w.tick();
        const line=w.watch({lineId:layout.lines[0].id}).line;
        assert.deepEqual(Object.keys(line),['id','byStation','trains']);
    }
});
