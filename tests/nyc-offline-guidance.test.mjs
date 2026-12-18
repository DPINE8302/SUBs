import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {surveyClient} from '../construction-survey-client.ts';
import vm from 'node:vm';
import ts from 'typescript';
import {serviceObjective,firstDispatchStep} from '../first-service.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {BLUE_CORRIDOR_COST,blueCorridorLayout} from '../blue-corridor.ts';
import {CAREER_RULES} from '../career-finance.ts';
import {FARE_PLANS,emptyFareComparison} from '../fare-policy.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const index=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const renderStart=index.indexOf('function renderFirstService('),renderEnd=index.indexOf('function paintStationQueueHalos(',renderStart);
const eventStart=index.indexOf("        } else if(type==='NYC_EXTENDED_UNAVAILABLE'){"),eventEnd=index.indexOf("        } else if (type === 'SERVICE_STATE')",eventStart);
assert.ok(renderStart>=0&&renderEnd>renderStart&&eventStart>=0&&eventEnd>eventStart);
const placeStart=index.indexOf("        } else if(type==='PLACEMAP_UNAVAILABLE'){"),placeEnd=index.indexOf("        } else if (type === 'DEMAND_GRID_DATA')",placeStart);
const syncStart=index.indexOf('function ownsBangkokDemandPacket(');
const actionStart=index.indexOf('function dispatchAction(');
const gridEnd=index.indexOf("        } else if (type === 'JOURNEY_PLAN_RESULT')",placeEnd);
assert.ok(placeStart>=0&&placeEnd>placeStart&&syncStart>=0&&syncStart<renderStart);
const fareStart=index.indexOf('function renderFareComparison('),fareEnd=index.indexOf('function renderRouteDetailsPanel(',fareStart);
assert.ok(fareStart>=0&&fareEnd>fareStart);
const tickStart=index.indexOf("        } else if (type === 'TICK') {");
const coverageStart=index.indexOf('            if(payload.catchmentDemand){',tickStart);
const coverageEnd=index.indexOf('            // Earlier same-revision ticks',coverageStart);
const tickGuard=index.slice(tickStart,coverageStart).match(/if \(payload\.revision !== simulationRevision\) return;/)?.[0];
assert.ok(tickGuard&&coverageStart>tickStart&&coverageEnd>coverageStart);
const realDispatch=index.slice(actionStart,syncStart).replace('function dispatchAction(', 'function dispatchActionOnApp(');
const code=ts.transpile(realDispatch+index.slice(syncStart,renderEnd)+index.slice(fareStart,fareEnd)+'\nfunction receive(type,payload){if(false){'+
    index.slice(eventStart,eventEnd)+'}}\nfunction receivePlaces(type,payload,stamp={}){const e={data:{type,payload,...stamp}};if(false){'+index.slice(placeStart,gridEnd)+
    '}}\nfunction observeCoverage(payload){'+tickGuard+index.slice(coverageStart,coverageEnd)+'renderFirstService();}'+
    '\nglobalThis.probe={renderFirstService,renderFareComparison,receive,receivePlaces,observeCoverage,dispatchActionOnApp};',{target:ts.ScriptTarget.ES2022});

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),worker=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(worker).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const workerCode=ts.transpile(worker.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const network=nycCorridorLayout();
async function workerState(offline){
    let resolveStatus,frame,tick;
    const status=new Promise(resolve=>{resolveStatus=resolve;});
    const self={postMessage(m){if(m.type==='NYC_DATA_STATE')resolveStatus(m.payload);if(m.type==='TICK')frame=m.payload;},
        setInterval(f){tick=f;return 1;},clearInterval(){tick=undefined;},async fetch(url){
            assert.equal(url.protocol,'file:');
            return offline?new Response('',{status:503}):new Response(gunzipSync(readFileSync(url)));
        }};
    vm.runInNewContext(workerCode,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'new-york'});send('GET_DEMAND_GRID');
    const payload=await status;
    if(!offline)return {payload};
    send('UPDATE_NETWORK',{...network,revision:1});send('START');
    for(let i=0;i<300;i++)tick();
    return {payload,frame};
}
function view(city='new-york',hasFarePanel=false){
    const nodes=new Map(),key=s=>{if(!nodes.has(s))nodes.set(s,{attrs:{},visible:true,
        setAttribute(k,v){this.attrs[k]=String(v);},removeAttribute(k){delete this.attrs[k];},getAttribute(k){return this.attrs[k]??null;}});
        return nodes.get(s);};
    const notices=[],actions=[],survey=[],updates=[],commands=[];
    let send=()=>{};
    const linesSource={};
    const ctx={CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,NYC_MODE:city==='new-york',catchmentDemand:{source:'loading'},mode:'none',serviceObjective,firstDispatchStep,
        completedSessionTrips:0,isPlaying:true,simulationRevision:1,lines:{features:network.lines},stations:{features:network.stations},
        missionMarkup:{querySelector:key,dataset:{}},demoButton:{disabled:true},expressDemoButton:null,blueCorridorCard:null,
        uiContainer:{dataset:{mapReady:'true'}},dispatchGuide:{update:x=>notices.push(x)},missionSignature:'',practiceButton:{},
        nycDemandState:'loading',nycFirstServiceAccess:undefined,nycFirstServiceJobs:undefined,routeDetailsPanel:hasFarePanel?{querySelector:selector=>selector==='[data-fare-samples]'?key(selector):null}:null,
        FARE_PLANS,estimateFare:emptyFareComparison(),document:{querySelector:key,getElementById:key},formatNumber:String,practiceMarkers:[],
        updateDrawingUIState(){},dispatchAction(action){actions.push(action);if(action==='retry-bangkok-demand')ctx.probe.dispatchActionOnApp(action);},
        ordinaryResetComplete:false,nextBangkokDemandRetry:0,bangkokDemandRetry:undefined,map:{getSource:k=>k==='lines'?linesSource:null},
        visibleLayerControl:target=>target.visible,getComputedStyle:target=>({visibility:target.visible?'visible':'hidden'}),
        simulationWorker:{postMessage(message){commands.push(structuredClone(message));send(message.type,message.payload);}},
        panelOpen:false,leftPanelMode:'construction',constructionSurvey:{fail(){survey.push('failed');}},
        initConstructionSurvey:()=>survey.push('ready'),mappedBuildings:null,updateDataSource:(id,data)=>updates.push([id,data]),renderRouteDetailsPanel(){updates.push('service');}};
    vm.runInNewContext(code,ctx);
    return {...ctx.probe,ctx,key,notices,actions,survey,updates,commands,wire(fn){send=fn;}};
}
test('actual unavailable NYC worker keeps train controls useful, and genuine ready data restores the rider milestone',{timeout:10000},async()=>{
    const outage=await workerState(true),ready=await workerState(false);
    assert.equal(outage.payload.state,'unavailable');
    assert.equal(outage.frame.trains.features.length,3);
    assert.ok(outage.frame.services[1].recent.length>0);
    assert.equal(outage.frame.totalRidership,0);assert.equal(outage.frame.fareReceipts,0);
    assert.equal(ready.payload.state,'ready');assert.equal(ready.payload.jobs,124492);
    const app=view();app.renderFirstService();
    assert.equal(app.key('.mission-title').textContent,'Deliver your first riders');
    app.receive('NYC_DATA_STATE',outage.payload);
    assert.equal(app.key('.mission-title').textContent,'NYC commute data unavailable');
    assert.match(app.key('.mission-detail').textContent,/still run trains.*require commute data/);
    assert.equal(app.key('[data-first-step]').disabled,false);
    app.key('[data-first-step]').onclick();assert.deepEqual(app.actions,['pause']);
    const count=app.notices.length;
    app.receive('NYC_DATA_STATE',outage.payload);app.renderFirstService();
    assert.equal(app.notices.length,count,'do not announce duplicate unavailable updates or ticks');
    app.ctx.isPlaying=false;app.renderFirstService();
    app.key('[data-first-step]').onclick();assert.deepEqual(app.actions,['pause','run']);
    assert.match(app.key('.mission-detail').textContent,/require commute data/);
    app.receive('NYC_DATA_STATE',ready.payload);
    assert.equal(app.key('.mission-title').textContent,'Run your first line');
    assert.equal(app.key('.mission-detail').textContent,'0 / 10 passengers delivered');
    assert.equal(app.ctx.demoButton.disabled,false);
});
test('offline rider guidance leaves the earlier station placing and track drawing instructions intact',()=>{
    const blank=serviceObjective({lines:[],stations:[]},0,false);
    const track=serviceObjective({lines:[],stations:network.stations},0,false);
    assert.deepEqual(firstDispatchStep(blank,false,true),firstDispatchStep(blank,false));
    assert.deepEqual(firstDispatchStep(track,false,true),firstDispatchStep(track,false));
});

async function bangkokCheck(problem){
    let settle,frame,tick,placePacket;
    const complete=new Promise(resolve=>{settle=resolve;});
    const self={postMessage({type,payload}){
        if(type==='PLACEMAP_DATA'||type==='PLACEMAP_UNAVAILABLE'){placePacket={type,payload};settle(type);}
        if(type==='TICK')frame=payload;
    },setInterval(f){tick=f;return 1;},clearInterval(){tick=undefined;},async fetch(url){
        assert.equal(url.protocol,'file:');
        return problem&&url.pathname.endsWith(problem)?new Response('',{status:503}):new Response(gunzipSync(readFileSync(url)));
    }};
    vm.runInNewContext(workerCode,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'bangkok'});send('UPDATE_NETWORK',{...blueCorridorLayout(),revision:1});
    send('GET_DEMAND_GRID');
    assert.equal(await complete,problem?'PLACEMAP_UNAVAILABLE':'PLACEMAP_DATA');
    send('START');
    for(let i=0;i<(problem?100:1);i++)tick();
    return {...frame,placePacket};
}
test('Bangkok Sandbox guides players honestly only when mapped passenger data is unavailable',{timeout:20000},async()=>{
    const app=view('bangkok');
    app.renderFirstService();
    assert.equal(app.key('.mission-title').textContent,'Deliver your first riders');
    const healthy=await bangkokCheck();
    assert.equal(healthy.catchmentDemand.source,'ready');assert.equal(healthy.totalRidership,0);
    app.ctx.catchmentDemand=healthy.catchmentDemand;app.renderFirstService();
    assert.equal(app.key('.mission-title').textContent,'Deliver your first riders');
    for(const problem of ['bangkok-real-places.json.gz','bangkok-walk.json.gz']){
        const frame=await bangkokCheck(problem);
        assert.equal(frame.catchmentDemand.source,'unavailable');
        assert.ok(frame.trains.features.length>0);assert.equal(frame.totalRidership,0);
        app.ctx.catchmentDemand=frame.catchmentDemand;app.renderFirstService();
        assert.equal(app.key('.mission-title').textContent,'Bangkok passenger data unavailable');
        assert.match(app.key('.mission-detail').textContent,/Trains can still run/);
        assert.equal(app.notices.at(-1).step.status,'Bangkok passenger data unavailable');
        assert.equal(app.key('[data-first-step]').disabled,false);
        assert.equal(app.key('[data-first-step]').textContent,'Retry passenger data');
        for(const flag of ['RUSH_MODE','ARL_MODE']){
            app.ctx[flag]=true;app.renderFirstService();
            assert.equal(app.key('.mission-title').textContent,'Deliver your first riders');
            app.ctx[flag]=false;app.renderFirstService();
        }
    }
    app.ctx.lines={features:[]};app.ctx.stations={features:[]};app.renderFirstService();
    assert.equal(app.key('.mission-title').textContent,'Place two stations');
});

test('Bangkok first-service coverage waits for genuine ready observations on the current layout',async()=>{
    let timer,seed=627;
    const packets=[],pending=new Map();
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){packets.push(structuredClone(m));},setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
        fetch(url){return new Promise(resolve=>pending.set(url.pathname.split('/').at(-1),
            ()=>resolve(new Response(gunzipSync(readFileSync(url))))));}};
    vm.runInNewContext(workerCode,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const frame=()=>{
        assert.equal(timer,undefined);send('START');timer();send('PAUSE');
        return packets.findLast(p=>p.type==='TICK').payload;
    };
    const local=(a,b)=>normalizeLayout({
        stations:[a,b].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},
            properties:{id:i+1,name:i?'East stop':'West stop',cost:25e6}})),
        lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:[a,b]},
            properties:{id:1,fleet:2,interval:240,color:'#2255BB'}}],
    });
    const sparse=local([100.7294,13.7381],[100.7572,13.7381]),blue=blueCorridorLayout();
    const one=local([100.517433,13.73686],[100.7572,13.7381]);
    const app=view('bangkok');
    const title=()=>app.key('.mission-title').textContent,detail=()=>app.key('.mission-detail').textContent;
    function adopt(layout,revision){
        send('UPDATE_NETWORK',{...layout,revision,persist:true,additive:false});
        app.ctx.lines={features:layout.lines};app.ctx.stations={features:layout.stations};
        app.ctx.simulationRevision=revision;
        app.ctx.catchmentDemand={stops:0,attempts:0,rail:0,source:app.ctx.catchmentDemand.source};
        app.renderFirstService();
    }
    send('SET_CITY',{city:'bangkok'});send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:60});
    adopt(sparse,1);send('GET_DEMAND_GRID');
    const loading=frame();assert.deepEqual([loading.catchmentDemand.source,loading.catchmentDemand.stops],['loading',2]);
    app.observeCoverage(loading);assert.equal(title(),'Deliver your first riders');
    assert.equal(pending.size,2);for(const release of pending.values())release();
    for(let i=0;i<30&&!packets.some(p=>p.type==='PLACEMAP_DATA');i++)await new Promise(resolve=>setImmediate(resolve));
    const ready=packets.find(p=>p.type==='PLACEMAP_DATA');assert.ok(ready);
    app.receivePlaces(ready.type,ready.payload);assert.equal(app.ctx.catchmentDemand.source,'ready');
    assert.equal(title(),'Deliver your first riders','the loaded pack is not a measured current layout');
    const empty=frame();assert.deepEqual([empty.catchmentDemand.stops,empty.catchmentDemand.source,empty.totalRidership],[0,'ready',0]);
    app.observeCoverage(empty);assert.equal(title(),'Too few covered stops');
    assert.match(detail(),/^No served stops have mapped passenger access/);
    assert.match(detail(),/Trains can still run/);
    app.key('[data-first-step]').onclick();assert.equal(app.actions.at(-1),'pause');
    const notices=app.notices.length;app.observeCoverage(empty);
    assert.equal(app.notices.length,notices,'do not announce the same shortage each tick');
    app.ctx.isPlaying=false;app.renderFirstService();
    assert.equal(title(),'Too few covered stops');app.key('[data-first-step]').onclick();assert.equal(app.actions.at(-1),'run');
    app.ctx.isPlaying=true;
    adopt(blue,2);app.observeCoverage(empty);
    assert.equal(title(),'Deliver your first riders','an old sparse TICK cannot describe the new ready-but-unobserved route');
    const valid=frame();
    assert.deepEqual([valid.catchmentDemand.stops,valid.catchmentDemand.attempts,valid.catchmentDemand.rail,valid.totalRidership],[5,50,11,0]);
    app.observeCoverage(valid);assert.equal(title(),'Deliver your first riders','zero arrivals is not lack of coverage');
    adopt(one,3);app.observeCoverage(valid);
    assert.equal(title(),'Deliver your first riders');
    const oneStop=frame();assert.deepEqual([oneStop.catchmentDemand.stops,oneStop.catchmentDemand.source,oneStop.totalRidership],[1,'ready',0]);
    app.observeCoverage(oneStop);assert.equal(title(),'Too few covered stops');
    assert.match(detail(),/^Only one served stop has mapped passenger access/);
    for(const flag of ['CAREER_MODE','RUSH_MODE','ARL_MODE','NYC_MODE']){
        // Mode is fixed at launch. Test the current observation in a new
        // mode, not by carrying a cached Sandbox interpretation across it.
        const control=view(flag==='NYC_MODE'?'new-york':'bangkok');
        control.ctx[flag]=true;control.ctx.simulationRevision=app.ctx.simulationRevision;
        control.ctx.lines=app.ctx.lines;control.ctx.stations=app.ctx.stations;
        control.observeCoverage(oneStop);
        assert.equal(control.key('.mission-title').textContent,'Deliver your first riders',flag);
    }
    app.ctx.completedSessionTrips=10;app.renderFirstService();
    assert.equal(title(),'First service complete','do not relabel an already completed first service');
});

const basePacks=['nyc-corridor-job-pairs-2024.json.gz','nyc-ground-alternatives.json.gz'];
const extendedPacks=['nyc-l-6-job-pairs-2024.json.gz','nyc-l-6-ground-alternatives.json.gz'];
const walkPack='nyc-walk.pack.gz',packBytes=new Map();
function nycPackRace({baseOnly=false,requestBase=true,career=false}={}){
    let timer,seed=627,scopeComputations=0;
    const events=[],fetches=[],pending=new Map();
    const base=nycCorridorLayout(),six=nycSixLayout(7,2);
    const current={lines:[...base.lines,...six.lines],stations:[...base.stations,...six.stations]};
    const removed={lines:current.lines,stations:current.stations.filter(s=>s.id!==3)};
    const restored={...removed,stations:[...removed.stations,{...current.stations.find(s=>s.id===3),id:17,
        properties:{...current.stations.find(s=>s.id===3).properties,id:17}}]};
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){events.push(structuredClone(m));},
        setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
        fetch(url){
            const name=url.pathname.split('/').at(-1);
            assert.ok([...basePacks,...extendedPacks,walkPack].includes(name));
            fetches.push(name);
            return new Promise(resolve=>pending.set(name,ok=>{
                if(!ok){resolve({ok:false});return;}
                if(!packBytes.has(name))packBytes.set(name,gunzipSync(readFileSync(url)));
                const bytes=packBytes.get(name);
                resolve({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
            }));
        }};
    const scopeModule=deps['./nyc-first-service-access'];
    vm.runInNewContext(workerCode,{self,URL,Math:math,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>n==='./nyc-first-service-access'?
        {...scopeModule,nycSampleAccessUpperBound(...args){scopeComputations++;return scopeModule.nycSampleAccessUpperBound(...args);}}:deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const network=(board,revision)=>send('UPDATE_NETWORK',{...board,revision,persist:false});
    const rows=type=>events.filter(m=>m.type===type).map(m=>m.payload),latest=type=>rows(type).at(-1);
    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    if(career)send('SET_CAREER');
    send('SET_CITY',{city:'new-york'});send('RESTORE_PROGRESS',{simTime:28804,budget:5e9,fareCents:60});
    network(baseOnly?base:current,1);if(requestBase)send('GET_DEMAND_GRID');
    return {send,fetches,rows,latest,flush,network,current,removed,restored,scopeComputations:()=>scopeComputations,
        async deliver(names,ok=true){
            for(const name of names){assert.ok(pending.has(name),name);const resolve=pending.get(name);pending.delete(name);resolve(ok);}
            await flush();
        },
        run(n=8){send('START');for(let i=0;i<n;i++)timer();send('PAUSE');return latest('TICK');},
    };
}
const gridSizes=w=>w.rows('DEMAND_GRID_DATA').map(packet=>packet.features.length);
const states=w=>w.rows('NYC_DATA_STATE').map(p=>p.state==='ready'?p.jobs:p.state);
const choices=frame=>Object.values(frame.sandboxModes).reduce((a,b)=>a+b,0);
function lostSample(w,latest,state,before){
    assert.equal(latest.revision,2);
    assert.deepEqual(latest.nycDemand,{state,jobs:0,mappedAlternatives:false});
    assert.equal(choices(latest),choices(before),'a disabled sample cannot create new modeled choices');
    assert.equal(latest.fareReceipts,before.fareReceipts);
    assert.equal(latest.totalRidership,before.totalRidership);
    assert.ok(latest.trains.features.length>0);
    assert.ok(latest.operatingSpend>before.operatingSpend,'trains continue to incur real operating costs');
    assert.deepEqual(w.latest('DEMAND_GRID_DATA'),{type:'FeatureCollection',features:[]});
    w.send('GET_NYC_COHORT',{request:61,coords:w.rows('DEMAND_GRID_DATA')[0].features[0].geometry.coordinates});
    assert.deepEqual(w.latest('NYC_COHORT_RESULT'),{request:61,cohort:null});
}

test('NYC replaces an eligible expansion with the ready published base without dropping the sample',async()=>{
    const w=nycPackRace();await w.deliver(basePacks);await w.deliver(extendedPacks);
    const ready=w.run();assert.ok(choices(ready)>0);assert.equal(ready.nycDemand.jobs,306779);
    w.network(w.removed,2);
    assert.deepEqual(w.latest('NYC_DATA_STATE'),{state:'ready',jobs:124492,extended:false});
    const local=w.run();
    assert.deepEqual(local.nycDemand,{state:'ready',jobs:124492,mappedAlternatives:true});
    assert.equal(choices(local)-choices(ready),220);
    w.network(w.restored,3);
    assert.deepEqual(states(w),[124492,306779,124492,306779]);
    assert.deepEqual(gridSizes(w),[151,215,151,215]);
    assert.equal(w.fetches.length,4,'reconnect selects the already loaded pack without another fetch');
});

test('NYC clears a no-longer-eligible expansion while the base is pending, then adopts the actual base',async()=>{
    const w=nycPackRace();await w.deliver(extendedPacks);
    const ready=w.run();assert.equal(ready.nycDemand.jobs,306779);
    w.send('GET_NYC_COHORT',{request:60,coords:w.latest('DEMAND_GRID_DATA').features[0].geometry.coordinates});
    assert.equal(w.latest('NYC_COHORT_RESULT').cohort.home.id,'36047000100');
    const origin=w.current.stations.find(s=>s.id===6).geometry.coordinates;
    const destination=w.current.stations.find(s=>s.id===7).geometry.coordinates;
    const plan=(request,dispatchRevision)=>w.send('PLAN_JOURNEY',{origin,destination,request,dispatchRevision});
    plan(90,1);w.network(w.removed,2);
    await w.deliver([walkPack]);
    assert.deepEqual(w.latest('JOURNEY_PLAN_RESULT'),{request:90,dispatchRevision:1,stale:true,reason:'The network changed. Plan this trip again.'});
    plan(91,2);await w.flush();
    assert.match(w.latest('JOURNEY_PLAN_RESULT').reason,/No connected rail trip/);
    assert.deepEqual(states(w),[306779,'loading']);
    lostSample(w,w.run(),'loading',ready);
    assert.deepEqual(gridSizes(w),[215,0]);
    const app=view();for(const sample of w.rows('NYC_DATA_STATE'))app.receive('NYC_DATA_STATE',sample);
    assert.equal(app.key('[data-nyc-jobs]').textContent,'Loading the New York commute sample…');
    assert.equal(app.ctx.demoButton.disabled,true);
    w.send('GET_DEMAND_GRID');assert.equal(w.fetches.length,5);
    await w.deliver(basePacks);
    assert.equal(w.run().nycDemand.jobs,124492);
    w.network(w.restored,3);
    plan(92,3);await w.flush();
    assert.deepEqual(w.latest('JOURNEY_PLAN_RESULT').route.legs.map(l=>[l.lineId,l.fromStationId,l.toStationId,l.transferTime]),[[1,6,17,0],[2,11,7,180]]);
    assert.deepEqual(states(w),[306779,'loading',124492,306779]);
    assert.deepEqual(gridSizes(w),[215,0,151,215]);
    assert.equal(w.fetches.length,5);
});

test('NYC base outages do not silently keep an ineligible extension or discard its cached reconnect',async()=>{
    for(const failWhilePaired of [false,true]){
        const w=nycPackRace();await w.deliver(extendedPacks);
        const ready=w.run(failWhilePaired?50:8);
        if(failWhilePaired){
            assert.ok(ready.totalRidership>0&&ready.fareReceipts>0,'keep observed receipts from the already completed journeys');
            await w.deliver(basePacks,false);
            assert.deepEqual(states(w),[306779],'loss of an unused base is not an outage for a still-eligible expansion');
        }
        w.network(w.removed,2);
        if(!failWhilePaired){
            lostSample(w,w.run(),'loading',ready);
            await w.deliver(basePacks,false);
        }
        lostSample(w,w.run(12),'unavailable',ready);
        for(let i=0;i<2;i++)w.send('GET_DEMAND_GRID');
        await w.flush();
        assert.deepEqual(states(w),failWhilePaired?[306779,'unavailable']:[306779,'loading','unavailable']);
        assert.deepEqual(gridSizes(w),[215,0]);
        assert.equal(w.fetches.length,4);
        w.network(w.restored,3);
        const back=w.run();assert.deepEqual(back.nycDemand,{state:'ready',jobs:306779,mappedAlternatives:true});
        assert.ok(choices(back)>choices(ready));
        assert.deepEqual(gridSizes(w),[215,0,215]);assert.equal(w.fetches.length,4);
    }
});

test('retaining Union Square alone cannot activate the late expansion, but the second real stop restores it',async()=>{
    const w=nycPackRace();await w.deliver(basePacks);
    const two={...w.current,stations:w.current.stations.filter(s=>s.id===3||s.id>=6)};
    const one={...two,stations:two.stations.filter(s=>s.id!==6)};
    w.network(two,2);w.network(one,3);
    assert.equal(w.latest('SERVICE_STATE')[1].active,0);
    assert.equal(w.latest('SERVICE_STATE')[2].active,4);
    await w.deliver(extendedPacks);
    assert.deepEqual(states(w),[124492]);assert.deepEqual(gridSizes(w),[151]);
    const before=w.run();assert.ok(choices(before)>0);
    assert.deepEqual(before.nycDemand,{state:'ready',jobs:124492,mappedAlternatives:true});
    w.network(two,4);
    const after=w.run();assert.ok(choices(after)>choices(before));
    assert.deepEqual(after.nycDemand,{state:'ready',jobs:306779,mappedAlternatives:true});
    assert.equal(w.latest('SERVICE_STATE')[1].active,3);
    w.network(one,5);
    assert.deepEqual(states(w),[124492,306779,124492]);
    assert.deepEqual(gridSizes(w),[151,215,151]);
    assert.equal(w.fetches.length,4,'reinstating an actual line call reuses the cached paired pack');
});

test('NYC missing packs report only the actually available source in either finish order',async()=>{
    for(const first of [basePacks,extendedPacks]){
        const w=nycPackRace();const app=view();
        app.key('[data-nyc-jobs]').textContent='Loading the New York commute sample…';
        await w.deliver(first,false);
        assert.deepEqual(states(w),[],'do not declare an outage while an eligible pack is still loading');
        if(first===extendedPacks)app.receive('NYC_EXTENDED_UNAVAILABLE');
        assert.equal(app.key('[data-nyc-jobs]').textContent,'Loading the New York commute sample…');
        await w.deliver(first===basePacks?extendedPacks:basePacks,false);
        assert.deepEqual(states(w),['unavailable']);
        app.receive('NYC_DATA_STATE',w.latest('NYC_DATA_STATE'));
        app.receive('NYC_EXTENDED_UNAVAILABLE');
        assert.equal(app.key('[data-nyc-jobs]').textContent,'New York commute sample could not be loaded.');
        assert.equal(app.ctx.demoButton.disabled,true);
    }
    const extension=nycPackRace();await extension.deliver(basePacks,false);await extension.deliver(extendedPacks);
    assert.deepEqual(states(extension),[306779]);
    const base=nycPackRace();await base.deliver(basePacks);await base.deliver(extendedPacks,false);
    assert.deepEqual(states(base),[124492]);
    const app=view();app.receive('NYC_DATA_STATE',base.latest('NYC_DATA_STATE'));app.receive('NYC_EXTENDED_UNAVAILABLE');
    assert.match(app.key('[data-nyc-jobs]').textContent,/original demand and both lines still work/);
});

test('NYC can cache a late expansion response while disconnected without activating it',async()=>{
    const w=nycPackRace();w.network(w.removed,2);
    const desk=view('new-york',true);desk.renderFareComparison(desk.ctx.routeDetailsPanel);
    await w.deliver(extendedPacks);
    assert.deepEqual(states(w),[],'settling an older eligible request must not make its pack eligible now');
    for(const p of w.rows('NYC_DATA_STATE'))desk.receive('NYC_DATA_STATE',p);
    assert.match(desk.key('[data-fare-samples]').textContent,/Loading New York commute data/);
    assert.deepEqual(gridSizes(w),[]);
    const waiting=w.run();assert.deepEqual(waiting.nycDemand,{state:'loading',jobs:0,mappedAlternatives:false});
    assert.equal(choices(waiting),0);
    w.network(w.restored,3);
    assert.deepEqual(states(w),[306779]);assert.deepEqual(gridSizes(w),[215]);
    desk.receive('NYC_DATA_STATE',w.latest('NYC_DATA_STATE'));
    assert.match(desk.key('[data-fare-samples]').textContent,/Run trains to compare/);
    assert.equal(w.fetches.length,4);
    const restored=w.run();assert.equal(restored.revision,3);assert.ok(choices(restored)>0);
});


test('paused Bangkok panels receive real demand pack outcomes without waiting for a tick',{timeout:20000},async()=>{
    const failed=await bangkokCheck('bangkok-walk.json.gz');
    const ready=await bangkokCheck();
    const app=view('bangkok');app.ctx.isPlaying=false;app.ctx.panelOpen=true;app.ctx.leftPanelMode='route-details';
    app.ctx.catchmentDemand={stops:2,attempts:51,rail:6,source:'loading'};
    app.renderFirstService();
    app.receivePlaces(failed.placePacket.type,failed.placePacket.payload);
    assert.equal(app.key('.mission-title').textContent,'Bangkok passenger data unavailable');
    assert.equal(app.notices.at(-1).step.action,'retry-bangkok-demand');
    assert.deepEqual({...app.ctx.catchmentDemand},{stops:2,attempts:51,rail:6,source:'unavailable'});
    assert.deepEqual(app.survey,['failed']);assert.deepEqual(app.updates,['service']);
    app.receivePlaces(ready.placePacket.type,ready.placePacket.payload);
    assert.equal(app.key('.mission-title').textContent,'Run your first line');
    assert.equal(app.ctx.catchmentDemand.source,'ready');assert.equal(app.ctx.catchmentDemand.attempts,51);
    assert.deepEqual(app.survey,['failed','ready']);assert.equal(app.updates.at(-1),'service');
    const protectedView=view('bangkok');protectedView.ctx.ARL_MODE=true;
    protectedView.receivePlaces(failed.placePacket.type,failed.placePacket.payload);
    assert.equal(protectedView.ctx.catchmentDemand.source,'loading');assert.deepEqual(protectedView.survey,['failed']);
});
// Keep the renderer sequence real: establish its empty source, request the
// current data, then feed the worker packets through the normal source writer.
function nycGridRenderer(w){
    const emptySource=index.match(/map\.addSource\('demand-grid',[^;]+;/)?.[0];
    const request=index.match(/simulationWorker\.postMessage\(\{ type: 'GET_DEMAND_GRID' \}\);/)?.[0];
    const receive=index.slice(placeEnd,gridEnd);
    const write=index.slice(index.indexOf('function updateDataSource('),index.indexOf('// --- LOGIC ---'));
    assert.ok(emptySource&&request&&receive&&write.includes('map.getSource(sourceId).setData(data)'));
    const contexts={},emptyFc={type:'FeatureCollection',features:[]};
    let cursor=w.rows('DEMAND_GRID_DATA').length,last;
    const map={addSource(id,config){assert.equal(id,'demand-grid');last=config.data;},
        getSource(id){assert.equal(id,'demand-grid');return {setData:packet=>{last=packet;}};}};
    Object.assign(contexts,{map,emptyFc,simulationWorker:{postMessage:m=>w.send(m.type,m.payload)}});
    vm.runInNewContext(ts.transpile(write+'\nfunction setup(){'+emptySource+request+'}\nfunction accept(payload){const type="DEMAND_GRID_DATA",e={data:{retryRequest:undefined}};if(false){'+receive+'}}',
        {target:ts.ScriptTarget.ES2022}),contexts);
    const deliver=()=>{const packets=w.rows('DEMAND_GRID_DATA');for(const packet of packets.slice(cursor))contexts.accept(packet);cursor=packets.length;};
    return {setup(){contexts.setup();deliver();},deliver,count:()=>last.features.length};
}

test('NYC supplies the already-active grid to the first or rebuilt renderer, without duplicate pending loads',async()=>{
    const early=nycPackRace({requestBase:false});
    await early.deliver(extendedPacks);
    assert.deepEqual(gridSizes(early),[215],'the extension published before the first renderer existed');
    const first=nycGridRenderer(early);first.setup();
    assert.equal(first.count(),215);
    assert.deepEqual(gridSizes(early),[215,215]);assert.deepEqual(states(early),[306779]);
    await early.deliver(basePacks);first.deliver();
    assert.equal(first.count(),215);assert.deepEqual(gridSizes(early),[215,215],'late base must not duplicate or replace the active expansion');
    assert.equal(early.fetches.length,4);

    const base=nycPackRace({baseOnly:true,requestBase:false}),renderer=nycGridRenderer(base);
    renderer.setup();assert.equal(renderer.count(),0);assert.deepEqual(gridSizes(base),[]);
    renderer.setup();assert.deepEqual(gridSizes(base),[]);assert.equal(base.fetches.length,2);
    await base.deliver(basePacks);renderer.deliver();
    assert.equal(renderer.count(),151);assert.deepEqual(gridSizes(base),[151]);
    for(let i=0;i<2;i++){
        renderer.setup();assert.equal(renderer.count(),151);
    }
    assert.deepEqual(gridSizes(base),[151,151,151]);assert.deepEqual(states(base),[124492]);assert.equal(base.fetches.length,2);
});

test('NYC renderer requests cannot resurrect a revoked grid while loading or unavailable',async()=>{
    const w=nycPackRace({requestBase:false});await w.deliver(extendedPacks);
    const renderer=nycGridRenderer(w);renderer.setup();assert.equal(renderer.count(),215);
    w.network(w.removed,2);renderer.deliver();assert.equal(renderer.count(),0);
    renderer.setup();assert.equal(renderer.count(),0);assert.deepEqual(gridSizes(w),[215,215,0]);
    await w.deliver(basePacks,false);renderer.setup();assert.equal(renderer.count(),0);
    assert.deepEqual(states(w),[306779,'loading','unavailable']);assert.deepEqual(gridSizes(w),[215,215,0]);
    w.network(w.restored,3);renderer.deliver();assert.equal(renderer.count(),215);
    renderer.setup();assert.equal(renderer.count(),215);
    assert.deepEqual(gridSizes(w),[215,215,0,215,215]);assert.equal(w.fetches.length,4);
});


const twoNycStops=(a,b)=>normalizeLayout({
    stations:[a,b].map((coordinates,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates},
        properties:{id:i+1,name:i?'East stop':'West stop',cost:25e6}})),
    lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:[a,b]},properties:{id:1,fleet:3,interval:0,color:'#2255BB'}}],
});
const farA=[-73.890,40.750],farB=[-73.879,40.754],knownNyc=network.stations[0].geometry.coordinates;
test('NYC first-service receipt belongs to the current accepted ready Census and actual service',async()=>{
    const w=nycPackRace({baseOnly:true}),app=view();
    const first=(kind='map')=>app.key(kind==='map'?'.mission-title':'.mission-detail').textContent;
    const adopt=(board,revision)=>{
        w.network(board,revision);app.ctx.simulationRevision=revision;
        app.ctx.lines={features:board.lines};app.ctx.stations={features:board.stations};
        app.renderFirstService();
    };
    adopt(twoNycStops(farA,farB),2);
    const before=w.run(3);assert.equal(before.nycDemand.state,'loading');assert.equal(before.nycDemand.maxSampleAccessStops,undefined);
    assert.equal(w.scopeComputations(),0);app.observeCoverage(before);
    assert.equal(first(),'Deliver your first riders');
    await w.deliver(basePacks);const base=w.latest('NYC_DATA_STATE');app.receive('NYC_DATA_STATE',base);
    assert.equal(base.jobs,124492);assert.equal(first(),'Deliver your first riders','pack ready is not a current service observation');
    const remote=w.run(15);assert.equal(remote.nycDemand.maxSampleAccessStops,0);
    assert.equal(remote.trains.features.length,3);assert.equal(remote.totalRidership,0);assert.ok(choices(remote)>0);
    app.observeCoverage(remote);assert.equal(first(),'Limited NYC commute coverage');
    assert.match(first('detail'),/^No served stops.*Trains can still run/);
    app.key('[data-first-step]').onclick();assert.deepEqual(app.actions,['pause']);
    const notices=app.notices.length;app.observeCoverage(remote);assert.equal(app.notices.length,notices);
    assert.equal(w.scopeComputations(),1,'stays precomputed across playback ticks');
    adopt(twoNycStops(knownNyc,farB),3);app.observeCoverage(remote);
    assert.equal(first(),'Deliver your first riders');
    const one=w.run(15);
    assert.equal(one.nycDemand.maxSampleAccessStops,1);
    app.observeCoverage(one);assert.match(first('detail'),/^Only one served stop/);
    assert.equal(w.scopeComputations(),2);
    app.ctx.isPlaying=false;app.renderFirstService();app.key('[data-first-step]').onclick();assert.equal(app.actions.at(-1),'run');
    app.ctx.CAREER_MODE=true;app.renderFirstService();assert.equal(first(),'Run your first line');
    app.ctx.isPlaying=true;app.ctx.CAREER_MODE=false;
    app.receive('NYC_DATA_STATE',{...base,extended:true,jobs:306779});
    assert.equal(first(),'Deliver your first riders','a pack transition revokes even same-topology partial proof');
    app.observeCoverage(one);
    assert.equal(first(),'Deliver your first riders','do not apply a receipt for the displaced job pack');
    app.observeCoverage({...one,nycDemand:{...one.nycDemand,state:'loading'}});
    assert.equal(first(),'Deliver your first riders');
    adopt(network,4);
    const healthy=w.run(150);assert.equal(healthy.nycDemand.maxSampleAccessStops,undefined);
    assert.ok(healthy.totalRidership>0);
    app.observeCoverage(healthy);assert.equal(first(),'Deliver your first riders','the positive topology does not invent a readiness label');
    app.ctx.completedSessionTrips=healthy.totalRidership;app.renderFirstService();
    assert.notEqual(first(),'Limited NYC commute coverage');assert.equal(w.scopeComputations(),3);
});

test('NYC access preflight follows active pack ownership, not late disconnected assets',async()=>{
    const w=nycPackRace();await w.deliver(basePacks);
    assert.equal(w.run(3).nycDemand.maxSampleAccessStops,undefined);
    const oneStop=twoNycStops(knownNyc,farB);w.network(oneStop,2);
    assert.equal(w.run(4).nycDemand.maxSampleAccessStops,1);
    const unchanged=w.scopeComputations();
    await w.deliver(extendedPacks);
    assert.equal(w.run(20).nycDemand.maxSampleAccessStops,1);
    assert.equal(w.scopeComputations(),unchanged,'a disconnected cached expansion does not recalculate the active sample');
    w.network(w.restored,3);
    const connected=w.run(15);
    assert.equal(connected.nycDemand.jobs,306779);assert.equal(connected.nycDemand.maxSampleAccessStops,undefined);
    assert.equal(w.scopeComputations(),unchanged+1,'a synchronous pack and topology change coalesces to one measure');
    w.network(twoNycStops(farA,farB),4);
    const downgraded=w.run(15);
    assert.deepEqual(downgraded.nycDemand,{state:'ready',jobs:124492,mappedAlternatives:true,maxSampleAccessStops:0});
    assert.equal(w.scopeComputations(),unchanged+2);assert.equal(w.fetches.length,4);
});

test('NYC optional ground failure keeps estimate mode; missing jobs and Career never publish a bound',async()=>{
    const w=nycPackRace({baseOnly:true});
    w.network(twoNycStops(farA,farB),2);
    await w.deliver([basePacks[0]]);await w.deliver([basePacks[1]],false);
    assert.deepEqual(w.run(4).nycDemand,{state:'ready',jobs:124492,mappedAlternatives:false,maxSampleAccessStops:0});
    w.network(network,3);const estimates=w.run(60);
    assert.deepEqual(estimates.nycDemand,{state:'ready',jobs:124492,mappedAlternatives:false});
    assert.ok(estimates.sandboxModes.rail>0,'both surviving estimates and simulation still work');
    const unavailable=nycPackRace({baseOnly:true});
    unavailable.network(twoNycStops(knownNyc,farB),2);
    await unavailable.deliver(basePacks,false);
    const noJob=unavailable.run(15);
    assert.ok(noJob.trains.features.length>0);assert.equal(choices(noJob),0);
    assert.deepEqual(noJob.nycDemand,{state:'unavailable',jobs:0,mappedAlternatives:false});
    assert.equal(unavailable.scopeComputations(),0);
    const career=nycPackRace({baseOnly:true,career:true});
    career.network(twoNycStops(farA,farB),2);
    await career.deliver(basePacks);const careerTick=career.run(10);
    assert.ok(careerTick.careerClock);assert.equal(careerTick.nycDemand.maxSampleAccessStops,undefined);
    assert.equal(career.scopeComputations(),0);
});

function demandRetryFixture(problem,kind='Sandbox',{paid=false}={}){
    const names=[],packets=[],waiters=[],frames=[];
    let seed=627,timer,releasePlaces,holdBuildings=false,starts=0;
    const math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const buildings='bangkok-real-places.json.gz',walking='bangkok-walk.json.gz';
    const unpack=url=>new Response(gunzipSync(readFileSync(url)));
    const self={
        setInterval(fn){starts++;timer=fn;return starts;},
        clearInterval(){timer=undefined;},
        postMessage(packet){
            const copy=structuredClone(packet);packets.push(copy);
            if(copy.type==='TICK')frames.push(copy.payload);
            for(const finish of [...waiters])finish(copy);
        },
        async fetch(url){
            assert.equal(url.protocol,'file:');
            const name=url.pathname.split('/').at(-1),initial=!names.includes(name);
            names.push(name);
            if(initial&&name===problem)return new Response('',{status:503});
            if(name===buildings&&holdBuildings)
                return new Promise(resolve=>{releasePlaces=ok=>resolve(ok?unpack(url):new Response('',{status:503}));});
            return unpack(url);
        },
    };
    vm.runInNewContext(workerCode,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload:structuredClone(payload)}});
    const next=(type,retryRequest)=>new Promise(resolve=>{
        const listener=packet=>{
            if(packet.type===type&&packet.retryRequest===retryRequest){waiters.splice(waiters.indexOf(listener),1);resolve(packet);}
        };
        waiters.push(listener);
    });
    const nyc=kind==='NYC'||kind==='NYC Career',layout=nyc?nycCorridorLayout():blueCorridorLayout();
    if(kind==='NYC Career')send('SET_CAREER');
    else if(kind!=='Sandbox'&&!nyc)send('SET_'+kind.toUpperCase(),{enabled:true});
    send('SET_CITY',{city:nyc?'new-york':'bangkok'});
    if(kind==='Sandbox'||kind==='NYC')send('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    if(paid)send('BUILD_INFRASTRUCTURE',{cost:BLUE_CORRIDOR_COST});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    return {layout,send,next,names,packets,frames,walking,buildings,get starts(){return starts;},get running(){return !!timer;},
        settled:()=>new Promise(resolve=>setImmediate(resolve)),
        step(n){for(let i=0;i<n;i++){assert.ok(timer);timer();}return frames.at(-1);},
        hold(){holdBuildings=true;},release(ok){assert.ok(releasePlaces);const fn=releasePlaces;releasePlaces=undefined;fn(ok);}};
}
const packetHash=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');

test('real Bangkok Sandbox Retry recovers either failed physical pack once and cannot alter paid service or apply obsolete packets',{timeout:30000},async()=>{
    const outcomes=[];
    for(const problem of ['bangkok-real-places.json.gz','bangkok-walk.json.gz']){
        const w=demandRetryFixture(problem),app=view('bangkok');
        app.ctx.lines.features=w.layout.lines;app.ctx.stations.features=w.layout.stations;
        app.ctx.panelOpen=true;app.wire(w.send);
        const deliver=packet=>app.receivePlaces(packet.type,packet.payload,packet);
        const first=w.next('PLACEMAP_UNAVAILABLE');w.send('GET_DEMAND_GRID');deliver(await first);await w.settled();
        const button=app.key('[data-first-step]'),trusted={isTrusted:true,detail:0,currentTarget:button},foreign={};
        app.ctx.document.activeElement=foreign;
        assert.equal(button.textContent,'Retry passenger data');assert.equal(button.disabled,false);
        button.onclick({...trusted,isTrusted:false});button.onclick({...trusted,currentTarget:foreign});
        app.ctx.panelOpen=false;button.onclick(trusted);app.ctx.panelOpen=true;button.visible=false;button.onclick(trusted);button.visible=true;
        assert.equal(app.commands.length,0);
        const healthyGraphAlready=problem===w.walking;
        if(healthyGraphAlready){
            const [origin,destination]=w.layout.stations.slice(3,5).map(s=>s.geometry.coordinates);
            let result=w.next('FULL_WALK_RESULT');
            w.send('PLAN_FULL_WALK',{origin,destination,request:17});assert.equal((await result).payload.walk,null);
            result=w.next('FULL_WALK_RESULT');w.send('PLAN_FULL_WALK',{origin,destination,request:18,retryGraph:true});
            const walk=(await result).payload.walk;
            assert.equal(walk.state,'routed');assert.equal(walk.coords.length,133);assert.ok(Math.abs(walk.meters-2746.03)<.02);
        }
        const started=w.names.length;w.send('GET_DEMAND_GRID');w.send('GET_DEMAND_GRID');
        assert.equal(w.names.length,started,'renderer activity does not automatically retry demand');
        w.send('START');const before=w.step(75);
        assert.equal(before.simTime,26100);assert.equal(before.totalRidership,0);
        if(healthyGraphAlready){w.send('PAUSE');app.ctx.isPlaying=false;}
        const playing=w.running,timerStarts=w.starts;
        const pendingQuote=[],quote=surveyClient(()=>{});
        const draft=w.layout.lines[0].geometry.coordinates.slice(8,13);
        quote.fail();quote.set(draft);
        app.ctx.initConstructionSurvey=footprints=>{
            app.survey.push('ready');assert.equal(footprints.length,6177);
            quote.bind(message=>pendingQuote.push(message));quote.ready();
        };

        const failure=w.next('PLACEMAP_UNAVAILABLE',1);
        w.hold();button.onclick(trusted);
        assert.deepEqual(app.commands,[{type:'RETRY_BANGKOK_DEMAND',payload:{request:1}}]);
        assert.equal(button.textContent,'Retrying…');assert.equal(button.getAttribute('aria-disabled'),'true');assert.equal(button.disabled,false);
        button.onclick(trusted);w.send('RETRY_BANGKOK_DEMAND',{request:1});w.send('RETRY_BANGKOK_DEMAND',{request:2});
        w.send('GET_DEMAND_GRID');assert.equal(w.names.length,started+1);
        w.release(false);const failed=await failure;await w.settled();deliver(failed);
        assert.equal(button.textContent,'Retry passenger data');assert.equal(button.getAttribute('aria-disabled'),null);
        assert.deepEqual(app.survey,['failed'],'another demand failure does not fail the active survey again');
        w.send('RETRY_BANGKOK_DEMAND',{request:1});assert.equal(w.names.length,started+1);

        const mapGrid=w.next('DEMAND_GRID_DATA',2),places=w.next('PLACEMAP_DATA',2);
        button.onclick(trusted);deliver(failed);
        assert.equal(button.textContent,'Retrying…');assert.equal(app.commands.length,2);
        const beforeRetire=app.updates.length;
        app.ctx.uiContainer.dataset.mapReady='false';
        const record=app.ctx.updateDataSource;app.ctx.updateDataSource=()=>{};
        w.release(true);
        const mapPacket=await mapGrid,loaded=await places;
        assert.equal(mapPacket.payload.features.length,6682);assert.equal(loaded.payload.footprints.length,6177);
        deliver(mapPacket);deliver(loaded);await w.settled();
        assert.equal(app.updates.length,beforeRetire);
        assert.equal(app.ctx.mappedBuildings.features.length,6177);
        assert.equal(app.ctx.catchmentDemand.source,'ready');assert.equal(button.getAttribute('aria-disabled'),null);
        assert.equal(app.ctx.document.activeElement,foreign);
        assert.deepEqual(pendingQuote,[{type:'survey',revision:1,points:draft}]);
        assert.deepEqual(app.survey,['failed','ready']);assert.equal(w.starts,timerStarts);assert.equal(w.running,playing);
        assert.equal(w.frames.length,75);assert.equal(w.frames.at(-1),before);

        app.ctx.updateDataSource=record;app.ctx.uiContainer.dataset.mapReady='true';
        const rendererGrid=w.next('DEMAND_GRID_DATA');w.send('GET_DEMAND_GRID');deliver(await rendererGrid);
        assert.equal(app.updates.at(-1)[1].features.length,6682);
        assert.equal(w.names.length,started+2);
        if(!playing)w.send('START');
        const finished=w.step(75);w.send('PAUSE');
        assert.equal(finished.simTime,27000);assert.equal(finished.totalRidership,197);
        assert.ok(Math.abs(finished.fareReceipts-236.4)<1e-7);
        assert.equal(finished.catchmentDemand.attempts,3779);
        assert.deepEqual(finished.trains.features.map(x=>x.properties.id),[1,2,3,4]);
        assert.deepEqual(app.commands.map(x=>x.payload.request),[1,2]);
        outcomes.push(packetHash(w.frames));
    }
    assert.equal(outcomes[0],outcomes[1],'paused/continued recovery and either failed physical pack produce exact TICK bytes');
});

test('Bangkok Career Retry recovers both real local assets without restarting the clock or changing paid accounting',{timeout:30000},async()=>{
    for(const problem of ['bangkok-real-places.json.gz','bangkok-walk.json.gz']){
        const w=demandRetryFixture(problem,'Career',{paid:true}),app=view('bangkok');
        const quiet=demandRetryFixture(null,'Career',{paid:true});
        app.ctx.CAREER_MODE=true;app.ctx.isPlaying=false;app.ctx.panelOpen=true;
        app.ctx.lines.features=w.layout.lines;app.ctx.stations.features=w.layout.stations;
        app.wire(w.send);
        const deliver=packet=>app.receivePlaces(packet.type,packet.payload,packet);
        const initial=w.next('PLACEMAP_UNAVAILABLE'),delay=quiet.next('PLACEMAP_DATA');
        quiet.hold();quiet.send('GET_DEMAND_GRID');
        w.send('GET_DEMAND_GRID');deliver(await initial);await w.settled();
        const readCheckpoint=worker=>worker.packets.findLast(packet=>packet.type==='CHECKPOINT')?.payload.progress;
        w.send('PAUSE');
        const opening=readCheckpoint(w);assert.equal(opening.simTime,CAREER_RULES.openingTime);
        assert.equal(opening.budget,CAREER_RULES.openingDollars-BLUE_CORRIDOR_COST);
        assert.ok(opening.careerClock);assert.equal(opening.funding,undefined);
        const button=app.key('[data-first-step]'),trusted={isTrusted:true,detail:0,currentTarget:button};
        app.ctx.document.activeElement=button;
        assert.equal(button.textContent,'Retry passenger data');
        assert.match(app.key('.mission-detail').textContent,/Running costs continue while the clock is running/);
        app.ctx.ordinaryResetComplete=true;button.onclick(trusted);app.ctx.ordinaryResetComplete=false;
        app.ctx.uiContainer.dataset.mapReady='false';button.onclick(trusted);app.ctx.uiContainer.dataset.mapReady='true';
        assert.deepEqual(app.commands,[]);

        w.hold();const failed=w.next('PLACEMAP_UNAVAILABLE',1);button.onclick(trusted);
        assert.equal(button.getAttribute('aria-disabled'),'true');
        button.onclick(trusted);assert.equal(app.commands.length,1);
        assert.equal(w.starts,0,'Retry does not Run a Career session');
        w.release(false);deliver(await failed);await w.settled();
        assert.equal(button.textContent,'Retry passenger data');assert.equal(button.getAttribute('aria-disabled'),null);
        w.send('PAUSE');assert.deepEqual(readCheckpoint(w),opening);
        assert.deepEqual(app.survey,['failed']);

        for(const worker of [w,quiet]){worker.send('SET_SPEED',{speed:4});worker.send('START');worker.step(24);}
        app.ctx.isPlaying=true;
        const before=w.frames.at(-1),activeStarts=w.starts,nowPaused=problem===w.walking;
        assert.equal(before.simTime,25488);assert.equal(before.totalRidership,0);
        if(nowPaused){w.send('PAUSE');quiet.send('PAUSE');app.ctx.isPlaying=false;}
        const loaded=w.next('PLACEMAP_DATA',2);button.onclick(trusted);
        w.send('GET_DEMAND_GRID');deliver({type:'PLACEMAP_UNAVAILABLE',retryRequest:1});
        assert.equal(button.getAttribute('aria-disabled'),'true','obsolete failure cannot revoke current Retry');
        w.release(true);quiet.release(true);deliver(await loaded);await delay;await w.settled();
        assert.equal(w.frames.at(-1),before);assert.equal(w.starts,activeStarts);assert.equal(w.running,!nowPaused);
        assert.equal(app.ctx.catchmentDemand.source,'ready');assert.equal(button.getAttribute('aria-disabled'),null);
        assert.equal(app.ctx.document.activeElement,button);
        assert.equal(button.textContent,nowPaused?'Run service':'Pause');
        assert.deepEqual(app.survey,['failed','ready']);
        assert.deepEqual(app.commands,[
            {type:'RETRY_BANGKOK_DEMAND',payload:{request:1}},{type:'RETRY_BANGKOK_DEMAND',payload:{request:2}}]);

        for(const worker of [w,quiet]){if(nowPaused)worker.send('START');worker.step(126);worker.send('PAUSE');}
        const after=w.frames.at(-1);
        assert.equal(after.simTime,27000);
        assert.ok(after.totalRidership>0);
        assert.equal(after.fareReceipts,after.totalRidership*1095);
        assert.equal(after.servicePayments,0);assert.equal(after.funding,undefined);
        assert.ok(w.frames.find(x=>x.simTime===25500).operatingSpend>0,'the ordinary 07:05 Career liability posts');
        assert.ok(after.operatingSpend>45625,'the ordinary 07:15 crew liability posts as well');
        assert.deepEqual(after.trains.features.map(t=>t.properties.id),[1,2,3,4]);
        assert.equal(packetHash(w.frames.slice(24)),packetHash(quiet.frames.slice(24)),'exact resumed/running real TICK tail matches ordinary initial delayed data');
        assert.deepEqual(readCheckpoint(w),readCheckpoint(quiet));
    }
});

test('Retry cannot refetch a healthy city or enter Rush, ARL, NYC, or a terminally reset app',{timeout:20000},async()=>{
    for(const kind of ['Sandbox','Career','Rush','ARL','NYC','NYC Career']){
        const nyc=kind.startsWith('NYC'),healthy=kind==='Sandbox'||kind==='Career';
        const w=demandRetryFixture(healthy?null:'bangkok-real-places.json.gz',kind);
        const result=w.next(nyc?'NYC_DATA_STATE':healthy?'PLACEMAP_DATA':'PLACEMAP_UNAVAILABLE');
        w.send('GET_DEMAND_GRID');await result;await w.settled();
        const before=w.names.length;
        w.send('RETRY_BANGKOK_DEMAND',{request:1});await w.settled();assert.equal(w.names.length,before,kind);
        const app=view(nyc?'new-york':'bangkok');
        app.ctx.catchmentDemand.source=kind==='Career'?'ready':'unavailable';
        if(kind==='Sandbox')app.ctx.ordinaryResetComplete=true;
        else if(kind==='NYC Career')app.ctx.CAREER_MODE=true;
        else if(!nyc)app.ctx[kind.toUpperCase()+'_MODE']=true;
        app.dispatchActionOnApp('retry-bangkok-demand');assert.deepEqual(app.commands,[]);
    }
});
