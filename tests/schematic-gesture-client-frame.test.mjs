import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,DEG_M} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {stationLabelTarget} from '../schematic-label-layout.ts';
import {editTrackDraft} from '../track-blueprint.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),renderer=read('schematic-map.ts'),appearance=read('atlas-appearance.css');
const from=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
assert.match(appearance,/--atlas-short-panel:clamp\(246px,44vw,306px\)/);
assert.match(appearance,/left:calc\(var\(--atlas-short-panel\) \+ 15px\);right:0;bottom:var\(--atlas-stack\)/);
assert.match(appearance,/--atlas-status-h:48px;--atlas-tools-h:54px;/);
const code=ts.transpile([
    'class SchematicMap{canvas=canvas;host=host;listeners=new Map();stationLabelTargets=[];gesture=new Map();moved=false;cancel=false;orbit=false;camera=camera;pitch=0;bearing=0;scale=20000;center=target;routeFitTerminals=null;scaleMin=1700;scaleMax=370000;',
    'constructor(){this.on("click",onMapClick);this.syncCamera();',
    from(renderer,"        this.canvas.addEventListener('pointerdown'","    getCanvas(){"),
    from(renderer,'    on(event:string','    setCityBuildings('),
    from(renderer,'    private changeZoom(','    focusJourney():'),
    'moving(){motion.push("moving");} draw(){} getLayer(id){return id==="lines-main"?{}:null;}}',
    'let mode="draw-track",leftPanelMode="construction",panelOpen=false,stationService=null,constructionBtn=null,drawingLinePoints=[seed],draftUndo=[],draftRedo=[],pendingDemandTap=null,moveDraftHandle=-1;',
    from(app,'function turfDistance(','\n}').concat('\n}'),
    from(app,'function draftOptionsOpen(){','function selectStationForInspection('),
    from(app,'function dismissInspector(){','function renderStationDetails('),
    from(app,'function nearestBuildStation(','function removableMapHit('),
    from(app,'function onMapClick(e: any)','// --- INITIALIZATION ---'),
    from(app,"    mapActions.querySelector<HTMLButtonElement>('[data-map-options]')!.onclick=",'    const done=mapActions.'),
    'const map=new SchematicMap();globalThis.probe={map,dismissInspector,open:()=>panelOpen,draft:()=>drawingLinePoints,history:()=>draftUndo};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const screen={x:451,y:150},second={x:510,y:180};
const move=(p,dx=0,dy=0)=>({x:p.x+dx,y:p.y+dy});
const noop=()=>{};
function fixture(city){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const target=layout.stations[0].geometry.coordinates,seed=layout.stations[1].geometry.coordinates;
    const CITY=CITY_PROFILES[city],camera=new CityCamera(),events=new Map(),captures=[],edits=[],motion=[];
    const w=667,h=390,dock=102,left=Math.min(306,Math.max(246,w*.44))+15;
    const box=(x,end)=>({left:x,top:0,width:w-x,height:end,right:w,bottom:end});
    const large=box(0,h),small=box(left,h-dock);
    const uiContainer={dataset:{tool:'draw-track',panel:'map'},querySelector:()=>null};
    const frame=()=>uiContainer.dataset.panel==='open'?small:large;
    const options={setAttribute:noop,focus(){document.activeElement=options;}},
        detail={getBoundingClientRect:()=>({top:80}),focus(){document.activeElement=detail;}};
    const document={activeElement:options,getElementById:()=>detail,querySelector:()=>null};
    const leftPanelContainer={querySelector:()=>null,contains:el=>el===detail};
    const panel={scrollTop:0,getBoundingClientRect:()=>({top:45})};
    let dpr=1;
    const canvas={get clientWidth(){return Math.round(frame().width);},get clientHeight(){return frame().height;},
        get width(){return Math.round(this.clientWidth*dpr);},get height(){return Math.round(this.clientHeight*dpr);},
        getBoundingClientRect:frame,addEventListener:(name,fn)=>events.set(name,fn),setPointerCapture:id=>captures.push(id)};
    const ctx={RUSH_MODE:false,CITY,HOME:CITY.center,canvas,camera,target,seed,stationLabelTarget,editTrackDraft,motion,uiContainer,
        host:{ownerDocument:{getElementById:()=>uiContainer}},
        document,leftPanelContainer,constructionPanel:panel,mapActions:{querySelector:()=>options},
        stations:{features:layout.stations},modeHint:{},SNAP_THRESHOLD:15,clamp:(n,min,max)=>Math.max(min,Math.min(max,n)),
        matchMedia:q=>({matches:q==='(max-width:700px)'||q==='(pointer: coarse)'}),
        watchInspector:noop,updateRidershipVisibility:noop,closeMapLayers:noop,eraseCohortOverlay:noop,
        refreshDraftEditor:()=>edits.push(1)};
    vm.runInNewContext(code,ctx);
    const p=ctx.probe,map=p.map;
    const projectFrame=(ratio=dpr)=>{
        dpr=ratio;map.resize();
        // Reuse the unchanged completed-paint tap stamp; browser paint tests live separately.
        map.paintedTapViewport=[canvas.clientWidth,canvas.clientHeight];
    };
    projectFrame();
    const ev=(type,xy,id=3,attrs={})=>events.get(type)({type,clientX:xy.x,clientY:xy.y,pointerId:id,
        pointerType:'touch',button:0,isTrusted:true,...attrs});
    return {map,ev,edits,motion,frame,projectFrame,captures,target,draft:()=>JSON.stringify(p.draft()),history:()=>p.history().length,
        view:()=>[map.getCenter().lng,map.getCenter().lat,map.scale,map.getPitch(),map.getBearing()],centerM:([lon,lat])=>
            Math.hypot((map.getCenter().lng-lon)*CITY.longitudeScale,map.getCenter().lat-lat)*DEG_M,
        open(on,render=true){
            if(on)options.onclick();else p.dismissInspector();
            assert.equal(p.open(),on);assert.strictEqual(document.activeElement,on?detail:options);
            if(render)projectFrame();
        },
        station:()=>move(map.project(target),frame().left,frame().top)};
}
function compare(v,a,b,note=''){
    const gap=a.centerM(b.view());
    assert.ok(gap<.0001,'no camera motion beyond the exact physical sample '+note+' ('+gap.toFixed(3)+' m extra)');
    const view=a.view();for(let i=2;i<5;i++)assert.ok(Math.abs(view[i]-b.view()[i])<1e-9);
    assert.equal(a.history(),0);assert.equal(a.draft(),v);
}
function release(f,pos,id=3){f.ev('pointerup',pos,id);assert.equal(f.edits.length,0);}
for(const city of ['bangkok','new-york']){
    test(city+' stable or one-pixel held touch cannot become a pan or append after the real Options reflow',()=>{
        for(const opens of [true,false])for(const px of [0,1])for(const rendered of [true,false]){
            const f=fixture(city);if(!opens)f.open(true);
            const saved=f.draft(),before=f.view();f.ev('pointerdown',screen);
            f.open(opens,rendered);f.ev('pointermove',move(screen,px));
            assert.deepEqual(f.view(),before);assert.equal(f.motion.length,0,'sub-threshold input stays a held press');
            release(f,move(screen,px));assert.equal(f.draft(),saved);assert.equal(f.history(),0);
            if(!rendered)f.projectFrame();
            const s=f.station();f.ev('pointerdown',s);f.ev('pointerup',s);
            assert.equal(f.edits.length,1);assert.deepEqual(JSON.parse(f.draft()).at(-1),f.target);
        }
    });

    test(city+' established touch drag and two-finger movement use the same fresh client frame after either Options transition',()=>{
        for(const opens of [true,false])for(const kind of ['drag','pinch'])for(const px of [0,1])for(const rendered of [true,false]){
            const f=fixture(city),steady=fixture(city),keep=f.draft();
            if(!opens)f.open(true);if(opens)steady.open(true);
            // Match start-of-sample cameras, while one held press still remembers the old CSS frame.
            const pose={pitch:33,bearing:25};
            f.map.setSceneView(pose);steady.map.setSceneView(pose);
            for(const a of [f,steady]){
                a.ev('pointerdown',screen);
                if(kind==='drag')a.ev('pointermove',move(screen,10));
                else a.ev('pointerdown',second,4);
            }
            const last=kind==='drag'?move(screen,10):screen;
            const [lng,lat]=f.view();
            steady.map.setSceneView({center:[lng,lat]});
            f.open(opens,rendered);
            const next=move(last,px);
            f.ev('pointermove',next);steady.ev('pointermove',next);
            compare(keep,f,steady,JSON.stringify({opens,kind,px,rendered}));
            if(px===0)assert.ok(f.centerM([lng,lat])<.0001,'projection-only refresh has no camera motion');
            if(kind==='pinch'&&px===1)assert.ok(f.map.scale<20000,'actual pinch still shrinks');
            if(kind==='drag'&&px===1)assert.ok(f.centerM([lng,lat])>2,'established physical drag still moves');
            release(f,next);release(steady,next);
            if(kind==='pinch'){release(f,second,4);release(steady,second,4);}
        }
    });
}

test('DPR-only projects the same positions, and normal touch still appends or pinches as before',()=>{
    for(const city of ['bangkok','new-york']){
        const tap=fixture(city),where=tap.station();tap.ev('pointerdown',where);tap.projectFrame(2);tap.ev('pointerup',where);
        assert.deepEqual(JSON.parse(tap.draft()).at(-1),tap.target);assert.equal(tap.edits.length,1);
        const zoom=fixture(city),same=fixture(city),before=zoom.draft();
        for(const f of [zoom,same]){f.ev('pointerdown',screen);f.ev('pointerdown',second,4);}
        zoom.projectFrame(2);
        for(const f of [zoom,same])f.ev('pointermove',move(screen,-12));
        compare(before,zoom,same);assert.ok(zoom.map.scale>20000);
        release(zoom,move(screen,-12));release(zoom,second,4);
    }
});
