import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {trackSpeedColor,DRAFT_EDIT_SPEED_DOT} from '../track-speed-style.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['removableMapHit','onMapMouseMove','onMapClick','handleLayerToggle','refreshTrackSpeeds'];
const fns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
assert.equal(fns.length,names.length);
const code=ts.transpile(fns.join('\n'),{target:ts.ScriptTarget.ES2022});
const noop=()=>{};
const blue=()=>blueCorridorLayout();
function fixture(view,{tracks=true,stations=true,express=false}={}){
    const network=blue(),layers=new Map(),canvas={style:{}},updates=[],queries=[];
    if(express){
        const following=structuredClone(network.lines[0]);
        following.id=2;following.properties.id=2;following.properties.sharedWith=1;
        network.lines.push(following);
    }
    const viewLayer=view==='normal'?'lines-main':view==='depth'?'lines-depth':'lines-speed';
    let speed=[],targets=[];
    const ctx={CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,NYC_MODE:false,mode:'delete',SERVICE_SPEED,trackSpeedColor,DRAFT_EDIT_SPEED_DOT,cohortOverlayActive:false,
        lines:{features:network.lines},stations:{features:network.stations},
        tracksToggle:{checked:tracks},stationsToggle:{checked:stations},
        depthToggle:{checked:view==='depth'},speedToggle:{checked:view==='speed'},
        trainsToggle:{checked:false},demandToggle:{checked:false},buildingsToggle:{checked:false},
        map:{getLayer(id){return layers.get(id);},getSource:()=>({}),getCanvas:()=>canvas,
            setLayoutProperty(id,_k,value){layers.set(id,{visibility:value});},
            queryRenderedFeatures(_point,{layers:asked}){
                queries.push([...asked]);
                return targets.filter(hit=>asked.includes(hit.layer)&&layers.get(hit.layer)?.visibility==='visible');
            }},
        routeDetailsPanel:null,renderTrackLegend:noop,updateRidershipVisibility:noop,
        updateDataSource(id,data){if(id==='lines-speed')speed=data.features;else updates.push(id);},
        updateSimulationNetwork(){updates.push('network');},
    };
    for(const id of ['lines-main','lines-depth','lines-speed','stations-points'])layers.set(id,{visibility:'none'});
    vm.createContext(ctx);vm.runInContext(code+'\nhandleLayerToggle();',ctx);
    const hitLine=id=>{
        const props=view==='speed'?speed.find(x=>x.properties.lineId===id)?.properties:network.lines.find(x=>x.id===id)?.properties;
        assert.ok(props);
        return {source:view==='speed'?'lines-speed':'lines',layer:viewLayer,properties:props};
    };
    const hitStop=()=>({source:'stations',layer:'stations-points',properties:{id:network.stations[0].id}});
    const point={point:{x:117,y:159},lngLat:{lng:100.4902613,lat:13.738469}};
    return {ctx,canvas,updates,queries,hitLine,hitStop,setHits(...hits){targets=hits;},
        hover(){ctx.onMapMouseMove(point);return canvas.style.cursor;},click(){ctx.onMapClick(point);}};
}

test('Remove hover and click both resolve the same canonical Bangkok rail in all displayed track modes',()=>{
    for(const view of ['normal','depth','speed']){
        const f=fixture(view);
        f.setHits(f.hitLine(1));assert.equal(f.hover(),'pointer');
        f.click();assert.equal(f.ctx.lines.features.length,0);assert.equal(f.ctx.stations.features.length,6);
        assert.deepEqual(f.updates,['lines','network']);
        assert.equal(f.hover(),'','a pending speed-tile or raw hit whose owner no longer exists cannot be removed again');
        f.click();assert.deepEqual(f.updates,['lines','network']);
    }
});
test('hidden tracks, unmatched Speed IDs and draft hits never mutate; visible stations can still be removed',()=>{
    for(const view of ['normal','depth','speed']){
        const f=fixture(view,{tracks:false});
        f.setHits(f.hitLine(1));assert.equal(f.hover(),'');f.click();assert.equal(f.ctx.lines.features.length,1);
        assert.deepEqual(f.updates,[]);assert.deepEqual(f.queries.at(-1),['stations-points']);
        f.setHits(f.hitStop());assert.equal(f.hover(),'pointer');f.click();
        assert.equal(f.ctx.lines.features.length,1);assert.equal(f.ctx.stations.features.length,5);
        assert.deepEqual(f.updates,['stations','network']);
    }
    const f=fixture('speed',{stations:false});
    f.setHits({...f.hitLine(1),properties:{lineId:999}},f.hitStop(),{source:'blueprint-speeds',layer:'lines-speed',properties:{lineId:1}});
    assert.equal(f.hover(),'');f.click();assert.deepEqual(f.updates,[]);assert.equal(f.ctx.lines.features.length,1);
});
test('Speed keeps existing base/shared line ordering and never treats a speed segment as a new line',()=>{
    const shared=fixture('speed',{express:true});
    shared.setHits(shared.hitLine(2));assert.equal(shared.hover(),'pointer');shared.click();
    assert.deepEqual([...shared.ctx.lines.features.map(l=>l.id)],[1]);
    const stack=fixture('speed',{express:true});
    stack.setHits(stack.hitLine(2),stack.hitLine(1));assert.equal(stack.hover(),'pointer');stack.click();
    assert.equal(stack.ctx.lines.features.length,0,'existing base removal also removes its shared service');
    for(const f of [shared,stack])assert.deepEqual(f.updates,['lines','network']);
});
