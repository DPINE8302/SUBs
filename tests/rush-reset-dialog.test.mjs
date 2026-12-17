import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as rush from '../rush-hour.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

const previous=globalThis.location;
globalThis.location={search:'?challenge=rush&map=simple'};
const saves=await import('../scenario-storage.ts?rush-reset-dialog-test');
if(previous===undefined)delete globalThis.location;else globalThis.location=previous;
assert.equal(saves.DRAFT_KEY,saves.RUSH_DRAFT_KEY);
const names=['renderRushEntry','prepareRush','openRushReset','resetRushChallenge','initializeRushBaseline','recordRushResult','storeLayout','formatCurrency'];
const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const code=new vm.Script(ts.transpile(names.map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast)).join('\n'),{target:ts.ScriptTarget.ES2022}));
const layout=rushStarterLayout();
Object.assign(layout.lines[0].properties,{fleet:2,interval:300});
layout.stations.push({type:'Feature',id:4,geometry:{type:'Point',coordinates:[100.565,13.752]},properties:{id:4,name:'Riverside future connection',cost:25e6}});
const opening=rush.RUSH_BUDGET-rush.TRAIN_PURCHASE-layout.stations[3].properties.cost;
const measured=workerFixture()(2,300,opening,0,layout);
assert.equal(measured.score.arrived,448);assert.equal(measured.score.passed,true);
const {RUSH_DRAFT_KEY:DRAFT,RUSH_BASELINE_KEY:COMPARISON}=saves;
const other='metro-atlas.new-york.career.v1',otherRaw='unrelated synthetic save';
const noop=()=>{};

function tab(){
    const data=new Map([[other,otherRaw]]),writes=[],reloads=[],commands=[],outsideErrors=[];
    let unreadable;
    const storage={getItem:key=>{if(unreadable===key)throw Error('Synthetic storage failure');return data.get(key)??null;},
        setItem(key,value){writes.push(['set',key]);data.set(key,value);},removeItem(key){writes.push(['remove',key]);data.delete(key);}};
    saves.saveDraft(storage,layout,{simTime:rush.RUSH_START,budget:opening},1000);
    const guard=saves.createDraftWriteGuard(storage);guard.load();
    let doc;
    class Element{
        constructor(tag){this.tag=tag;this.dataset={};this.attributes={};this.nodes=new Map();this.children=[];this.open=false;this.hidden=true;}
        setAttribute(k,v){this.attributes[k]=v;}
        querySelector(k){if(!this.nodes.has(k))this.nodes.set(k,new Element(k));return this.nodes.get(k);}
        querySelectorAll(){return [];}
        append(...nodes){for(const node of nodes){this.children.push(node);node.parent=this;}}
        appendChild(node){this.append(node);}
        remove(){this.parent.children=this.parent.children.filter(node=>node!==this);}
        focus(){doc.activeElement=this;}
        showModal(){this.opener=doc.activeElement;this.open=true;}
        close(){if(!this.open)return;this.open=false;this.opener?.focus();this.onclose?.();}
        escape(){const e={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};this.oncancel?.(e);if(!e.defaultPrevented)this.close();}
    }
    const body=new Element('body');
    doc={body,createElement:tag=>new Element(tag),activeElement:body,getElementById:id=>body.children.find(node=>node.id===id)??null};
    const context={...rush,RUSH_MODE:true,ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,
        INTERVAL_OPTIONS:[0,300],document:doc,constructionPanel:new Element('Build'),uiContainer:new Element('App'),
        localStorage:storage,window:{location:{reload:()=>reloads.push(true)}},draftWriteGuard:guard,DRAFT_KEY:DRAFT,RUSH_DRAFT_KEY:DRAFT,
        RUSH_BASELINE_KEY:COMPARISON,rushCapitalBudget:opening,rushState:measured.score,rushStarted:true,rushPlan:measured.saved.plan,rushOperations:measured.operations,
        rushBaseline:null,rushBaselineObserved:undefined,rushCompared:false,isPlaying:false,simulationProgress:{simTime:rush.RUSH_END,budget:measured.budget},
        lines:{features:layout.lines},stations:{features:layout.stations},currentLayout:()=>layout,draftStatus:new Element('save status'),
        suppressSave:false,simulationRevision:1,renderRush:noop,updateProgressDisplay:noop,setPlaying:value=>commands.push(value?'START':'PAUSE'),
        updateSimulationNetwork(){commands.push('UPDATE_NETWORK');},simulationWorker:{postMessage:m=>commands.push(m.type)},
        showErrorBanner:message=>outsideErrors.push(message),
    };
    vm.createContext(context);code.runInContext(context);context.renderRushEntry();context.recordRushResult(measured.score);
    assert.equal(JSON.parse(data.get(COMPARISON)).arrived,448);
    writes.length=0;commands.length=0;
    const opener=context.rushCard.querySelector('[data-rush-reset]');
    const click=(node,isTrusted=true)=>{node.focus();node.onclick({isTrusted,currentTarget:node,detail:0});};
    return {context,storage,data,writes,reloads,commands,outsideErrors,doc,opener,click,
        open(){click(opener);return doc.getElementById('rush-reset-confirmation');},setUnreadable:key=>{unreadable=key;}};
}
const confirm=d=>d.querySelector('[data-reset-confirm]');
const error=d=>d.querySelector('[data-reset-error]');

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
    game.click(confirm(dialog));game.click(confirm(dialog));
    assert.deepEqual(game.writes,[['remove',DRAFT],['remove',COMPARISON]]);assert.equal(game.reloads.length,1);
    assert.equal(game.data.has(DRAFT),false);assert.equal(game.data.has(COMPARISON),false);
    assert.equal(game.data.get(other),otherRaw);assert.equal(game.context.suppressSave,true);assert.deepEqual(game.commands,[]);
    assert.equal(error(dialog).textContent,undefined,'a repeated click during the already-confirmed reload adds no error');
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
