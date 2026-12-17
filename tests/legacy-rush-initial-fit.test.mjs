import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import maplibre from 'maplibre-gl';
import {CityCamera,fitGroundBox} from '../city-camera.ts';
import {schematicScaleForZoom} from '../map-handoff.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {CORRIDOR} from '../rush-hour.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts');
const part=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return s.slice(start,end);};
const demo=part(app,'function startDemo(', 'function startNewYork(');
const practice=part(app,'function togglePracticeSites(', 'const BANGKOK_STARTER_SAVE_CONFLICT');
const init=part(app,'function initializeLayers(', 'function startSchematic()');
const code=ts.transpile([
    app.match(/const demoCoordinates=[^;]+;/)[0],
    part(app,'const PRACTICE_SITES =', 'let practiceMarkers'),
    'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));',
    'class Simple {camera=new CityCamera();center=[...CITY.center];scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=0;bearing=0;steps=0;routeFitTerminals=null;draw(){};',
    'constructor(){this.canvas={clientWidth:width,clientHeight:height};this.syncCamera();}',
    part(renderer,'    private syncCamera(){','    unproject('),
    part(renderer,'    setSceneView(v:', '    setCityBuildings('),
    part(renderer,'    private paddedFitRect(', '    private compactServiceCameraBlocker('),
    part(renderer,'    fitBounds(', '    addMarker('),'}',
    'const scene=new Simple();const inputs=[];const map={fitBounds(bounds,options){inputs.push({bounds,options});return scene.fitBounds(bounds,options);}};',
    'function fitDemo(){const coordinates=demoCoordinates;',
    part(demo,'    const bounds = ', "    setMode('none');"),'}',
    'function fitPractice(){',
    part(practice,'    const bounds = ', '    if (stations.features.length'),'}',
    'function fitRush(){const RUSH_MODE=true;',
    part(init,'    if(RUSH_MODE){', '    restoreRendererContext();'),'}',
    part(app,'function fitCityCorridor(){', 'function fitServiceOnMap(){'),
    'globalThis.subject={fitDemo,fitPractice,fitRush,fitCityCorridor,scene,inputs,practice:PRACTICE_SITES.map(s=>s.center),demo:demoCoordinates};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture(width,height,city='bangkok'){
    const ctx={CityCamera,fitGroundBox,schematicScaleForZoom,city,CITY:CITY_PROFILES[city],width,height,CORRIDOR,maplibregl:maplibre,
        matchMedia:query=>({matches:query==='(max-width:700px)'?width<=700:false}),
        panelOpen:false,leftPanelContainer:{offsetWidth:285},lines:{features:city==='new-york'?nycCorridorLayout().lines:[]}};
    vm.runInNewContext(code,ctx);
    return ctx.subject;
}
const boundsArray=b=>[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];
const pose=scene=>[...scene.center,scene.scale,scene.pitch,scene.bearing];
function confirmFit(f,method,points,padding,maxZoom){
    const before=pose(f.scene);
    f[method]();
    assert.notDeepEqual(pose(f.scene),before);
    const [{options,bounds}]=f.inputs;
    assert.deepEqual({...options.padding},padding);
    assert.equal(options.maxZoom,maxZoom);
    const ext=new maplibre.LngLatBounds();for(const p of points)ext.extend(p);
    assert.deepEqual(boundsArray(bounds),boundsArray(ext));
    const {clientWidth:w,clientHeight:h}=f.scene.canvas;
    for(const p of points){
        const visible=f.scene.project(p);
        assert.ok(visible.x>=padding.left-0.01&&visible.x<=w-padding.right+0.01&&
            visible.y>=padding.top-0.01&&visible.y<=h-padding.bottom+.01,
            'mapped station must remain inside the original padded viewport');
    }
}
for(const [width,height] of [[390,844],[1280,900]])test('Simple '+width+' fits all actual demo and Rush opening points with existing padding',()=>{
    const small=width<=700,demo=fixture(width,height),rush=fixture(width,height);
    confirmFit(demo,'fitDemo',demo.demo,small?{top:126,bottom:400,left:42,right:42}:{top:105,bottom:145,left:345,right:110},13.25);
    const corridor=CORRIDOR.map(s=>s.coords);
    confirmFit(rush,'fitRush',corridor,small?{top:125,bottom:421,left:30,right:30}:{top:115,bottom:150,left:345,right:100},undefined);
    assert.equal(rush.inputs[0].bounds.getSouth(),CORRIDOR[1].coords[1],'actual interchange is farther south than both termini');
});

test('practice, existing NYC inventory fit, clipping and constrained Simple geometry retain their scope',()=>{
    const practice=fixture(390,844);
    confirmFit(practice,'fitPractice',practice.practice,{top:150,bottom:385,left:55,right:55},14.3);
    const nyc=fixture(390,844,'new-york');
    confirmFit(nyc,'fitCityCorridor',nycCorridorLayout().lines[0].geometry.coordinates,{top:95,bottom:155,left:42,right:42},undefined);
    const before=pose(nyc.scene);
    nyc.scene.fitBounds(new maplibre.LngLatBounds([175,10],[181,11]));
    assert.deepEqual(pose(nyc.scene),before,'invalid world bounds still do not pan');
    const constrained=fixture(320,470),original=pose(constrained.scene);
    constrained.fitRush();
    assert.deepEqual(pose(constrained.scene),original,'no new fallback or fit when the same padding leaves no room');
});
