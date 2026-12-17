import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['setMode','practicePinsAreDecorative','onMapClick','showPanel','updateDrawingUIState','stationPlacementHint',
    'turfDistance','clearResolvedStationBudgetHint','formatCurrency','formatLedger'];
const fns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
assert.equal(fns.length,names.length);
assert.match(app,/<div class="map-hint" data-map-hint role="status">/);
const source=ts.transpile(fns.join('\n'),{target:ts.ScriptTarget.ES2022});
const price=Number(app.match(/const STATION_BUILD_COST\s*=\s*([\d_]+);/)[1].replaceAll('_',''));
const duplicate='There is already a station here.';
const [huaLamphong,watMangkon]=blueCorridorLayout().stations.map(s=>s.geometry.coordinates);
const near=[huaLamphong[0]+.00001,huaLamphong[1]];
function placement(){
    const calls=[],announced=[],noop=()=>{};
    const control=()=>({style:{},classList:{toggle(){}},setAttribute(){}});
    const canvas={...control(),focus:()=>assert.fail('station refusals must not move focus')};
    const leftPanelContainer={hidden:false,inert:false,querySelector:()=>null};
    const status=name=>{let text='';return {dataset:{},get textContent(){return text;},
        set textContent(value){text=value;announced.push([name,value]);}};};
    const ctx={practiceMarkers:[],ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,NYC_MODE:false,panelOpen:true,leftPanelMode:'construction',mode:'none',
        document:{activeElement:canvas,querySelector:()=>null,getElementById:control},uiContainer:{dataset:{panel:'open'},querySelector:()=>null,querySelectorAll:()=>[]},
        lines:{features:[]},stations:{features:[]},map:{getLayer:()=>true,getCanvas:()=>canvas},leftPanelContainer,
        buildTrackBtn:control(),buildStationBtn:control(),deleteBtn:control(),constructionBtn:null,
        costDisplay:null,mapActions:null,modeHint:status('inspector'),mapHint:status('map'),blueprintMemory:{summary:null},finder:null,
        undoPointBtn:null,quickUndo:null,quickFinish:null,finishLineBtn:null,blueCorridorCard:null,
        matchMedia:q=>({matches:q==='(max-width:700px)'}),updateDraftOptionsToggle:noop,watchInspector:noop,updateRidershipVisibility:noop,
        closeMapLayers:noop,clearStationHover:noop,updateDataSource:noop,renderBlueprintMemory:noop,
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,STATION_BUILD_COST:price,simulationProgress:{budget:5e9},nextStationId:1,
        payForConstruction(value){calls.push(['debit',value]);ctx.simulationProgress.budget-=value;},updateSimulationNetwork:()=>calls.push(['update'])};
    vm.createContext(ctx);vm.runInContext(source,ctx);
    ctx.setMode('place-station');
    const click=([lng,lat])=>ctx.onMapClick({point:{x:80,y:100},lngLat:{lng,lat}});
    click(huaLamphong);
    return {ctx,click,calls,announced,canvas};
}

test('the actual compact duplicate-station no-op announces on visible map, not only hidden inspector',()=>{
    const {ctx,click,calls,announced,canvas}=placement();
    assert.equal(ctx.uiContainer.dataset.panel,'map');
    assert.equal(ctx.leftPanelContainer.hidden,true);assert.equal(ctx.leftPanelContainer.inert,true);
    assert.ok(ctx.turfDistance(huaLamphong,near)>1&&ctx.turfDistance(huaLamphong,near)<2);
    const before=announced.length;
    click(near); click(near);
    assert.equal(ctx.modeHint.textContent,duplicate);assert.equal(ctx.mapHint.textContent,duplicate);
    assert.deepEqual(announced.slice(before),[['inspector',duplicate],['map',duplicate]]);
    assert.equal(ctx.stations.features.length,1);assert.equal(ctx.simulationProgress.budget,5e9-price);
    assert.equal(ctx.document.activeElement,canvas);assert.deepEqual(calls,[['debit',price],['update']]);
    click(watMangkon);
    assert.equal(ctx.stations.features.length,2);assert.equal(ctx.simulationProgress.budget,5e9-2*price);
    assert.deepEqual(calls,[['debit',price],['update'],['debit',price],['update']]);
    assert.match(ctx.mapHint.textContent,/Two stops are ready/);assert.match(ctx.modeHint.textContent,/Two stops are ready/);
});
test('a duplicate supersedes a real earlier budget refusal without leaking into another tool',()=>{
    const {ctx,click,calls,announced}=placement();
    ctx.simulationProgress.budget=price-.01;
    click(watMangkon);
    assert.match(ctx.mapHint.textContent,/short/);
    assert.equal(ctx.mapHint.dataset.stationBudgetRefusal,ctx.mapHint.textContent);
    click(near);
    assert.equal(ctx.mapHint.textContent,duplicate);assert.equal(ctx.modeHint.textContent,duplicate);
    assert.equal(ctx.mapHint.dataset.stationBudgetRefusal,undefined);
    const before=announced.length;
    ctx.clearResolvedStationBudgetHint(price);
    assert.equal(announced.length,before);assert.equal(ctx.mapHint.textContent,duplicate);
    ctx.setMode('delete');
    assert.match(ctx.mapHint.textContent,/remaining trains restart/);assert.doesNotMatch(ctx.modeHint.textContent,/station here/);
    ctx.setMode('none');
    assert.doesNotMatch(ctx.mapHint.textContent,/station here|remaining trains restart/);
    assert.deepEqual(calls,[['debit',price],['update']]);
});
