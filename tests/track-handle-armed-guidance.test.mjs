import {connectedTrackCount,serviceObjective} from '../first-service.ts';
import {connectedStopCount} from '../shared-service.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {trackGuidance} from '../track-guidance.ts';
import {surveyCaption,QUOTE_FORMATTER} from '../construction-quote.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {CityCamera,DEG_M} from '../city-camera.ts';
import * as style from '../track-speed-style.ts';
import * as elev from '../track-elevation.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
const file=name=>new URL('../'+name,import.meta.url);
const source=readFileSync(file('index.tsx'),'utf8');
const part=(a,b,after=0)=>{const i=source.indexOf(a,after),j=source.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return source.slice(i,j);};
const app=ts.transpile([
   'let suppressSave=false,ordinaryResetComplete=false;let buildMethod="cut-and-cover",elevation=0,trackCount="parallel",mode="draw-track",leftPanelMode="construction",panelOpen=false,simulationRevision=4;',
   'let mapActions,mapHint,mapPrice,quickFinish,quickUndo,costDisplay,moveDraftHandle=-1,hoveredStationId=null,drawingLinePoints=[],draftUndo=[],draftRedo=[];',
   'let selectedLineId=null,mapRidership=false,cohortOverlayActive=false,tracksToggle,stationsToggle,trainsToggle,depthToggle,speedToggle,demandToggle,buildingsToggle;',
   part('function turfDistance(', '// --- LOGIC ---'),
   part('const surveyWater=createWaterSurvey(', 'function currentLayout()'),
   part('function startNycConstructionSurvey()', 'function watchNycBuildingViewport('),
   part('function updateDrawingUIState(', '// --- UI EVENT HANDLERS ---'),
   part('function draftOptionsOpen()', 'function selectStationForInspection('),
   part('function dismissInspector()', 'function renderStationDetails('),
   part('function renderMapActions()', 'function setLeftPanelMode('),
   part('function practicePinsAreDecorative(', 'function togglePracticeSites('),
    'const practiceMarkers=[];',
   part('function setMode(', 'function handleFinishLineClick('),
   part('function refreshDraftEditor(', 'function handleCancelDrawClick('),
   part('function updateRidershipVisibility()', 'function addPlaybackControls('),
   part('function clearStationHover()', '// --- INITIALIZATION ---'),
   part('function escapeHtml(', 'function changeFleet('),
   part('    function createToggle(', '    attachNetworkPrint(rightPanel'),
   part('    const handleControls=document.createElement(', '    // Scenario Management section'),
   part("    document.addEventListener('keydown', event => {", '\n}\n\nfunction setupMapLayers', source.indexOf('    renderJourneyPlannerPanel(); // Initial render')),
   'renderMapActions();updateDrawingUIState();',
   'globalThis.p={nativeClick:onMapClick,seekAlignment,placedQuote,dismissInspector,setMode,click(lngLat){onMapClick({point:map.project(lngLat),lngLat:{lng:lngLat[0],lat:lngLat[1]}});},hover(lngLat){onMapMouseMove({point:map.project(lngLat),lngLat:{lng:lngLat[0],lat:lngLat[1]}});},undo:handleUndoPointClick,controls(){return {mapActions,mapHint,mapPrice,costDisplay,handlePicker,quickFinish,method:buildMethod,elevation,mode,panelOpen};},draft(){return {drawingLinePoints,draftUndo,draftRedo,moveDraftHandle};}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function fixture(city='bangkok'){
 const noop=()=>{},items=new Map(),writes=[],reads=[],hoverStates=new Map(),sourceOwners=new Map(),balance=5e9,listeners=new Map();let discarded=0;
 const baseline=city==='bangkok'?blueCorridorLayout():nycCorridorLayout(),layers=new Map(),sources=new Map([['lines',{type:'FeatureCollection',features:baseline.lines}],['stations',{type:'FeatureCollection',features:baseline.stations}]]);
 let focus=null;
 class Option{constructor(text,value){this.text=text;this.value=value;}}
 class Node{
    constructor(tag){this.tag=tag;}
    dataset={};attrs={};style={};children=[];options=[];hidden=false;isConnected=true;value='';scrollTop=0;fields=new Map();classList={toggle(){},add(){}};
    set innerHTML(value){this.sourceHTML=value;this.parse(value);}
    get innerHTML(){return this.sourceHTML??'';}
    parse(value){
      for(const match of value.matchAll(/<([a-z]+)\s+([^>]+)>/g)){
          const node=new Node(match[1]),attrs=match[2];
          for(const attr of attrs.matchAll(/([a-z][\w-]*)(?:="([^"]*)")?/g)){
            const [,k,v]=attr;if(k==='id'){node.id=v;items.set(v,node);}if(k==='value'||k==='min'||k==='max')node[k]=v;
            node.attrs[k]=v??'';if(k==='hidden')node.hidden=true;
            if(k.startsWith('data-')){const key=k.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase());node.dataset[key]=v??'';}
          }
          if(node.id==='draft-handle-picker'){node.options=[new Option('Add point','-1')];node.value='-1';}
          this.children.push(node);
          if(!this.fields.has(node.tag))this.fields.set(node.tag,node);
          for(const k of Object.keys(node.attrs))if(k.startsWith('data-'))this.fields.set('['+k+']',node);
        }
    }
    insertAdjacentHTML(_where,value){this.parse(value);}
    appendChild(node){this.append(node);}
    append(...nodes){for(const node of nodes){this.children.push(node);if(node.id)items.set(node.id,node);}}
    querySelector(k){return this.fields.get(k)??this.children.map(n=>n.querySelector?.(k)).find(Boolean)??null;}
    closest(k){return (this.tag==='select'||this.tag==='input')&&k.includes(this.tag)?this:null;}
    querySelectorAll(k){return [...this.children.filter(n=>(k==='[data-elevation-step]'&&'elevationStep'in n.dataset)),...this.children.flatMap(n=>n.querySelectorAll?.(k)??[])];}
    setAttribute(k,v){this.attrs[k]=String(v);}getAttribute(k){return this.attrs[k]??null;}removeAttribute(k){delete this.attrs[k];}
    contains(n){return n===this||this.children.some(c=>c.contains?.(n));}
    getBoundingClientRect(){return this.tag==='options'?{top:82}:{top:24};}
    replaceChildren(...opts){this.options=opts;if(!opts.some(o=>o.value===this.value))this.value=opts[0]?.value;}
    dispatchEvent(e){if(e.type==='input')this.oninput?.({target:this});}
    focus(opts){focus=this;this.focusOptions=opts;}
 }
 const uiContainer=new Node('root'),constructionPanel=new Node('construction-panel'),constructionOptions=new Node('options'),rightPanel=new Node('layers'),canvas=new Node('map');
 constructionPanel.append(constructionOptions);items.set('construction-options',constructionOptions);
 const document={addEventListener:(k,fn)=>listeners.set(k,fn),createElement:tag=>new Node(tag),getElementById:id=>items.get(id),get activeElement(){return focus;},querySelector:q=>q.startsWith('#')?items.get(q.slice(1)):constructionOptions.querySelector(q)};
 const camera=new CityCamera();camera.update([100.499,13.745],30000,.97,0,0,390,740);
 const ctx={connectedTrackCount,serviceObjective,isPlaying:false,connectedStopCount,surveyWorker:undefined,...style,...elev,prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft,createWaterSurvey,trackGuidance,surveyCaption,QUOTE_FORMATTER,SERVICE_SPEED,SNAP_THRESHOLD:15,Option,Event,
     NYC_MODE:city==='new-york',ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,
     bkkWater:JSON.parse(readFileSync(file('assets/cities/BKK/water.json'))),nycWater:JSON.parse(readFileSync(file('assets/cities/NYC/water.json'))),
     nycSurveyStarted:true,constructionSurvey:{get:()=> 'unavailable',set:noop},simulationProgress:{budget:balance},lines:sources.get('lines'),stations:sources.get('stations'),
     map:{setFeatureState(t,state){if(t.source==='stations'&&'hover' in state)hoverStates.set(t.id,state.hover);},project:q=>camera.project(q),getCanvas:()=>canvas,getSource(id){if(!sourceOwners.has(id))sourceOwners.set(id,{setData(data){sources.set(id,data);writes.push(id);}});return sourceOwners.get(id);},getLayer:id=>layers.get(id)??{id},setLayoutProperty(id,k,v){layers.set(id,{id,layout:{[k]:v}});},queryRenderedFeatures(point,opts){reads.push(opts);return [baseline.lines[0]];}},
     document,constructionPanel,constructionOptions,leftPanelContainer:constructionPanel,uiContainer,rightPanel,trackLegend:new Node('legend'),
     stationService:null,routeDetailsPanel:null,constructionBtn:null,mapActions:null,modeHint:new Node('hint'),finishLineBtn:new Node('finish'),undoPointBtn:new Node('undo'),finder:null,blueCorridorCard:null,
     Element:Node,manualSaveKey:()=>false,buildTrackBtn:new Node('track'),buildStationBtn:new Node('stop'),deleteBtn:new Node('delete'),
     blueprintMemory:new class extends BlueprintMemory{discard(){discarded++;super.discard();}},
     renderBlueprintMemory:noop,stationPlacementHint:()=>'',formatCurrency:n=>'$'+n,watchInspector:noop,closeMapLayers:noop,showPanel:noop,
     visibleLayerControl:node=>node.isConnected&&!node.hidden,getComputedStyle:()=>({visibility:'visible'}),
     handleFinishLineClick(){throw Error('QA must not build');},matchMedia:()=>({matches:false})};
 vm.runInNewContext(app,ctx);const p=ctx.p;
 return {p,ctx,camera,items,sources,layers,writes,reads,hoverStates,document,balance,constructionOptions,replaceMarkerSource(){sourceOwners.delete('blueprint-armed-handle');},
     method(id){const radio=items.get('method-'+id);radio.checked=true;radio.onchange();},
     escape(target){const event={key:'Escape',target,preventDefault(){this.defaultPrevented=true;}};listeners.get('keydown')(event);return event.defaultPrevented;},
     get discarded(){return discarded;},canvas,
     step(n){const node=constructionOptions.querySelectorAll('[data-elevation-step]').find(x=>Number(x.dataset.elevationStep)===n);assert.ok(node);node.onclick();},
     setLayer(name,shown){const item=items.get('layer-'+name);item.checked=shown;item.onchange();},
     choose(number){const {handlePicker}=p.controls();assert.ok(handlePicker.options.some(o=>o.value===String(number)));handlePicker.value=String(number);handlePicker.onchange();}};
}

const first=[100.49,13.744],bend=[100.505,13.744],end=[100.505,13.747067],moved=[100.505,13.7472];
test('an armed handle keeps its real instruction through method and grade quotes, and Undo/Redo do not rearm it',()=>{
    const f=fixture(),p=f.p;for(const pt of [first,bend,end])p.click(pt);
    const opts=p.controls().mapActions.querySelector('[data-map-options]');opts.onclick();
    assert.strictEqual(f.document.activeElement,f.constructionOptions);
    const quote=()=>p.controls().costDisplay.dataset.quoteTotal;
    const ready=()=>p.controls().quickFinish.disabled===false;
    const marker=()=>f.sources.get('blueprint-armed-handle').features;
    const isArmed=n=>{
        assert.equal(p.draft().moveDraftHandle,n-1);
        assert.equal(p.controls().handlePicker.value,String(n-1));
        assert.match(f.ctx.modeHint.textContent,new RegExp('Tap the new position for handle '+n+'\\.'));
        assert.equal(p.controls().mapHint.textContent,f.ctx.modeHint.textContent);
        assert.equal(marker().length,1);
        assert.deepEqual(JSON.parse(JSON.stringify(marker()[0].geometry)),{type:'Point',coordinates:p.draft().drawingLinePoints[n-1]});
    };
    f.choose(2);isArmed(3);
    assert.equal(quote(),'');assert.equal(ready(),false);
    assert.match(p.controls().mapHint.textContent,/Water crossing blocked/);
    const draft=p.draft();f.method('tbm');isArmed(3);assert.equal(ready(),true);
    assert.doesNotMatch(p.controls().mapHint.textContent,/add another point/);
    const originalQuote=quote();assert.ok(Number(originalQuote)>0);
    f.step(-1);isArmed(3);f.step(1);isArmed(3);assert.equal(quote(),originalQuote);
    assert.strictEqual(p.draft().drawingLinePoints,draft.drawingLinePoints);assert.strictEqual(p.draft().draftUndo,draft.draftUndo);
    f.method('cut-and-cover');isArmed(3);assert.match(p.controls().mapHint.textContent,/Water crossing blocked/);assert.equal(ready(),false);
    f.method('tbm');isArmed(3);assert.equal(quote(),originalQuote);
    f.choose(-1);assert.match(p.controls().mapHint.textContent,/add another point/);assert.equal(quote(),originalQuote);assert.equal(marker().length,0);
    f.choose(2);isArmed(3);p.click(moved);const movedQuote=quote();assert.notEqual(movedQuote,originalQuote);
    assert.equal(p.draft().moveDraftHandle,-1);assert.match(p.controls().mapHint.textContent,/add another point/);assert.equal(marker().length,0);
    f.choose(1);isArmed(2);p.undo();assert.equal(p.draft().moveDraftHandle,-1);assert.equal(quote(),originalQuote);assert.equal(marker().length,0);
    f.choose(0);isArmed(1);f.constructionOptions.querySelector('[data-draft-redo]').onclick();
    assert.equal(p.draft().moveDraftHandle,-1);assert.equal(quote(),movedQuote);assert.equal(marker().length,0);
    assert.match(p.controls().mapHint.textContent,/add another point/);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);assert.equal(f.sources.get('lines').features.length,1);
});

test('Escape closes Options before dropping an armed draft; explicit second Escape clears its guidance and history',()=>{
    const f=fixture(),p=f.p;for(const pt of [first,bend,end])p.click(pt);
    const opts=p.controls().mapActions.querySelector('[data-map-options]');opts.onclick();f.method('viaduct');f.choose(2);
    const picker=p.controls().handlePicker,prior=p.draft().drawingLinePoints,quoted=p.controls().costDisplay.dataset.quoteTotal;
    picker.focus();assert.equal(f.escape(picker),true);
    assert.strictEqual(f.document.activeElement,opts);assert.equal(opts.attrs['aria-expanded'],'false');
    assert.strictEqual(p.draft().drawingLinePoints,prior);assert.equal(p.draft().moveDraftHandle,2);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quoted);
    assert.match(p.controls().mapHint.textContent,/Tap the new position for handle 3/);
    assert.equal(f.sources.get('blueprint-armed-handle').features.length,1);
    assert.equal(f.escape(opts),true);assert.strictEqual(f.document.activeElement,f.canvas);
    assert.equal(p.controls().mode,'none');assert.equal(p.draft().moveDraftHandle,-1);assert.equal(p.draft().drawingLinePoints.length,0);
    assert.equal(p.draft().draftUndo.length,0);assert.equal(p.draft().draftRedo.length,0);assert.equal(f.discarded,1);
    assert.doesNotMatch(p.controls().mapHint.textContent,/handle 3/);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,undefined);assert.equal(f.ctx.simulationProgress.budget,f.balance);
    assert.equal(f.sources.get('blueprint-armed-handle').features.length,0);
});

test('parked draft markers are hidden in other workspaces and restored only on explicit Resume',()=>{
    const f=fixture(),p=f.p;for(const pt of [first,bend,end])p.click(pt);
    p.controls().mapActions.querySelector('[data-map-options]').onclick();f.method('tbm');f.choose(1);
    const marker=()=>f.sources.get('blueprint-armed-handle').features;
    const verify=raw=>assert.deepEqual(Array.from(marker(),hit=>Array.from(hit.geometry.coordinates)),[raw]);
    verify(bend);
    const quote=p.controls().costDisplay.dataset.quoteTotal,actual=JSON.stringify(p.draft());
    f.setLayer('track-speeds',true);verify(bend);assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    f.setLayer('track-speeds',false);verify(bend);assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    p.setMode('none','workspace');
    assert.equal(marker().length,0);assert.equal(f.ctx.blueprintMemory.summary.points,3);assert.equal(f.discarded,0);
    p.setMode('draw-track','resume');verify(bend);
    assert.equal(JSON.stringify(p.draft()),actual);assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    f.choose(2);verify(end);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);
    assert.equal(f.sources.get('lines').features.length,1);
});

test('arming Move clears the stale append guide immediately; Add point restores it on the next map motion',()=>{
    const f=fixture(),p=f.p;for(const pt of [first,bend,end])p.click(pt);
    p.controls().mapActions.querySelector('[data-map-options]').onclick();f.method('tbm');
    const untouched=JSON.stringify(p.draft()),quote=p.controls().costDisplay.dataset.quoteTotal;
    const guide=()=>JSON.parse(JSON.stringify(f.sources.get('drawing-guide')));
    const far=[100.4969,13.7471];
    p.hover(far);const append=guide();
    assert.deepEqual(append.geometry.coordinates,[end,far]);
    f.choose(0);
    assert.deepEqual(guide().features,[]);
    const writes=f.writes.filter(k=>k==='drawing-guide').length;
    p.hover(far);
    assert.equal(f.writes.filter(k=>k==='drawing-guide').length,writes);
    assert.deepEqual(guide().features,[]);
    f.choose(-1);
    assert.equal(f.writes.filter(k=>k==='drawing-guide').length,writes);
    assert.deepEqual(guide().features,[]);
    p.hover(far);
    assert.deepEqual(guide(),append);
    assert.equal(JSON.stringify(p.draft()),untouched);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);
});

test('with Move active the append guide stays absent while real station hover, snapping, and the one-shot move still work',()=>{
    const f=fixture(),p=f.p;for(const pt of [first,bend,end])p.click(pt);
    p.controls().mapActions.querySelector('[data-map-options]').onclick();f.method('tbm');
    const samYot=f.sources.get('stations').features.find(s=>s.properties.name.includes('Sam Yot'));
    assert.ok(samYot);
    const target=samYot.geometry.coordinates,near=[target[0]+.0001,target[1]+.00005];
    const quote=p.controls().costDisplay.dataset.quoteTotal;
    f.choose(1);
    p.hover(near);
    assert.equal(f.sources.get('drawing-guide').features?.length,0);
    assert.equal(f.hoverStates.get(samYot.id),true);
    assert.equal(f.canvas.style.cursor,'pointer');
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    p.click(near);
    assert.deepEqual(JSON.parse(JSON.stringify(p.draft().drawingLinePoints)),[first,target,end]);
    assert.equal(p.draft().moveDraftHandle,-1);
    assert.equal(f.sources.get('drawing-guide').features?.length,0);
    p.hover(near);
    assert.deepEqual(JSON.parse(JSON.stringify(f.sources.get('drawing-guide').geometry.coordinates)),[end,target]);
    p.undo();
    assert.deepEqual(JSON.parse(JSON.stringify(p.draft().drawingLinePoints)),[first,bend,end]);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);
    assert.equal(f.sources.get('lines').features.length,1);
});


// Exercise Simple's actual capture gate with the real editable-options callbacks and quote.
const rendererSource=readFileSync(file('schematic-map.ts'),'utf8');
const rendererPart=(a,b)=>{const i=rendererSource.indexOf(a),j=rendererSource.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return rendererSource.slice(i,j);};
const sourceCapture=ts.transpile([
    'class Capture{canvas=canvas;gesture=new Map();listeners=new Map();pickingPointer="";stationLabelTargets=[];moved=false;orbit=false;cancel=false;',
    'host={ownerDocument:{getElementById:()=>({dataset:{tool:tool()}})}};constructor(){this.listeners.set("click",[onClick]);',
    rendererPart("        this.canvas.addEventListener('pointerdown'","    onKeyboardPan?:()=>void;"),
    rendererPart('    invalidateCapturedTap(){','    private resetView(){'),
    'syncCamera(){}draw(){}moving(){}unproject(p){return camera.inverse(p);} }globalThis.capture=new Capture();',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function draftCapture(f,width,height,pointerType){
    const events=new Map(),frame={left:0,top:0,width,height};
    Object.assign(f.canvas,{addEventListener:(k,fn)=>events.set(k,fn),getBoundingClientRect:()=>frame,clientWidth:width,clientHeight:height,setPointerCapture(){}});
    f.camera.update([100.498,13.745],18000,.97,0,0,width,height);
    const context={camera:f.camera,canvas:f.canvas,tool:()=>f.p.controls().mode,onClick:f.p.nativeClick,stationLabelTarget:()=>undefined};
    vm.runInNewContext(sourceCapture,context);
    let invalidations=0;
    f.ctx.map.invalidateCapturedTap=()=>{invalidations++;context.capture.invalidateCapturedTap();};
    const pointer=(type,location)=>{
        const pt=f.camera.project(location);
        assert.ok(pt.x>0&&pt.x<width&&pt.y>0&&pt.y<height);
        events.get(type)({type,button:0,pointerType,pointerId:7,clientX:pt.x,clientY:pt.y});
    };
    return {down:point=>pointer('pointerdown',point),up:point=>pointer('pointerup',point),
        click(point){pointer('pointerdown',point);pointer('pointerup',point);},count:()=>invalidations};
}
const pressLocation=[100.4963,13.7468],freshLocation=[100.4982,13.7478],copy=v=>JSON.parse(JSON.stringify(v));
for(const [width,height,kind] of [[390,740,'touch'],[1120,680,'mouse']])test(`${kind}: successful Undo, Redo and Move never inherit an old captured append`,()=>{
    for(const action of ['Undo','Redo','Move','Add point']){
        const f=fixture(),p=f.p,press=draftCapture(f,width,height,kind);
        for(const point of [first,bend,end])press.click(point);
        p.controls().mapActions.querySelector('[data-map-options]').onclick();f.method('tbm');
        const undo=()=>p.controls().mapActions.querySelector('[data-map-undo]').onclick();
        const redo=()=>f.constructionOptions.querySelector('[data-draft-redo]').onclick();
        if(action==='Redo')undo();
        if(action==='Add point')f.choose(1);
        press.down(pressLocation);
        const count=press.count();
        if(action==='Undo')undo();else if(action==='Redo')redo();else f.choose(action==='Move'?1:-1);
        const middle=p.draft(),quote=p.controls().costDisplay.dataset.quoteTotal,focus=f.document.activeElement;
        const expected=action==='Undo'?[first,bend]:[first,bend,end];
        assert.deepEqual(copy(middle.drawingLinePoints),expected);
        if(action==='Undo'){assert.equal(quote,'47200415');assert.equal(middle.draftRedo.length,1);}
        else assert.equal(quote,'54724961');
        assert.equal(middle.moveDraftHandle,action==='Move'?1:-1);
        press.up(pressLocation);
        assert.strictEqual(p.draft().drawingLinePoints,middle.drawingLinePoints,action);
        assert.strictEqual(p.draft().draftUndo,middle.draftUndo,action);
        assert.strictEqual(p.draft().draftRedo,middle.draftRedo,action);
        assert.equal(p.draft().moveDraftHandle,middle.moveDraftHandle);
        assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
        assert.strictEqual(f.document.activeElement,focus);
        assert.equal(press.count(),count+1,action);
        if(action==='Move')assert.equal(f.sources.get('blueprint-armed-handle').features.length,1,'the intended one-shot remains ready');
        const fresh=f.camera.inverse(f.camera.project(freshLocation));
        press.click(freshLocation);
        assert.deepEqual(copy(p.draft().drawingLinePoints),action==='Move'?[first,fresh,end]:[...expected,fresh]);
        assert.equal(p.draft().moveDraftHandle,-1);assert.equal(f.sources.get('blueprint-armed-handle').features.length,0);
        assert.equal(f.ctx.simulationProgress.budget,f.balance);assert.equal(f.sources.get('lines').features.length,1);
    }
});

test('empty history and a reselect of the same armed handle leave a normal captured Build action eligible',()=>{
    const f=fixture(),p=f.p,press=draftCapture(f,390,740,'touch');
    press.down(first);p.controls().mapActions.querySelector('[data-map-undo]').onclick();
    f.constructionOptions.querySelector('[data-draft-redo]').onclick();assert.equal(press.count(),0);
    press.up(first);assert.deepEqual(copy(p.draft().drawingLinePoints),[first]);
    for(const point of [bend,end])press.click(point);
    p.controls().mapActions.querySelector('[data-map-options]').onclick();f.method('tbm');f.choose(1);
    press.down(pressLocation);const prior=press.count();f.choose(1);assert.equal(press.count(),prior);
    press.up(pressLocation);assert.deepEqual(copy(p.draft().drawingLinePoints),[first,pressLocation,end]);
    assert.equal(p.draft().moveDraftHandle,-1);assert.equal(f.ctx.simulationProgress.budget,f.balance);
});


function packedRepairControls(layout){
    const meters=(a,b)=>Math.hypot((a[0]-b[0])*Math.cos(a[1]*Math.PI/180),a[1]-b[1])*DEG_M;
    const path=layout.lines[0].geometry.coordinates,spaced=[path[0]];
    for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],parts=Math.max(1,Math.ceil(meters(a,b)/105));
        for(let j=1;j<=parts;j++){
            const p=j===parts?b:[a[0]+(b[0]-a[0])*j/parts,a[1]+(b[1]-a[1])*j/parts];
            if(meters(p,spaced.at(-1))>16)spaced.push(p);
        }
    }
    const base=spaced.slice(5,46),[a,b]=base;
    const at=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    return [a,at(.8),at(.32),...base.slice(1)];
}
function pressRemove(f,button,attrs={}){
    button.onclick({type:'click',isTrusted:true,detail:0,currentTarget:button,...attrs});
}

for(const [city,width,height,pointerType,expectedQuote,expectedSamples] of [
    ['bangkok',390,740,'touch',72932824,87],['new-york',1120,680,'mouse',97245355,54],
]){
    test(city+': explicit removal fixes one bad interior control after more edits than Undo can reach',()=>{
        const f=fixture(city),p=f.p,press=draftCapture(f,width,height,pointerType),profile=CITY_PROFILES[city];
        const controls=packedRepairControls(city==='bangkok'?blueCorridorLayout():nycCorridorLayout());
        assert.equal(controls.length,43);
        for(const geo of controls){
            f.camera.update(geo,370000,profile.longitudeScale,28,-17,width,height);
            press.click(geo);
        }
        const opts=p.controls().mapActions.querySelector('[data-map-options]'),remove=f.constructionOptions.querySelector('[data-draft-remove-handle]');
        opts.onclick();f.method('tbm');f.step(-1);
        const draft=p.draft(),snapshot=copy(draft.drawingLinePoints);
        assert.deepEqual(snapshot,controls);
        assert.equal(draft.draftUndo.length,32);
        assert.equal(p.controls().quickFinish.disabled,true);
        assert.match(p.controls().mapHint.textContent,/doubles back at handle 2/);
        assert.equal(p.controls().costDisplay.dataset.quoteTotal,'');
        assert.equal(remove.hidden,true);
        for(const endpoint of [0,snapshot.length-1]){
            f.choose(endpoint);assert.equal(remove.hidden,true);pressRemove(f,remove);
            assert.strictEqual(p.draft().drawingLinePoints,draft.drawingLinePoints);
        }

        f.choose(1);assert.equal(remove.hidden,false);assert.deepEqual(copy(f.sources.get('blueprint-armed-handle').features[0].geometry.coordinates),snapshot[1]);
        const placed=()=>p.controls().costDisplay.dataset.quoteTotal;
        const before=JSON.stringify([f.sources.get('lines'),f.sources.get('stations'),f.ctx.simulationProgress]);
        const picker=p.controls().handlePicker;
        remove.focus();
        const last=controls.at(-1),oldPress=f.camera.inverse({x:width*.54,y:height*.46});
        press.down(oldPress);
        const capture=press.count();pressRemove(f,remove);
        assert.equal(press.count(),capture+1);
        const stable=p.draft(),repaired=snapshot.filter((_,i)=>i!==1);
        assert.deepEqual(copy(stable.drawingLinePoints),repaired);
        assert.equal(stable.draftUndo.length,32);assert.strictEqual(stable.draftUndo.at(-1),draft.drawingLinePoints);
        assert.equal(stable.draftRedo.length,0);assert.equal(stable.moveDraftHandle,-1);
        assert.equal(remove.hidden,true);assert.equal(picker.value,'-1');
        assert.strictEqual(f.document.activeElement,picker);assert.deepEqual(copy(picker.focusOptions),{preventScroll:true});
        assert.equal(p.controls().quickFinish.disabled,false);assert.equal(placed(),String(expectedQuote));
        assert.equal(p.seekAlignment().coordinates.length,expectedSamples);
        assert.equal(f.sources.get('blueprint-armed-handle').features.length,0);
        press.up(oldPress);assert.strictEqual(p.draft().drawingLinePoints,stable.drawingLinePoints);assert.equal(placed(),String(expectedQuote));

        const undo=p.controls().mapActions.querySelector('[data-map-undo]');
        assert.equal(undo.disabled,false);undo.onclick();
        assert.deepEqual(copy(p.draft().drawingLinePoints),snapshot);assert.equal(p.controls().quickFinish.disabled,true);
        assert.match(p.controls().mapHint.textContent,/doubles back at handle 2/);assert.equal(placed(),'');
        const redo=f.constructionOptions.querySelector('[data-draft-redo]');assert.equal(redo.disabled,false);redo.onclick();
        assert.deepEqual(copy(p.draft().drawingLinePoints),repaired);assert.equal(placed(),String(expectedQuote));
        assert.equal(JSON.stringify([f.sources.get('lines'),f.sources.get('stations'),f.ctx.simulationProgress]),before);
        assert.equal(f.ctx.simulationProgress.budget,f.balance);

        const fresh=[last[0]+.0001,last[1]+.00012];press.click(fresh);
        assert.deepEqual(copy(p.draft().drawingLinePoints),[...repaired,fresh]);
        assert.equal(f.ctx.simulationProgress.budget,f.balance);
    });
}

test('interior draft Remove refuses a closed, parked or detached owner and never takes other focus',()=>{
    const f=fixture(),p=f.p,press=draftCapture(f,390,740,'touch');
    const open=p.controls().mapActions.querySelector('[data-map-options]'),remove=f.constructionOptions.querySelector('[data-draft-remove-handle]');
    open.onclick();
    for(const pt of [first,bend])press.click(pt);
    f.choose(1);assert.equal(remove.hidden,true);
    pressRemove(f,remove);assert.deepEqual(copy(p.draft().drawingLinePoints),[first,bend]);
    f.choose(-1);press.click(end);f.choose(1);assert.equal(remove.hidden,false);
    const original=p.draft(),initial=press.count();
    remove.isConnected=false;pressRemove(f,remove);remove.isConnected=true;
    const getSource=f.ctx.map.getSource;f.ctx.map.getSource=id=>id==='drawing-line'?undefined:getSource(id);
    pressRemove(f,remove);f.ctx.map.getSource=getSource;
    pressRemove(f,remove,{currentTarget:open});
    assert.strictEqual(p.draft().drawingLinePoints,original.drawingLinePoints);
    assert.equal(press.count(),initial);
    p.dismissInspector();assert.equal(remove.hidden,true);pressRemove(f,remove);
    assert.strictEqual(p.draft().drawingLinePoints,original.drawingLinePoints);
    p.setMode('none','workspace');assert.equal(f.ctx.blueprintMemory.summary.points,3);pressRemove(f,remove);
    assert.equal(f.ctx.blueprintMemory.summary.points,3);
    p.setMode('draw-track','resume');open.onclick();
    assert.equal(p.draft().moveDraftHandle,1);assert.equal(remove.hidden,false);
    const other=f.constructionOptions.querySelector('[data-draft-redo]');other.focus();
    pressRemove(f,remove,{detail:1});assert.strictEqual(f.document.activeElement,other);
    assert.deepEqual(copy(p.draft().drawingLinePoints),[first,end]);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);
});


function draftWithRealRedo(city,width,height,pointerType){
    const f=fixture(city),p=f.p,press=draftCapture(f,width,height,pointerType),profile=CITY_PROFILES[city];
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const anchor=layout.stations.find(stop=>city==='bangkok'?stop.properties.name.includes('Sam Yot'):stop.properties.name==='14 St-Union Sq').geometry.coordinates;
    const points=[[anchor[0]-.002,anchor[1]-.0008],anchor,[anchor[0]+.0015,anchor[1]+.0001],[anchor[0]+.0028,anchor[1]+.00052]];
    f.camera.update(anchor,60000,profile.longitudeScale,30,-16,width,height);
    for(const q of points)press.click(q);
    const options=p.controls().mapActions.querySelector('[data-map-options]');
    const undo=p.controls().mapActions.querySelector('[data-map-undo]'),redo=f.constructionOptions.querySelector('[data-draft-redo]');
    options.onclick();f.method('tbm');f.step(-1);
    const four=copy(p.draft().drawingLinePoints),quote=()=>p.controls().costDisplay.dataset.quoteTotal,finalPrice=quote();
    assert.equal(four.length,4);assert.deepEqual(four[1],anchor);assert.ok(finalPrice);
    undo.onclick();assert.equal(redo.disabled,false);
    return {f,p,press,options,undo,redo,anchor,four,quote,finalPrice,profile};
}

for(const [city,width,height,pointerType,currentPrice,redoPrice] of [
    ['bangkok',390,740,'touch',11173545,15505837],['new-york',1120,680,'mouse',8956161,12289964],
])test(city+' identical snapped Move disarms without losing the real later control in Redo',()=>{
    const {f,p,press,redo,anchor,four,quote,finalPrice}=draftWithRealRedo(city,width,height,pointerType);
    assert.equal(quote(),String(currentPrice));assert.equal(finalPrice,String(redoPrice));
    const before=p.draft(),raw=before.drawingLinePoints,undo=copy(before.draftUndo),redoBefore=copy(before.draftRedo);
    const built=copy([f.sources.get('lines'),f.sources.get('stations'),f.ctx.simulationProgress]);
    f.choose(1);
    assert.equal(f.sources.get('blueprint-armed-handle').features.length,1);
    press.click(anchor);
    assert.equal(p.draft().moveDraftHandle,-1);assert.equal(p.controls().handlePicker.value,'-1');
    assert.equal(f.sources.get('blueprint-armed-handle').features.length,0);
    assert.strictEqual(p.draft().drawingLinePoints,raw);
    assert.deepEqual(copy(p.draft().draftUndo),undo);assert.deepEqual(copy(p.draft().draftRedo),redoBefore);
    assert.equal(quote(),String(currentPrice));assert.equal(redo.disabled,false);
    redo.onclick();assert.deepEqual(copy(p.draft().drawingLinePoints),four);assert.equal(quote(),String(redoPrice));
    assert.deepEqual(copy([f.sources.get('lines'),f.sources.get('stations'),f.ctx.simulationProgress]),built);
});

for(const [city,width,height,pointerType] of [['bangkok',390,740,'touch'],['new-york',1120,680,'mouse']])test(city+' a real sub-meter unsnapped Move still creates a branch and is undoable',()=>{
    const {f,p,press,undo,redo,anchor,profile}=draftWithRealRedo(city,width,height,pointerType);
    const raw=p.draft().drawingLinePoints.at(-1),a=[raw[0]+.000002,raw[1]+.000001];
    f.camera.update(raw,370000,profile.longitudeScale,30,-16,width,height);
    assert.ok(Math.hypot(a[0]-raw[0],a[1]-raw[1])*DEG_M<1);
    assert.ok(Math.hypot(a[0]-anchor[0],a[1]-anchor[1])*DEG_M>100);
    const before=copy(p.draft().drawingLinePoints),target=f.camera.inverse(f.camera.project(a));
    f.choose(2);press.click(a);
    assert.equal(p.draft().moveDraftHandle,-1);
    assert.deepEqual(copy(p.draft().drawingLinePoints),[...before.slice(0,2),target]);
    assert.equal(redo.disabled,true);
    undo.onclick();assert.deepEqual(copy(p.draft().drawingLinePoints),before);
    assert.equal(redo.disabled,false);assert.equal(f.ctx.simulationProgress.budget,f.balance);
});

test('parking or a temporarily absent map layer does not consume the Move or its real Redo',()=>{
    const {f,p,press,options,redo,anchor,quote}=draftWithRealRedo('bangkok',390,740,'touch');
    const price=quote();f.choose(1);press.down(anchor);
    p.setMode('none','workspace');assert.equal(f.ctx.blueprintMemory.summary.canRedo,true);press.up(anchor);
    p.setMode('draw-track','resume');options.onclick();
    assert.equal(p.draft().moveDraftHandle,1);assert.equal(redo.disabled,false);
    const active=p.draft(),layer=f.ctx.map.getLayer;
    f.ctx.map.getLayer=id=>id==='lines-main'?undefined:layer(id);
    press.click(anchor);assert.equal(p.draft().moveDraftHandle,1);assert.strictEqual(p.draft().draftRedo,active.draftRedo);
    f.ctx.map.getLayer=layer;
    press.click(anchor);assert.equal(p.draft().moveDraftHandle,-1);assert.strictEqual(p.draft().draftRedo,active.draftRedo);
    assert.equal(redo.disabled,false);assert.equal(quote(),price);
});

for(const city of ['bangkok','new-york'])test(city+': exact hidden Track snap shows one ephemeral marker without changing the draft or price',()=>{
    const f=fixture(city),p=f.p,press=draftCapture(f,390,740,'touch');
    const [first,second]=f.sources.get('stations').features.map(stop=>stop.geometry.coordinates);
    const known=p=>[p[0]+.00017,p[1]+.00004],touch=(target,point=known(target))=>{
        f.camera.update(target,78_000,CITY_PROFILES[city].longitudeScale,18,8,390,740);
        press.click(point);
    };
    const marker=()=>copy(f.sources.get('blueprint-armed-handle').features.map(feature=>feature.geometry.coordinates));
    f.method('tbm');f.setLayer('stations',false);
    touch(first);assert.deepEqual(copy(p.draft().drawingLinePoints),[first]);assert.deepEqual(marker(),[first]);
    assert.equal(p.controls().quickFinish.disabled,true);
    touch(second);assert.deepEqual(copy(p.draft().drawingLinePoints),[first,second]);assert.deepEqual(marker(),[second]);
    const quote=p.controls().costDisplay.dataset.quoteTotal,draft=copy(p.draft());
    assert.ok(Number(quote)>0);assert.equal(p.controls().quickFinish.disabled,false);
    p.controls().mapActions.querySelector('[data-map-options]').onclick();
    f.choose(0);assert.deepEqual(marker(),[first],'explicit Move keeps its existing single marker priority');
    f.choose(-1);assert.deepEqual(marker(),[second]);
    f.setLayer('stations',true);assert.deepEqual(marker(),[]);
    f.setLayer('stations',false);assert.deepEqual(marker(),[],'revealing then hiding stations does not revive an old cue');
    assert.deepEqual(copy(p.draft()),draft);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    p.undo();assert.deepEqual(marker(),[]);
    f.constructionOptions.querySelector('[data-draft-redo]').onclick();assert.deepEqual(marker(),[]);
    p.undo();touch(second);assert.deepEqual(marker(),[second]);
    f.replaceMarkerSource();f.method('tbm');assert.deepEqual(marker(),[],'replacing a style source retires the cue');
    p.undo();touch(second);assert.deepEqual(marker(),[second]);
    p.setMode('none','workspace');assert.deepEqual(marker(),[]);p.setMode('draw-track','resume');assert.deepEqual(marker(),[]);
    assert.deepEqual(copy(p.draft().drawingLinePoints),[first,second]);
    assert.equal(p.controls().costDisplay.dataset.quoteTotal,quote);
    f.setLayer('stations',true);p.undo();touch(second);assert.deepEqual(marker(),[],'ordinary visible stations use existing paint');
    f.setLayer('stations',false);p.undo();touch(second);assert.deepEqual(marker(),[second]);
    const raw=[second[0]+.002,second[1]+.0002];touch(second,raw);assert.deepEqual(marker(),[]);
    assert.equal(f.ctx.simulationProgress.budget,f.balance);assert.equal(f.sources.get('lines').features.length,1);
});
