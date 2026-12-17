import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {normalizeLayout,normalizeProgress} from '../scenario-storage.ts';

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
async function careerFixture(progress,{packaged=true}={}){
    let seed=627,timer,last,checkpoint,loaded;
    const ready=new Promise(resolve=>loaded=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const self={postMessage(m){
        if(m.type==='PLACEMAP_DATA')loaded(m.payload.footprints.length);
        if(m.type==='TICK')last=structuredClone(m.payload);
        if(m.type==='CHECKPOINT')checkpoint=structuredClone(m.payload.progress);
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;}};
    if(packaged)self.fetch=async url=>{
        assert.equal(url.protocol,'file:','read only packaged scenario assets');
        return new Response(gunzipSync(readFileSync(url)));
    };
    vm.runInNewContext(workerCode,{self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'bangkok'});
    send('SET_CAREER');
    if(progress)send('RESTORE_PROGRESS',progress);
    send('UPDATE_NETWORK',{...structuredClone(layout),revision:1,persist:false});
    if(packaged){
        send('GET_DEMAND_GRID');
        assert.equal(await Promise.race([ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Packaged mapped demand did not load')),10000).unref())]),6177);
    }
    return {send,step(){timer();return last;},checkpoint:()=>checkpoint};
}


const OPENING_CASH=3_000_000_000, HOUR=3600, CONSTRUCTION=250_000;
const cents=value=>Math.round(value*100);
const delta=(end,start)=>cents(end)-cents(start);
const posted=(t,baseline)=>delta(t.fareReceipts,baseline?.fareReceipts??0)+
    delta(t.servicePayments,baseline?.servicePayments??0)-delta(t.operatingSpend,baseline?.operatingSpend??0);
function steps(worker,n){let last;for(let i=0;i<n;i++)last=worker.step();return last;}
function verifyClose(t,previous,openingCash,construction=0){
    assert.equal(t.servicePayments,0);
    assert.equal(t.funding,undefined);
    assert.equal(t.fareReceipts,1095*t.totalRidership);
    assert.equal(cents(t.cashflowPerHour),posted(t,previous));
    assert.equal(delta(t.budget,openingCash),posted(t)-cents(construction));
}
function snapshot(t){
    return {clock:t.simTime,cash:t.budget,riders:t.totalRidership,fares:t.fareReceipts,
        costs:cents(t.operatingSpend)/100,net:cents(t.cashflowPerHour)/100,
        train:cents(t.lineAccounts['1']?.crew??0)/100,track:cents(t.lineAccounts['1']?.movement??0)/100,
        stations:cents(t.stationOverhead)/100};
}

test('seeded Career: first close after loading is partial; next close reports its own full hour',async()=>{
    const normal=await careerFixture();
    normal.send('START');
    const saveTick=steps(normal,66);
    assert.equal(saveTick.simTime,7*HOUR+792);
    normal.send('PAUSE');
    const saved=normalizeProgress(JSON.parse(JSON.stringify(normal.checkpoint())));
    assert.ok(saved.careerClock.fleet.length>0,'saved unposted cost accrual survives');
    assert.equal(saved.budget,saveTick.budget);
    assert.equal(saveTick.cashflowPerHour,0,'there have been payments, but no hour close yet');
    assert.ok(posted(saveTick)>0);
    normal.send('START');
    assert.equal(steps(normal,233).cashflowPerHour,0);
    const ordinaryFirstClose=normal.step();
    assert.equal(ordinaryFirstClose.simTime,8*HOUR);
    verifyClose(ordinaryFirstClose,null,OPENING_CASH);

    const restored=await careerFixture(saved);
    assert.equal(restored.checkpoint().simTime,saved.simTime);
    assert.equal(restored.checkpoint().budget,saved.budget);
    restored.send('START');
    const firstAfterRestore=restored.step();
    assert.equal(firstAfterRestore.budget,saved.budget);
    assert.equal(firstAfterRestore.cashflowPerHour,0);
    const nextBill=steps(restored,8);
    assert.equal(nextBill.simTime,7*HOUR+900);
    assert.equal(cents(nextBill.lineAccounts['1'].crew),2_281_250,
        '07:15 posts the whole train quarter including accrual already in the save');
    assert.equal(steps(restored,224).cashflowPerHour,0);
    const partialClose=restored.step();
    assert.equal(partialClose.simTime-saved.simTime,2808);
    verifyClose(partialClose,null,saved.budget);
    assert.notEqual(partialClose.cashflowPerHour,ordinaryFirstClose.cashflowPerHour);

    const beforeConstruction=steps(restored,75);
    assert.equal(beforeConstruction.simTime,8*HOUR+900);
    assert.equal(beforeConstruction.cashflowPerHour,partialClose.cashflowPerHour,'the closed sample stays visible while new amounts post');
    restored.send('BUILD_INFRASTRUCTURE',{cost:CONSTRUCTION});
    restored.send('PAUSE');
    assert.equal(delta(restored.checkpoint().budget,beforeConstruction.budget),-cents(CONSTRUCTION));
    restored.send('START');
    assert.equal(steps(restored,224).cashflowPerHour,partialClose.cashflowPerHour);
    const fullClose=restored.step();
    assert.equal(fullClose.simTime-partialClose.simTime,HOUR);
    verifyClose(fullClose,partialClose,saved.budget,CONSTRUCTION);
    assert.deepEqual(snapshot(ordinaryFirstClose),{
        clock:28800,cash:3001839969.21,riders:1764,fares:1931580,costs:91610.79,net:1839969.21,train:91250,track:210.79,stations:150,
    });
    assert.deepEqual(snapshot(partialClose),{
        clock:28800,cash:3001472049.21,riders:1299,fares:1422405,costs:91550.66,net:1330854.34,train:91250,track:175.66,stations:125,
    });
    assert.deepEqual(snapshot(fullClose),{
        clock:32400,cash:3003363143.42,riders:3338,fares:3655110,costs:183161.45,net:2141094.21,train:182500,track:386.45,stations:275,
    });
    assert.equal(renderCashflow(true,partialClose.cashflowPerHour).value,'+$1.3M');
    assert.equal(renderCashflow(true,fullClose.cashflowPerHour).value,'+$2.1M');
    assert.equal(renderCashflow(false,partialClose.cashflowPerHour).value,'+$1.3M');
    assert.equal(renderCashflow(false,partialClose.cashflowPerHour,'rush').value,'+$1.3M/hr');
});

test('synthetic off-grid Career clock carries first posting to the actual hour crossing, not a whole hour rate',async()=>{
    const opening=1_000_000;
    const worker=await careerFixture({simTime:8*HOUR-2,budget:opening},{packaged:false});
    worker.send('START');
    const crossing=worker.step();
    assert.equal(crossing.simTime,8*HOUR+10);
    assert.equal(crossing.totalRidership,0);
    assert.equal(cents(crossing.cashflowPerHour),-5088,'only two seconds are billed at the hour boundary; later accrual does not post yet');
    assert.equal(cents(crossing.lineAccounts['1'].crew),5069);
    assert.equal(cents(crossing.lineAccounts['1'].movement),11);
    assert.equal(cents(crossing.stationOverhead),8);
    assert.equal(renderCashflow(true,crossing.cashflowPerHour).value,'-$51');
    verifyClose(crossing,null,opening);
    assert.equal(worker.step().cashflowPerHour,crossing.cashflowPerHour);
});


const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const formatters=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&['formatCurrency','formatCashflow'].includes(s.name?.text)).map(s=>s.getText());
const initialHud=app.match(/^\s*(<span id="cashflow-display".*)$/m)?.[1];
const liveUpdate=app.match(/^\s*(cashflowDisplay\.textContent = .*);$/m)?.[1];
assert.ok(initialHud&&liveUpdate,'use the production initial markup and TICK assignment');
const render=ts.transpile(formatters.join('\n')+'\nconst markup=`'+initialHud+'`;\n'+liveUpdate+';\n({markup,value:cashflowDisplay.textContent})',
    {target:ts.ScriptTarget.ES2022});
function renderCashflow(career,net,challenge){
    return vm.runInNewContext(render,{CAREER_MODE:career,RUSH_MODE:challenge==='rush',ARL_MODE:challenge==='arl',cashflowPerHour:net,cashflowDisplay:{}});
}

test('Career HUD names a posting without rate units and describes the partial first close',()=>{
    const career=renderCashflow(true,0);
    assert.match(career.markup,/<small>Net at close<\/small><span class="value">\+\$0<\/span>/);
    assert.match(career.markup,/first sample after loading may be shorter than an hour/);
    assert.doesNotMatch(career.markup,/\/hr/);
    assert.equal(career.value,'+$0');
    for(const challenge of ['rush','arl']){
        const other=renderCashflow(false,0,challenge);
        assert.equal(other.markup,'<span id="cashflow-display"><small>Last hour</small><span class="value">+$0/hr</span></span>');
        assert.equal(other.value,'+$0/hr');
    }
});

test('Sandbox reports the posted net, not a rate when a restored first window is partial',()=>{
    const sandbox=renderCashflow(false,-3.50);
    assert.match(sandbox.markup,/<small>Net at close<\/small><span class="value">\+\$0<\/span>/);
    assert.match(sandbox.markup,/fares plus service contract payments/);
    assert.match(sandbox.markup,/first sample after loading may be shorter than an hour/);
    assert.equal(sandbox.value,'-$4');
    assert.doesNotMatch(sandbox.markup,/\/hr/);
});
