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
    'const HOME=CITY.center,clamp=(v,min,max)=>Math.min(max,Math.max(min,v));',
    'let ordinaryResetComplete=false,mode="draw-track",hoveredStationId=null,drawingLinePoints=[prev],moveDraftHandle=-1,draftUndo=[],draftRedo=[];',
    'class Simple{camera=new CityCamera();sources=new Map();states=new Map();center=[...start];scale=startScale;pitch=startPitch;bearing=-28;',
    'scaleMin=1700;scaleMax=370000;routeFitTerminals=null;stationLabelTargets=[];listeners=new Map();gesture=new Map();',
    'host={ownerDocument:{getElementById:()=>({dataset:{tool:mode}})}}; constructor(surface){this.canvas=surface;this.syncCamera();',
    part(renderer,"        this.canvas.addEventListener('wheel'","    onKeyboardPan?:()=>void;"),
    'moving(){motion();} draw(){} getLayer(){return {};} getCanvas(){return this.canvas;} rebuildHeadings(){}',
...['on','resetView','syncCamera','setSceneView','project','unproject','getSource','getFeatureState','addSource','setFeatureState','invalidateCapturedTap','relative','emit','zoomIn','zoomOut','changeZoom'].map(n=>named(cls.members,n)),
    cls.members.find(n=>n.name?.getText()==='stationaryPointerForKeyboard')?.getText()??'',
    '} let map;function setup(surface){map=new Simple(surface);',
    'map.addSource("stations",{data:stations});map.addSource("drawing-guide",{data:empty()});',
    part(app,"        map.on('click',event=>{if(!ordinaryResetComplete)onMapClick(event);});map.on('mousemove',onMapMouseMove);","        uiContainer.dataset.mapMode='simple';"),
    'return map;}',
    ...['turfDistance','updateDataSource','clearStationHover','nearestBuildStation','onMapMouseMove','onMapClick'].map(n=>named(a.statements,n)),
    'function refreshDraftEditor(){refresh();}',
    'globalThis.p={setup,geo:()=>drawingLinePoints,undo:()=>draftUndo,redo:()=>draftRedo,arm:i=>{moveDraftHandle=i;},armed:()=>moveDraftHandle,tool:m=>{mode=m;},turfDistance,nearestBuildStation,get map(){return map;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const empty=()=>({type:'FeatureCollection',features:[]});
const plain=x=>JSON.parse(JSON.stringify(x));
function fixture(city,{startScale=58000,startPitch=41,offCenter=false}={}){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const stop=layout.stations.find(f=>city==='bangkok'?f.properties.name.includes('Sam Yot'):f.properties.name==='14 St-Union Sq');
    const station=stop.geometry.coordinates,prev=layout.lines[0].geometry.coordinates[0],stations={...empty(),features:layout.stations};
    const w=city==='bangkok'?390:1120,h=city==='bangkok'?740:680;
    const reference=new CityCamera();reference.update(station,startScale,CITY_PROFILES[city].longitudeScale,startPitch,-28,w,h);
    const offset=reference.inverse({x:w*.74,y:h*.73}),start=offCenter?station.map((v,i)=>v+(v-offset[i])):station;
    const document={activeElement:null},writes=[],motions=[],refreshes=[];
    function surface(){
        return {clientWidth:w,clientHeight:h,style:{},events:new Map(),addEventListener(k,fn){this.events.set(k,fn);},
            getBoundingClientRect:()=>({left:13,top:21,width:w,height:h}),setPointerCapture(){},focus(){document.activeElement=this;}};
    }
    const ctx={RUSH_MODE:false,start,prev,startScale,startPitch,CityCamera,CITY:CITY_PROFILES[city],stations,stationLabelTarget,editTrackDraft,SNAP_THRESHOLD:15,empty,document,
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
    const mouse=(type,pixel,attrs={},owner=p.map)=>{
        const canvas=owner.canvas,r=canvas.getBoundingClientRect();
        canvas.events.get(type)({type,pointerId:1,pointerType:'mouse',button:0,clientX:r.left+pixel.x,clientY:r.top+pixel.y,...attrs});
    };
    p.pointer=pixel=>mouse('pointermove',pixel);
    p.click=pixel=>{mouse('pointerdown',pixel);mouse('pointerup',pixel);};
    const target={source:'stations',id:stop.id};
    const key=(key,options={})=>{
        let consumed=false;map.canvas.events.get('keydown')({key,preventDefault(){consumed=true;},...options});return consumed;
    };
    const wheel=(pixel,deltaY,deltaMode=0)=>{
        let consumed=false;const rect=map.canvas.getBoundingClientRect();
        map.canvas.events.get('wheel')({clientX:rect.left+pixel.x,clientY:rect.top+pixel.y,deltaY,deltaMode,preventDefault(){consumed=true;}});
        return consumed;
    };
    const info=()=>({guide:plain(map.getSource('drawing-guide').data),state:plain(map.getFeatureState(target)),cursor:map.canvas.style.cursor});
    return {p,map,target,key,wheel,mouse,stop,start:station,prev,info,document,writes,motions,refreshes,create,centerPixel:{x:w/2,y:h/2}};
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


for(const city of ['bangkok','new-york'])test(`${city}: real off-center orbit and keyboard zoom discard only a now-mismatching guide`,()=>{
    const cases=[['ArrowRight',true],['ArrowUp',true],['+',false],['=',false],['-',false]];
    for(const [key,shiftKey] of cases){
        const f=fixture(city,{offCenter:true}),{p,map}=f,pixel=map.project(f.start),stroke=p.geo();
        p.pointer(pixel);assert.deepEqual(f.info().guide.geometry.coordinates,[f.prev,f.start]);
        assert.equal(f.info().state.hover,true);f.writes.length=0;
        assert.equal(f.key(key,{shiftKey}),true);
        assert.deepEqual(f.info(),{guide:empty(),state:{hover:false},cursor:'crosshair'},key);
        assert.deepEqual(f.writes,[['state',{hover:false}],['guide',empty()]],key);
        assert.strictEqual(p.geo(),stroke);assert.strictEqual(f.document.activeElement,map.canvas);
        const clicked=plain(map.unproject(pixel));p.click(pixel);
        assert.deepEqual(plain(p.geo()),[f.prev,clicked]);assert.ok(p.turfDistance(clicked,f.start)>94);
        p.pointer(map.project(f.start));assert.equal(f.info().state.hover,true);
        assert.deepEqual(f.info().guide.geometry.coordinates,[clicked,f.start]);
    }
});

test('a centered exact snap remains valid, while clamped zoom and pitch do not even recheck it',()=>{
    const cases=[
        {key:'+',changed:true},{key:'ArrowRight',shiftKey:true,changed:true},
        {key:'ArrowUp',shiftKey:true,startPitch:59,offCenter:true},{key:'ArrowDown',shiftKey:true,startPitch:0,offCenter:true},
        {key:'+',startScale:370000,offCenter:true},{key:'-',startScale:1700,offCenter:true},
    ];
    for(const {key,shiftKey=false,changed=false,...pose} of cases){
        const f=fixture('new-york',pose),{p,map}=f,pixel=map.project(f.start);
        const base=[...map.center,map.scale,map.pitch,map.bearing];
        p.pointer(pixel);const feedback=f.info();f.writes.length=0;
        const original=map.onKeyboardOrbitOrZoom;let checks=0;
        if(original)map.onKeyboardOrbitOrZoom=()=>{checks++;original();};
        assert.equal(f.key(key,{shiftKey}),true);
        if(original)assert.equal(checks,Number(changed));
        if(!changed)assert.deepEqual([...map.center,map.scale,map.pitch,map.bearing],base);
        assert.deepEqual(f.info(),feedback);assert.deepEqual(f.writes,[]);
        p.click(pixel);assert.deepEqual(plain(p.geo()),[f.prev,f.start]);
    }
});

test('an unsnapped guide is compared with normal click projection, not just station identity',()=>{
    const f=fixture('bangkok',{offCenter:true}),{p,map}=f;
    const pixel={x:f.centerPixel.x+24,y:f.centerPixel.y-25};
    p.pointer(pixel);const shown=f.info();assert.equal(shown.cursor,'crosshair');
    assert.ok(shown.guide.geometry.coordinates.length===2);assert.equal(shown.state.hover,undefined);
    f.writes.length=0;f.key('+');assert.deepEqual(f.writes,[['guide',empty()]]);
    p.pointer(f.centerPixel);const anchored=f.info();f.writes.length=0;
    assert.equal(f.key('ArrowRight',{shiftKey:true}),true);
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.info(),anchored);
});


test('a slightly off-center platform still inside the exact snap threshold keeps its valid feedback',()=>{
    const f=fixture('bangkok'),{p,map}=f,c=f.centerPixel;
    const off=map.unproject({x:c.x+8,y:c.y+4});
    map.setSceneView({center:f.start.map((v,i)=>v+(v-off[i]))});
    const old=map.project(f.start);p.pointer(old);const feedback=f.info();
    assert.equal(feedback.state.hover,true);f.writes.length=0;
    f.key('+');
    const anchor=map.project(f.start),delta=Math.hypot(anchor.x-old.x,anchor.y-old.y);
    assert.ok(delta>2&&delta<15);
    assert.deepEqual(f.info(),feedback);assert.deepEqual(f.writes,[]);
    p.click(old);assert.deepEqual(plain(p.geo()),[f.prev,f.start]);
});

for(const city of ['bangkok','new-york'])test(`${city}: stationary wheel zoom cannot show the wrong next Build point on either edge of a real station snap`,()=>{
    for(const out of [false,true])for(const units of [0,1]){
        const f=fixture(city),{map,p,centerPixel:c}=f;
        const pixel={x:c.x+(out?19:12.6),y:c.y+2.1};
        map.setFeatureState(f.target,{selected:true,queueSize:8});p.pointer(pixel);
        const guide=f.info().guide.geometry.coordinates[1],before=plain(map.unproject(pixel));
        assert.equal(f.info().state.hover===true,!out);
        const geo=p.geo(),undo=p.undo(),redo=p.redo();
        f.writes.length=0;
        const delta=(out?1:-1)*(units===0?240:6);
        assert.equal(f.wheel(pixel,delta,units),true);
        assert.ok(p.turfDistance(before,plain(map.unproject(pixel)))<.00001,'wheel stays exactly anchored at the actual pointer');
        assert.equal(map.scale,58000*Math.exp(out?-.36:.36));
        assert.equal(map.pitch,41);assert.equal(map.bearing,-28);assert.equal(f.motions.length,1);
        assert.deepEqual(f.info().guide,empty());
        assert.equal(f.info().state.hover??false,false);
        assert.equal(f.info().state.selected,true);assert.equal(f.info().state.queueSize,8);
        assert.equal(f.info().cursor,'crosshair');
        assert.deepEqual(f.writes,out?[['guide',empty()]]:[['state',{hover:false}],['guide',empty()]]);
        assert.strictEqual(p.geo(),geo);assert.strictEqual(p.undo(),undo);assert.strictEqual(p.redo(),redo);
        assert.strictEqual(f.document.activeElement,map.canvas);assert.equal(f.refreshes.length,0);
        p.click(pixel);
        assert.deepEqual(plain(p.geo()),[f.prev,out?f.start:plain(map.unproject(pixel))]);
        assert.ok(p.turfDistance(guide,p.geo()[1])>23,'the old graphic disagreed with the real click');
        p.pointer(map.project(f.start));
        assert.equal(f.info().state.hover,true);
        assert.deepEqual(f.info().guide.geometry.coordinates,[p.geo().at(-1),f.start]);
    }
});

test('wheel leaves correct, clamped and armed Move feedback on its existing path',()=>{
    for(const control of ['center','still inside','still outside','clamped','move']){
        const f=fixture('new-york',{startScale:control==='clamped'?370000:58000}),{map,p,centerPixel:c}=f;
        const pixel={x:c.x+(control==='still inside'?6:control==='still outside'?31:control==='move'?12.6:0),y:c.y};
        if(control==='move')p.arm(0);
        p.pointer(pixel);
        const feedback=f.info(),camera=[...map.center,map.scale,map.pitch,map.bearing];
        f.writes.length=0;
        const original=map.onWheelZoom;let checks=0;
        if(original)map.onWheelZoom=()=>{checks++;original();};
        assert.equal(f.wheel(pixel,-240),true);
        if(original)assert.equal(checks,Number(control!=='clamped'));
        if(control==='clamped')assert.deepEqual([...map.center,map.scale,map.pitch,map.bearing],camera);
        assert.deepEqual(f.info(),feedback);assert.deepEqual(f.writes,[]);
        assert.strictEqual(f.document.activeElement,map.canvas);
        if(control==='move')assert.equal(p.armed(),0);
    }
});

for(const city of ['bangkok','new-york'])test(`${city}: Home leaves the true same-pointer append and cannot advertise an old station snap`,t=>{
    const f=fixture(city,{offCenter:true}),{p,map,target}=f,profile=CITY_PROFILES[city];
    const pix=map.project(f.start),drawing=p.geo(),undo=p.undo(),redo=p.redo();
    assert.ok(pix.x>0&&pix.x<map.canvas.clientWidth&&pix.y>0&&pix.y<map.canvas.clientHeight);
    map.paintedTapViewport=[map.canvas.clientWidth,map.canvas.clientHeight];
    map.setFeatureState(target,{selected:true,queueSize:11});p.pointer(pix);
    assert.equal(f.info().state.hover,true);
    assert.deepEqual(f.info().guide.geometry.coordinates,[f.prev,f.start]);
    f.writes.length=0;
    assert.equal(f.key('Home'),true);
    assert.deepEqual(plain(map.center),[...profile.center]);assert.equal(map.scale,profile.scale);
    assert.equal(map.bearing,0);assert.equal(map.pitch,0);
    const targetAfterHome=p.nearestBuildStation(pix);
    assert.equal(targetAfterHome?.properties.name,city==='new-york'?'Bedford Av':undefined);
    const placed=plain(targetAfterHome?.geometry.coordinates??map.unproject(pix)),delta=p.turfDistance(f.start,placed);
    assert.ok(delta>1000,'the painted old guide is nowhere near the actual recovered world point');
    t.diagnostic(`${f.stop.properties.name}: old advertised station is ${Math.round(delta)}m from the actual same-pixel Home click.`);
    assert.deepEqual(f.info(),{guide:empty(),state:{selected:true,queueSize:11,hover:false},cursor:'crosshair'});
    assert.deepEqual(f.writes,[['state',{hover:false}],['guide',empty()]]);
    assert.strictEqual(p.geo(),drawing);assert.strictEqual(p.undo(),undo);assert.strictEqual(p.redo(),redo);
    assert.equal(f.refreshes.length,0);assert.equal(f.motions.length,0);
    assert.strictEqual(f.document.activeElement,map.canvas);
    p.click(pix);
    assert.deepEqual(plain(p.geo()),[f.prev,placed]);assert.equal(p.undo().length,1);assert.equal(p.redo().length,0);
    assert.equal(f.refreshes.length,1);
});

test('Home leaves a true centered preview, no-op and modified Home, armed Move and other tools unchanged',()=>{
    for(const city of ['bangkok','new-york']){
        const f=fixture(city),{p,map}=f,profile=CITY_PROFILES[city],pix=f.centerPixel;
        map.setSceneView({center:profile.center});p.pointer(pix);
        const truthful=f.info(),projection=plain(map.unproject(pix));
        assert.deepEqual(truthful.guide.geometry.coordinates,[f.prev,projection]);
        let checks=0;const recheck=map.onKeyboardOrbitOrZoom;
        map.onKeyboardOrbitOrZoom=()=>{checks++;recheck();};
        f.writes.length=0;
        assert.equal(f.key('Home',{ctrlKey:true}),false);assert.equal(f.key('Home',{metaKey:true}),false);
        assert.equal(f.key('Home',{altKey:true}),false);assert.equal(checks,0);
        assert.equal(map.scale,58000);assert.deepEqual(f.writes,[]);
        assert.equal(f.key('Home'),true);assert.equal(checks,1);
        assert.deepEqual(f.info(),truthful);assert.deepEqual(f.writes,[]);
        assert.equal(f.key('Home'),true);assert.equal(checks,1);
        p.click(pix);assert.deepEqual(plain(p.geo()),[f.prev,projection]);assert.equal(f.refreshes.length,1);
        const snap=fixture(city);
        snap.map.setSceneView({center:profile.center,zoomScale:profile.scale,bearing:0,pitch:1});
        const stationPixel=snap.map.project(snap.start);
        snap.p.pointer(stationPixel);const stillSnapped=snap.info();
        assert.equal(stillSnapped.state.hover,true);
        assert.deepEqual(stillSnapped.guide.geometry.coordinates,[snap.prev,snap.start]);
        snap.writes.length=0;
        assert.equal(snap.key('Home'),true);assert.equal(snap.map.pitch,0);
        assert.deepEqual(snap.info(),stillSnapped);assert.deepEqual(snap.writes,[]);
        snap.p.click(stationPixel);assert.deepEqual(plain(snap.p.geo()),[snap.prev,snap.start]);
        for(const mode of ['armed Move','none','place-station','delete','set-origin']){
            const next=fixture(city),point=next.map.project(next.start);
            if(mode==='armed Move')next.p.arm(0);
            next.p.pointer(point);const before=next.info();
            if(mode!=='armed Move')next.p.tool(mode);
            const drawing=next.p.geo();next.writes.length=0;
            assert.equal(next.key('Home'),true);assert.deepEqual(next.info(),before,mode);
            assert.deepEqual(next.writes,[]);assert.strictEqual(next.p.geo(),drawing);
            if(mode==='armed Move')assert.equal(next.p.armed(),0);
            assert.strictEqual(next.document.activeElement,next.map.canvas);
        }
    }
});


for(const [city,attrs,minMeters] of [
    ['bangkok',{shiftKey:true},105],['new-york',{button:2},250],
])test(city+' physical orbit release drops only the genuinely stale Build snap',()=>{
    const f=fixture(city,{offCenter:true}),{map,p,target}=f;
    const start=map.project(f.start),end={x:start.x-90,y:start.y-67};
    map.setFeatureState(target,{selected:true,queueSize:9});p.pointer(start);
    const prior=f.info(),draft=p.geo(),undo=p.undo(),redo=p.redo();
    assert.deepEqual(prior.guide.geometry.coordinates,[f.prev,f.start]);
    f.writes.length=0;
    f.mouse('pointerdown',start,attrs);f.mouse('pointermove',end,attrs);
    assert.ok(Math.abs(map.bearing+55.9)<1e-9&&Math.abs(map.pitch-56.41)<1e-9);
    assert.deepEqual(f.info(),prior,'active orbit is untouched; reconciliation belongs to release');
    assert.deepEqual(f.writes,[]);
    const expected=p.nearestBuildStation(end)?.geometry.coordinates??map.unproject(end);
    assert.ok(p.turfDistance(f.start,expected)>minMeters);
    f.mouse('pointerup',end,attrs);
    assert.deepEqual(f.info(),{guide:empty(),state:{selected:true,queueSize:9,hover:false},cursor:'crosshair'});
    assert.deepEqual(f.writes,[['state',{hover:false}],['guide',empty()]]);
    assert.strictEqual(p.geo(),draft);assert.strictEqual(p.undo(),undo);assert.strictEqual(p.redo(),redo);
    assert.equal(f.refreshes.length,0);assert.strictEqual(f.document.activeElement,map.canvas);
    const view=[map.bearing,map.pitch,map.scale,...map.center];
    p.click(end);assert.deepEqual(plain(p.geo()),[f.prev,plain(expected)]);
    assert.deepEqual([map.bearing,map.pitch,map.scale,...map.center],view);
    assert.equal(f.refreshes.length,1);assert.equal(p.undo().length,1);
});

test('same-snap and clamped or no-motion physical orbit, ordinary pan and pinch do not clear valid feedback',()=>{
    for(const action of ['same-snap','right-click','clamped','cancel','lost','pan','pinch']){
        const f=fixture('bangkok',{startPitch:action==='clamped'?59:41}),{p,map,centerPixel:start}=f;
        p.pointer(start);const prior=f.info(),orbit=action!=='pan'&&action!=='pinch';
        const attrs=orbit?{button:2}:{};
        f.writes.length=0;
        f.mouse('pointerdown',start,attrs);
        let end=start;
        if(action==='pinch')f.mouse('pointerdown',{x:start.x+40,y:start.y},{pointerId:2,pointerType:'touch'});
        if(action!=='right-click'){
            const deltas={'same-snap':[4,2],clamped:[0,-27],cancel:[88,49],lost:[88,49],pan:[44,18],pinch:[-15,12]};
            const d=deltas[action];end={x:start.x+d[0],y:start.y+d[1]};
            f.mouse('pointermove',end,attrs);
        }
        if(action==='pinch')f.mouse('pointerup',{x:start.x+40,y:start.y},{pointerId:2,pointerType:'touch'});
        f.mouse(action==='cancel'?'pointercancel':action==='lost'?'lostpointercapture':'pointerup',end,attrs);
        assert.deepEqual(f.info(),prior,action);assert.deepEqual(f.writes,[],action);
        assert.equal(p.geo().length,1);assert.equal(map.gesture.size,0);
        if(action==='same-snap')assert.equal(p.nearestBuildStation(end)?.id,f.stop.id);
    }
});

test('a retired orbit completion cannot erase another renderer’s current Build guide',()=>{
    const f=fixture('new-york',{offCenter:true}),{p,map:retired}=f,attrs={button:2};
    const start=retired.project(f.start),end={x:start.x-80,y:start.y-57};
    p.pointer(start);f.mouse('pointerdown',start,attrs);f.mouse('pointermove',end,attrs);
    const current=f.create(),guide=current.getSource('drawing-guide');
    p.pointer(current.project(f.start));const owned=plain(guide.data);
    f.writes.length=0;
    f.mouse('pointerup',end,attrs,retired);
    assert.equal(p.map,current);assert.deepEqual(plain(guide.data),owned);
    assert.deepEqual(f.writes,[]);assert.equal(p.geo().length,1);
});
