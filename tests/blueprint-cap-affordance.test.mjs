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
import {connectedStopCount} from '../shared-service.ts';
import {indexTrackStops} from '../rail-stop-index.ts';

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
    part('function serviceStopIndex(){','function serviceStopPattern('),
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
    const ctx={completeFirstManualTrack(){},prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft,createWaterSurvey,indexTrackStops,connectedStopCount,QUOTE_FORMATTER,surveyCaption,trackGuidance,trackSpeedColor,formatDraftSpeed,
        NYC_MODE:city==='new-york',RUSH_MODE:false,rushResetErased:false,ARL_MODE:false,CAREER_MODE:false,pendingCareerTrack:undefined,simulationWorker:undefined,nycWater:water,bkkWater:water,simulationRevision:8,simulationProgress:{budget:5e9},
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

const loopNote='Same stop at both ends. Trains turn back, not loop. Removing the last point may cost less.';
function testLoopLayout(coords){
    return {lines:[],stations:coords.map((coordinates,i)=>({type:'Feature',id:i+1,
        geometry:{type:'Point',coordinates},properties:{id:i+1,name:'Audit '+ 'ABCD'[i],cost:25_000_000}}))};
}
function drawLoop(f,points){
    f.ctx.drawingLinePoints=[];
    for(const point of points)f.fx.onMapClick(f.e(point));
    f.fx.updateCostDisplay();
    assert.deepEqual(plain(f.ctx.drawingLinePoints),points);
}
for(const [city,box,closedQuote,openQuote] of [
    ['bangkok',[[100.525,13.753],[100.531,13.753],[100.531,13.759],[100.525,13.759]],71967898,53714139],
    ['new-york',[[-73.9949,40.7394],[-73.9909,40.7394],[-73.9909,40.7434],[-73.9949,40.7434]],42778608,30609436],
])test(`${city} valid closed Track explains that service turns back without changing a quote or Finish`,()=>{
    const loop=[...box,box[0]],f=fixture(city,testLoopLayout(box));
    drawLoop(f,loop);
    const current=Number(f.price());
    assert.equal(current,closedQuote);
    assert.equal(f.ready(),true);
    assert.ok(f.status().endsWith(loopNote));
    assert.equal(f.ctx.modeHint.textContent,f.status());
    assert.deepEqual(f.paid,[]);
    const editor=f.ctx.drawingLinePoints;
    f.fx.updateCostDisplay();assert.strictEqual(f.ctx.drawingLinePoints,editor);assert.equal(Number(f.price()),current);
    f.fx.handleUndoPointClick();
    assert.equal(Number(f.price()),openQuote);assert.doesNotMatch(f.status(),/Same stop at both ends/);
    f.fx.handleRedoPointClick();assert.equal(Number(f.price()),current);assert.ok(f.status().endsWith(loopNote));

    const oldScene=f.ctx.map,source=oldScene.getSource;
    f.ctx.map={...oldScene,getSource:id=>id==='stations'?undefined:source(id)};
    f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Same stop at both ends/);
    assert.equal(f.ready(),true);assert.equal(Number(f.price()),current);
    f.ctx.map={...oldScene,getSource:id=>source(id)};f.fx.updateCostDisplay();assert.ok(f.status().endsWith(loopNote));

    // Same physical anchor aliases cannot displace the Worker's first named ID.
    const alias=structuredClone(f.ctx.stations.features[0]);alias.id=alias.properties.id=15;alias.properties.name='Later alias';
    f.ctx.stations.features.unshift(alias);f.ctx.simulationRevision++;
    f.fx.updateCostDisplay();assert.ok(f.status().endsWith(loopNote));
    const owner=f.ctx.stations.features.find(s=>s.id===1);owner.properties.name='';
    f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Same stop at both ends/);
    owner.properties.name='Original anchor';
    f.fx.updateCostDisplay();assert.ok(f.status().endsWith(loopNote));
    for(const flag of ['CAREER_MODE','RUSH_MODE','ARL_MODE']){
        f.ctx[flag]=true;f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Same stop at both ends/);
        assert.equal(Number(f.price()),current);assert.equal(f.ready(),true);f.ctx[flag]=false;
    }
    f.fx.updateCostDisplay();assert.ok(f.status().endsWith(loopNote));
    assert.equal(Number(f.price()),current);
    f.fx.handleFinishLineClick();assert.deepEqual(f.paid,[current]);
    assert.deepEqual(plain(f.ctx.lines.features[0].geometry.coordinates),loop);
    assert.deepEqual(f.effects.filter(x=>x[0]==='network'),[['network',true,true]]);

    for(const handles of [[...box,[box[0][0]+.0005,box[0][1]-.0005]],[...box.slice(0,3),box[0],box[3]]]){
        const candidate=fixture(city,testLoopLayout(box));drawLoop(candidate,handles);
        assert.equal(candidate.ready(),true);assert.doesNotMatch(candidate.status(),/Same stop at both ends/);
    }
});

test('a closed shape without a current named start or without a distinct second stop gets no rail-service claim',()=>{
    const points=[[100.525,13.753],[100.531,13.753],[100.531,13.759],[100.525,13.759]],loop=[...points,points[0]];
    for(const gone of ['endpoint','other stops']){
        const f=fixture('bangkok',testLoopLayout(points));drawLoop(f,loop);
        // Keep the old Renderer source present; use only the current model, not its stale data.
        f.ctx.stations.features=f.ctx.stations.features.filter(s=>gone==='endpoint'?s.id!==1:s.id===1);
        f.ctx.simulationRevision++;
        f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Same stop at both ends/);
        assert.equal(f.ready(),true);
    }
});


for(const [city,make] of [['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]])
test(city+' paid Track gives exact ready zero/one-stop guidance without blocking Finish or changing its price',()=>{
    const layout=make(),[a,b]=layout.stations.map(stop=>stop.geometry.coordinates);
    const aNear=[a[0],a[1]-.0008],bNear=[b[0],b[1]-.0008];
    for(const [count,points] of [[0,[aNear,bNear]],[1,[a,bNear]],[2,[a,b]],[2,[aNear,a,b]]]){
        const f=fixture(city,make());
        drawLoop(f,points);
        const amount=Number(f.price()),note=f.status();
        assert.ok(amount>0);assert.equal(f.ready(),true);assert.equal(f.ctx.finishLineBtn.disabled,false);
        assert.match(note,/Finish to build/);
        assert.equal(f.ctx.modeHint.textContent,note);
        if(count<2)assert.match(note,count?/one stop.*Trains need two stops on this track/:/no stops.*Trains need two stops on this track/);
        else assert.doesNotMatch(note,/Trains need two stops/);
        if(count===1){
            // An imported duplicate platform at the same exact vertex is still only one call.
            const later=structuredClone(f.ctx.stations.features[0]);later.id=later.properties.id=100;
            f.ctx.stations.features.push(later);f.ctx.simulationRevision++;
            f.fx.updateCostDisplay();assert.equal(f.status(),note);
            const prior=f.ctx.map;
            f.ctx.map={...prior,getSource:id=>id==='stations'?undefined:prior.getSource(id)};
            f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Trains need two stops/);
            f.ctx.map=prior;
            f.ctx.moveDraftHandle=1;f.fx.updateCostDisplay();assert.match(f.status(),/Tap the new position/);
            assert.doesNotMatch(f.status(),/Trains need two stops/);
            f.ctx.moveDraftHandle=-1;
            const get=f.ctx.constructionSurvey.get;
            f.ctx.constructionSurvey.get=()=> 'pending';
            f.fx.updateCostDisplay();assert.equal(f.ready(),false);assert.doesNotMatch(f.status(),/Trains need two stops/);
            f.ctx.constructionSurvey.get=get;
            f.ctx.simulationProgress.budget=0;f.fx.updateCostDisplay();
            assert.equal(f.ready(),false);assert.match(f.status(),/exceeds your balance/);
            assert.doesNotMatch(f.status(),/Trains need two stops/);
            f.ctx.simulationProgress.budget=5e9;
            const currentStations=f.ctx.stations.features;
            f.ctx.stations.features=atSavedCap(make(),1000).stations;f.ctx.simulationRevision++;
            f.fx.updateCostDisplay();assert.equal(f.status(),layoutCapHint);assert.equal(f.ready(),false);
            f.ctx.stations.features=currentStations;f.ctx.simulationRevision++;
            for(const mode of ['CAREER_MODE','RUSH_MODE','ARL_MODE']){
                f.ctx[mode]=true;f.fx.updateCostDisplay();assert.doesNotMatch(f.status(),/Trains need two stops/);f.ctx[mode]=false;
            }
            f.fx.updateCostDisplay();assert.equal(f.status(),note);
        }
        assert.equal(f.ready(),true);assert.equal(Number(f.price()),amount);
        assert.deepEqual(f.paid,[]);
        f.fx.handleFinishLineClick();
        assert.deepEqual(f.paid,[amount]);assert.deepEqual(f.effects.filter(x=>x[0]==='network'),[['network',true,true]]);
        assert.equal(connectedStopCount(f.ctx.stations.features,f.ctx.lines.features[0]),count);
    }
});

test('a payable current Rush Track explains the conditional restart without changing quote or eligibility',()=>{
    const note=' During an attempt, Finish restarts Rush Hour at 07:00, even if paused.';
    for(const state of ['setup','running','paused','result','sandbox','historical','short','pending','blocked water','capped','missing worker','loading map','retired lines']){
        const board=blueCorridorLayout();
        const f=fixture('bangkok',state==='capped'?atSavedCap(board,1000):board);
        f.ctx.drawingLinePoints=[board.stations[0].geometry.coordinates,board.stations[2].geometry.coordinates];
        f.ctx.RUSH_MODE=state!=='sandbox'&&state!=='historical';f.ctx.ARL_MODE=state==='historical';
        f.ctx.rushStarted=['running','paused','result'].includes(state);
        f.ctx.isPlaying=state==='running';f.ctx.rushState={done:state==='result'};
        f.ctx.simulationWorker=state==='missing worker'?undefined:{postMessage(){assert.fail('quote must not send a message');}};
        if(state==='short')f.ctx.simulationProgress.budget=0;
        if(state==='pending')f.ctx.constructionSurvey.get=()=> 'pending';
        if(state==='blocked water'){
            f.ctx.drawingLinePoints=[[100.496,13.747],[100.574,13.746]];
            f.ctx.buildMethod='cut-and-cover';f.ctx.elevation=0;
        }
        if(state==='loading map')f.ctx.uiContainer.dataset.mapReady='false';
        if(state==='retired lines')f.sources.delete('lines');
        f.fx.updateCostDisplay();
        const expected=['setup','running','paused','result'].includes(state);
        assert.equal(f.status().includes(note),expected,state);
        assert.equal(f.ctx.modeHint.textContent,f.status(),state);
        assert.deepEqual(f.paid,[],state);
        assert.equal(f.effects.filter(e=>e[0]==='network').length,0,state);
        if(expected)assert.ok(Number(f.price())>0&&f.ready(),state);
        if(['short','pending','blocked water'].includes(state))assert.equal(f.ready(),false,state);
    }
});
