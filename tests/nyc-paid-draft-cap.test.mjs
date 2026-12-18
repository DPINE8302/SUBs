import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {prepareTrackAlignment} from '../track-blueprint.ts';

const path=new URL('../index.tsx',import.meta.url);
const ast=ts.createSourceFile('index.tsx',readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
const capture=ast.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text==='captureNYCCappedDraftRefresh');
assert.ok(capture);
const logic=ts.transpile(capture.getText(ast),{target:ts.ScriptTarget.ES2022});

function fixture(name,{extra=0,ready=true,visible=true,anchor,collinear=false,hasDrawing=true}={}){
    const added=name==='Q'?5:10,original=999-added+extra;
    const points=collinear?[[-74.002,40.74],[-73.996,40.74],[-73.99,40.74]]:
        [[-74.002578,40.739777],[-73.99499,40.73450],[-73.99073,40.73488]];
    const newAnchor=anchor==='interior'?points[1]:anchor==='endpoint'?points[2]:
        anchor==='near'?[points[1][0]+.00001,points[1][1]]:[-73.99,40.51];
    const startLines=[{id:1}],startStations=Array.from({length:original-1},(_,id)=>({id,geometry:{coordinates:[-73.91,40.61]}}));
    const addition={lines:[{id:2}],stations:Array.from({length:added},(_,index)=>({id:original+index,geometry:{coordinates:index===0?newAnchor:[-73.9,40.91]}}))};
    const source={},quote={visible},refreshes=[];let drawing=hasDrawing?{}:undefined;
    const scene={getSource:id=>id==='drawing-line'?drawing:source};
    const panel={contains:el=>el===quote};
    const ctx={
        uiContainer:{dataset:{mapReady:String(ready)}},map:scene,mode:'draw-track',leftPanelMode:'construction',panelOpen:true,
        leftPanelContainer:panel,drawingLinePoints:points,simulationRevision:11,costDisplay:quote,
        lines:{features:startLines},stations:{features:startStations},visibleLayerControl:el=>el.visible,
        seekAlignment(){return prepareTrackAlignment(ctx.drawingLinePoints,{pinnedStationAnchors:ctx.stations.features.map(f=>f.geometry.coordinates)});},
        updateCostDisplay(){refreshes.push(ctx.drawingLinePoints);},
    };
    vm.createContext(ctx);vm.runInContext(logic,ctx);
    return {ctx,points,scene,source,quote,addition,refreshes,cap(){return ctx.captureNYCCappedDraftRefresh(scene,source,addition);},
        replaceDrawing(){drawing={};},
        apply(){
            ctx.lines.features.push(...addition.lines);ctx.stations.features.push(...addition.stations);
            ctx.simulationRevision++;
        }};
}
test('only a real paid 6 or Q completing 1,000 features refreshes the existing owned quote',()=>{
    for(const name of ['6','Q']){
        const f=fixture(name),refresh=f.cap();assert.equal(typeof refresh,'function');
        f.apply();refresh();assert.deepEqual(f.refreshes,[f.points]);assert.strictEqual(f.ctx.drawingLinePoints,f.points);
        for(const extra of [-1,1]){
            const other=fixture(name,{extra});
            assert.equal(other.cap(),undefined);assert.deepEqual(other.refreshes,[]);
        }
        assert.equal(fixture(name,{visible:false}).cap(),undefined);
        assert.equal(fixture(name,{ready:false}).cap(),undefined);
    }
});
test('the optional capped quote refresh rejects an uncommitted or retired purchase owner',()=>{
    for(const change of ['uncommitted','map','source','readiness','workspace','closed','quote','pane','points','route','station','revision','tool']){
        const f=fixture('Q'),refresh=f.cap();
        if(change!=='uncommitted')f.apply();
        if(change==='map')f.ctx.map={...f.scene};
        if(change==='source')f.scene.getSource=()=>({});
        if(change==='readiness')f.ctx.uiContainer.dataset.mapReady='false';
        if(change==='workspace')f.ctx.leftPanelMode='route-details';
        if(change==='closed')f.ctx.panelOpen=false;
        if(change==='quote')f.ctx.costDisplay={...f.quote};
        if(change==='pane')f.ctx.leftPanelContainer={...f.ctx.leftPanelContainer};
        if(change==='points')f.ctx.drawingLinePoints=structuredClone(f.points);
        if(change==='route')f.ctx.lines.features[1]={...f.addition.lines[0]};
        if(change==='station')f.ctx.stations.features[f.ctx.stations.features.length-1]={...f.addition.stations.at(-1)};
        if(change==='revision')f.ctx.simulationRevision++;
        if(change==='tool')f.ctx.mode='place-station';
        refresh();
        assert.deepEqual(f.refreshes,[],change);
    }
});

test('below the cap only a new exact interior platform that changes the owned alignment refreshes a paid 6 or Q draft',()=>{
    for(const name of ['6','Q']){
        const f=fixture(name,{extra:-1,anchor:'interior'});
        const before=f.ctx.seekAlignment();
        assert.equal(before.curves.length,1);
        const refresh=f.cap();assert.equal(typeof refresh,'function');
        f.apply();refresh();
        assert.equal(f.ctx.seekAlignment().curves.length,0);
        assert.deepEqual(f.refreshes,[f.points]);
        for(const options of [{anchor:'near'},{anchor:'endpoint'},{anchor:'interior',visible:false},
            {anchor:'interior',hasDrawing:false},{anchor:'interior',ready:false}]){
            const skipped=fixture(name,{extra:-1,...options});
            assert.equal(skipped.cap(),undefined);skipped.apply();assert.deepEqual(skipped.refreshes,[]);
        }
        const stillStraight=fixture(name,{extra:-1,anchor:'interior',collinear:true});
        const same=stillStraight.cap();stillStraight.apply();same();assert.deepEqual(stillStraight.refreshes,[]);
        const retired=fixture(name,{extra:-1,anchor:'interior'});
        const previous=retired.cap();retired.apply();retired.replaceDrawing();previous();
        assert.deepEqual(retired.refreshes,[]);
    }
});
