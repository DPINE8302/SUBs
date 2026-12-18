import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {Color,createExpression,latest} from '@maplibre/maplibre-gl-style-spec';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {trackGuidance} from '../track-guidance.ts';
import {surveyCaption,QUOTE_FORMATTER} from '../construction-quote.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {CityCamera} from '../city-camera.ts';
import {speedPath,speedParent,corridorMetrics,DETAILED_TRACK_SCALE} from '../city-track-render.ts';
import {TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,trackElevationColor} from '../track-elevation.ts';
import {TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,trackSpeedColor,formatDraftSpeed} from '../track-speed-style.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
const file=name=>new URL('../'+name,import.meta.url);
const app=readFileSync(file('index.tsx'),'utf8'),simple=readFileSync(file('schematic-map.ts'),'utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const palette={TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,trackElevationColor,TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,trackSpeedColor,formatDraftSpeed};
const appSource=ts.transpile([
    'let elevation=0,buildMethod="cut-and-cover",mode="draw-track",trackCount="parallel",simulationRevision=8,nextLineId=12,moveDraftHandle=-1;',
    'let tracksToggle,stationsToggle,trainsToggle,depthToggle,speedToggle,demandToggle,buildingsToggle;',
    part(app,'function updateDataSource(', '// --- LOGIC ---'),
    part(app,'const surveyWater=createWaterSurvey(', 'function currentLayout()'),
    part(app,'function handleFinishLineClick(', 'function refreshDraftEditor('),
    part(app,'function updateRidershipVisibility()', 'function addPlaybackControls('),
    part(app,'function escapeHtml(', 'function changeFleet('),
    part(app,"    const buildMethodContainer = document.getElementById('build-method-control');","    // Scenario Management section"),
    part(app,'    function createToggle(', '    attachNetworkPrint(rightPanel'),
    'globalThis.a={handleLayerToggle,seekAlignment,placedQuote,handleFinishLineClick,changeMethod(m){items.get("method-"+m).onchange();},setLayer(k,shown){const control=items.get("layer-"+k);control.checked=shown;control.onchange();},get build(){return {buildMethod,elevation,mode};},setModeForTest(v){mode=v;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const draftPaint=ts.transpile([
    'function paintDraft(f, night){for(const l of [{id:"blueprint-speed-dots"}]){const prop=f.properties;',
    part(simple,"                if(l.id==='blueprint-speed-dots'||l.id==='blueprint-speed-label'){","                if(l.id==='starter-preview-rail'){"),
    '}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const speedPaint=ts.transpile([
    'function paintSpeeds(layer){for(const l of [layer]){',
    part(simple,"            if(l.id==='lines-speed'){","            let features=this.features(l);"),
    '}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const depthPaint=ts.transpile('function paintDepth(l,f,prop,state,night){if(false){}'+part(simple,"else if(l.id==='lines-depth'){","else if(l.id==='nyc-interchange')")+'}',{target:ts.ScriptTarget.ES2022});
function styleExpression(expr,key){
    const p=createExpression(JSON.parse(JSON.stringify(expr)),key);
    assert.equal(p.result,'success',JSON.stringify(p.errors));return feature=>p.value.evaluate({zoom:14},{type:feature.geometry.type,properties:feature.properties}).toString();
}
const expression=(raw,key)=>styleExpression(vm.runInNewContext(raw,palette),key);
const nativeDepth=expression(part(part(app,"id: 'lines-depth'","    map.addLayer({id:'lines-speed'"),"'line-color':",'\n        },').trim().replace(/^'line-color':/,'').replace(/,$/,''),latest.paint_line['line-color']);
const nativeDraftInitial=expression(part(part(app,"id:'blueprint-speed-dots'","    if(!(map instanceof SchematicMap)"),"'circle-color':",",'circle-radius'").slice("'circle-color':".length),latest.paint_circle['circle-color']);
const nativeSpeed=expression(part(part(app,"id:'lines-speed',type:","    map.addLayer({\n        id: 'station-queues'"),"'line-color':",",'line-width'").slice("'line-color':".length),latest.paint_line['line-color']);
const rgb=color=>Color.parse(color).toString();
function fixture(city,points,{rush=false,arl=false}={}){
    const ny=city==='new-york',baseline=ny?nycCorridorLayout():blueCorridorLayout(),state=Object.fromEntries(['lines','lines-speed','drawing-line','blueprint-speeds','blueprint-conflicts'].map(k=>[k,{type:'FeatureCollection',features:[]}])) ,change=[],pays=[],updates=[],items=new Map(),noop=()=>{};
    class Node{
        dataset={};style={};children=[];checked=false;attrs={};
        setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k]??null;}removeAttribute(k){delete this.attrs[k];}
        appendChild(child){this.children.push(child);if(child.id)items.set(child.id,child);}
    }
    for(const key of ['build-method-control','elevation-slider','elevation-value'])items.set(key,new Node());
    state.lines.features=baseline.lines;
    const layers=new Map(),paints=new Map(),alignmentReview=new Node();
    const rails={setData(d){state.lines=d;change.push('lines');}};
    const ctx={completeFirstManualTrack(){},CAREER_MODE:false,...palette,prepareTrackAlignment,reviewTrackBlueprint,createWaterSurvey,trackGuidance,surveyCaption,QUOTE_FORMATTER,SERVICE_SPEED,
       NYC_MODE:ny,RUSH_MODE:rush,ARL_MODE:arl,nycWater:ny?JSON.parse(readFileSync(file('assets/cities/NYC/water.json'))):null,bkkWater:ny?null:JSON.parse(readFileSync(file('assets/cities/BKK/water.json'))),
       constructionSurvey:{get:()=> 'unavailable',set:noop},drawingLinePoints:points,stations:{features:baseline.stations},lines:state.lines,simulationProgress:{budget:5e9},
       items,document:{activeElement:null,createElement:()=>new Node(),getElementById:k=>items.get(k),querySelector:k=>k==='[data-alignment-review]'?alignmentReview:items.get(k.slice(1))},rightPanel:new Node(),
       mapGeneration:1,uiContainer:{dataset:{mapReady:'true'}},
       map:{setPaintProperty(id,key,value){paints.set(id+':'+key,value);},getSource:id=>id==='lines'?rails:state[id]&&{setData(d){state[id]=d;change.push(id);}},getLayer:id=>layers.get(id)??{id},setLayoutProperty(id,key,value){layers.set(id,{id,layout:{[key]:value}});}},
       trackLegend:new Node(),costDisplay:new Node(),modeHint:new Node(),mapHint:new Node(),mapPrice:new Node(),finishLineBtn:new Node(),quickFinish:new Node(),routeDetailsPanel:null,
       formatCurrency:n=>'$'+n,ROUTE_COLORS:['#116699'],
       panelOpen:true,leftPanelMode:'construction',selectedLineId:null,mapRidership:false,cohortOverlayActive:false,
       payForConstruction:n=>pays.push(n),updateSimulationNetwork:(p,a)=>{updates.push([p,a]);ctx.refreshTrackSpeeds();},setMode:m=>ctx.a.setModeForTest(m)};
    vm.runInNewContext(appSource,ctx);
    return {a:ctx.a,ctx,state,layers,change,pays,updates,baseline,paints,alignmentReview,camera:new CityCamera()};
}
function observeDraft(f,dot){
    let swatch,label,stroke;const c={project:pt=>f.camera.project(pt),getLayer:id=>f.layers.get(id)},ctx={...palette,ctx:{beginPath(){},arc(){},fill(){swatch=this.fillStyle;},stroke(){stroke=this.strokeStyle;}},chip(_x,_y,text){label=text;}};
    vm.runInNewContext(draftPaint,ctx);ctx.paintDraft.call(c,dot,false);const native=f.paints.get('blueprint-speed-dots:circle-color');return {simple:swatch,native:native===undefined?nativeDraftInitial(dot):styleExpression(native,latest.paint_circle['circle-color'])(dot),label,stroke};
}
function observeDepth(f,line){
    let swatch;const ctx={...palette,ctx:{},frameSamples:undefined,paintCorridor(_ctx,_cam,_coords,col){swatch=col;}};
    vm.runInNewContext(depthPaint,ctx);ctx.paintDepth.call({camera:f.camera},{id:'lines-depth'},line,line.properties,{},false);
    return {simple:swatch,native:nativeDepth(line)};
}
function observeSpeed(f,line,features){
    let swatches;const ctx={speedPath,paintSpeedPaths(_ctx,p){swatches=p;},ctx:{},night:false};
    vm.runInNewContext(speedPaint,ctx);
    ctx.paintSpeeds.call({features:()=>features,camera:f.camera,speedParents:new Map([[String(line.id),speedParent(line.geometry.coordinates,2,false)]]),states:new Map()},{id:'lines-speed'});
    return swatches;
}

for(const [city,points,final,speedColor,extra] of [
    ['bangkok',[[100.49,13.744],[100.505,13.744],[100.505,13.7467]],'tbm','#f2a34c'],
    ['bangkok',[[100.49,13.744],[100.505,13.744],[100.505,13.747067]],'tbm','#f2a34c',' near the 45 km/h boundary'],
    ['new-york',[[-74.003,40.713],[-73.991,40.701],[-73.988,40.702]],'viaduct','#dfd436'],
])test(`${city}${extra??''}: only the active speed view colors draft curves with their committed modeled speed`,()=>{
    const f=fixture(city,points),base=f.baseline.lines[0],before=JSON.stringify(base),oldDepth=observeDepth(f,base);
    f.camera.update(points[1],15000,.85,35,17,390,744);
    assert.equal(rgb(oldDepth.simple),oldDepth.native);
    f.a.setLayer('track-speeds',true);assert.match(f.ctx.trackLegend.innerHTML,/Modeled track limits/);
    assert.ok(f.ctx.trackLegend.innerHTML.includes(speedColor));
    assert.match(f.ctx.trackLegend.innerHTML,/25 to &lt;45 km\/h/);
    assert.match(f.ctx.trackLegend.innerHTML,/45 to &lt;65 km\/h/);
    const originalBuiltSpeed=JSON.stringify(f.state['lines-speed']);
    let geometry,datum,oldLabel,deposit;
    for(const method of ['cut-and-cover','tbm','viaduct',final]){
        f.a.changeMethod(method);
        const a=f.a.seekAlignment(),review=f.a.placedQuote(),dot=f.state['blueprint-speeds'].features[0];
        const draft=observeDraft(f,dot);
        if(!geometry){geometry=a.coordinates;datum=a.curves[0];oldLabel=draft.label;}
        assert.strictEqual(a.coordinates,geometry);assert.strictEqual(a.curves[0],datum);
        assert.strictEqual(f.state['drawing-line'].features[0].geometry.coordinates,geometry);
        assert.equal(draft.label,formatDraftSpeed(datum.speedKph));assert.equal(draft.label,oldLabel);
        if(extra){assert.ok(datum.speedKph>44.59&&datum.speedKph<44.60);assert.equal(draft.label,'≈45 km/h');}
        assert.ok(f.alignmentReview.textContent.includes(draft.label+' modeled, radius '+Math.round(datum.radiusMeters)+' m.'));
        assert.equal(draft.simple,speedColor);assert.equal(draft.native,rgb(speedColor));assert.equal(draft.stroke,DRAFT_SPEED_DOT_OUTLINE);
        assert.equal(JSON.stringify(f.state['lines-speed']),originalBuiltSpeed);assert.equal(JSON.stringify(base),before);
        assert.equal(f.ctx.costDisplay.dataset.waterBlocked,String(method==='cut-and-cover'));
        assert.equal(f.ctx.finishLineBtn.disabled,method==='cut-and-cover');assert.equal(f.pays.length,0);
        deposit=review.breakdown.total;
    }
    const dot=f.state['blueprint-speeds'].features[0],shape=JSON.stringify(dot);
    const checkEditing=()=>{
        const draft=observeDraft(f,dot);
        assert.deepEqual(draft,{simple:'#eab736',native:rgb(DRAFT_EDIT_SPEED_DOT),label:oldLabel,stroke:'#fff'});
        assert.equal(JSON.stringify(dot),shape);
    };
    f.a.setLayer('track-elevations',true);assert.match(f.ctx.trackLegend.innerHTML,/Built rail elevation/);checkEditing();
    f.a.setLayer('track-speeds',true);f.a.setLayer('tracks',false);assert.equal(f.ctx.trackLegend.hidden,true);checkEditing();
    f.a.setLayer('tracks',true);assert.equal(observeDraft(f,dot).simple,speedColor);
    f.a.handleFinishLineClick();assert.deepEqual(f.pays,[deposit]);assert.deepEqual(f.updates,[[true,true]]);
    const built=f.state.lines.features.at(-1);assert.strictEqual(built.geometry.coordinates,geometry);assert.equal(built.properties.buildMethod,final);
    assert.equal(built.properties.speedZones[0].speedKph,datum.speedKph);
    const segments=f.state['lines-speed'].features.filter(s=>s.properties.lineId===built.id);
    const speedDrawing=observeSpeed(f,built,segments);
    const idx=segments.findIndex(s=>s.properties.speedKph===datum.speedKph);
    assert.equal(speedDrawing[idx].color,speedColor);assert.equal(nativeSpeed(segments[idx]),rgb(speedColor));
    for(let n=1;n<speedDrawing.length;n++)assert.deepEqual(speedDrawing[n-1].points.at(-1),speedDrawing[n].points[0]);
    f.a.setLayer('track-elevations',true);
    assert.equal(f.layers.get('lines-speed').layout.visibility,'none');assert.equal(f.layers.get('lines-depth').layout.visibility,'visible');
    assert.equal(JSON.stringify(base),before);
    const builtDepth=observeDepth(f,built);assert.equal(rgb(builtDepth.simple),builtDepth.native);
});

test('shared modeled bands use raw values and the active day outline provides a contrasting edge',()=>{
    assert.equal(trackSpeedColor(24.99),'#ed5152');assert.equal(trackSpeedColor(25),'#f2a34c');
    assert.equal(Math.round(44.6),45);assert.equal(trackSpeedColor(44.6),'#f2a34c');assert.equal(trackSpeedColor(45),'#dfd436');
    assert.equal(trackSpeedColor(64.99),'#dfd436');assert.equal(trackSpeedColor(65),'#65ca64');
    const luminance=hex=>[1,3,5].reduce((sum,offset,i)=>{
        const c=parseInt(hex.slice(offset,offset+2),16)/255;
        return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
    },0);
    const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
    for(const {color} of TRACK_SPEED_BANDS)assert.ok(contrast(color,DRAFT_SPEED_DOT_OUTLINE)>=3.9);
});


for(const [city,rules] of [['bangkok',{}],['new-york',{}],['bangkok',{rush:true}],['bangkok',{arl:true}]]){
    test(city+(rules.rush?' Rush':rules.arl?' ARL':'')+' Layers explains one selected diagnostic only while Tracks is off',()=>{
        const network=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
        const f=fixture(city,network.lines[0].geometry.coordinates.slice(0,3),rules);
        const {ctx,baseline}=f,rows=['lines-main','lines-glow','lines-depth','lines-speed'];
        const read=key=>ctx.items.get(key),note=read('layer-track-overlay-note'),depth=read('layer-track-elevations'),speed=read('layer-track-speeds');
        const view=()=>rows.map(id=>f.layers.get(id)?.layout.visibility);
        const plainLayer=()=>['visible','visible','none','none'];
        const noRails=()=>rows.map(()=> 'none');
        const described=(chosen,other)=>{assert.equal(chosen.getAttribute('aria-describedby'),note.id);assert.equal(other.getAttribute('aria-describedby'),null);};
        assert.ok(ctx.rightPanel.children.includes(note),'note is part of the existing Layers scroll and reading order');
        assert.equal(note.textContent,'Turn Tracks on to see the selected overlay.');
        assert.equal(note.hidden,true);assert.equal(note.tabIndex,undefined);assert.equal(note.getAttribute('role'),null);
        f.a.handleLayerToggle();assert.deepEqual(view(),plainLayer());
        const geometry=JSON.stringify(baseline),selected=ctx.document.activeElement=speed;
        f.a.setLayer('tracks',false);assert.equal(note.hidden,true);assert.deepEqual(view(),noRails());
        f.a.setLayer('track-elevations',true);assert.equal(note.hidden,false);described(depth,speed);
        assert.equal(ctx.trackLegend.hidden,true);assert.deepEqual(view(),noRails());
        f.a.setLayer('track-speeds',true);assert.equal(note.hidden,false);described(speed,depth);
        assert.equal(depth.checked,false);assert.equal(speed.checked,true);
        assert.equal(ctx.trackLegend.hidden,true);assert.deepEqual(view(),noRails());
        const speedSource=f.state['lines-speed'];
        assert.ok(speedSource.features.length>0,'the loaded built route has true modeled speed records');
        const speedData=JSON.stringify(speedSource);
        f.a.setLayer('tracks',true);assert.equal(note.hidden,true);
        assert.equal(speed.checked,true);assert.equal(speed.getAttribute('aria-describedby'),null);
        assert.deepEqual(view(),['none','none','none','visible']);assert.equal(ctx.trackLegend.hidden,false);
        assert.equal(JSON.stringify(f.state['lines-speed']),speedData);
        assert.match(ctx.trackLegend.innerHTML,/Modeled track limits/);
        f.a.setLayer('tracks',false);assert.equal(note.hidden,false);described(speed,depth);
        speed.setAttribute('aria-describedby','existing-source '+note.id);
        f.a.setLayer('track-elevations',true);assert.equal(note.hidden,false);
        assert.equal(speed.getAttribute('aria-describedby'),'existing-source');assert.equal(depth.getAttribute('aria-describedby'),note.id);
        f.a.setLayer('tracks',true);assert.equal(note.hidden,true);
        assert.deepEqual(view(),['none','none','visible','none']);assert.match(ctx.trackLegend.innerHTML,/Built rail elevation/);
        f.a.setLayer('tracks',false);f.a.setLayer('track-elevations',false);
        assert.equal(note.hidden,true);assert.deepEqual(view(),noRails());
        f.a.setLayer('tracks',true);assert.deepEqual(view(),plainLayer());
        assert.equal(speed.getAttribute('aria-describedby'),'existing-source');
        assert.equal(depth.getAttribute('aria-describedby'),null);
        assert.equal(ctx.document.activeElement,selected);assert.equal(JSON.stringify(baseline),geometry);
        assert.deepEqual(f.pays,[]);assert.deepEqual(f.updates,[]);
    });
}
test('actual Track Options explains what each width changes without changing quotes or build controls',()=>{
    const options=ts.transpile(part(app,"    constructionOptions.insertAdjacentHTML('beforeend', `\n        <label>Number of Tracks</label>",
        "    (document.getElementById('elevation-slider') as HTMLInputElement).oninput"),{target:ts.ScriptTarget.ES2022});
    for(const [city,points] of [
        ['bangkok',[[100.49,13.744],[100.505,13.744],[100.505,13.7467]]],
        ['new-york',[[-74.003,40.713],[-73.991,40.701],[-73.988,40.702]]],
    ]){
        const f=fixture(city,points),children=[],output=[];
        f.a.changeMethod('tbm');
        f.ctx.constructionOptions={insertAdjacentHTML(where,s){assert.equal(where,'beforeend');output.push(s);}};
        const originalGet=f.ctx.document.getElementById;
        f.ctx.document.getElementById=key=>key==='track-count-control'?{appendChild:n=>children.push(n)}:originalGet(key);
        f.ctx.document.createElement=tag=>({tag,checked:false,attributes:{},setAttribute(k,v){this.attributes[k]=v;}});
        vm.runInContext(options,f.ctx);
        assert.match(output.join(''),/id="track-count-note">Track count changes the construction quote and map appearance, not operating capacity\.<\/p>/);
        const radios=children.filter(n=>n.tag==='input'),labels=children.filter(n=>n.tag==='label');
        assert.deepEqual(labels.map(n=>n.textContent),['Single','Parallel','Quad']);
        assert.deepEqual(labels.map(n=>n.htmlFor),radios.map(n=>n.id));
        assert.deepEqual(radios.map(n=>n.checked),[false,true,false]);
        const mapped=[],totals=[];
        for(const radio of radios){
            assert.equal(radio.attributes['aria-describedby'],'track-count-note');
            radio.onchange();
            const offer=f.a.placedQuote();
            assert.ok(offer.ready);
            totals.push(offer.breakdown.total);
            mapped.push(corridorMetrics(DETAILED_TRACK_SCALE+1,radio.value,false).paintTracks);
        }
        assert.deepEqual(mapped,[1,2,4]);
        assert.ok(totals[0]<totals[1]&&totals[1]<totals[2]);
        assert.deepEqual(f.pays,[]);
        f.a.handleFinishLineClick();
        assert.deepEqual(f.pays,[totals[2]]);
        assert.deepEqual(f.updates,[[true,true]]);
        assert.equal(f.state.lines.features.at(-1).properties.trackCount,'quad');
    }
});
