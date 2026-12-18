/** Reproducible worker CPU samples and deterministic service traces.
 * node --experimental-strip-types scripts/benchmark-long-rail.mjs [baseline git ref at or after e17fe31]
 * Uses the repository's MTA geometry, not the reference game's code or inputs.
 */
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {performance} from 'node:perf_hooks';
import {publishedTrack} from '../nyc-brooklyn-services.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {nextTrackStopIndex} from '../rail-stop-index.ts';

const cwd=new URL('../',import.meta.url);
const read=(name,ref)=>ref?execFileSync('git',['show',ref+':'+name],{cwd,encoding:'utf8'}):
    readFileSync(new URL(name,cwd),'utf8');
async function worker(ref){
    // The writer supplies import values as globals to the CommonJS module.
    // Build dep map once; benchmark runs only the requested worker callbacks.
    const make=async (name,override={})=>{
        const p=new URL(name,cwd),source=read(name,ref),deps={...override};
        for(const {fileName} of ts.preProcessFile(source).importedFiles){
            if(!fileName.startsWith('.')||fileName in deps)continue;
            const file=new URL(/\.(?:m?js|ts|json)$/.test(fileName)?fileName:fileName+'.ts',p);
            deps[fileName]=await import(file.href,file.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
        }
        const compiled=new vm.Script(ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(p.href)),
            {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{filename:name});
        return (globals={})=>{const ctx={URL,Math,exports:{},require:n=>deps[n],...globals};compiled.runInNewContext(ctx);return ctx.exports;};
    };
    const timetable=await make('timetable-profile.ts'),instantiate=await make('simulation.worker.ts',{'./timetable-profile':timetable()});
    return ()=>{
        let seed=627,tick,packet,routing;
        const math=Object.create(Math);
        math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
        const self={postMessage:m=>{if(m.type==='TICK')packet=m.payload;if(m.type==='JOURNEY_PLAN_RESULT')routing=m.payload;},
            setInterval:f=>(tick=f,1),clearInterval:()=>{}};
        instantiate({self,Math:math});
        return {send:(type,payload)=>self.onmessage({data:{type,payload}}),tick:()=>{tick();return packet;},route:()=>routing};
    };
}
const station=(id,coordinates)=>({id,type:'Feature',geometry:{type:'Point',coordinates},properties:{id,name:'Benchmark '+id}});
const track=(id,coordinates,interval,sharedWith)=>({id,type:'Feature',geometry:{type:'LineString',coordinates},
    properties:{id,fleet:8,interval,...(sharedWith===undefined?{}:{sharedWith})}});
function mapped(){
    const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-lexington-brooklyn.json.gz',import.meta.url))));
    const p=pack.patterns.find(x=>x.route==='5'&&x.direction===1),coords=publishedTrack(p);
    const stops=p.stopVertices.map((v,i)=>station(i+1,coords[v]));
    return {label:'17.57 km mapped route / Metro local + express',layout:normalizeLayout({stations:stops,lines:[
        track(1,coords,240),track(2,coords,360,1)]}),queries:[[stops[0].geometry.coordinates,stops.at(-1).geometry.coordinates]],ticks:600};
}
function long(){
    // Twelve distinct corridors, each 64 served stations and roughly 17 km.
    // They share selected neighboring junctions, not the same train track.
    const lines=[],stations=[],queries=[],sharedTerminals=[];
    for(let k=0;k<12;k++){
        const coords=Array.from({length:64},(_,i)=>[-74.14+i*.0032,40.66+k*.003+Math.sin(i*.11)*.0004]);
        if(k)coords[32]=sharedTerminals[k-1];
        sharedTerminals.push(coords[31]);
        coords.forEach((c,i)=>{if(k&&i===32)return;stations.push(station(stations.length+1,c));});
        lines.push(track(k+1,coords,240));
        queries.push([coords[2],coords[53]]);
    }
    return {label:'12 scheduled lines / 64 stops per line',layout:normalizeLayout({stations,lines}),queries,ticks:180};
}
const stats=a=>{a.sort((x,y)=>x-y);return {p50Ms:+a[Math.floor(a.length*.5)].toFixed(3),p95Ms:+a[Math.floor(a.length*.95)].toFixed(3),sumMs:+a.reduce((s,v)=>s+v,0).toFixed(3)}};
function exercise(make,{label,layout,queries,ticks}){
    const w=make();
    w.send('SET_CITY',{city:'new-york'}); // No demand pack in this isolated dispatch benchmark.
    w.send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    w.send('RESTORE_PROGRESS',{simTime:25204,budget:5e9});
    w.send('START');
    const duration=[],queryTime=[],hash=createHash('sha256');let p,queriesReturning=0;
    for(let j=0;j<ticks;j++){
        let t=performance.now();p=w.tick();duration.push(performance.now()-t);
        hash.update(JSON.stringify([p.simTime,p.trains,p.services]));
        if(j%30===29){
            for(const [origin,destination] of queries){
                t=performance.now();w.send('PLAN_JOURNEY',{origin,destination,request:j});
                queryTime.push(performance.now()-t);
                const route=w.route()?.route??null;queriesReturning+=Number(!!route);hash.update(JSON.stringify(route));
            }
        }
    }
    const totals=Object.fromEntries(Object.entries(p.services).map(([id,s])=>[id,{active:s.active,
        reliability:s.dispatchReliability,signalSeconds:s.signalSeconds}]));
    for(const l of layout.lines){
        const {id,interval}=l.properties,r=totals[id].reliability;
        const expected=2*(Math.floor(p.simTime/interval)-Math.floor(25204/interval));
        if(!r||r.onTime+r.late+r.canceled+r.pending!==expected)
            throw Error(label+': the runtime did not account for all scheduled terminal slots on line '+id);
    }
    return {label,features:[layout.lines.length,layout.stations.length],ticks,queries:queryTime.length,queriesReturning,
        dispatch:stats(duration),journeys:stats(queryTime),traceSha256:hash.digest('hex'),totals};
}

function profileLookup(){
    const sizes=[17,64,180],result=[];
    for(const count of sizes){
        const stops=Array.from({length:count},(_,i)=>({distance:i*620+Math.sin(i)*30}));
        const probes=Array.from({length:120000},(_,i)=>[stops.at(-1).distance*((i*7919)%100003/100003),i%2?1:-1]);
        const old=(r,d)=>{
            let best=Infinity,which=-1;
            for(let i=0;i<stops.length;i++){
                const dist=(stops[i].distance-r)*d;
                if(dist>0&&dist<best){best=dist;which=i;}
            }
            return which;
        };
        const indexed=(r,d)=>nextTrackStopIndex(stops,r,d);
        const timing=fn=>{const start=performance.now();let sum=0;for(const [r,d] of probes)sum+=fn(r,d);return [performance.now()-start,sum];};
        timing(old);timing(indexed);
        const elapsed=[[],[]];
        for(let i=0;i<7;i++){
            const fresh=timing(i%2?indexed:old),other=timing(i%2?old:indexed);
            if(fresh[1]!==other[1])throw Error('Non-identical stop indices');
            elapsed[i%2].push(fresh[0]);elapsed[(i+1)%2].push(other[0]);
        }
        result.push({stops:count,queries:probes.length,baseline:stats(elapsed[0]),indexed:stats(elapsed[1])});
    }
    return result;
}
console.log(JSON.stringify({isolatedStopLookup:profileLookup()}));

const baseline=process.argv[2];
const original=baseline?await worker(baseline):null,revised=await worker();
for(const scenario of [mapped(),long()]){
    // Warm the VM path once per implementation before taking the samples.
    if(original)exercise(original,{...scenario,ticks:30});exercise(revised,{...scenario,ticks:30});
    const before=original?exercise(original,scenario):null,after=exercise(revised,scenario);
    if(before&&before.traceSha256!==after.traceSha256)throw Error('Non-identical simulated trace: '+JSON.stringify({before,after}));
    console.log(JSON.stringify({before,after,equalTrace:before?before.traceSha256===after.traceSha256:null}));
}
