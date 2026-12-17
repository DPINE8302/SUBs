import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {editTrackDraft} from '../track-blueprint.ts';
import {stationLabelTarget} from '../schematic-label-layout.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts');
const a=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const b=ts.createSourceFile('schematic-map.ts',renderer,ts.ScriptTarget.Latest,true);
const cls=b.statements.find(n=>ts.isClassDeclaration(n)&&n.name.text==='SchematicMap');
const named=(nodes,name)=>{const node=nodes.find(n=>n.name?.getText()===name);assert.ok(node,name);return node.getText();};
const part=(s,from,to)=>{const start=s.indexOf(from),end=s.indexOf(to,start+from.length);assert.ok(start>=0&&end>start);return s.slice(start,end);};
const code=ts.transpile([
    'const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));',
    'let mode="draw-track",hoveredStationId=null,drawingLinePoints=[prev],moveDraftHandle=-1,draftUndo=[],draftRedo=[];',
    'class Simple{camera=new CityCamera();sources=new Map();states=new Map();center=[...start];scale=58000;pitch=41;bearing=-28;',
    'scaleMin=1700;scaleMax=370000;routeFitTerminals=null;stationLabelTargets=[];listeners=new Map();',
    'host={ownerDocument:{getElementById:()=>({dataset:{tool:mode}})}}; constructor(surface){this.canvas=surface;this.syncCamera();',
    part(renderer,"        this.canvas.addEventListener('keydown',e=>{","        this.canvas.addEventListener('pointerup',end);"),'}',
    'moving(){motion();} draw(){} getLayer(){return {};} getCanvas(){return this.canvas;} rebuildHeadings(){}',
    ...['on','syncCamera','setSceneView','project','unproject','getSource','getFeatureState','addSource','setFeatureState','emit'].map(n=>named(cls.members,n)),
    '} let map;function setup(surface){map=new Simple(surface);',
    'map.addSource("stations",{data:stations});map.addSource("drawing-guide",{data:empty()});',
    part(app,"        map.on('click',onMapClick);map.on('mousemove',onMapMouseMove);","        uiContainer.dataset.mapMode='simple';"),
    'return map;}',
    ...['turfDistance','updateDataSource','clearStationHover','nearestBuildStation','onMapMouseMove','onMapClick'].map(n=>named(a.statements,n)),
    'function refreshDraftEditor(){refresh();}',
    'globalThis.p={setup,geo:()=>drawingLinePoints,undo:()=>draftUndo,redo:()=>draftRedo,arm:i=>{moveDraftHandle=i;},armed:()=>moveDraftHandle,tool:m=>{mode=m;},turfDistance,',
    'pointer:p=>map.emit("mousemove",p),click:p=>map.emit("click",p)};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const empty=()=>({type:'FeatureCollection',features:[]});
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(city){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const stop=layout.stations.find(f=>city==='bangkok'?f.properties.name.includes('Sam Yot'):f.properties.name==='14 St-Union Sq');
    const start=stop.geometry.coordinates,prev=layout.lines[0].geometry.coordinates[0],stations={...empty(),features:layout.stations};
    const w=city==='bangkok'?390:1120,h=city==='bangkok'?740:680;
    const document={activeElement:null},writes=[],motions=[],refreshes=[];
    function surface(){
        return {clientWidth:w,clientHeight:h,style:{},events:new Map(),addEventListener(k,fn){this.events.set(k,fn);},
            focus(){document.activeElement=this;}};
    }
    const ctx={start,prev,CityCamera,CITY:CITY_PROFILES[city],stations,stationLabelTarget,editTrackDraft,SNAP_THRESHOLD:15,empty,document,
        refresh:()=>refreshes.push(1),motion:()=>motions.push(1),matchMedia:()=>({matches:false}),inspectMapHit:()=>null};
    vm.runInNewContext(code,ctx);
    const p=ctx.p;
    function create(canvas=surface()){
        const map=p.setup(canvas),guide=map.getSource('drawing-guide'),setData=guide.setData.bind(guide),setState=map.setFeatureState.bind(map);
        guide.setData=d=>{writes.push(['guide',plain(d)]);return setData(d);};
        map.setFeatureState=(f,d)=>{writes.push(['state',plain(d)]);return setState(f,d);};
        return map;
    }
    const map=create();map.canvas.focus();
    const target={source:'stations',id:stop.id};
    const key=(key,options={})=>{
        let consumed=false;map.canvas.events.get('keydown')({key,preventDefault(){consumed=true;},...options});return consumed;
    };
    const info=()=>({guide:plain(map.getSource('drawing-guide').data),state:plain(map.getFeatureState(target)),cursor:map.canvas.style.cursor});
    return {p,map,target,key,stop,start,prev,info,document,writes,motions,refreshes,create,centerPixel:{x:w/2,y:h/2}};
}

for(const city of ['bangkok','new-york'])test(`${city}: keyboard pan cannot leave a stale Construction snap at a stationary pointer`,()=>{
    const f=fixture(city),{map,p,key,centerPixel:start,target}=f;
    const stroke=p.geo(),history=p.undo(),future=p.redo();
    map.setFeatureState(target,{selected:true,queueSize:9});p.pointer(start);
    assert.equal(f.info().cursor,'pointer');assert.equal(f.info().state.hover,true);
    assert.deepEqual(f.info().guide.geometry.coordinates,[f.prev,f.start]);
    f.writes.length=0;
    const expected=plain(map.unproject({x:start.x+60,y:start.y}));
    assert.equal(key('ArrowRight'),true);assert.deepEqual(plain(map.center),expected);assert.equal(map.scale,58000);
    assert.equal(map.pitch,41);assert.equal(map.bearing,-28);assert.equal(f.motions.length,1);
    assert.deepEqual(f.info(),{guide:empty(),state:{selected:true,queueSize:9,hover:false},cursor:'crosshair'});
    assert.deepEqual(f.writes,[['state',{hover:false}],['guide',empty()]]);
    assert.strictEqual(p.geo(),stroke);assert.strictEqual(p.undo(),history);assert.strictEqual(p.redo(),future);
    assert.equal(f.refreshes.length,0);assert.equal(p.armed(),-1);assert.strictEqual(f.document.activeElement,map.canvas);
    f.writes.length=0;
    const second=plain(map.unproject({x:start.x,y:start.y+60}));
    assert.equal(key('ArrowDown',{repeat:true}),true);assert.deepEqual(plain(map.center),second);assert.equal(f.motions.length,2);
    assert.deepEqual(f.writes,[],'key repeat does not republish already empty transient feedback');
    p.pointer(map.project(f.start));
    assert.deepEqual(f.info().guide.geometry.coordinates,[f.prev,f.start]);assert.equal(f.info().state.hover,true);
    key('ArrowRight');
    const ground=plain(map.unproject(start));
    p.click(start);assert.deepEqual(plain(p.geo()),[f.prev,ground]);
    assert.ok(p.turfDistance(f.start,ground)>110);assert.equal(f.refreshes.length,1);
    assert.equal(p.undo().length,1);assert.strictEqual(p.undo()[0],stroke);assert.equal(p.redo().length,0);
});

test('armed Move stays armed; modifiers, other tools and retired renderer cannot clear the current feedback',()=>{
    const f=fixture('bangkok'),{map,p,key,centerPixel:start}=f;
    p.arm(0);p.pointer(start);
    assert.deepEqual(f.info().guide,empty());assert.equal(f.info().state.hover,true);
    const before=plain(map.center);
    assert.equal(key('ArrowRight',{ctrlKey:true}),false);assert.deepEqual(plain(map.center),before);
    assert.equal(key('ArrowRight',{shiftKey:true}),true);assert.equal(f.info().state.hover,true,'orbit is its existing separate gesture');
    assert.equal(key('ArrowLeft'),true);assert.equal(f.info().state.hover,false);assert.equal(p.armed(),0);
    assert.strictEqual(f.document.activeElement,map.canvas);
    p.pointer(map.project(f.start));assert.equal(f.info().state.hover,true);
    p.tool('none');key('ArrowDown');assert.equal(f.info().state.hover,true,'callback is Build-only');
    p.tool('draw-track');p.arm(-1);
    const next=f.create();p.pointer(next.project(f.start));
    const writes=f.writes.length,snapshot=plain(next.getSource('drawing-guide').data);
    map.onKeyboardPan();
    assert.equal(f.writes.length,writes);assert.deepEqual(plain(next.getSource('drawing-guide').data),snapshot);
    assert.equal(next.getFeatureState(f.target).hover,true);
});
