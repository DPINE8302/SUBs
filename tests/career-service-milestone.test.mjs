import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout,normalizeProgress} from '../scenario-storage.ts';
import {serviceObjective,firstDispatchStep} from '../first-service.ts';

const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const workerCode=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const points=[[100.5018,13.7445],[100.5292,13.7324],[100.5445,13.7258]];
const layout=normalizeLayout({
    stations:points.map((coordinates,i)=>({id:i+1,type:'Feature',geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Career stop '+(i+1)}})),
    lines:[{id:1,type:'Feature',geometry:{type:'LineString',coordinates:points},properties:{id:1,fleet:2,interval:360}}],
});
async function careerFixture(progress){
    let seed=627,timer,last,checkpoint,loaded;
    const ready=new Promise(resolve=>loaded=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='PLACEMAP_DATA')loaded(m.payload.footprints.length);
        if(m.type==='TICK')last=structuredClone(m.payload);
        if(m.type==='CHECKPOINT')checkpoint=structuredClone(m.payload.progress);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},async fetch(url){
        assert.equal(url.protocol,'file:','read only packaged scenario assets');
        return new Response(gunzipSync(readFileSync(url)));
    }};
    vm.runInNewContext(workerCode,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'bangkok'});
    send('SET_CAREER');
    send('RESTORE_PROGRESS',progress);
    send('UPDATE_NETWORK',{...structuredClone(layout),revision:1,persist:false});
    send('GET_DEMAND_GRID');
    assert.ok(await Promise.race([ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Packaged mapped demand did not load')),10000).unref())])>5000);
    return {send,step(){timer();return last;},checkpoint:()=>checkpoint};
}

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const renderer=ts.transpile(ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='renderFirstService').getText(),{target:ts.ScriptTarget.ES2022});
function renderMission({career,riders}){
    const nodes=new Map(),querySelector=key=>{
        if(!nodes.has(key))nodes.set(key,{attrs:{},setAttribute(name,value){this.attrs[name]=value;},removeAttribute(name){delete this.attrs[name];}});
        return nodes.get(key);
    };
    const context={CAREER_MODE:career,NYC_MODE:false,mode:'none',serviceObjective,firstDispatchStep,
        completedSessionTrips:riders,isPlaying:true,lines:{features:layout.lines},stations:{features:layout.stations},
        missionMarkup:{dataset:{},querySelector},demoButton:null,expressDemoButton:null,blueCorridorCard:null,
        uiContainer:{dataset:{mapReady:'true'}},dispatchGuide:null,missionSignature:'',practiceButton:{},
        practiceMarkers:[],updateDrawingUIState:()=>{}};
    vm.runInNewContext(renderer+'\nrenderFirstService();',context);
    return {kicker:querySelector('.mission-kicker').textContent,title:querySelector('.mission-title').textContent,
        detail:querySelector('.mission-detail').textContent,progress:querySelector('progress').value};
}

test('Career displays the first commuter milestone without claiming a game win while the restored bank is in debt',async()=>{
    const seed=await careerFixture({simTime:25200,budget:-2674120.75});
    seed.send('START');
    for(let n=0;n<66;n++)seed.step();
    seed.send('PAUSE');
    const saved=normalizeProgress(JSON.parse(JSON.stringify(seed.checkpoint())));
    assert.equal(saved.simTime,25992);
    assert.equal(saved.budget,-2532925.88);
    assert.ok(saved.careerClock.fleet.length>0);
    const restored=await careerFixture(saved);
    assert.equal(restored.checkpoint().simTime,saved.simTime);
    assert.equal(restored.checkpoint().budget,saved.budget);
    assert.equal(renderMission({career:true,riders:49}).kicker,'COMMUTER SERVICE');
    assert.equal(renderMission({career:true,riders:50}).kicker,'SERVICE MILESTONE');
    restored.send('START');
    let milestone;
    for(let n=0;n<120&&!milestone;n++){
        const t=restored.step();
        if(t.totalRidership>=50)milestone=t;
    }
    assert.ok(milestone);
    assert.equal(milestone.totalRidership,90);
    assert.equal(milestone.budget,-2457248.51);
    assert.equal(milestone.fareReceipts,90*1095);
    assert.equal(milestone.servicePayments,0);
    assert.deepEqual(renderMission({career:true,riders:milestone.totalRidership}),{
        kicker:'SERVICE MILESTONE',title:'Commuter service achieved',detail:'90 passengers delivered this session',progress:100,
    });
    assert.equal(renderMission({career:false,riders:milestone.totalRidership}).kicker,'CHALLENGE COMPLETE');
    assert.match(app,/if\(!RUSH_MODE&&!ARL_MODE\)constructionPanel\.appendChild\(missionMarkup\)/,
        'Rush Hour and historical replay retain their own result panels');
});
