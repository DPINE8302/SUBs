import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {stationLive} from '../atlas-inspector-views.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const url=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(url,'utf8'),deps={},assets=new Map();
for(const {fileName:name} of ts.preProcessFile(source).importedFiles){
    if(!name.startsWith('.'))continue;
    const path=new URL(name.endsWith('.json')?name:name+'.ts',url);
    deps[name]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const hook='function observeAutoDepartureSpace(station:SimStation,relevant:readonly Train[]){';
assert.ok(source.includes(hook));
const code=new vm.Script(ts.transpile(source.replace(hook,hook+'if(self.disableSpaceNotice)return;')
    .replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
async function run(city,{mode='ordinary',without=false,watch=true,capped=false,separateAuto=false}={}){
    let timer,seed=627,ready;
    const packets=[],frames=[],loaded=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={disableSpaceNotice:without,postMessage(value){
        const packet=structuredClone(value);packets.push(packet);
        if(packet.type==='PLACEMAP_DATA'||packet.type==='NYC_DATA_STATE'&&packet.payload.state==='ready')ready();
    },setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},fetch:async file=>{
        assert.equal(file.protocol,'file:');
        if(!assets.has(file.href))assets.set(file.href,gunzipSync(readFileSync(file)));
        return new Response(assets.get(file.href));
    }};
    code.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const layout=mode==='rush'?rushStarterLayout():mode==='arl'?arlCorridorLayout():city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const own=layout.lines[0];Object.assign(own.properties,{interval:mode==='timed'?120:0,fleet:4});
    if(mode==='shared')layout.lines.push({...own,id:2,properties:{...own.properties,id:2,sharedWith:1,interval:120,fleet:2,cost:0,color:'#C44E25'}});
    if(mode==='ordinary'){
        const anchor=layout.stations[0].geometry.coordinates;
        for(let id=2;id<=(capped?25:2);id++){
            const n=91+id-2,other=[anchor[0]-.004-(id-2)*.00008,anchor[1]+.009];
            layout.stations.push({id:n,type:'Feature',properties:{id:n,name:'Timed neighbor '+id},geometry:{type:'Point',coordinates:other}});
            layout.lines.push({id,type:'Feature',properties:{...own.properties,id,fleet:2,interval:120,cost:0,color:'#C44E25'},
                geometry:{type:'LineString',coordinates:[anchor,other]}});
            if(separateAuto)Object.assign(layout.lines.at(-1).properties,{interval:0,fleet:4});
        }
    }
    const labels={route:id=>({name:id===1?'Local Auto':'Other service',badge:String(id),color:'#225577'}),
        station:id=>layout.stations.find(s=>s.id===id)?.properties.name??String(id)};
    const read=()=>packets.findLast(p=>p.type==='INSPECTOR_TELEMETRY')?.payload;
    const pin=()=>{
        const frame=read();const node={dataset:{},innerHTML:'',querySelector:()=>null,ownerDocument:{activeElement:null}};
        stationLive(node,frame.station,frame.at,labels);
        frames.push({frame,html:node.innerHTML});
    };
    if(mode==='career')send('SET_CAREER');
    send('SET_CITY',{city});
    if(mode==='arl'||mode==='rush')send('SET_'+mode.toUpperCase(),{enabled:true});
    send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    send('UPDATE_NETWORK',{...normalizeLayout(layout),revision:1,persist:false});send('GET_DEMAND_GRID');await loaded;send('START');
    for(let i=0;i<(city==='bangkok'?55:45);i++)timer();
    send('PAUSE');send('SET_FLEET',{id:1,revision:1,request:1,count:8});
    if(separateAuto)send('SET_FLEET',{id:2,revision:1,request:2,count:8});
    const terminal=layout.stations[0].id;
    if(watch){send('WATCH_INSPECTOR',{stationId:terminal});pin();}
    send('START');
    for(let i=0;i<(capped?4:32);i++){timer();if(watch)pin();}
    if(watch){send('WATCH_INSPECTOR',{stationId:layout.stations[1].id});pin();}
    else assert.equal(packets.some(p=>p.type==='INSPECTOR_TELEMETRY'),false);
    send('PAUSE');
    const physical=packets.filter(p=>p.type!=='INSPECTOR_TELEMETRY');
    if(watch){
        send('WATCH_INSPECTOR',{stationId:terminal,lineId:1});
        assert.equal(read().station.autoDepartureSpace,undefined,'the optional note belongs to the pure Station Watch');
        send('WATCH_INSPECTOR',{lineId:1});
        assert.equal(read().station,null);
        send('WATCH_INSPECTOR',{});
        assert.equal(read().station,null);
    }
    return {frames,packets,physical};
}
const pins={
    bangkok:['c07cae891919198f510095a9ccf31b510bf7326400a68b5233393368bef0f408',4],
    'new-york':['7de6b8cc6d5d5b755bdcdaa1ee674c726e8eb5ce91df7f6d5a4742744ded853e',3],
};
for(const city of Object.keys(pins))test(city+' shows space unavailable only at its actual Auto terminal and keeps the eligible estimate',async()=>{
    const old=await run(city,{without:true}),current=await run(city),closed=await run(city,{watch:false});
    assert.deepEqual(current.physical,old.physical);assert.deepEqual(current.physical,closed.physical);
    assert.equal(createHash('sha256').update(JSON.stringify(current.physical)).digest('hex'),pins[city][0]);
    const opening=current.frames[0].frame.station;
    assert.equal(opening.autoDepartureSpace.count,pins[city][1]);
    assert.equal(opening.autoDepartureSpace.lineId,1);
    let displayedNominee=false,noticed=0;
    for(let i=0;i<current.frames.length;i++){
        const a=old.frames[i].frame.station,b=current.frames[i].frame.station;
        const {upcoming,autoDepartureSpace,...untouched}=b;
        assert.deepEqual(untouched,Object.fromEntries(Object.entries(a).filter(([k])=>k!=='upcoming')));
        assert.deepEqual(upcoming.filter(p=>p.lineId===2),a.upcoming.filter(p=>p.lineId===2));
        const dropped=a.upcoming.filter(p=>!upcoming.some(q=>q.trainId===p.trainId));
        assert.ok(dropped.every(p=>p.lineId===1));
        if(autoDepartureSpace){
            noticed++;
            assert.equal(autoDepartureSpace.count,dropped.length);
            assert.deepEqual(Object.keys(autoDepartureSpace),['count','lineId','toward']);
            assert.match(current.frames[i].html,/Waiting for space to depart/);
            assert.doesNotMatch(current.frames[i].html,/Trains held by signals/);
            if(i+1<current.frames.length-1){
                const next=current.frames[i+1].frame;
                assert.ok(dropped.every(p=>!next.station.recent.some(e=>e.trainId===p.trainId&&e.kind==='departure'&&e.at===next.at)));
            }
            if(upcoming.some(p=>p.lineId===1&&p.trainId>=7)&&dropped.some(p=>p.trainId>=7))displayedNominee=true;
        }else assert.doesNotMatch(current.frames[i].html,/data-auto-departure-space/);
    }
    assert.ok(noticed>2&&displayedNominee);
    assert.ok(current.frames.slice(1,-1).some(x=>x.frame.station.autoDepartureSpace===undefined),'genuine subsequent releases clear the note');
    assert.equal(current.frames.at(-1).frame.station.autoDepartureSpace,undefined,'an intermediate Station Watch is not this terminal');
});
test('filtering post-cap does not add replacement numeric estimates or touch the timed neighbor',async()=>{
    const a=await run('new-york',{without:true,capped:true}),b=await run('new-york',{capped:true});
    const old=a.frames[0].frame.station.upcoming,current=b.frames[0].frame.station;
    assert.equal(old.length,20);assert.ok(current.autoDepartureSpace.count>0);assert.ok(current.upcoming.length<20);
    assert.deepEqual(current.upcoming.filter(x=>x.lineId!==1),old.filter(x=>x.lineId!==1));
    assert.ok(current.upcoming.every(x=>old.some(p=>p.trainId===x.trainId&&p.at===x.at)));
});
test('separate co-located Auto services get one note, without a wrong route or direction',async()=>{
    const r=await run('new-york',{separateAuto:true});
    const seen=r.frames.find(x=>x.frame.station.autoDepartureSpace?.count>=4&&x.frame.station.autoDepartureSpace?.lineId===undefined);
    assert.ok(seen,'both independent services had at least one real train unable to use their own next space');
    assert.deepEqual(Object.keys(seen.frame.station.autoDepartureSpace),['count']);
    assert.equal((seen.html.match(/data-auto-departure-space/g)??[]).length,1);
    assert.doesNotMatch(seen.html,/Trains held by signals/);
});
test('timed, shared, Career and historical/score mode observers and simulation results stay exact',async()=>{
    for(const city of Object.keys(pins))for(const mode of ['timed','shared','career',...(city==='bangkok'?['arl','rush']:[])]){
        const a=await run(city,{mode,without:true}),b=await run(city,{mode});
        assert.deepEqual(b,a,city+' '+mode);
    }
});
