import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=source.indexOf('function updateDrawingUIState()'),end=source.indexOf('// --- UI EVENT HANDLERS ---',start);
assert.ok(start>0&&end>start);
assert.match(source,/<div class="map-hint" data-map-hint role="status"/);
assert.match(source,/modeHint.setAttribute\('role','status'\)/);
const draw=ts.transpile(source.slice(start,end),{target:ts.ScriptTarget.ES2022});
const old='Tap an existing track or station to remove it.';
const bangkokNotice='Tap a track or station to remove it. Any remaining trains restart, and waiting and onboard riders are cleared.';
const nycNotice='Tap a track or station to remove it. This can restart trains and clear waiting and onboard riders.';
function startMode(flags={}){
    const written=[];
    const note=name=>{
        let text='';
        return {dataset:{},get textContent(){return text;},set textContent(value){text=value;written.push([name,value]);}};
    };
    const modeHint=note('inspector'),mapHint=note('map');
    const scope={
        NYC_MODE:false,CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,...flags,mode:'delete',
        modeHint,mapHint,document:{querySelector:()=>null},renderBlueprintMemory(){},
        finder:undefined,undoPointBtn:undefined,finishLineBtn:undefined,quickUndo:undefined,quickFinish:undefined,
        blueCorridorCard:undefined,drawingLinePoints:[],draftRedo:[],blueprintMemory:{summary:null},
        lines:{features:[{id:1}]},stations:{features:[{id:1},{id:2}]},stationPlacementHint:()=> 'Tap a location on the map to place a station.',
        uiContainer:{dataset:{},querySelectorAll:()=>[]},mapActions:null,
    };
    vm.createContext(scope);vm.runInContext(draw,scope);
    const refresh=()=>vm.runInContext('updateDrawingUIState()',scope);
    refresh();
    return {scope,modeHint,mapHint,written,refresh};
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
