import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {DRAFT_KEY,MAX_IMPORT_BYTES,createDraftWriteGuard,loadDraft,normalizeLayout,saveDraft} from '../scenario-storage.ts';
import {manualSaveMessage} from '../save-shortcut.ts';

const progress={simTime:25200,budget:5e9,fareCents:240},stamp=2_000_000_000_000;
const shape=(id,n)=>({
    type:'Feature',id,geometry:{type:'LineString',coordinates:Array.from({length:n},(_,i)=>[
        100.742118392284+id*.000017341817+i*.000000553810179,
        13.865715852340+id*.00009583492018+i*.00000134111817
    ])},properties:{id,color:'#007B6B',elevation:0,buildMethod:'cut-and-cover',trackCount:'single',cost:0,fleet:1,interval:0}
});
const staged=normalizeLayout({
    lines:Array.from({length:106},(_,i)=>shape(i+1,i===105?384:500)),
    stations:blueCorridorLayout().stations.slice(0,3)
});
const pending={...staged,lines:[...staged.lines,shape(107,19)]};
function storage(){
    let raw=null,attempts=0,reads=0,quota=false;
    const adapter={
        getItem(key){assert.equal(key,DRAFT_KEY);reads++;return raw;},
        setItem(key,next){assert.equal(key,DRAFT_KEY);attempts++;if(quota)throw Error('Synthetic browser quota');raw=next;}
    };
    saveDraft(adapter,staged,progress,stamp);
    assert.equal(raw.length,MAX_IMPORT_BYTES-31);
    const guard=createDraftWriteGuard(adapter);
    guard.load();
    attempts=0;reads=0;
    return {guard,adapter,get raw(){return raw;},get attempts(){return attempts;},get reads(){return reads;},
        quota(){quota=true;},allow(){quota=false;},peer(value){raw=value;}};
}

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const take=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const source=new vm.Script(ts.transpile([
    take('function storeLayout(', 'function showStarterSaveReceipt('),
    take('function runManualSave(', 'function updateProgressDisplay('),
    'globalThis.actions={storeLayout,runManualSave};'
].join('\n'),{target:ts.ScriptTarget.ES2022}));
function surface(slot,mode='ordinary'){
    const notices=[],owned=[];
    const ctx={draftStatus:{reflectTrackFinishSave:status=>owned.push(status)},draftWriteGuard:slot.guard,manualSaveMessage,
        suppressSave:false,lastProgressSave:0,lastSavedTimestamp:stamp,savedMinute:420,simulationProgress:progress,
        RUSH_MODE:mode==='rush',ARL_MODE:mode==='arl',CAREER_MODE:false,rushCapitalBudget:5e9,
        rushOpeningProgress:()=>progress,mode:'none',drawingLinePoints:[],draftUndo:[],draftRedo:[],
        blueprintMemory:{summary:null},pendingSandboxFare:undefined,simulationWorker:{},simulationRevision:2,
        lines:{features:pending.lines},stations:{features:pending.stations},
        showBanner(message,id){notices.push({message,id});}};
    source.runInNewContext(ctx);
    return {ctx,notices,owned};
}

test('existing draft cap is inclusive, uses only one layout callback, and retains its adopted bytes after exceeding it',()=>{
    const s=storage(),original=s.raw;
    let prepare=0;
    assert.deepEqual(s.guard.save(()=>{prepare++;return pending;},progress,stamp+1),{kind:'too-large'});
    assert.equal(prepare,1);assert.equal(s.reads,2);assert.equal(s.attempts,0);
    assert.ok(s.raw===original);
    assert.equal(s.guard.revisionStatus(),'current');

    const atCap=structuredClone(staged);
    atCap.stations[0].properties.name+='x'.repeat(31);
    assert.deepEqual(s.guard.save(()=>atCap,progress,stamp+1),{kind:'saved',savedAt:stamp+1});
    assert.equal(s.raw.length,MAX_IMPORT_BYTES);
    const exact=s.raw;
    atCap.stations[0].properties.name+='x';
    assert.deepEqual(s.guard.save(()=>atCap,progress,stamp+2),{kind:'too-large'});
    assert.equal(s.attempts,1);assert.ok(s.raw===exact);

    const peer=JSON.stringify({...JSON.parse(exact),progress:{...progress,budget:499}});
    assert.deepEqual(s.guard.save(()=>{s.peer(peer);return pending;},progress,stamp+3),{kind:'conflict'});
    assert.equal(s.attempts,1);assert.ok(s.raw===peer);
});

test('intrinsic oversized Save and manual Save use the existing visible size receipt and recover after shrinking',()=>{
    const s=storage(),original=s.raw,{ctx,notices,owned}=surface(s);
    const message='This layout is too large to save. Keep this tab open, remove or simplify track, then choose Save now.';
    assert.equal(ctx.actions.storeLayout(),'too-large');
    ctx.actions.runManualSave();
    assert.equal(ctx.draftStatus.textContent,message);
    assert.deepEqual(notices,[{message,id:'metro-manual-save'}]);
    assert.deepEqual(owned,['too-large','too-large']);
    assert.ok(s.raw===original);assert.equal(s.attempts,0);

    ctx.lines.features=ctx.lines.features.slice(1);
    ctx.actions.runManualSave();
    assert.equal(s.attempts,1);assert.ok(s.raw.length<MAX_IMPORT_BYTES);
    assert.equal(loadDraft(s.adapter).layout.lines.at(-1).id,107);
    assert.match(notices.at(-1).message,/Layout, balance, and clock saved/);
    assert.deepEqual(owned,['too-large','too-large','saved']);
});

test('under-cap quota, same-ms competing data, malformed live geometry, and protected setup keep their old status',()=>{
    for(const state of ['quota','peer','malformed','rush','arl']){
        const s=storage(),{ctx,notices}=surface(s,state);
        let kept=s.raw;
        if(state==='quota'){s.quota();ctx.lines.features=staged.lines;}
        if(state==='peer'){kept=kept.replace('"budget":5000000000','"budget":4999999999');s.peer(kept);}
        if(state==='malformed')ctx.lines.features=[{type:'Feature',geometry:{type:'Point',coordinates:[]}}];
        ctx.actions.runManualSave();
        assert.equal(s.attempts,state==='quota'?1:0);
        assert.ok(s.raw===kept);
        assert.doesNotMatch(notices[0].message,/too large/);
        assert.match(notices[0].message,state==='peer'?/changed in another tab/:/Save failed/);
        if(state==='quota'){
            s.allow();ctx.actions.runManualSave();
            assert.equal(s.attempts,2);
            assert.match(notices[1].message,/saved on this device/);
        }
    }
});
