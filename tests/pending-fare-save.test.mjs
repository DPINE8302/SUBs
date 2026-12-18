import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import ts from 'typescript';
import {manualSaveMessage} from '../save-shortcut.ts';
import {fareCents} from '../fare-policy.ts';
import {normalizeLayout,normalizeProgress} from '../scenario-storage.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const tree=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=n=>tree.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(tree);
const from=app.indexOf(`        const farePicker=container.querySelector<HTMLSelectElement>('[data-fare-policy]');`),fareEnd=app.indexOf('        const picker =',from);
const checkpoint=app.indexOf("if (type === 'CHECKPOINT') {");
const checkpointEnd=app.indexOf("        } else if(type==='INSPECTOR_TELEMETRY')",checkpoint);
const declarations=['pendingSandboxFare','sandboxFareSaveFailure'].map(name=>tree.statements
    .find(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(tree)===name)));
assert.ok(from>=0&&fareEnd>from&&checkpoint>=0&&checkpointEnd>checkpoint&&declarations.every(Boolean));
const source=ts.transpile([...declarations.map(d=>d.getText(tree)),fn('runManualSave'),fn('formatLedger'),
    fn('renderSandboxFareSaveFailure'),fn('rememberSandboxFareSave'),fn('storeLayout').replace('function storeLayout(', 'function actualStoreLayout('),
    'function bindFare(container){'+app.slice(from,fareEnd)+'}',
    'function repaintFare(){bindFare(routeDetailsPanel);renderSandboxFareSaveFailure();}',
    'repaintFare();',
    'function receive(type,payload,owner=simulationWorker){'+app.slice(checkpoint,checkpointEnd)+'\n}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture({mode='sandbox',NYC_MODE=false,result='saved',engine}={}){
    const picker={value:'120'},posts=[],writes=[],banners=[],draftStatus={textContent:''};
    const note={hidden:true,textContent:''},surface={querySelector:id=>id==='#sandbox-fare-save'?note:picker};
    const progress={simTime:25452,budget:4_870_000_000.125};
    const ctx={routeDetailsPanel:surface,drawingLinePoints:[],blueprintMemory:{summary:null},mode,isPlaying:false,
        progress,simulationRevision:7,simulationProgress:progress,draftStatus,NYC_MODE,
        RUSH_MODE:mode==='rush',ARL_MODE:mode==='arl',CAREER_MODE:mode==='career',
        pendingCareerStop:undefined,pendingCareerTrack:undefined,
        fareCents,normalizeProgress,manualSaveMessage,simulationWorker:{postMessage(m){posts.push(JSON.parse(JSON.stringify(m)));engine?.send(m.type,m.payload);}},invalidateTrip(){},updateProgressDisplay(){},
        storeLayout(){
            if(result==='saved'){writes.push({...ctx.simulationProgress});draftStatus.textContent='Layout, balance, and clock saved on this device.';}
            return result;
        },showBanner:(message,id,kind)=>banners.push({message,id,kind})};
    vm.runInNewContext(source,ctx);
    return {posts,writes,banners,ctx,note,
        choose(cents){picker.value=String(cents);picker.onchange();},
        ack(cents,revision=ctx.simulationRevision,reason='fare',owner=ctx.simulationWorker){ctx.receive('CHECKPOINT',{revision,reason,progress:{...progress,fareCents:cents}},owner);},
        reopen(){const n={hidden:true,textContent:''};ctx.routeDetailsPanel={querySelector:id=>id==='#sandbox-fare-save'?n:picker};ctx.repaintFare();return n;},
        save(){ctx.runManualSave();return banners.at(-1);},
    };
}

for(const NYC_MODE of [false,true])test((NYC_MODE?'New York':'Bangkok')+' explicit Save says which fare was recorded before and after the actual current observation',()=>{
    const f=fixture({NYC_MODE});f.choose(240);
    assert.deepEqual(f.posts,[{type:'SET_FARE',payload:{cents:240}}]);
    const before=f.save();
    assert.equal(before.kind,'info-banner');
    assert.match(before.message,/Saved fare: \$1\.20.*\$2\.40 fare is still pending and was not included/);
    assert.deepEqual(f.writes,[{simTime:25452,budget:4_870_000_000.125}]);
    f.ack(240,6);assert.match(f.save().message,/\$2\.40 fare is still pending/);
    f.ack(240);assert.equal(fareCents(f.writes.at(-1).fareCents),240);
    assert.equal(f.save().message,'Layout, balance, and clock saved on this device.');
});

test('success receipts stay pending through rapid repeated choices, with no contradictory same-fare wording',()=>{
    const f=fixture();for(const cents of [240,60,120])f.choose(cents);
    assert.deepEqual(f.posts.map(m=>m.payload.cents),[240,60,120]);
    assert.match(f.save().message,/Saved fare: \$1\.20\. The latest fare selection is still awaiting confirmation/);
    f.ack(240);assert.match(f.save().message,/Saved fare: \$2\.40.*selected \$1\.20 fare is still pending/);
    f.ack(60);assert.match(f.save().message,/Saved fare: \$0\.60.*selected \$1\.20 fare is still pending/);
    f.ack(120);assert.doesNotMatch(f.save().message,/pending|Saved fare/);
});

test('selection ownership stops across revision and mode boundaries; write failures never imply that a fare or layout was saved',()=>{
    const f=fixture();f.choose(240);f.ctx.simulationRevision++;
    assert.doesNotMatch(f.save().message,/pending|Saved fare/,'an old layout selection is not this revision’s pending state');
    f.choose(60);f.ack(240,7);assert.match(f.save().message,/selected \$0\.60 fare is still pending/);
    f.ack(60,8,'pause');assert.match(f.save().message,/latest fare selection is still awaiting confirmation/);
    f.ack(60,8);assert.doesNotMatch(f.save().message,/pending|Saved fare/);
    for(const mode of ['career','rush','arl']){
        const g=fixture({mode});g.choose(240);
        assert.doesNotMatch(g.save().message,/pending|Saved fare/);
    }
    for(const result of ['updated-elsewhere','unavailable','skipped']){
        const g=fixture({result});g.choose(240);
        assert.equal(g.save().kind,'error-banner');assert.equal(g.writes.length,0);
        assert.doesNotMatch(g.banners.at(-1).message,/pending|Saved fare/);
    }
});

test('only the exact latest live Fare choice can show its failed save attempt',()=>{
    const f=fixture({result:'unavailable'});
    f.ack(60);
    assert.equal(f.note.hidden,true,'an unrelated accepted fare without our command does not claim a failure');
    f.choose(240);f.choose(60);f.choose(240);
    f.ack(240,6);f.ack(240,7,'pause');f.ack(240,7,'fare',{});
    assert.equal(f.note.hidden,true);
    f.ack(240);f.ack(60);
    assert.equal(f.note.hidden,true,'only latest FIFO command may report its write attempt');
    f.ack(240);
    assert.match(f.note.textContent,/^\$2\.40 fare applied here, but this save failed/);
    assert.equal(f.ctx.simulationProgress.fareCents,240);
    const reopened=f.reopen();
    assert.equal(reopened.textContent,f.note.textContent);
    f.ctx.simulationRevision++;
    assert.equal(f.reopen().hidden,true,'layout scope change retires the receipt');
    f.choose(60);f.ack(60);
    assert.match(f.reopen().textContent,/^\$0\.60 fare applied here/);
    f.ctx.simulationWorker={...f.ctx.simulationWorker};
    assert.equal(f.reopen().hidden,true,'old Worker ownership cannot leak into a new one');
    for(const mode of ['career','rush','arl']){
        const protectedView=fixture({mode,result:'unavailable'});protectedView.choose(240);protectedView.ack(240);
        assert.equal(protectedView.reopen().hidden,true);
    }
    assert.match(app,/aria-describedby="sandbox-fare-save"/);
    assert.match(app,/id="sandbox-fare-save"[^>]*role="status"/);
});

async function actualModule(name){
    const url=new URL('../'+name+'.ts',import.meta.url),src=readFileSync(url,'utf8'),imports=new Map();
    for(const {fileName} of ts.preProcessFile(src).importedFiles){
        if(!fileName.startsWith('.'))continue;
        const path=new URL(/\.(?:ts|json)$/.test(fileName)?fileName:fileName+'.ts',url);
        imports.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
    }
    return {code:new vm.Script(ts.transpile(src.replaceAll('import.meta.url',JSON.stringify(url.href)),
        {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})),require:n=>imports.get(n)};
}
const worker=await actualModule('simulation.worker'),storageModule=await actualModule('scenario-storage');
function slot(city){
    const exports={};
    storageModule.code.runInNewContext({exports,location:{search:'?city='+city},
        require:n=>n==='./city-profile.ts'?{...storageModule.require(n),ACTIVE_CITY:city}:storageModule.require(n)});
    assert.equal(exports.DRAFT_KEY,city==='bangkok'?'subway-builder.layout.v1':'metro-atlas.new-york.sandbox.v1');
    return exports;
}
async function liveGame(city,layout,progress){
    let timer,seed=627,ready;
    const packets=[],pack=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(data){
        const packet=structuredClone(data);packets.push(packet);
        if(packet.type==='PLACEMAP_DATA'||packet.type==='NYC_DATA_STATE'&&packet.payload.state==='ready')ready();
    },setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
    fetch:async url=>new Response(gunzipSync(readFileSync(url)))};
    worker.code.runInNewContext({self,Math:math,TextDecoder,URL,Response,Blob,DecompressionStream,exports:{},require:worker.require});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});send('RESTORE_PROGRESS',progress);send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('GET_DEMAND_GRID');await pack;
    send('START');
    return {send,packets,advance(n){const time=packets.length;for(let i=0;i<n;i++)timer();return packets.slice(time).filter(p=>p.type==='TICK');}};
}

for(const city of ['bangkok','new-york'])test(city+' live and blocked Fare save executes the same mixed-fare service',{timeout:15000},async()=>{
    const api=slot(city),layout=normalizeLayout(city==='bangkok'?blueCorridorLayout():nycCorridorLayout()),
        opening={simTime:25200,budget:5e9,fareCents:120},key=api.DRAFT_KEY;
    const traces=[];
    for(const blocked of [true,false]){
        let failure=blocked&&city==='bangkok';
        const engine=await liveGame(city,layout,opening);
        const start=engine.advance(110).at(-1).payload;
        const active={simTime:start.simTime,budget:start.budget,fareCents:start.fareCents,funding:start.funding},values=new Map();
        let writes=0;
        const storage={getItem:k=>values.get(k)??null,setItem(k,raw){
            writes++;
            if(failure)throw new DOMException('test quota','QuotaExceededError');
            values.set(k,raw);
        }};
        api.saveDraft({setItem:(k,raw)=>values.set(k,raw)},layout,active,123);
        const draftWriteGuard=api.createDraftWriteGuard(storage);draftWriteGuard.load();
        const f=fixture({NYC_MODE:city==='new-york',engine});
        Object.assign(f.ctx,{simulationRevision:1,simulationProgress:active,storeLayout:f.ctx.actualStoreLayout,draftWriteGuard,
            lines:{features:layout.lines},stations:{features:layout.stations},suppressSave:false,lastProgressSave:0,lastSavedTimestamp:123,savedMinute:442});
        if(blocked&&city==='new-york'){
            api.saveDraft({setItem:(k,raw)=>values.set(k,raw)},layout,{...active,fareCents:60},123);
            assert.equal(f.reopen().hidden,true,'peer-only write no owned fare status');
        }
        const prior=values.get(key);
        f.choose(240);
        const stamp=engine.packets.findLast(p=>p.type==='CHECKPOINT').payload;
        assert.equal(stamp.reason,'fare');assert.equal(stamp.progress.fareCents,240);
        assert.equal(f.reopen().hidden,true,'new markup before accepted ACK is not a save result');
        f.ctx.routeDetailsPanel={querySelector:()=>null}; // The existing Fare control is not mounted at delivery.
        f.ctx.receive('CHECKPOINT',stamp);
        const mounted=f.reopen(),cold=api.loadDraft(storage);
        assert.equal(f.ctx.simulationProgress.fareCents,240);
        assert.equal(f.ctx.simulationProgress.simTime,active.simTime);
        assert.equal(f.ctx.simulationProgress.budget,active.budget);
        assert.equal(writes,blocked&&city==='new-york'?0:1);
        if(blocked){
            assert.equal(values.get(key),prior);
            assert.equal(fareCents(cold.progress.fareCents),city==='bangkok'?120:60);
            assert.match(mounted.textContent,city==='bangkok'?/save failed/:/another tab updated/);
        }else{
            assert.notEqual(values.get(key),prior);
            assert.equal(cold.progress.fareCents,240);assert.equal(mounted.hidden,true);
        }
        assert.deepEqual(f.posts,[{type:'SET_FARE',payload:{cents:240}}]);
        const history=engine.advance(40);
        assert.ok(history.at(-1).payload.fareReceipts>start.fareReceipts);
        traces.push(history);
        const comparison=await liveGame(city,cold.layout,cold.progress);
        const first=comparison.advance(1)[0].payload;
        assert.equal(first.fareCents,fareCents(cold.progress.fareCents));
        if(failure){
            failure=false;f.choose(60);f.ctx.receive('CHECKPOINT',engine.packets.findLast(p=>p.type==='CHECKPOINT').payload);
            assert.equal(f.reopen().hidden,true);assert.equal(api.loadDraft(storage).progress.fareCents,60);
        }
    }
    assert.deepEqual(traces[0],traces[1],'save feedback cannot change actual motion, bookings, income or the live fare');
});
