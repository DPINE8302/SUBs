import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as rush from '../rush-hour.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';
import {connectedStopCount} from '../shared-service.ts';
import {MAX_FLEET,fleetSize} from '../service-fleet.ts';
import {emptyFareComparison} from '../fare-policy.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {SIMULATION_STEP_SECONDS} from '../simulation-clock.ts';

const previous=globalThis.location;
globalThis.location={search:'?challenge=rush&map=simple'};
const saves=await import('../scenario-storage.ts?rush-reset-dialog-test');
if(previous===undefined)delete globalThis.location;else globalThis.location=previous;
assert.equal(saves.DRAFT_KEY,saves.RUSH_DRAFT_KEY);
const names=['renderRushEntry','prepareRush','openRushReset','resetRushChallenge','initializeRushBaseline','recordRushResult','storeLayout','formatCurrency'];
const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast);
const program=list=>new vm.Script(ts.transpile(list.map(fn).join('\n'),{target:ts.ScriptTarget.ES2022}));
const code=program(names);
const startup=program(['main','loadScenario','updateSimulationNetwork','changeFleet','payForConstruction',
    'replaceStationQueueObservation','paintStationQueueHalos','setPlaying','changeInterval',
    'setMode','onMapClick','handleFinishLineClick','createExpress','removeExpress']);
const tickStart=source.indexOf("} else if (type === 'TICK') {");
const tickEnd=source.indexOf("} else if (type === 'INCIDENT_EVENT')",tickStart);
assert.ok(tickStart>=0&&tickEnd>tickStart);
const handleTick=new vm.Script(ts.transpile('function deliverTick(payload){'+
    source.slice(tickStart+"} else if (type === 'TICK') {".length,tickEnd)+'}',{target:ts.ScriptTarget.ES2022}));
const workerUrl=new URL('../simulation.worker.ts',import.meta.url),rawWorker=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:n} of ts.preProcessFile(rawWorker).importedFiles){
    if(!n.startsWith('.'))continue;
    const path=new URL(n.endsWith('.json')?n:n+'.ts',workerUrl);
    deps.set(n,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const work=new vm.Script(ts.transpile(rawWorker.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
function liveWorker(){
    const packets=new Map();let tick;
    const self={postMessage(m){packets.set(m.type,structuredClone(m.payload));},
        setInterval(fn){tick=fn;return 1;},clearInterval(){tick=undefined;}};
    work.runInNewContext({URL,self,TextDecoder,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    return {send,packets,finish(){
        send('START');
        for(let n=0;n<(rush.RUSH_END-rush.RUSH_START)/SIMULATION_STEP_SECONDS;n++)tick();
        const end=packets.get('TICK');assert.equal(end.simTime,rush.RUSH_END);assert.equal(end.rush.done,true);
        return end;
    }};
}
const layout=rushStarterLayout();
Object.assign(layout.lines[0].properties,{fleet:2,interval:300});
layout.stations.push({type:'Feature',id:4,geometry:{type:'Point',coordinates:[100.565,13.752]},properties:{id:4,name:'Riverside future connection',cost:25e6}});
const opening=rush.RUSH_BUDGET-rush.TRAIN_PURCHASE-layout.stations[3].properties.cost;
const measured=workerFixture()(2,300,opening,0,layout);
assert.equal(measured.score.arrived,448);assert.equal(measured.score.passed,true);
const {RUSH_DRAFT_KEY:DRAFT,RUSH_BASELINE_KEY:COMPARISON}=saves;
const other='metro-atlas.new-york.career.v1',otherRaw='unrelated synthetic save';
const noop=()=>{};

function tab({fresh=false,deniedReload=false,withBaseline=true,sharedData}={}){
    const data=sharedData??new Map([[other,otherRaw]]),writes=[],reloads=[],commands=[],outsideErrors=[];
    let unreadable,blockedRemove,afterRemove,blockedWrites=fresh;
    const blocked=[],hooks=new Map(),worker=fresh?liveWorker():null;
    const storage={getItem:key=>{if(unreadable===key)throw Error('Synthetic storage failure');return data.get(key)??null;},
        setItem(key,value){
            if(blockedWrites){blocked.push(key);throw new DOMException('synthetic quota','QuotaExceededError');}
            writes.push(['set',key]);data.set(key,value);
        },
        removeItem(key){
            if(key===blockedRemove)throw new DOMException('synthetic denial','SecurityError');
            writes.push(['remove',key]);data.delete(key);afterRemove?.(key);
        }};
    if(!fresh)saves.saveDraft(storage,layout,{simTime:rush.RUSH_START,budget:opening},1000);
    const guard=saves.createDraftWriteGuard(storage);guard.load();
    let doc;
    class Element{
        constructor(tag){this.tag=tag;this.dataset={};this.attributes={};this.nodes=new Map();this.children=[];this.open=false;this.hidden=true;}
        setAttribute(k,v){this.attributes[k]=v;}
        querySelector(k){if(!this.nodes.has(k)){
            const node=new Element(k);node.parent=this;this.nodes.set(k,node);
        }return this.nodes.get(k);}
        contains(node){for(let k=node;k;k=k.parent)if(k===this)return true;return false;}
        querySelectorAll(){return [];}
        append(...nodes){for(const node of nodes){this.children.push(node);node.parent=this;}}
        appendChild(node){this.append(node);}
        remove(){this.parent.children=this.parent.children.filter(node=>node!==this);}
        focus(){doc.activeElement=this;}
        showModal(){this.opener=doc.activeElement;this.open=true;}
        close(){if(!this.open)return;this.open=false;this.opener?.focus();this.onclose?.();}
        escape(){const e={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};this.oncancel?.(e);if(!e.defaultPrevented)this.close();}
    }
    const body=new Element('body'),mapSurface=new Element('map'),appSurface=new Element('App'),buildSurface=new Element('Build');
    mapSurface.id='map';appSurface.append(buildSurface);body.append(mapSurface,appSurface);
    doc={body,createElement:tag=>new Element(tag),activeElement:body,querySelector:()=>null,
        getElementById:id=>body.children.find(node=>node.id===id)??null};
    const context={...rush,...saves,RUSH_MODE:true,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,
        INTERVAL_OPTIONS:[0,300],document:doc,constructionPanel:buildSurface,uiContainer:appSurface,
        localStorage:storage,window:{addEventListener(name,fn){hooks.set(name,fn);},location:{reload(){
            reloads.push(true);if(deniedReload)throw new DOMException('synthetic denied reload','SecurityError');
        }}},draftWriteGuard:guard,DRAFT_KEY:DRAFT,RUSH_DRAFT_KEY:DRAFT,
        RUSH_BASELINE_KEY:COMPARISON,rushCapitalBudget:opening,rushState:measured.score,rushStarted:true,rushPlan:measured.saved.plan,rushOperations:measured.operations,
        rushBaseline:null,rushResetErased:false,ordinaryResetComplete:false,rushBaselineObserved:undefined,rushCompared:false,isPlaying:false,simulationProgress:{simTime:rush.RUSH_END,budget:measured.budget},
        lines:{features:fresh?[]:layout.lines},stations:{features:fresh?[]:layout.stations},currentLayout:()=>layout,draftStatus:new Element('save status'),map:undefined,
        location:{search:'?challenge=rush&map=simple'},URLSearchParams,manualSaveMessage,
        renderUI:noop,renderFirstService:noop,initSimulationWorker:noop,startSchematic:noop,MAX_FLEET,fleetSize,connectedStopCount,
        updateDataSource:noop,hoveredStationId:null,selectedStationId:null,selectedLineId:null,clearStationService:()=>false,stationService:null,
        stationQueueObservation:null,emptyFareComparison,catchmentDemand:{},invalidateTrip:noop,refreshTrackSpeeds:noop,refreshSix:noop,watchInspector:noop,
        leftPanelMode:'construction',panelOpen:true,serviceCounts:{},fleetChangeMessage:'',rushStarterLayout,
        suppressSave:false,lastSavedTimestamp:0,lastProgressSave:0,savedMinute:-1,simulationRevision:1,renderRush:noop,updateProgressDisplay:noop,setPlaying:value=>commands.push(value?'START':'PAUSE'),
        updateSimulationNetwork(){commands.push('UPDATE_NETWORK');},simulationWorker:{postMessage(m){commands.push(m.type);worker?.send(m.type,m.payload);}},
        showErrorBanner:message=>outsideErrors.push(message),
    };
    vm.createContext(context);code.runInContext(context);handleTick.runInContext(context);context.renderRushEntry();
    if(fresh){
        if(withBaseline)data.set(COMPARISON,JSON.stringify(measured.saved));
        context.initializeRushBaseline();startup.runInContext(context);
    }else{
        context.recordRushResult(measured.score);
        assert.equal(JSON.parse(data.get(COMPARISON)).arrived,448);
    }
    writes.length=0;commands.length=0;
    const opener=context.rushCard.querySelector('[data-rush-reset]');
    const click=(node,isTrusted=true)=>{node.focus();node.onclick({isTrusted,currentTarget:node,detail:0});};
    return {context,storage,data,writes,reloads,commands,outsideErrors,doc,opener,click,blocked,hooks,worker,mapSurface,
        recoverQuota:()=>{blockedWrites=false;},denyRemoval:key=>{blockedRemove=key;},onRemove:fn=>{afterRemove=fn;},
        open(){click(opener);return doc.getElementById('rush-reset-confirmation');},setUnreadable:key=>{unreadable=key;}};
}
const confirm=d=>d.querySelector('[data-reset-confirm]');
const error=d=>d.querySelector('[data-reset-error]');
function recoveryOf(game){const overlay=game.doc.getElementById('ordinary-reset-recovery');
    return {overlay,reload:overlay?.children[0].children[2],note:overlay?.children[0].children[1]};
}

test('Rush Reset opens with Cancel focused; close, Escape or untrusted activation cannot erase an active setup',()=>{
    const game=tab();game.context.rushState=rush.emptyRush();game.context.isPlaying=true;
    const draft=game.data.get(DRAFT),comparison=game.data.get(COMPARISON);
    const dialog=game.open();
    assert.ok(dialog.open);
    assert.equal(dialog.attributes['aria-labelledby'],'rush-reset-title');
    assert.equal(dialog.attributes['aria-describedby'],'rush-reset-consequence');
    assert.match(dialog.innerHTML,/saved Rush Hour tracks, stations, purchased trains and first-run comparison/);
    assert.match(dialog.innerHTML,/07:00 with \$72\.0M.*Other game saves are untouched/);
    assert.equal(game.doc.activeElement,dialog.querySelector('[data-reset-cancel]'));
    assert.match(dialog.innerHTML,/data-reset-cancel autofocus/);
    game.click(confirm(dialog),false);
    assert.ok(dialog.open);assert.deepEqual(game.writes,[]);assert.deepEqual(game.reloads,[]);
    dialog.escape();assert.equal(game.doc.getElementById(dialog.id),null);assert.equal(game.doc.activeElement,game.opener);
    confirm(dialog).onclick({isTrusted:true,currentTarget:confirm(dialog)}); // closed native control cannot confirm
    const reopened=game.open();game.click(reopened.querySelector('[data-reset-cancel]'));
    assert.deepEqual(game.writes,[]);assert.deepEqual(game.reloads,[]);assert.deepEqual(game.commands,[]);
    assert.equal(game.context.isPlaying,true);
    assert.equal(game.data.get(DRAFT),draft);assert.equal(game.data.get(COMPARISON),comparison);
});

test('a trusted Rush confirmation rechecks current slot and deletes only the saved setup and first comparison once',()=>{
    const game=tab(),dialog=game.open();
    assert.deepEqual(game.writes,[]);assert.deepEqual(game.reloads,[]);
    game.click(confirm(dialog));
    const receipt=error(dialog).textContent;
    game.click(confirm(dialog));
    assert.deepEqual(game.writes,[['remove',DRAFT],['remove',COMPARISON]]);assert.equal(game.reloads.length,1);
    assert.equal(game.data.has(DRAFT),false);assert.equal(game.data.has(COMPARISON),false);
    assert.equal(game.data.get(other),otherRaw);assert.equal(game.context.suppressSave,true);assert.deepEqual(game.commands,[]);
    assert.match(receipt,/comparison were erased.*Reload/);
    assert.equal(error(dialog).textContent,receipt,'a repeated click during the already-confirmed reload adds no error');
});

test('Rush confirmation refuses draft/baseline conflicts, a different guard or mode, and unreadable saves',()=>{
    for(const change of [
        g=>g.data.set(DRAFT,g.data.get(DRAFT).replace('Riverside future connection','Other tab connection')),
        g=>g.data.set(COMPARISON,g.data.get(COMPARISON).replace('448','447')),
        g=>{g.context.rushBaselineObserved='replaced first result in this tab';},
        g=>{const replacement=saves.createDraftWriteGuard(g.storage);replacement.load();g.context.draftWriteGuard=replacement;},
        g=>{g.context.RUSH_MODE=false;},
        g=>{g.context.DRAFT_KEY=other;},
        g=>g.setUnreadable(COMPARISON),
    ]){
        const game=tab(),dialog=game.open();change(game);const before=[...game.data];
        game.click(confirm(dialog));
        assert.deepEqual([...game.data],before);assert.deepEqual(game.writes,[]);assert.deepEqual(game.reloads,[]);
        assert.ok(dialog.open);assert.equal(error(dialog).hidden,false);assert.match(error(dialog).textContent,/Nothing was reset/);
        assert.deepEqual(game.outsideErrors,[]);
    }
});

test('the existing scored Rush Retry still preserves the purchased setup and first comparison',()=>{
    const game=tab(),baseline=game.data.get(COMPARISON);
    game.click(game.context.rushCard.querySelector('[data-rush-run]'));
    assert.deepEqual(game.commands,['SET_RUSH','RESTORE_PROGRESS','UPDATE_NETWORK']);
    assert.equal(game.context.simulationProgress.simTime,rush.RUSH_START);
    assert.equal(game.context.simulationProgress.budget,29e6);
    assert.deepEqual(saves.loadDraft(game.storage).layout,layout);
    assert.equal(game.data.get(COMPARISON),baseline);
    assert.deepEqual(game.reloads,[]);assert.ok(!game.doc.getElementById('rush-reset-confirmation'));
});


test('confirmed Rush erase survives returned or denied reloads, recovered quota, pagehide and an actual queued Worker final',async()=>{
    for(const deniedReload of [false,true]){
        for(const withBaseline of [false,true]){
            const game=tab({fresh:true,deniedReload,withBaseline}),v=game.context;
            await v.main();
            assert.equal(v.draftWriteGuard.revisionStatus(),'current');
            const line=v.lines.features[0];
            assert.equal(line.properties.fleet,1);
            v.changeFleet(line,1);
            assert.equal(line.properties.fleet,2);
            assert.equal(v.rushCapitalBudget,54e6);
            assert.equal(game.worker.packets.get('SERVICE_STATE')[line.id].active,2);
            assert.deepEqual(game.blocked,[DRAFT,DRAFT]);
            assert.equal(game.data.has(DRAFT),false);

            // Generate the genuine final before confirming and leave its delivery queued, like the outgoing Worker.
            const pendingFinal=game.worker.finish();
            assert.equal(pendingFinal.revision,v.simulationRevision);
            assert.ok(pendingFinal.rush.arrived>0);
            v.rushStarted=true;
            const dialog=game.open(),cancel=dialog.querySelector('[data-reset-cancel]');
            game.click(confirm(dialog));
            game.recoverQuota();
            game.hooks.get('pagehide')();
            v.deliverTick(pendingFinal);
            assert.equal(v.rushState.done,false,'a queued final must not displace the erased UI');
            assert.equal(game.doc.activeElement,cancel);
            // The separate result writer is also guarded, independent of TICK and pagehide.
            v.recordRushResult(pendingFinal.rush);
            assert.deepEqual(game.writes,[['remove',DRAFT],['remove',COMPARISON]]);
            assert.equal(game.data.has(DRAFT),false);assert.equal(game.data.has(COMPARISON),false);
            assert.equal(game.data.get(other),otherRaw);
            assert.equal(v.suppressSave,true);assert.equal(v.rushResetErased,true);
            assert.equal(confirm(dialog).disabled,true);
            assert.match(error(dialog).textContent,/comparison were erased.*Reload/);
            assert.equal(v.ordinaryResetComplete,true);assert.equal(v.uiContainer.inert,true);assert.equal(game.mapSurface.inert,true);
            const {overlay,reload,note}=recoveryOf(game);
            assert.equal(overlay.hidden,true);
            game.click(confirm(dialog));
            if(deniedReload)game.click(cancel);
            else dialog.escape();
            assert.equal(game.doc.getElementById(dialog.id),null);
            assert.equal(overlay.hidden,false);assert.equal(game.doc.activeElement,reload);
            assert.equal(reload.textContent,'Reload Rush Hour');
            assert.equal(game.open(),null,'the obsolete card cannot open another reset');
            const oldActive=v.rushState;
            const mark=game.commands.length;
            const oldRun=v.rushCard.querySelector('[data-rush-run]'),oldCoach=v.rushCard.querySelector('[data-rush-try]');
            game.click(oldRun);game.click(oldCoach);
            game.click(v.rushCard.querySelector('[data-rush-add]'));
            const interval=v.rushCard.querySelector('[data-rush-interval]');interval.value='0';interval.onchange({target:interval});
            v.setPlaying(true);v.setMode('place-station');v.onMapClick({point:{x:0,y:0},lngLat:{lng:100.565,lat:13.752}});
            v.handleFinishLineClick();v.createExpress(line);v.removeExpress(line);
            assert.equal(v.rushState,oldActive);
            assert.equal(v.simulationProgress.simTime,rush.RUSH_START);
            assert.equal(v.lines.features[0],line);assert.equal(line.properties.fleet,2);
            assert.deepEqual(game.commands.slice(mark),[],'retired controls never start or build another attempt');
            game.click(reload,false);
            assert.equal(game.reloads.length,1);
            game.click(reload);
            assert.equal(game.reloads.length,2,'retry asks only the browser to reload again');
            if(deniedReload)assert.match(note.textContent,/Reload was blocked/);
            assert.equal(game.writes.length,2);
            const cold=tab({fresh:true,withBaseline:false,sharedData:game.data}),ready=cold.context;
            cold.recoverQuota();await ready.main();
            assert.equal(ready.rushBaseline,null);
            assert.equal(ready.lines.features[0].properties.fleet,1);
            assert.equal(ready.simulationProgress.budget,rush.RUSH_BUDGET);
            assert.equal(ready.simulationProgress.simTime,rush.RUSH_START);
            assert.equal(cold.worker.finish().rush.arrived,147);
        }
    }
});

test('Rush partial removal leaves a changed or blocked comparison intact and never reports complete',()=>{
    for(const failure of ['blocked','peer-comparison','peer-setup']){
        const game=tab({deniedReload:true}),dialog=game.open();
        const original=game.data.get(COMPARISON),active=JSON.parse(game.data.get(DRAFT));
        const peer=JSON.stringify({...JSON.parse(original),arrived:447});
        const newSetup=JSON.stringify({...active,progress:{...active.progress,budget:19e6}});
        if(failure==='blocked')game.denyRemoval(COMPARISON);
        else game.onRemove(key=>{
            if(key!==DRAFT)return;
            if(failure==='peer-comparison')game.data.set(COMPARISON,peer);
            else game.data.set(DRAFT,newSetup);
        });
        game.click(confirm(dialog));
        assert.deepEqual(game.writes,[['remove',DRAFT]]);
        assert.equal(game.data.get(DRAFT),failure==='peer-setup'?newSetup:undefined);
        assert.equal(game.data.get(COMPARISON),failure==='peer-comparison'?peer:original);
        assert.equal(game.data.get(other),otherRaw);
        assert.equal(game.context.suppressSave,false);assert.equal(game.context.rushResetErased,false);
        assert.equal(game.context.ordinaryResetComplete,false);assert.ok(!game.context.uiContainer.inert);
        assert.equal(recoveryOf(game).overlay,null);
        assert.deepEqual(game.reloads,[]);
        assert.match(error(dialog).textContent,/setup slot.*comparison.*(?:could not|changed)/i);
        assert.doesNotMatch(error(dialog).textContent,/were erased/);
    }
});

test('terminal receipt does not claim focus from another control',()=>{
    const game=tab({deniedReload:true}),dialog=game.open();
    const outside=game.doc.createElement('another-focus-owner');outside.focus();
    const erase=confirm(dialog);
    erase.onclick({isTrusted:true,currentTarget:erase});
    assert.equal(game.doc.activeElement,outside);
    assert.equal(erase.disabled,true);assert.match(error(dialog).textContent,/comparison were erased/);
});
