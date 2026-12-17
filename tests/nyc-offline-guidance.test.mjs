import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {serviceObjective,firstDispatchStep} from '../first-service.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const index=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const renderStart=index.indexOf('function renderFirstService('),renderEnd=index.indexOf('function paintStationQueueHalos(',renderStart);
const eventStart=index.indexOf("        } else if(type==='NYC_DATA_STATE'){"),eventEnd=index.indexOf("        } else if (type === 'SERVICE_STATE')",eventStart);
assert.ok(renderStart>=0&&renderEnd>renderStart&&eventStart>=0&&eventEnd>eventStart);
const code=ts.transpile(index.slice(renderStart,renderEnd)+'\nfunction receive(type,payload){if(false){'+
    index.slice(eventStart,eventEnd)+'}}\nglobalThis.probe={renderFirstService,receive};',{target:ts.ScriptTarget.ES2022});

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
function view(){
    const nodes=new Map(),key=s=>{if(!nodes.has(s))nodes.set(s,{});return nodes.get(s);};
    const notices=[],actions=[];
    const ctx={CAREER_MODE:false,NYC_MODE:true,mode:'none',serviceObjective,firstDispatchStep,
        completedSessionTrips:0,isPlaying:true,lines:{features:network.lines},stations:{features:network.stations},
        missionMarkup:{querySelector:key,dataset:{}},demoButton:{disabled:true},expressDemoButton:null,blueCorridorCard:null,
        uiContainer:{dataset:{mapReady:'true'}},dispatchGuide:{update:x=>notices.push(x)},missionSignature:'',practiceButton:{},
        nycDemandState:'loading',document:{querySelector:key},formatNumber:String,practiceMarkers:[],
        updateDrawingUIState(){},dispatchAction:action=>actions.push(action)};
    vm.runInNewContext(code,ctx);
    return {...ctx.probe,ctx,key,notices,actions};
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
