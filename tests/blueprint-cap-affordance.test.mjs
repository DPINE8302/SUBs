import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {QUOTE_FORMATTER,surveyCaption} from '../construction-quote.ts';
import {trackGuidance} from '../track-guidance.ts';
import {trackSpeedColor,formatDraftSpeed} from '../track-speed-style.ts';
import {normalizeLayout} from '../scenario-storage.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx');
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const code=ts.transpile([
    'let pendingDemandTap=null;',
    part('function turfDistance(','function updateDataSource('),
    part('const surveyWater=createWaterSurvey(', 'function currentLayout()'),
    part('function handleFinishLineClick(', 'function handleCancelDrawClick('),
    part('function clearStationHover(){','// --- INITIALIZATION ---'),
    part('function draftOptionsOpen(){','function showPanel('),
    part('    handlePicker.onchange=()=>{','    handleControls.querySelector<HTMLButtonElement>'),
    'globalThis.behavior={updateCostDisplay,onMapMouseMove,onMapClick,handleUndoPointClick,handleRedoPointClick,handleFinishLineClick};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const noop=()=>{},fc=features=>({type:'FeatureCollection',features});
function fixture(city,layout){
    const cam=new CityCamera(),profile=CITY_PROFILES[city],a=layout.stations[0].geometry.coordinates,b=layout.stations[2].geometry.coordinates;
    // Authored straight drafts between genuine packaged anchors, not measured physical alignments.
    const at=q=>q===499?b:q===0?a:[a[0]+(b[0]-a[0])*q/499,a[1]+(b[1]-a[1])*q/499];
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:'',value:''});return nodes.get(k);};
    const name=city==='bangkok'?'BKK':'NYC',water=JSON.parse(read('assets/cities/'+name+'/water.json'));
    const sources=new Map([['drawing-guide',{data:fc([])}],['stations',{data:fc(layout.stations)}],['lines',{setData(){}}]]);
    const effects=[],paid=[],survey=[],canvas={style:{}},handlePicker=get('[data-draft-handle]');
    const ctx={prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft,createWaterSurvey,QUOTE_FORMATTER,surveyCaption,trackGuidance,trackSpeedColor,formatDraftSpeed,
        NYC_MODE:city==='new-york',RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,nycWater:water,bkkWater:water,simulationRevision:8,simulationProgress:{budget:5e9},
        mode:'draw-track',mapGeneration:1,uiContainer:{dataset:{mapReady:'true'}},leftPanelMode:'construction',panelOpen:true,mapActions:null,drawingLinePoints:Array.from({length:499},(_,i)=>at(i)),moveDraftHandle:-1,
        draftUndo:[],draftRedo:[],buildMethod:'tbm',elevation:-12,trackCount:'parallel',hoveredStationId:null,
        constructionSurvey:{set:p=>survey.push(p),get:()=> 'unavailable'},stations:fc(layout.stations),stationsToggle:{checked:true},tracksToggle:{checked:true},lines:fc([]),SNAP_THRESHOLD:15,
        matchMedia:()=>({matches:true}),costDisplay:get('cost'),modeHint:get('inspectorStatus'),mapHint:get('visibleStatus'),
        mapPrice:get('mapPrice'),finishLineBtn:get('finish'),quickFinish:get('quick'),handlePicker,formatCurrency:String,
        document:{querySelector:get,activeElement:null},nextLineId:1,ROUTE_COLORS:['#11666a'],
        map:{getCanvas:()=>canvas,getSource:id=>sources.get(id),getLayer:id=>id==='lines-main'?{}:null,
            project:p=>cam.project(p),getFeatureState:()=>({hover:false}),setFeatureState:(f,v)=>effects.push(['hover',f.id,v.hover]),invalidateCapturedTap:noop},
        updateDataSource(id,data){effects.push([id]);if(sources.has(id))sources.get(id).data=data;else sources.set(id,{data});},
        payForConstruction:n=>paid.push(n),updateSimulationNetwork:(...args)=>effects.push(['network',...args]),
        setMode:m=>{ctx.mode=m;},updateDrawingUIState(){ctx.behavior.updateCostDisplay();}};
    vm.runInNewContext(code,ctx);
    cam.update(b,240000,profile.longitudeScale,0,0,390,740);
    const e=p=>({point:cam.project(p),lngLat:{lng:p[0],lat:p[1]}});
    return {b,extension:at(507),e,ctx,effects,paid,survey,sources,fx:ctx.behavior,handlePicker,
        status:()=>get('visibleStatus').textContent,price:()=>get('cost').dataset.quoteTotal,ready:()=>!get('quick').disabled,
        guide:()=>sources.get('drawing-guide').data,points:()=>ctx.drawingLinePoints.length};
}
for(const [city,layout,expected] of [['bangkok',blueCorridorLayout(),52942177],['new-york',nycCorridorLayout(),31244350]]){
    test(city+' does not advertise or draw a 501st point; valid Undo, Redo, Move and Finish remain live',()=>{
        const f=fixture(city,layout),{fx,ctx}=f,addLast=f.e(f.b),extension=f.e(f.extension);
        assert.ok(extension.point.x>=0&&extension.point.x<390&&extension.point.y>=0&&extension.point.y<740);
        fx.updateCostDisplay();
        assert.match(f.status(),/499 points placed.*add another point/);
        fx.onMapMouseMove(addLast);assert.equal(f.guide().type,'Feature');
        fx.onMapClick(addLast);
        assert.equal(f.points(),500);assert.equal(f.price(),String(expected));assert.equal(f.ready(),true);
        assert.match(f.status(),/500-point limit.*Finish/);assert.doesNotMatch(f.status(),/add another point/);
        assert.equal(ctx.modeHint.textContent,f.status());
        const before=ctx.drawingLinePoints,beforeReview=f.sources.get('drawing-line').data.features[0].geometry.coordinates;
        const oldRequests=f.survey.length;
        fx.onMapMouseMove(extension);assert.equal(f.guide().features.length,0);
        fx.onMapClick(extension);
        assert.equal(f.survey.length,oldRequests);assert.strictEqual(ctx.drawingLinePoints,before);
        assert.equal(f.price(),String(expected));assert.equal(f.ready(),true);assert.deepEqual(f.paid,[]);
        fx.handleUndoPointClick();assert.equal(f.points(),499);assert.match(f.status(),/add another point/);
        fx.onMapMouseMove(addLast);assert.equal(f.guide().type,'Feature');
        fx.handleRedoPointClick();assert.strictEqual(ctx.drawingLinePoints,before);
        fx.onMapMouseMove(extension);assert.equal(f.guide().features.length,0);
        assert.match(f.status(),/500-point limit/);
        f.handlePicker.value='499';f.handlePicker.onchange();
        assert.equal(ctx.document.querySelector('[data-draft-remove-handle]').hidden,true);
        assert.match(f.status(),/Tap the new position for handle 500/);assert.equal(f.price(),String(expected));
        fx.onMapMouseMove(extension);assert.equal(f.guide().features.length,0);
        fx.onMapClick(extension);
        assert.equal(f.points(),500);assert.equal(ctx.moveDraftHandle,-1);
        assert.deepEqual(Array.from(ctx.drawingLinePoints.at(-1)),f.extension);
        assert.match(f.status(),/500-point limit/);assert.notEqual(f.price(),String(expected));assert.deepEqual(f.paid,[]);
        fx.handleUndoPointClick();assert.strictEqual(ctx.drawingLinePoints,before);assert.equal(f.price(),String(expected));
        ctx.simulationProgress.budget=0;fx.updateCostDisplay();
        assert.match(f.status(),/exceeds your balance.*500-point limit/);assert.equal(f.ready(),false);
        fx.handleFinishLineClick();assert.deepEqual(f.paid,[]);assert.equal(ctx.lines.features.length,0);
        ctx.simulationProgress.budget=5e9;fx.updateCostDisplay();
        fx.handleFinishLineClick();assert.deepEqual(f.paid,[expected]);assert.equal(ctx.lines.features.length,1);
        assert.deepEqual(ctx.lines.features[0].geometry.coordinates,beforeReview);
        assert.equal(ctx.mode,'none');assert.deepEqual(f.effects.filter(x=>x[0]==='network'),[['network',true,true]]);
    });
}


const plain=x=>JSON.parse(JSON.stringify(x));
const layoutCapHint='Layout limit reached. Remove a station or track before building.';
function atSavedCap(layout,number){
    const [lng,lat]=layout.stations[0].geometry.coordinates;
    for(let i=layout.stations.length;i<number;i++){
        const id=i+1,coordinates=[lng+.16+(i%40)*.001,lat+.16+Math.floor(i/40)*.001];
        layout.stations.push({type:'Feature',id,geometry:{type:'Point',coordinates},properties:{id,name:'Fixture station '+id,cost:25_000_000}});
    }
    assert.equal(normalizeLayout({lines:[],stations:layout.stations}).stations.length,number);
    return layout;
}
for(const [city,make] of [['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]])test(city+' Track Finish explains the saved layout cap without losing the quote or draft',()=>{
    const length=1000,f=fixture(city,atSavedCap(make(),length)),control=fixture(city,atSavedCap(make(),length-1));
    const prepare=f=>{
        f.ctx.drawingLinePoints=[f.ctx.stations.features[0].geometry.coordinates];
        f.fx.onMapClick(f.e(f.b));assert.equal(f.points(),2);
    };
    prepare(f);prepare(control);
    const draft=f.ctx.drawingLinePoints,unchangedGeometry=plain(draft),owed=Number(f.price());
    assert.ok(owed>0);assert.equal(owed,Number(control.price()));assert.deepEqual(plain(control.ctx.drawingLinePoints),unchangedGeometry);
    assert.equal(f.ready(),false);assert.equal(f.ctx.finishLineBtn.disabled,true);
    assert.equal(f.status(),layoutCapHint);assert.equal(f.ctx.modeHint.textContent,layoutCapHint);
    assert.doesNotMatch(f.status(),/Finish to build|500-point/);
    const effects=f.effects.slice(),surveys=f.survey.length;
    f.fx.handleFinishLineClick();assert.deepEqual(f.paid,[]);assert.deepEqual(f.effects,effects);
    assert.equal(f.survey.length,surveys);assert.strictEqual(f.ctx.drawingLinePoints,draft);
    assert.equal(f.status(),layoutCapHint);assert.equal(f.price(),String(owed));
    f.ctx.simulationProgress.budget=0;f.fx.updateCostDisplay();
    assert.ok(f.status().startsWith(layoutCapHint));assert.match(f.status(),/quote exceeds your balance/);
    f.fx.handleFinishLineClick();assert.match(f.status(),/quote exceeds your balance/);assert.deepEqual(f.paid,[]);
    f.ctx.simulationProgress.budget=5e9;
    f.fx.handleUndoPointClick();assert.ok(f.status().startsWith(layoutCapHint));assert.match(f.status(),/Tap two or more/);
    f.fx.handleRedoPointClick();assert.strictEqual(f.ctx.drawingLinePoints,draft);assert.equal(f.price(),String(owed));
    // A real existing Remove action frees one legitimate layout record. A resumed render
    // of the same raw draft should be eligible without requiring a fresh drawing.
    const extra=f.ctx.stations.features.at(-1),layers=f.ctx.map.getLayer;
    f.ctx.mode='delete';
    f.ctx.map.getLayer=id=>id==='stations-points'?{}:layers(id);
    f.ctx.map.queryRenderedFeatures=()=>[{source:'stations',properties:{id:extra.id}}];
    f.fx.onMapClick(f.e(extra.geometry.coordinates));
    assert.equal(f.ctx.stations.features.length,length-1);assert.deepEqual(f.paid,[]);
    f.ctx.mode='draw-track';f.fx.updateCostDisplay();
    assert.equal(f.ready(),true);assert.equal(f.ctx.finishLineBtn.disabled,false);
    assert.match(f.status(),/Finish to build/);assert.doesNotMatch(f.status(),/Layout limit/);
    assert.strictEqual(f.ctx.drawingLinePoints,draft);assert.equal(f.price(),String(owed));
    assert.equal(control.ready(),true);
    f.fx.handleFinishLineClick();control.fx.handleFinishLineClick();
    assert.deepEqual(f.paid,[owed]);assert.deepEqual(control.paid,[owed]);
    assert.equal(f.ctx.lines.features.length,1);assert.equal(control.ctx.lines.features.length,1);
    assert.deepEqual(plain(f.ctx.lines.features),plain(control.ctx.lines.features));
});
test('protected modes retain their existing hard layout guard and do not adopt ordinary Track availability',()=>{
    for(const mode of ['RUSH_MODE','ARL_MODE']){
        const f=fixture('bangkok',atSavedCap(blueCorridorLayout(),1000));f.ctx[mode]=true;
        f.ctx.drawingLinePoints=[f.ctx.stations.features[0].geometry.coordinates];
        f.fx.onMapClick(f.e(f.b));assert.equal(f.points(),2);
        assert.equal(f.ready(),true);assert.match(f.status(),/Finish to build/);
        f.fx.handleFinishLineClick();assert.deepEqual(f.paid,[]);
        assert.equal(f.ctx.modeHint.textContent,'Layout limit reached. Remove something before building.');
        assert.match(f.status(),/Finish to build/);
    }
});
