import {STATION_BUILD_COST as price} from '../career-stop-command.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const names=['setMode','practicePinsAreDecorative','onMapClick','showPanel','updateDrawingUIState','stationPlacementHint',
    'turfDistance','requestCareerStop','receiveCareerStop','clearResolvedStationBudgetHint','formatCurrency','formatLedger','refreshStopLayerHint','handleLayerToggle','updateProgressDisplay'];
const fns=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&names.includes(s.name?.text)).map(s=>s.getText());
assert.equal(fns.length,names.length);
assert.match(app,/<div\b(?=[^>]*\bclass="map-hint")(?=[^>]*\bdata-map-hint\b)(?=[^>]*\brole="status")[^>]*>/);
const notice=ast.statements.find(statement=>statement.getText(ast).startsWith('const HIDDEN_STOP_LAYER_HINT='));
assert.ok(notice);
const stationCheckbox=app.match(/^    stationsToggle = createToggle\('Stations',.*$/m)?.[0];
assert.ok(stationCheckbox);
const tickAt=app.indexOf("        } else if (type === 'TICK') {");
const tickText=app.slice(tickAt,app.indexOf('            updateJourneyAge();',tickAt));
const current=tickText.match(/if \(payload\.revision !== simulationRevision\) return;/)?.[0];
const settle=tickText.match(/const previousTickBudget=simulationProgress\.budget;\s*simulationProgress = normalizeProgress\(\{ simTime, budget,.*\}\);\s*updateProgressDisplay\(previousTickBudget\);/)?.[0];
assert.ok(current&&settle);
const source=ts.transpile([notice.getText(ast),...fns,stationCheckbox,
    'function acceptBudgetTick(payload){'+current+'const {simTime,budget}=payload;'+settle+'}'
].join('\n'),{target:ts.ScriptTarget.ES2022});
const duplicate='There is already a station here.';
const [huaLamphong,watMangkon]=blueCorridorLayout().stations.map(s=>s.geometry.coordinates);
const near=[huaLamphong[0]+.00001,huaLamphong[1]];
function placement({nyc=false,career=false,budget=5e9,earlierStops=0,placeFirst=true,network=null}={}){
    const calls=[],announced=[],layers=new Map(),receipts=[],noop=()=>{};
    const control=()=>({style:{},classList:{toggle(){}},setAttribute(){}});
    const canvas={...control(),focus:()=>assert.fail('station refusals must not move focus')};
    const leftPanelContainer={hidden:false,inert:false,querySelector:()=>null};
    const status=name=>{let text='';return {dataset:{},isConnected:true,get textContent(){return text;},
        set textContent(value){text=value;announced.push([name,value]);}};};
    const layout=network?structuredClone(network):{lines:[],stations:[]};
    const ctx={ordinaryResetComplete:false,careerStopRequest:0,pendingCareerStop:undefined,pendingCareerTrack:undefined,CAREER_STOP_PENDING:'Checking construction funds for this station…',updateProgressDisplay:noop,practiceMarkers:[],ARL_MODE:false,RUSH_MODE:false,rushResetErased:false,CAREER_MODE:career,NYC_MODE:nyc,panelOpen:true,leftPanelMode:'construction',mode:'none',
        document:{activeElement:canvas,querySelector:()=>null,querySelectorAll:()=>[],getElementById:control},uiContainer:{dataset:{panel:'open'},querySelector:()=>null,querySelectorAll:()=>[]},
        lines:{features:layout.lines},stations:{features:layout.stations},
        map:{getLayer:()=>true,getCanvas:()=>canvas,setLayoutProperty:(id,key,value)=>layers.set(id,{[key]:value})},leftPanelContainer,
        createToggle:(_label,checked,onchange)=>({checked,onchange}),tracksToggle:{checked:true},stationsToggle:null,
        depthToggle:{checked:false},speedToggle:{checked:false},trainsToggle:{checked:true},demandToggle:{checked:false},buildingsToggle:{checked:false},
        refreshTrackSpeeds:noop,renderTrackLegend:noop,routeDetailsPanel:null,clearTrackAnchorCue:noop,cohortOverlayActive:false,
        buildTrackBtn:control(),buildStationBtn:control(),deleteBtn:control(),constructionBtn:null,
        costDisplay:null,mapActions:null,modeHint:status('inspector'),mapHint:status('map'),blueprintMemory:{summary:null},finder:null,
        undoPointBtn:null,quickUndo:null,quickFinish:null,finishLineBtn:null,blueCorridorCard:null,
        matchMedia:q=>({matches:q==='(max-width:700px)'}),updateDraftOptionsToggle:noop,watchInspector:noop,updateRidershipVisibility:noop,
        closeMapLayers:noop,clearStationHover:noop,updateDataSource:noop,renderBlueprintMemory:noop,
        drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,STATION_BUILD_COST:price,simulationProgress:{budget,simTime:25200},simulationRevision:1,normalizeProgress:progress=>progress,
        timeDisplay:{},budgetDisplay:{},formatBudget:String,gameMinutesPerRealSecond:()=>.2,playbackPace:1,updateFundingDisplay:noop,fareCents:()=>60,nextStationId:1+Math.max(0,...layout.stations.map(s=>s.id)),
        simulationWorker:{postMessage({type,payload}){
            assert.equal(type,'BUILD_CAREER_STOP');
            const {request,baseRevision,station}=payload,availableCents=Math.round(ctx.simulationProgress.budget*100);
            const identity={request,baseRevision,stationId:station.id};
            if(availableCents<price*100)receipts.push({...identity,result:'funds',availableCents});
            else{
                calls.push(['debit',price]);
                receipts.push({...identity,result:'accepted',revision:baseRevision+1,progress:{...ctx.simulationProgress,budget:availableCents/100-price}});
            }
        }},
        payForConstruction(value){calls.push(['debit',value]);ctx.simulationProgress.budget-=value;},updateSimulationNetwork:()=>{calls.push(['update']);ctx.simulationRevision++;}};
    vm.createContext(ctx);vm.runInContext(source,ctx);
    for(let i=0;i<earlierStops;i++){
        const id=100+i;
        ctx.stations.features.push({type:'Feature',id,geometry:{type:'Point',coordinates:[100.51+i*.001,13.75]},
            properties:{id,name:'Earlier stop',cost:price}});
    }
    ctx.setMode('place-station');
    const click=([lng,lat])=>{
        ctx.onMapClick({point:{x:80,y:100},lngLat:{lng,lat}});
        for(const receipt of receipts.splice(0))ctx.receiveCareerStop(ctx.simulationWorker,receipt);
    };
    if(placeFirst)click(huaLamphong);
    return {ctx,click,calls,announced,canvas,layers,stationsOn(checked){
        ctx.stationsToggle.checked=checked;ctx.stationsToggle.onchange();
    }};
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
    assert.match(ctx.mapHint.textContent,/can restart trains and clear waiting and onboard riders/);assert.doesNotMatch(ctx.modeHint.textContent,/station here/);
    ctx.setMode('none');
    assert.doesNotMatch(ctx.mapHint.textContent,/station here|restart trains/);
    assert.deepEqual(calls,[['debit',price],['update']]);
});


for(const nyc of [false,true])for(const career of [false,true])
    test((nyc?'New York':'Bangkok')+' '+(career?'Career':'Sandbox')+' shows the actual Stop price before the first paid map click',()=>{
        const chosen=nyc?[-74.002578,40.739777]:huaLamphong;
        for(const earlierStops of [0,2])for(const short of [false,true]){
            const budget=price-(short?.01:0);
            const {ctx,calls,canvas,click}=placement({nyc,career,budget,earlierStops,placeFirst:false});
            const actualPrice=ctx.formatCurrency(price);
            const expected=earlierStops
                ? `Two stops are ready. Choose Track to connect them, or add a stop for ${actualPrice}.`
                : `Tap the map to place a station (${actualPrice} in-game).`;
            assert.equal(ctx.mapHint.textContent,expected);
            assert.equal(ctx.modeHint.textContent,expected);
            assert.equal(ctx.panelOpen,false);
            assert.equal(ctx.document.activeElement,canvas);
            assert.deepEqual(calls,[]);
            click(chosen);
            assert.equal(ctx.stations.features.length,earlierStops+(short?0:1));
            assert.deepEqual(calls,short?[]:[['debit',price],['update']]);
            assert.equal(ctx.simulationProgress.budget,short?budget:0);
            assert.equal(ctx.document.activeElement,canvas);
            if(short){
                assert.equal(ctx.mapHint.textContent,`Station costs ${actualPrice}. $0.01 short.`);
                assert.equal(ctx.modeHint.textContent,ctx.mapHint.textContent);
                assert.equal(ctx.mapHint.dataset.stationBudgetRefusal,ctx.mapHint.textContent);
                ctx.clearResolvedStationBudgetHint(price);
                assert.equal(ctx.mapHint.textContent,expected);
            }
        }
    });


for(const nyc of [false,true])test((nyc?'New York':'Bangkok')+' built-network Stop says how to connect before spending without displacing refusals',()=>{
    const network=nyc?nycCorridorLayout():blueCorridorLayout();
    const original=JSON.stringify(network.lines),[start,end]=network.lines[0].geometry.coordinates;
    const midpoint=[(start[0]+end[0])/2,(start[1]+end[1])/2];
    for(const career of [false,true]){
        const {ctx,click,calls,canvas}=placement({nyc,career,budget:price,placeFirst:false,network});
        const hint='Tap to place a station ($25.0M in-game). Use Track to connect new stops.';
        assert.equal(ctx.mapHint.textContent,hint);
        assert.equal(ctx.modeHint.textContent,hint);
        click(network.stations[0].geometry.coordinates);
        assert.equal(ctx.mapHint.textContent,duplicate);
        assert.equal(ctx.modeHint.textContent,duplicate);
        assert.deepEqual(calls,[]);
        ctx.simulationProgress.budget=price-.01;
        click(midpoint);
        assert.equal(ctx.mapHint.textContent,'Station costs $25.0M. $0.01 short.');
        assert.deepEqual(calls,[]);
        ctx.clearResolvedStationBudgetHint(price);
        assert.equal(ctx.mapHint.textContent,hint);
        ctx.simulationProgress.budget=price;
        click(midpoint);
        assert.equal(ctx.stations.features.length,network.stations.length+1);
        assert.deepEqual([...ctx.stations.features.at(-1).geometry.coordinates],midpoint);
        assert.deepEqual(calls,[['debit',price],['update']]);
        assert.equal(JSON.stringify(ctx.lines.features),original);
        assert.equal(ctx.mapHint.textContent,hint);
        assert.equal(ctx.document.activeElement,canvas);
    }
});


const hiddenLayerNote=' Stations are hidden in Layers.';
const stationLayers=['stations-points','station-names','station-selected','stations-halo','station-queues'];
for(const nyc of [false,true])for(const career of [false,true])test((nyc?'New York':'Bangkok')+' '+(career?'Career':'Sandbox')+' tells players why a genuinely placed Stop stays hidden',()=>{
    const packed=nyc?nycCorridorLayout():blueCorridorLayout(),coords=packed.stations[0].geometry.coordinates;
    const f=placement({nyc,career,placeFirst:false});
    const plain=f.ctx.mapHint.textContent;
    assert.match(plain,/\$25\.0M/);
    f.stationsOn(false);
    assert.equal(f.ctx.mapHint.textContent,plain+hiddenLayerNote);
    assert.equal(f.ctx.modeHint.textContent,plain+hiddenLayerNote);
    assert.ok(stationLayers.every(layer=>f.layers.get(layer).visibility==='none'));
    assert.deepEqual(f.calls,[]);
    const announcements=f.announced.length;
    f.stationsOn(false);assert.equal(f.announced.length,announcements);
    f.click(coords);
    assert.deepEqual(f.calls,[['debit',price],['update']]);
    assert.equal(f.ctx.simulationProgress.budget,5e9-price);
    assert.ok(stationLayers.every(layer=>f.layers.get(layer).visibility==='none'));
    assert.equal(f.ctx.modeHint.textContent,plain+hiddenLayerNote);
    const built=f.ctx.stations.features[0];
    assert.deepEqual(Array.from(built.geometry.coordinates),coords);
    f.stationsOn(true);
    assert.equal(f.ctx.mapHint.textContent,plain);
    assert.ok(stationLayers.every(layer=>f.layers.get(layer).visibility==='visible'));
    assert.strictEqual(f.ctx.stations.features[0],built);
    assert.deepEqual(f.calls,[['debit',price],['update']]);
    assert.equal(f.ctx.document.activeElement,f.canvas);
    f.stationsOn(false);f.click(coords);assert.equal(f.ctx.mapHint.textContent,duplicate);
    f.stationsOn(true);f.stationsOn(false);
    assert.equal(f.ctx.mapHint.textContent,duplicate);
    assert.equal(f.ctx.modeHint.textContent,duplicate);
    assert.deepEqual(f.calls,[['debit',price],['update']]);
});

test('Stations toggle does not stack with a current Stop budget refusal or layout limit',()=>{
    const low=placement({budget:price-.01,placeFirst:false});
    low.stationsOn(false);assert.doesNotMatch(low.ctx.mapHint.textContent,/hidden in Layers/);
    low.click(huaLamphong);const refusal=low.ctx.mapHint.textContent;
    low.stationsOn(true);low.stationsOn(false);
    assert.match(refusal,/\$0\.01 short/);assert.equal(low.ctx.mapHint.textContent,refusal);
    assert.equal(low.ctx.mapHint.dataset.stationBudgetRefusal,refusal);
    low.ctx.simulationProgress.budget=price;
    low.ctx.clearResolvedStationBudgetHint(price);
    assert.ok(low.ctx.mapHint.textContent.endsWith(hiddenLayerNote));
    assert.deepEqual(low.calls,[]);
    const full=placement({earlierStops:1000,placeFirst:false});
    full.stationsOn(false);assert.doesNotMatch(full.ctx.mapHint.textContent,/hidden in Layers/);
    full.click(huaLamphong);
    full.stationsOn(true);full.stationsOn(false);
    assert.match(full.ctx.modeHint.textContent,/Layout limit reached/);
    assert.doesNotMatch(full.ctx.mapHint.textContent,/hidden in Layers/);
    assert.deepEqual(full.calls,[]);
});

const stopLimit='Layout limit reached. Remove something before placing a station.';
for(const nyc of [false,true])for(const career of [false,true])test((nyc?'New York':'Bangkok')+' '+(career?'Career':'Sandbox')+' Stop announces an actual cap refusal without a second charge',()=>{
    const packed=nyc?nycCorridorLayout():blueCorridorLayout();
    const [first,second]=packed.stations.map(station=>station.geometry.coordinates);
    const f=placement({nyc,career,earlierStops:999,placeFirst:false});
    const initial=f.ctx.mapHint.textContent;
    assert.match(initial,/\$25\.0M/);assert.doesNotMatch(initial,/limit reached/);
    f.click(first);
    assert.equal(f.ctx.stations.features.length,1000);
    assert.deepEqual(f.calls,[['debit',price],['update']]);
    assert.equal(f.ctx.simulationProgress.budget,5e9-price);
    assert.doesNotMatch(f.ctx.mapHint.textContent,/limit reached/,'a successful last purchase does not claim a refusal');
    const placed=f.ctx.stations.features.at(-1),start=f.announced.length;
    f.click(second);f.click(second);
    assert.equal(f.ctx.stations.features.length,1000);assert.strictEqual(f.ctx.stations.features.at(-1),placed);
    assert.equal(f.ctx.simulationProgress.budget,5e9-price);
    assert.equal(f.ctx.mapHint.textContent,stopLimit);assert.equal(f.ctx.modeHint.textContent,stopLimit);
    assert.deepEqual(f.announced.slice(start),[['inspector',stopLimit],['map',stopLimit]]);
    assert.deepEqual(f.calls,[['debit',price],['update']]);
    assert.equal(f.ctx.mode,'place-station');assert.strictEqual(f.ctx.document.activeElement,f.canvas);
});

test('ordinary layout refusal supersedes stale Stop budget guidance and protected modes stay unchanged',()=>{
    const f=placement({earlierStops:999,budget:price-.01,placeFirst:false});
    f.click(huaLamphong);assert.match(f.ctx.mapHint.textContent,/\$0\.01 short/);
    assert.equal(f.ctx.mapHint.dataset.stationBudgetRefusal,f.ctx.mapHint.textContent);
    const extra={type:'Feature',id:1200,geometry:{type:'Point',coordinates:[100.55,13.76]},properties:{id:1200,name:'Fixture',cost:price}};
    f.ctx.stations.features.push(extra);
    f.click(watMangkon);
    assert.equal(f.ctx.mapHint.dataset.stationBudgetRefusal,undefined);
    f.ctx.clearResolvedStationBudgetHint(price);
    assert.equal(f.ctx.mapHint.textContent,stopLimit);
    assert.deepEqual(f.calls,[]);
    for(const mode of ['RUSH_MODE','ARL_MODE']){
        const protectedFlow=placement({earlierStops:1000,placeFirst:false});
        const prior=protectedFlow.ctx.mapHint.textContent;
        protectedFlow.ctx[mode]=true;
        protectedFlow.click(huaLamphong);
        assert.equal(protectedFlow.ctx.modeHint.textContent,stopLimit);
        assert.equal(protectedFlow.ctx.mapHint.textContent,prior);
        assert.deepEqual(protectedFlow.calls,[]);
    }
});


test('accepted current ticks add the ordinary hidden Stop note once at the exact price',()=>{
    const f=placement({budget:price-.01,placeFirst:false});
    f.stationsOn(false);
    const prior=f.announced.length;
    const apply=(budget,revision=1)=>f.ctx.acceptBudgetTick({revision,simTime:25212,budget});
    apply(price-.01);apply(price,0);
    assert.equal(f.announced.length,prior);assert.equal(f.ctx.simulationProgress.budget,price-.01);
    apply(price);
    assert.ok(f.ctx.mapHint.textContent.endsWith(hiddenLayerNote));
    assert.equal(f.ctx.mapHint.textContent,f.ctx.modeHint.textContent);
    assert.deepEqual(f.announced.slice(prior).map(x=>x[0]),['inspector','map']);
    apply(price);apply(price+1);apply(price+10);
    assert.equal(f.announced.length,prior+2);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.ctx.mode,'place-station');assert.strictEqual(f.ctx.document.activeElement,f.canvas);
});

test('an ordinary hidden Stop funds crossing does not replace a specific or unrelated live status',()=>{
    for(const scenario of ['short','duplicate','cap','visible','detached','other-hud']){
        const f=placement({budget:price-.01,placeFirst:false,earlierStops:scenario==='cap'?1000:0});
        f.stationsOn(scenario==='visible');
        if(scenario==='short'||scenario==='cap')f.click(huaLamphong);
        if(scenario==='duplicate'){
            f.ctx.stations.features.push({id:211,geometry:{type:'Point',coordinates:huaLamphong},properties:{id:211}});
            f.click(huaLamphong);
        }
        if(scenario==='detached')f.ctx.mapHint.isConnected=false;
        const before=f.ctx.mapHint.textContent,count=f.announced.length;
        if(scenario==='other-hud'){
            f.ctx.simulationProgress.budget=price;
            f.ctx.updateProgressDisplay();
        }else f.ctx.acceptBudgetTick({revision:1,simTime:25212,budget:price});
        if(scenario==='short'){
            assert.ok(f.ctx.mapHint.textContent.endsWith(hiddenLayerNote));
            assert.equal(f.announced.length,count+2,'the original actual refusal recovery is still the only announcement');
        }else{
            assert.equal(f.ctx.mapHint.textContent,before,scenario);
            assert.equal(f.announced.length,count,scenario);
        }
        assert.deepEqual(f.calls,[]);
    }
});
