import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=source.indexOf('function updateDrawingUIState('),end=source.indexOf('// --- UI EVENT HANDLERS ---',start);
assert.ok(start>0&&end>start);
assert.match(source,/<div class="map-hint" data-map-hint role="status"/);
assert.match(source,/modeHint.setAttribute\('role','status'\)/);
const first=source.indexOf('function renderFirstService('),next=source.indexOf('function paintStationQueueHalos(',first);
assert.ok(first>0&&next>first);
const draw=ts.transpile(source.slice(start,end)+'\n'+source.slice(first,next),{target:ts.ScriptTarget.ES2022});
const old='Tap an existing track or station to remove it.';
const bangkokNotice='Tap a track or station to remove it. Any remaining trains restart, and waiting and onboard riders are cleared.';
const nycNotice='Tap a track or station to remove it. This can restart trains and clear waiting and onboard riders.';
const family=' Removing a track also removes any Express service that uses it.';
function startMode(flags={}){
    const written=[];
    const note=name=>{
        let text='';
        return {dataset:{},get textContent(){return text;},set textContent(value){text=value;written.push([name,value]);}};
    };
    const modeHint=note('inspector'),mapHint=note('map');
    const goal={stage:'service'},scope={
        NYC_MODE:false,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,mode:'delete',
        modeHint,mapHint,document:{querySelector:()=>null},renderBlueprintMemory(){},
        finder:undefined,undoPointBtn:undefined,finishLineBtn:undefined,quickUndo:undefined,quickFinish:undefined,
        blueCorridorCard:undefined,drawingLinePoints:[],draftRedo:[],blueprintMemory:{summary:null},
        lines:{features:[{id:1}]},stations:{features:[{id:1},{id:2}]},stationPlacementHint:()=> 'Tap a location on the map to place a station.',
        uiContainer:{dataset:{mapReady:'true'},querySelectorAll:()=>[]},mapActions:null,
        missionMarkup:{},demoButton:undefined,expressDemoButton:undefined,isPlaying:false,completedSessionTrips:0,
        simulationRevision:1,catchmentDemand:{source:'ready'},nycDemandState:'ready',nycFirstServiceAccess:undefined,nycFirstServiceJobs:undefined,serviceObjective:()=>goal,firstDispatchStep:()=>({}),
        missionSignature:JSON.stringify([goal,false,'true',false]),...flags,
    };
    vm.createContext(scope);vm.runInContext(draw,scope);
    const refresh=()=>vm.runInContext('updateDrawingUIState()',scope);
    refresh();
    return {scope,modeHint,mapHint,written,refresh,changed:()=>scope.renderFirstService(true),tick:()=>scope.renderFirstService()};
}
test('both Sandbox cities warn on both existing surfaces before a Remove hit',()=>{
    for(const NYC_MODE of [false,true]){
        const a=startMode({NYC_MODE}),notice=NYC_MODE?nycNotice:bangkokNotice;
        assert.equal(a.modeHint.textContent,notice);assert.equal(a.mapHint.textContent,notice);
        assert.deepEqual(a.written,[['inspector',notice],['map',notice]]);
        a.refresh();assert.equal(a.written.length,2,'unchanged status is not re-announced');
        a.scope.mode='none';a.refresh();
        assert.equal(a.mapHint.textContent,'Tap a station or line to inspect it');
        assert.doesNotMatch(a.modeHint.textContent,/restart|clears/);
    }
});
test('Career and protected challenge guidance remains exactly as before',()=>{
    for(const flags of [{NYC_MODE:true,CAREER_MODE:true},{CAREER_MODE:true},{RUSH_MODE:true},{ARL_MODE:true}]){
        const a=startMode(flags);
        assert.equal(a.modeHint.textContent,old);assert.equal(a.mapHint.textContent,old);
    }
});

test('shared-track scope is disclosed on the existing two live surfaces, only when a real physical owner exists',()=>{
    for(const NYC_MODE of [false,true]){
        const [physical]=(NYC_MODE?nycCorridorLayout():blueCorridorLayout()).lines;
        const express={...physical,id:4,properties:{...physical.properties,id:4,sharedWith:physical.id}};
        const base=NYC_MODE?nycNotice:bangkokNotice;
        const a=startMode({NYC_MODE,lines:{features:[physical,express]}});
        assert.equal(a.modeHint.textContent,base+family);assert.equal(a.mapHint.textContent,base+family);
        assert.equal(a.scope.uiContainer.dataset.tool,'delete');
        a.tick();a.changed();assert.equal(a.written.length,2,'ticks or unchanged live topology do not repeat the warning');
        a.scope.lines.features=[physical];a.changed();
        assert.equal(a.mapHint.textContent,base);assert.equal(a.modeHint.textContent,base);
        a.scope.lines.features=[express];a.changed();
        assert.equal(a.mapHint.textContent,base,'a child with no current physical owner cannot trigger the disclosure');
        a.scope.lines.features=[physical,express];a.changed();
        assert.equal(a.modeHint.textContent,base+family);assert.equal(a.mapHint.textContent,base+family);
        for(const flag of ['RUSH_MODE','ARL_MODE','CAREER_MODE']){
            const other=startMode({NYC_MODE,[flag]:true,lines:{features:[physical,express]}});
            other.changed();assert.equal(other.mapHint.textContent,old);assert.equal(other.modeHint.textContent,old);
        }
    }
});

test('a live network change does not replace a current error or re-arm another tool',()=>{
    const [physical]=blueCorridorLayout().lines;
    const express={...physical,id:4,properties:{...physical.properties,id:4,sharedWith:physical.id}};
    const a=startMode({lines:{features:[physical]}});
    a.modeHint.textContent='The last build could not be saved.';
    a.scope.lines.features=[physical,express];a.changed();
    assert.equal(a.mapHint.textContent,bangkokNotice+family);
    assert.equal(a.modeHint.textContent,'The last build could not be saved.');
    a.scope.mode='set-origin';a.refresh();const copy=a.mapHint.textContent;
    a.scope.lines.features=[physical];a.changed();
    assert.equal(a.scope.mode,'set-origin');assert.equal(a.mapHint.textContent,copy);
});
