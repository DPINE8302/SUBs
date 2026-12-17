import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {captureMapView,sameHandoffCamera,streetZoomForScale} from '../map-handoff.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const ast=ts.createSourceFile('schematic-map.ts',renderer,ts.ScriptTarget.ES2022,true);
const klass=ast.statements.find(n=>ts.isClassDeclaration(n)&&n.name?.text==='SchematicMap');
const names=['on','off','setPitch','setBearing','getPitch','getBearing','getCenter','getZoom','getBounds','setSceneView','syncCamera','invalidateCapturedTap','invalidateCameraButtonTap','resetView','project','unproject'];
const methods=klass.members.filter(m=>names.includes(m.name?.getText())).map(m=>m.getText()).join('\n');
const code=ts.transpile([
    'const HOME=CITY.center,clamp=(v,min,max)=>Math.min(max,Math.max(min,v));',
    'class Simple{camera=new CityCamera();center=[...origin];scale=58000;pitch=0;bearing=-28;scaleMin=1700;scaleMax=370000;listeners=new Map();',
    'constructor(){this.canvas=canvas;this.syncCamera();',
    cut(renderer,"        this.canvas.addEventListener('keydown'", "        this.canvas.addEventListener('pointerup'"),
    '} moving(){} draw(){this.paint();} paint(){',
    // Execute the renderer's real projection and settled event scheduling; stub the drawing context below it.
    cut(renderer,'        const ctx=this.ctx,w=this.canvas.clientWidth,h=this.canvas.clientHeight,dpr=', '        if(this.canvas.width!==Math.round(w*dpr)'),
    '}',methods,
    '} const SchematicMap=Simple;const renderer=new Simple();let map=renderer,nycBuildingRequest=0,disposeNycBuildingViewport;',
    cut(app,'function watchNycBuildingViewport(', 'const surveyWater='),
    cut(app,"    const cameraControls=document.createElement('div');", "    trackLegend=document.createElement('aside');"),
    cut(app,"        uiContainer.dataset.mapMode='simple';", "        initializeLayers();"),
    'watchNycBuildingViewport(map);map.draw();globalThis.w={map,cameraMode,north,retire(){map=undefined;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture(city,width,{rush=false,arl=false}={}){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const CITY=CITY_PROFILES[city],origin=layout.stations[2].geometry.coordinates,timers=new Map(),mutations=[];
    let seq=0;
    const canvas={clientWidth:width,clientHeight:width===390?740:680,events:new Map(),addEventListener(k,fn){this.events.set(k,fn);}};
    const doc={activeElement:canvas,createElement:()=>({
        attrs:{},append(){},get textContent(){return this.text;},set textContent(value){this.text=value;if(this.id==='atlas-camera-mode')mutations.push(['text',value]);},
        getAttribute(k){return this.attrs[k]??null;},
        setAttribute(k,v){this.attrs[k]=v;if(this.id==='atlas-camera-mode'&&k==='aria-pressed')mutations.push(['pressed',v]);},
    }),getElementById:id=>id==='atlas-camera-mode'?ctx.w?.cameraMode:undefined};
    const ctx={CityCamera,captureMapView,sameHandoffCamera,streetZoomForScale,CITY,origin,canvas,document:doc,uiContainer:{dataset:{}},mapModeButton:{},
        NYC_MODE:city==='new-york',RUSH_MODE:rush,ARL_MODE:arl,
        buildingsToggle:{checked:false,addEventListener(){},removeEventListener(){}},stopNycBuildingViewport(){},
        window:{setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq;},clearTimeout(id){timers.delete(id);}}};
    vm.runInNewContext(code,ctx);
    const {map,cameraMode,north,retire}=ctx.w;
    const flush=()=>{for(const [id,e] of [...timers]){timers.delete(id);e.fn();}};
    const key=(k,shiftKey=false)=>{
        let consumed=false;
        canvas.events.get('keydown')({key:k,shiftKey,preventDefault(){consumed=true;}});
        assert.ok(consumed);
    };
    function status(){return [cameraMode.textContent,cameraMode.attrs['aria-pressed']];}
    function pose(){return [[...map.center],map.scale,map.pitch,map.bearing];}
    return {layout,CITY,origin,map,cameraMode,north,retire,canvas,doc,mutations,flush,key,status,pose};
}

for(const width of [390,1120])test('ordinary Bangkok Simple reports the actual settled keyboard tilt and Home at '+width,()=>{
    const f=fixture('bangkok',width),built=JSON.stringify(f.layout);
    f.flush();assert.deepEqual(f.status(),['3D','false']);f.mutations.length=0;
    f.key('ArrowUp',true);
    assert.deepEqual(f.pose(),[[...f.origin],58000,15,-28]);
    f.flush();assert.deepEqual(f.status(),['2D','true']);
    assert.deepEqual(f.mutations,[['text','2D'],['pressed','true']]);
    // The label is the next action; the native button uses the same real pitch.
    f.cameraMode.onclick();assert.equal(f.map.getPitch(),0);f.flush();
    assert.deepEqual(f.status(),['3D','false']);
    f.cameraMode.onclick();assert.equal(f.map.getPitch(),49);f.flush();
    f.north.onclick();assert.equal(f.map.getPitch(),49);f.flush();
    assert.deepEqual(f.status(),['2D','true']);f.mutations.length=0;
    f.key('Home');f.flush();
    assert.deepEqual(f.pose(),[Array.from(f.CITY.center),f.CITY.scale,0,0]);
    assert.deepEqual(f.status(),['3D','false']);
    assert.deepEqual(f.mutations,[['text','3D'],['pressed','false']]);
    f.cameraMode.onclick();assert.equal(f.map.getPitch(),49);
    assert.equal(f.doc.activeElement,f.canvas);assert.equal(JSON.stringify(f.layout),built);
});

test('unchanged or retired Bangkok camera cannot rewrite the current toolbar',()=>{
    const f=fixture('bangkok',390);
    f.flush();f.mutations.length=0;
    f.key('ArrowRight',true);f.flush();assert.deepEqual(f.mutations,[]);
    f.map.setSceneView({pitch:1});f.flush();assert.deepEqual(f.status(),['2D','true']);
    f.map.setSceneView({pitch:.5});f.flush();assert.deepEqual(f.status(),['3D','false']);
    f.mutations.length=0;f.map.setSceneView({pitch:18});f.retire();f.flush();
    assert.deepEqual(f.status(),['3D','false']);assert.deepEqual(f.mutations,[]);
});

test('NYC and protected Bangkok retain their existing distinct camera status behavior',()=>{
    for(const [city,rules,expected] of [
        ['new-york',{},['2D','true']],['bangkok',{rush:true},['3D','false']],['bangkok',{arl:true},['3D','false']],
    ]){
        const f=fixture(city,390,rules);f.flush();
        f.key('ArrowUp',true);f.flush();
        assert.equal(f.map.getPitch(),15);
        assert.deepEqual(f.status(),expected);
        if(city==='bangkok')assert.equal(f.map.listeners.has('moveend'),false,'no new challenge watcher');
    }
});
