import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {featureFilter} from '@maplibre/maplibre-gl-style-spec';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {QUOTE_FORMATTER,surveyCaption} from '../construction-quote.ts';
import {trackGuidance} from '../track-guidance.ts';
import {trackSpeedColor,formatDraftSpeed} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),simple=read('schematic-map.ts');
const part=(r,a,b)=>{const i=r.indexOf(a),j=r.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return r.slice(i,j);};
const quote=ts.transpile([
    'let pendingDemandTap=null;',
    part(app,'function turfDistance(','function updateDataSource('),
    part(app,'const surveyWater=createWaterSurvey(', 'function currentLayout()'),
    part(app,'function handleFinishLineClick(', 'function handleCancelDrawClick('),
    part(app,'function clearStationHover(){','// --- INITIALIZATION ---'),
    'globalThis.actions={updateCostDisplay,onMapClick,handleUndoPointClick,handleRedoPointClick,handleFinishLineClick};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const paint=ts.transpile([
    'function painted(l,f,night){for(const layer of [l]){const prop=f.properties,state={};',
    part(simple,"if(f.geometry.type==='LineString'){\n                    const sourceColor", "                if(f.geometry.type!=='Point')continue;"),
    '}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const noop=()=>{},fc=features=>({type:'FeatureCollection',features});
const sub=(coords,n)=>coords.slice(0,-1).flatMap((a,i)=>Array.from({length:n},(_,j)=>j===0?a:
    [a[0]+(coords[i+1][0]-a[0])*j/n,a[1]+(coords[i+1][1]-a[1])*j/n])).concat(coords.slice(-1));

function fixture(city,layout,n,limit){
    const raw=sub(layout.lines[0].geometry.coordinates,n),cam=new CityCamera(),profile=CITY_PROFILES[city];
    cam.update(raw[limit-1],240000,profile.longitudeScale,0,0,390,740);
    const water=JSON.parse(read('assets/cities/'+(city==='bangkok'?'BKK':'NYC')+'/water.json'));
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:''});return nodes.get(k);};
    const paid=[],surveys=[],out=new Map(),network=[],rails={setData(){}};
    const env={completeFirstManualTrack:noop,prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft,createWaterSurvey,QUOTE_FORMATTER,surveyCaption,trackGuidance,trackSpeedColor,formatDraftSpeed,
       CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,NYC_MODE:city==='new-york',bkkWater:water,nycWater:water,simulationRevision:6,mode:'draw-track',mapGeneration:1,uiContainer:{dataset:{mapReady:'true'}},
       stations:fc(layout.stations),lines:fc([]),drawingLinePoints:raw.slice(0,limit),moveDraftHandle:-1,draftUndo:[],draftRedo:[],
       simulationProgress:{budget:5e9},buildMethod:'tbm',trackCount:'parallel',elevation:-12,constructionSurvey:{get:()=> 'unavailable',set:p=>surveys.push(p)},
       map:{getSource:id=>id==='lines'?rails:undefined,getLayer:id=>id==='lines-main'?{}:null,project:p=>cam.project(p),invalidateCapturedTap:noop},SNAP_THRESHOLD:15,matchMedia:()=>({matches:true}),
       document:{activeElement:null,querySelector:get},costDisplay:get('cost'),modeHint:get('mode'),mapHint:get('live-map-status'),mapPrice:get('mapPrice'),
       finishLineBtn:get('finish'),quickFinish:get('quick'),formatCurrency:String,
       updateDataSource:(id,d)=>out.set(id,d),updateDrawingUIState(){env.actions.updateCostDisplay();},payForConstruction:n=>paid.push(n),
       setMode:m=>{env.mode=m;},ROUTE_COLORS:['#165a66'],nextLineId:1,updateSimulationNetwork:(...args)=>network.push(args)};
    vm.runInNewContext(quote,env);
    const click=()=>{const target=raw[limit],point=cam.project(target);
        assert.ok(point.x>=0&&point.x<390&&point.y>=0&&point.y<740);
        env.actions.onMapClick({point,lngLat:{lng:target[0],lat:target[1]}});
    };
    return {env,raw,paid,surveys,out,network,act:env.actions,click,draw:()=>out.get('drawing-line').features[0],
        price:()=>get('cost').dataset.quoteTotal,ready:()=>!get('quick').disabled,status:()=>get('live-map-status').textContent};
}

const styleLayers=new Map(),styleStart=app.indexOf("    map.addLayer({\n        id: 'drawing-layer-main'");
assert.ok(styleStart>=0);
vm.runInNewContext(app.slice(styleStart,app.indexOf("    map.addLayer({id:'blueprint-armed-handle'",styleStart)),
    {map:{addLayer(layer){styleLayers.set(layer.id,layer);}}});
const paths=(feature,night)=>{
    const draws=[],env={line:(geometry,ink,width,dash=[])=>draws.push({geometry,ink,width,dash:Array.from(dash)}),
        lightRoute:color=>color,paintCorridor:noop};
    vm.runInNewContext(paint,env);
    for(const id of ['drawing-layer-main','drawing-layer-edit-guide'])env.painted({id},feature,night);
    return draws;
};
const styleMatches=(id,feature)=>{
    const layer=styleLayers.get(id);assert.ok(layer,id);
    return featureFilter(layer.filter).filter({zoom:15},{type:feature.geometry.type,properties:feature.properties});
};

for(const [city,layout,copies,start,price] of [
    ['bangkok',blueCorridorLayout(),4,341,163735237],
    ['new-york',nycCorridorLayout(),23,468,93897837],
])test(city+' retains an unmistakable edit-only ghost when 501 sampled vertices cannot be built',()=>{
    const f=fixture(city,layout,copies,start);
    f.act.updateCostDisplay();const before=f.draw(),rawBefore=f.env.drawingLinePoints;
    assert.equal(before.geometry.coordinates.length,500);assert.equal(f.price(),String(price));assert.equal(f.ready(),true);
    f.click();
    assert.equal(f.env.drawingLinePoints.length,start+1);assert.equal(f.ready(),false);assert.equal(f.price(),'');
    const ghost=f.draw();
    assert.ok(ghost?.properties.editOnly,'overflow keeps its raw handles visible without claiming an available alignment');
    assert.deepEqual(ghost.geometry.coordinates,f.raw.slice(0,start+1));
    assert.notStrictEqual(ghost.geometry.coordinates,f.env.drawingLinePoints,'edit guide is a snapshotted validated copy');
    assert.equal(f.surveys.at(-1).length,0);assert.equal(f.out.get('blueprint-speeds').features.length,0);
    assert.match(f.status(),/Curves need more than 500 saved points/);assert.match(f.status(),/Dashed line shows editable handles only/);
    f.act.handleFinishLineClick();assert.deepEqual(f.paid,[]);assert.equal(f.surveys.at(-1).length,0);assert.deepEqual(f.network,[]);
    for(const night of [true,false]){
        assert.deepEqual(paths(ghost,night).map(({width,dash})=>[width,dash]),[[2,[5,4]]]);
        assert.strictEqual(paths(ghost,night)[0].geometry,ghost.geometry.coordinates);
        assert.deepEqual(paths(before,night).map(({ink,width,dash})=>[ink,width,dash]),[[night?'#70e7c9':'#00766b',4,[]]]);
    }
    assert.equal(styleMatches('drawing-layer-main',ghost),false);
    assert.equal(styleMatches('drawing-layer-edit-guide',ghost),true);
    assert.equal(styleMatches('drawing-layer-main',before),true);
    assert.equal(styleMatches('drawing-layer-edit-guide',before),false);
    assert.equal(styleLayers.get('drawing-layer-edit-guide').source,'drawing-line');
    assert.deepEqual(Array.from(styleLayers.get('drawing-layer-edit-guide').paint['line-dasharray']),[2.5,2]);

    f.act.handleUndoPointClick();assert.strictEqual(f.env.drawingLinePoints,rawBefore);
    assert.deepEqual(f.draw().geometry.coordinates,before.geometry.coordinates);assert.equal(f.draw().properties.editOnly,undefined);
    assert.equal(f.price(),String(price));assert.equal(f.ready(),true);
    assert.equal(f.surveys.at(-1).length,500);
    f.act.handleRedoPointClick();assert.ok(f.draw().properties.editOnly);assert.equal(f.ready(),false);
    f.act.handleUndoPointClick();
    f.act.handleFinishLineClick();assert.deepEqual(f.paid,[price]);assert.deepEqual(f.network,[[true,true]]);
    assert.deepEqual(f.env.lines.features[0].geometry.coordinates,before.geometry.coordinates);
    assert.equal(f.env.lines.features[0].properties.editOnly,undefined);
});

test('unrelated invalid coordinate or raw handle-count errors do not expose an edit guide',()=>{
    assert.equal(prepareTrackAlignment([[0,0],[0,0]]).editGuide,undefined);
    assert.equal(prepareTrackAlignment([[0,0],[Infinity,0]]).editGuide,undefined);
    assert.equal(prepareTrackAlignment(Array.from({length:501},(_,i)=>[i/1e6,0])).editGuide,undefined);
});
