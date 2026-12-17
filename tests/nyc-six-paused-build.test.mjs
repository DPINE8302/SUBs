import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {manualSaveMessage} from '../save-shortcut.ts';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';

const beforeLocation=globalThis.location,beforeWindow=globalThis.window;
globalThis.location={search:'?city=new-york&map=simple'};
globalThis.window={location:globalThis.location,localStorage:{getItem:()=> 'new-york',setItem(){}}};
const sandbox=await import('../scenario-storage.ts');
globalThis.location={search:'?city=new-york&rules=career&map=simple'};
const career=await import('../scenario-storage.ts?nyc-six-paused-career');
if(beforeLocation===undefined)delete globalThis.location;else globalThis.location=beforeLocation;
if(beforeWindow===undefined)delete globalThis.window;else globalThis.window=beforeWindow;
assert.equal(sandbox.DRAFT_KEY,'metro-atlas.new-york.sandbox.v1');
assert.equal(career.DRAFT_KEY,'metro-atlas.new-york.career.v1');
const {nycCorridorLayout,nycSixLayout,NYC_CORRIDOR_COST,NYC_SIX_COST}=await import('../nyc-corridor.ts');
const {NYC_PLATFORM,nycInterchanges,nycInterchangeServedIds,samePlatformPoint}=await import('../nyc-interchanges.ts');
const {indexTrackStops,walkTrackChainage}=await import('../rail-stop-index.ts');
const {servedStops}=await import('../shared-service.ts');
const {NYC_Q_HEADER,buildQProposal}=await import('../nyc-q-corridor.ts');
const {CAREER_RULES}=await import('../career-finance.ts');
const {emptyFareComparison}=await import('../fare-policy.ts');
const {connectedTrackCount}=await import('../first-service.ts');

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const fns=['renderCityLaunch','selectAndFitNYCExtension','addNewYorkSix','addNewYorkQ','showNYCExtensionReceipt','refreshSix','canExtendNYCSave','setPlaying','payForConstruction','updateSimulationNetwork','storeLayout','formatCurrency','turfDistance','nycLayoutInterchanges','onMapClick','removableMapHit'];
const identifiers=['unionL','samePoint','usesUnion','matchesQ','mappedRouteBadge'];
const bindings=identifiers.map(n=>ast.statements.find(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(ast)===n)).getText(ast));
const functions=fns.map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast));
const checkpointStart=app.indexOf("if (type === 'CHECKPOINT') {");
const checkpointEnd=app.indexOf("} else if(type==='INSPECTOR_TELEMETRY'){",checkpointStart);
assert.ok(checkpointStart>=0&&checkpointEnd>checkpointStart);
const checkpoint='function deliverCheckpoint(payload){'+app.slice(checkpointStart+"if (type === 'CHECKPOINT') {".length,checkpointEnd)+'}';
const code=new vm.Script(ts.transpile([...bindings,...functions,checkpoint,'renderCityLaunch();refreshSix();'].join('\n'),{target:ts.ScriptTarget.ES2022}));
const workerUrl=new URL('../simulation.worker.ts',import.meta.url),source=readFileSync(workerUrl,'utf8'),deps=new Map(),bytes=new Map();
for(const {fileName:n} of ts.preProcessFile(source).importedFiles){
    if(!n.startsWith('.'))continue;
    const path=new URL(n.endsWith('.json')?n:n+'.ts',workerUrl);
    deps.set(n,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=new vm.Script(ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const noop=()=>{};
function game({careerMode=false,forQ=false,failure='none'}={}){
    const saves=careerMode?career:sandbox,bank=careerMode?CAREER_RULES.openingDollars:5e9;
    const layout=nycCorridorLayout(),base={simTime:failure==='none'?25200:26004,budget:bank,fareCents:60};
    if(forQ){
        const six=nycSixLayout(7,2);
        layout.lines.push(...six.lines);layout.stations.push(...six.stations);
    }
    const pack=forQ?JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url)))):undefined;
    const other=careerMode?sandbox.DRAFT_KEY:career.DRAFT_KEY;
    const records=new Map([[other,'other disposable save']]),writes=[],commands=[],notices=[],paneStates=[],packets=new Map(),pending=new Map();
    let failures=0,writesAttempted=0;
    const storage={getItem:k=>records.get(k)??null,setItem(k,v){
        writesAttempted++;
        if(failures>0){failures--;throw new DOMException('Test quota','QuotaExceededError');}
        records.set(k,v);writes.push(k);
    }};
    saves.saveDraft(storage,layout,base,1000);
    const guard=saves.createDraftWriteGuard(storage);guard.load();writes.length=0;writesAttempted=0;
    const original=records.get(saves.DRAFT_KEY);
    const peer=JSON.stringify({...JSON.parse(original),progress:{...base,budget:base.budget-38}});
    failures=failure==='quota-then-recover'?1:failure==='quota'?2:0;
    let timer,starts=0,seed=627;
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={setInterval(fn){starts++;timer=fn;return starts;},clearInterval(){timer=undefined;},
        postMessage(m){packets.set(m.type,structuredClone(m.payload));},
        fetch(url){
            const name=url.pathname.split('/').at(-1);
            assert.match(name,/^nyc-(?:l-6-|corridor-)?(?:job-pairs-2024|ground-alternatives)\.json\.gz$/);
            return new Promise(resolve=>pending.set(name,()=>{
                if(!bytes.has(name))bytes.set(name,gunzipSync(readFileSync(url)));
                const b=bytes.get(name);
                resolve({ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});
            }));
        },
    };
    workerCode.runInNewContext({self,Math:math,TextDecoder,Response,Blob,URL,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    if(careerMode)send('SET_CAREER');
    send('SET_CITY',{city:'new-york'});send('RESTORE_PROGRESS',base);
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});send('GET_DEMAND_GRID');send('WATCH_INSPECTOR',{stationId:3,lineId:1});
    class Node{append(){} style={};}
    let hitStation;
    const layers=new Map(),noticeMetadata=[];
    const view={...saves,tracksToggle:{checked:true},stationsToggle:{checked:true},NYC_MODE:true,RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:careerMode,ACTIVE_CITY:'new-york',CITY:{name:'New York'},
        NYC_PLATFORM,NYC_Q_HEADER,NYC_CORRIDOR_COST,NYC_SIX_COST,nycSixLayout,buildQProposal,emptyFareComparison,connectedTrackCount,
        nycInterchanges,nycInterchangeServedIds,samePlatformPoint,indexTrackStops,walkTrackChainage,servedStops,manualSaveMessage,
        document:{createElement:()=>new Node()},sixButton:undefined,qButton:undefined,qPack:undefined,qLoading:false,demoButton:new Node(),
        constructionPanel:{append:noop},draftStatus:{},map:{getSource:key=>['lines','stations','nyc-interchange'].includes(key),fitBounds:noop,
            getLayer:key=>['lines-main','stations-points'].includes(key),
            queryRenderedFeatures:()=>[{source:'stations',properties:{id:hitStation}}]},
        maplibregl:{LngLatBounds:class{extend(){}}},mode:'none',leftPanelMode:'construction',panelOpen:true,isPlaying:false,
        showPanel(open){view.panelOpen=open;paneStates.push(open);},matchMedia:()=>({matches:false}),playBtn:new Node(),pauseBtn:new Node(),
        lines:{features:layout.lines},stations:{features:layout.stations},nextLineId:forQ?3:2,nextStationId:forQ?17:7,
        simulationProgress:{...packets.get('CHECKPOINT').progress},simulationRevision:1,pendingFareReset:undefined,draftWriteGuard:guard,
        lastSavedTimestamp:1000,lastProgressSave:0,savedMinute:420,suppressSave:false,selectedLineId:1,stationService:null,
        simulationWorker:{postMessage(m){
            commands.push(structuredClone(m));send(m.type,m.payload);
            if(failure==='conflict'&&m.type==='UPDATE_NETWORK')records.set(saves.DRAFT_KEY,peer);
        }},
        updateProgressDisplay:noop,updateDataSource:(id,data)=>layers.set(id,structuredClone(data)),renderFirstService:noop,renderRush:noop,renderArl:noop,renderRouteDetailsPanel:noop,
        updateDrawingUIState:noop,invalidateTrip:noop,replaceStationQueueObservation:noop,refreshTrackSpeeds:noop,watchInspector:noop,
        setSelectedLine(id){view.selectedLineId=id;},showBanner(message,...rest){notices.push(message);noticeMetadata.push(rest);},
        showErrorBanner:message=>notices.push(message),
    };
    vm.createContext(view);code.runInContext(view);if(forQ)view.qPack=pack;
    return {view,packets,commands,notices,noticeMetadata,paneStates,writes,records,saves,other,layers,original,peer,
        attempted:()=>writesAttempted,timer:()=>timer,starts:()=>starts,
        remove(id){
            hitStation=id;view.mode='delete';
            const [lng,lat]=view.stations.features.find(s=>s.id===id).geometry.coordinates;
            view.onMapClick({lngLat:{lng,lat},point:{x:0,y:0}});view.mode='none';
        },
        async finishPacks(names){for(const [name,resolve] of pending)if(names(name))resolve();await flush();},
        run(n){for(let i=0;i<n;i++)timer();const out=packets.get('TICK');view.simulationProgress=saves.normalizeProgress(out);return out;},
        buy(){assert.equal(view.sixButton.hidden,false);assert.match(view.sixButton.textContent,/Add the 6 · \$294\.7M/);view.sixButton.onclick();},
    };
}
function invoice(g,before){
    assert.deepEqual(g.commands.map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.deepEqual(g.commands[0].payload,{cost:NYC_SIX_COST});
    assert.equal(g.commands[1].payload.additive,true);
    assert.equal(g.commands[1].payload.revision,2);
    assert.equal(g.view.lines.features.length,2);assert.equal(g.view.stations.features.length,16);
    assert.equal(g.view.selectedLineId,2);
    assert.equal(g.view.mode,'none');
    const p=g.packets.get('CHECKPOINT');assert.equal(p.reason,'build');
    assert.equal(p.progress.simTime,before.simTime);
    assert.equal(p.progress.budget,before.budget-NYC_SIX_COST);
    const saved=JSON.parse(g.records.get(g.saves.DRAFT_KEY));
    assert.equal(saved.progress.simTime,p.progress.simTime);assert.equal(saved.progress.budget,p.progress.budget);
    assert.equal(saved.layout.lines.length,2);assert.equal(saved.layout.stations.length,16);
    assert.deepEqual(g.writes,[g.saves.DRAFT_KEY]);assert.equal(g.records.get(g.other),'other disposable save');
    assert.ok(g.view.panelOpen);assert.deepEqual(g.paneStates,[]);
    assert.match(g.notices.at(-1),/Union Square transfer opened/);
}

test('a fresh paused NYC Career can pay for the 6 while demand is pending without starting the clock',async()=>{
    const g=game({careerMode:true}),before={...g.view.simulationProgress};
    assert.equal(g.view.isPlaying,false);assert.equal(g.packets.has('NYC_DATA_STATE'),false);
    g.buy();invoice(g,before);
    assert.equal(g.timer(),undefined);assert.equal(g.starts(),0);assert.equal(g.packets.has('TICK'),false);
    await g.finishPacks(()=>true);
    assert.equal(g.packets.get('NYC_DATA_STATE').jobs,306779);
    assert.equal(g.packets.get('TICK'),undefined);assert.equal(g.timer(),undefined);
    g.view.setPlaying(true);const current=g.run(1);
    assert.equal(current.simTime,before.simTime+12);assert.equal(current.budget,before.budget-NYC_SIX_COST);
    assert.equal(current.fareCents,300);assert.ok(current.careerClock);
});

test('paid Add 6 preserves the current Sandbox Run/Pause state and existing L riders; only explicit Run advances a paused build',async()=>{
    const next=[];
    for(const running of [false,true]){
        const g=game();await g.finishPacks(n=>!n.includes('l-6'));g.view.setPlaying(true);
        const before=g.run(110);
        assert.equal(before.simTime,26520);assert.equal(before.totalRidership,17);
        if(!running)g.view.setPlaying(false);
        g.view.showPanel(true);g.paneStates.length=0;g.commands.length=0;
        const inspector=g.packets.get('INSPECTOR_TELEMETRY');
        assert.equal(inspector.station.waiting,2);assert.equal(inspector.line.trains.reduce((n,t)=>n+t.load,0),67);
        const cadence=g.timer(),starts=g.starts();
        g.buy();invoice(g,before);
        const after=g.packets.get('INSPECTOR_TELEMETRY');
        assert.equal(after.revision,2);assert.equal(after.station.waiting,2);assert.deepEqual(after.line.trains,inspector.line.trains);
        assert.equal(g.view.isPlaying,running);assert.equal(g.timer(),cadence);assert.equal(g.starts(),starts);
        assert.equal(g.packets.get('TICK'),before,'building has not synthesized a tick');
        g.view.sixButton.onclick();assert.equal(g.commands.length,2,'same corridor cannot be billed twice');
        await g.finishPacks(n=>n.includes('l-6'));
        if(!running){assert.equal(g.timer(),undefined);g.view.setPlaying(true);assert.deepEqual(g.commands.map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK','START']);}
        const tick=g.run(1);assert.equal(tick.simTime,before.simTime+12);assert.equal(tick.revision,2);
        assert.equal(tick.nycDemand.jobs,306779);next.push(tick);
    }
    assert.deepEqual(next[0],next[1],'explicit manual Run and enduring active service give the same next real worker packet');
});


test('Add the 6 builds a useful standalone route without promising a transfer to the one-stop L',async()=>{
    const g=game();await g.finishPacks(n=>!n.includes('l-6'));
    for(const id of [1,2,4,5,6])g.remove(id);
    assert.deepEqual(Array.from(g.view.stations.features,s=>s.id),[3]);
    assert.equal(g.packets.get('SERVICE_STATE')[1].active,0);
    assert.equal(g.view.sixButton.hidden,false,'a legal standalone purchase is still available');
    const before={...g.view.simulationProgress};g.commands.length=0;g.writes.length=0;
    g.buy();await g.finishPacks(()=>true);
    const checkpoint=g.packets.get('CHECKPOINT');
    assert.deepEqual(g.commands.map(({type})=>type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
    assert.equal(checkpoint.progress.budget,before.budget-NYC_SIX_COST);
    assert.equal(checkpoint.progress.simTime,before.simTime);
    assert.deepEqual(g.writes,[g.saves.DRAFT_KEY]);assert.ok(g.view.panelOpen);
    assert.equal(g.timer(),undefined);assert.equal(g.view.isPlaying,false);
    assert.equal(g.notices.at(-1),'6 corridor added. The original Union Square platform link is unavailable on this layout.');
    assert.deepEqual(g.layers.get('nyc-interchange').features,[]);
    assert.deepEqual([g.packets.get('SERVICE_STATE')[1].active,g.packets.get('SERVICE_STATE')[2].active],[0,4]);
    assert.deepEqual(g.packets.get('NYC_DATA_STATE'),{state:'ready',jobs:124492,extended:false});
    assert.equal(g.packets.get('DEMAND_GRID_DATA').features.length,151);
});


test('NYC completion receipts distinguish a failed immediate save; genuine build checkpoints keep existing recovery',async()=>{
    for(const [name,baseMessage,timeout,cost] of [
        ['6','Union Square transfer opened · MTA minimum 3 min',7500,NYC_SIX_COST],
        ['Q','Q now connects to L and 6 via Union Square, and 6 via Canal St.',7000,198646800],
    ]){
        for(const failure of ['none','quota-then-recover','quota','conflict']){
            const g=game({forQ:name==='Q',failure}),before={...g.view.simulationProgress};
            const oldCount=g.view.lines.features.length;
            if(name==='Q')await g.view.addNewYorkQ();else g.buy();
            const expected= failure==='none'?baseMessage:baseMessage+(baseMessage.endsWith('.')?' ':'. ')+
                (failure==='conflict'?'Built in this tab, but not saved: another tab changed this save.':
                    'The first save attempt failed. Check Save status in Build.');
            assert.deepEqual(g.notices,[expected],name+' '+failure);
            assert.deepEqual(g.noticeMetadata,[['info-banner',failure==='none'?'info-banner':'error-banner',timeout]]);
            assert.deepEqual(g.commands.map(m=>m.type),['BUILD_INFRASTRUCTURE','UPDATE_NETWORK']);
            assert.equal(g.commands[0].payload.cost,cost);
            assert.equal(g.view.lines.features.length,oldCount+1);
            assert.equal(g.view.selectedLineId,oldCount+1);
            assert.equal(g.view.simulationProgress.budget,before.budget-cost);
            assert.equal(g.view.simulationProgress.simTime,before.simTime);
            assert.equal(g.view.isPlaying,false);
            assert.equal(g.attempted(),failure==='conflict'?0:1);
            if(failure==='none'){
                assert.deepEqual(g.writes,[g.saves.DRAFT_KEY]);
                assert.match(g.view.draftStatus.textContent,/clock saved/);
            }else{
                assert.deepEqual(g.writes,[]);
                assert.equal(g.records.get(g.saves.DRAFT_KEY),failure==='conflict'?g.peer:g.original);
                assert.match(g.view.draftStatus.textContent,failure==='conflict'?/changed in another tab/:/Save failed/);
            }

            // Deliver the actual independent worker receipt, not another purchase or synthetic debit.
            const packet=g.packets.get('CHECKPOINT');
            assert.equal(packet.reason,'build');
            assert.equal(packet.revision,2);
            assert.equal(packet.progress.budget,before.budget-cost);
            assert.equal(packet.progress.simTime,before.simTime);
            g.view.deliverCheckpoint(packet);
            assert.equal(g.attempted(),failure==='conflict'?0:2);
            const persisted=failure==='none'||failure==='quota-then-recover';
            assert.deepEqual(g.writes,Array(failure==='none'?2:persisted?1:0).fill(g.saves.DRAFT_KEY));
            if(persisted){
                const saved=JSON.parse(g.records.get(g.saves.DRAFT_KEY));
                assert.equal(saved.progress.budget,before.budget-cost);
                assert.equal(saved.progress.simTime,before.simTime);
                assert.equal(saved.layout.lines.length,oldCount+1);
                assert.match(g.view.draftStatus.textContent,/clock saved/);
            }else assert.equal(g.records.get(g.saves.DRAFT_KEY),failure==='conflict'?g.peer:g.original);
            assert.deepEqual(g.notices,[expected],'notices report the attempt; later successful checkpoints update inline status only');
            assert.equal(g.records.get(g.other),'other disposable save');
            assert.equal(g.commands.length,2);
            assert.equal(g.starts(),0);
            assert.deepEqual(g.paneStates,[]);
        }
    }
});
