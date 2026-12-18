import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {editTrackDraft} from '../track-blueprint.ts';
import {manualSaveKey,manualSaveMessage} from '../save-shortcut.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
import {createDraftWriteGuard,loadDraft,normalizeLayout,DRAFT_KEY} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const names=['runManualSave','storeLayout','turfDistance','setMode','setLeftPanelMode','onMapClick','refreshDraftEditor','handleUndoPointClick','handleRedoPointClick'];
const source=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText()).join('\n');
const globalStart=app.indexOf("    document.addEventListener('keydown', event => {",app.indexOf('    renderJourneyPlannerPanel(); // Initial render'));
const globalEnd=app.indexOf('\n}\n\nfunction setupMapLayers',globalStart);
const saveBinding=app.split('\n').find(line=>line.includes("getElementById('save-now-btn').onclick"));
assert.ok(globalStart>=0&&globalEnd>globalStart&&saveBinding);
const code=ts.transpile(source+'\n'+app.slice(globalStart,globalEnd)+'\n'+saveBinding,{target:ts.ScriptTarget.ES2022});
const note='Unfinished drawing was not saved.';

function exercise(layout){
    const records=new Map(),messages=[],writes=[],blueprintMemory=new BlueprintMemory(),noop=()=>{};
    let quota=false;
    const storage={getItem:key=>records.get(key)??null,setItem(key,value){
        if(quota)throw new DOMException('blocked write','QuotaExceededError');
        writes.push(value);records.set(key,value);
    }};
    const draftWriteGuard=createDraftWriteGuard(storage);draftWriteGuard.load();
    const stops=layout.stations.slice(1,3).map(s=>s.geometry.coordinates);
    class Element{
        constructor(){this.style={};this.dataset={};this.classList={toggle:noop};}
        closest(){return null;}
        setAttribute(){}
    }
    const canvas=new Element(),saveNow=new Element();
    let keyListener;
    const ctx={
        Element,document:{activeElement:canvas,querySelector:()=>null,
            getElementById:id=>id==='save-now-btn'?saveNow:new Element(),addEventListener:(_,handler)=>keyListener=handler},
        map:{getCanvas:()=>canvas,getSource:()=>({}),getLayer:()=>({}),invalidateCapturedTap:noop},
        mode:'none',leftPanelMode:'construction',panelOpen:false,pendingDemandTap:null,costDisplay:null,
        moveDraftHandle:-1,trackAnchorCue:undefined,drawingLinePoints:[],draftUndo:[],draftRedo:[],blueprintMemory,
        lines:{features:layout.lines},stations:{features:layout.stations},stationsToggle:{checked:true},modeHint:{},
        nearestBuildStation:point=>layout.stations.find(s=>s.geometry.coordinates===point),
        editTrackDraft,updateDataSource:noop,updateDrawingUIState:noop,updateDraftOptionsToggle:noop,
        clearStationHover:noop,startNycConstructionSurvey:noop,practicePinsAreDecorative:()=>false,practiceMarkers:[],
        clearStationService:()=>false,matchMedia:()=>({matches:false}),
        showPanel(open){ctx.panelOpen=open;},
        buildTrackBtn:new Element(),buildStationBtn:new Element(),deleteBtn:new Element(),
        manualSaveKey,manualSaveMessage,draftWriteGuard,draftStatus:{},lastProgressSave:0,lastSavedTimestamp:0,savedMinute:0,
        simulationProgress:{simTime:25200,budget:5e9,fareCents:60},suppressSave:false,ordinaryResetComplete:false,ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,
        simulationRevision:1,pendingSandboxFare:undefined,simulationWorker:{},showBanner:(message,id,kind,duration)=>messages.push({message,id,kind,duration}),
    };
    vm.createContext(ctx);vm.runInContext(code,ctx);
    ctx.setMode('draw-track');
    const openBuild=()=>ctx.setLeftPanelMode('construction');
    const click=point=>ctx.onMapClick({point,lngLat:{lng:point[0],lat:point[1]}});
    const snapshot=()=>JSON.stringify([ctx.mode,ctx.drawingLinePoints,ctx.draftUndo,ctx.draftRedo,blueprintMemory.summary]);
    function save(how='keyboard'){
        const before=snapshot();
        if(how==='button'){
            if(!ctx.panelOpen)openBuild();assert.equal(ctx.panelOpen,true);
            ctx.document.activeElement=saveNow;saveNow.onclick({currentTarget:saveNow,detail:1,isTrusted:true});
        }else{
            let prevented=false;ctx.document.activeElement=canvas;
            keyListener({key:'s',target:canvas,ctrlKey:true,isTrusted:true,preventDefault(){prevented=true;}});
            assert.equal(prevented,true);
        }
        assert.equal(snapshot(),before,'receipt cannot change track tools, current draft or its history');
        assert.equal(ctx.document.activeElement,how==='button'?saveNow:canvas);
        assert.equal(ctx.draftStatus.textContent,messages.at(-1).message);
        return messages.at(-1);
    }
    return {ctx,save,stops,click,writes,storage,load:()=>loadDraft(storage),rows:records,blueprintMemory,
        quota(){quota=true;},undo:ctx.handleUndoPointClick,redo:ctx.handleRedoPointClick};
}

for(const [name,layout] of [['Bangkok Blue',blueCorridorLayout()],['NYC L',nycCorridorLayout()]]){
    test(name+' successful Save now and Ctrl+S identify still-recoverable active and parked draft history',()=>{
        const f=exercise(layout);
        assert.ok(!f.save().message.includes(note),'merely arming Track is not unsaved work');
        for(const p of f.stops)f.click(p);
        assert.ok(f.save('button').message.includes(note),'visible unbuilt points retain the existing warning');
        f.undo();f.undo();
        assert.equal(f.ctx.drawingLinePoints.length,0);
        assert.equal(f.ctx.draftRedo.length,2);
        for(const method of ['keyboard','button']){
            const receipt=f.save(method);
            assert.match(receipt.message,/^Layout, balance, and clock saved on this device\. Unfinished drawing was not saved\.$/);
            assert.deepEqual([receipt.id,receipt.kind,receipt.duration],['metro-manual-save','info-banner',6000]);
            assert.deepEqual(f.load().layout,normalizeLayout(layout));
            assert.equal(f.load().progress.simTime,25200);assert.equal(f.load().progress.budget,5e9);
        }
        f.redo();assert.deepEqual(structuredClone(f.ctx.drawingLinePoints[0]),f.stops[0]);
        f.undo();f.ctx.setMode('none','workspace');
        assert.deepEqual(f.blueprintMemory.summary,{points:0,canUndo:false,canRedo:true});
        assert.ok(f.save('button').message.includes(note),'existing parked receipt remains the same');
        f.ctx.setMode('draw-track','resume');assert.equal(f.ctx.draftRedo.length,2);
        f.ctx.setMode('none');
        assert.equal(f.ctx.draftRedo.length,0);
        assert.ok(!f.save().message.includes(note),'explicitly discarded work no longer appears in the receipt');
        assert.equal(f.writes.length,6);
    });

    test(name+' active redo after quota or a newer checkpoint keeps the existing failed Save truth',()=>{
        for(const cause of ['quota','other tab']){
            const f=exercise(layout);f.save();
            f.click(f.stops[0]);f.undo();
            assert.equal(f.ctx.drawingLinePoints.length,0);assert.equal(f.ctx.draftRedo.length,1);
            if(cause==='quota')f.quota();
            else{
                const newer=JSON.parse(f.rows.get(DRAFT_KEY));newer.savedAt++;newer.progress.simTime+=60;
                f.rows.set(DRAFT_KEY,JSON.stringify(newer));
            }
            const before=f.rows.get(DRAFT_KEY),receipt=f.save(cause==='quota'?'keyboard':'button');
            assert.match(receipt.message,cause==='quota'?/^Save failed/:/^Save stopped/);
            assert.ok(!receipt.message.includes(note));
            assert.deepEqual([receipt.id,receipt.kind,receipt.duration],['metro-manual-save','error-banner',12000]);
            assert.equal(f.rows.get(DRAFT_KEY),before);assert.equal(f.writes.length,1);
            f.redo();assert.deepEqual(structuredClone(f.ctx.drawingLinePoints[0]),f.stops[0]);
        }
    });
}
