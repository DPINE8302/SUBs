import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import maplibregl from 'maplibre-gl';
import {CityCamera,fitGroundBox} from '../city-camera.ts';
import {schematicScaleForZoom,streetZoomForScale,captureMapView,sameHandoffCamera} from '../map-handoff.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const show=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const finder=show('station-finder.ts').replace('export function createStationFinder','function createStationFinder').replace('export type FindPurpose','type FindPurpose');
const renderer=show('schematic-map.ts'),app=show('index.tsx');
const chooser=(s)=>part(s,'        select:(id,purpose)=>','\n        }});').trim().slice('select:'.length)+'\n}';
const code=ts.transpile([
    finder,'const clamp=(v,a,b)=>Math.max(a,Math.min(v,b)),HOME=CITY.center;',
    'class SchematicMap{camera=new CityCamera();center=[...HOME];scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=0;bearing=0;routeFitTerminals=null;draw(){};motionTimer=0;motionUntil=0;',
    'constructor(){this.canvas=canvas;',
    part(renderer,"        this.canvas.addEventListener('keydown'","        this.canvas.addEventListener('pointerup'"),'this.syncCamera();this.draw();}',
    part(renderer,'    private moving(){','    private observer:ResizeObserver'),
    part(renderer,'    invalidateCapturedTap(){','    private relative('),
    part(renderer,'    private resetView(){','    setCityBuildings(data:'),
    part(renderer,'    private paddedFitRect(','    private compactServiceCameraBlocker('),
    part(renderer,'    fitBounds(bounds:','    addMarker('),
    'getSource(id){return id==="stations"?stations:null;}getCanvas(){return this.canvas;}fit(...args){return this.fitBounds(...args);}',
    'setFeatureState(k,v){featureState.set(k.id,v);}}',
    part(app,'function selectStationForInspection(','function stationServiceStop('),
    'let selectedStationId=null,leftPanelMode="station-details",mode="none",panelOpen=true;',
    'const setLeftPanelMode=mode=>leftPanelMode=mode;',
    'const renderStationDetails=()=>{heading.textContent=stations.features.find(s=>s.id===selectedStationId)?.properties.name;};',
    'let map=new SchematicMap();const inspect='+chooser(app)+';',
    'const fit=map.fitBounds;map.fitBounds=function(...args){fitCalls.push(args);return fit.apply(this,args);};',
    'const resize=map.resize;map.resize=function(){resizeCalls.push(1);return resize.call(this);};',
    'createStationFinder({host,stations:()=>stations.features.map(s=>({id:s.id,name:s.properties.name})),',
    'canOpen:()=>!!map.getSource("stations")&&mode==="none",select:inspect});',
    'globalThis.p={map,active:()=>selectedStationId,replace:next=>{map=next;},mode:next=>{mode=next;},select:id=>{selectedStationId=id;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function fixture(city,layout,frame){
    let doc;
    class El{
        constructor(tag){this.tag=tag;}
        children=[];attrs={};dataset={};fields=new Map();open=false;value='';textContent='';
        set innerHTML(s){
            if(this.tag==='dialog')for(const k of ['input','[role=listbox]','.sf-status','h2','.sf-close'])
                this.fields.set(k,new El(k));
        }
        querySelector(k){return this.fields.get(k)??null;}
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        scrollIntoView(){}
        replaceChildren(){this.children=[];}
        append(x){this.children.push(x);}
        insertBefore(x){this.append(x);}
        showModal(){this.open=true;}
        close(){this.open=false;}
        focus(options){doc.activeElement=this;this.focusOptions=options;}
    }
    const appKeys=new Map(),canvasKeys=new Map(),frames=[],fitCalls=[],resizeCalls=[],featureState=new Map();
    const body=new El('body'),host=new El('host'),heading=new El('heading'),outside=new El('external control'),canvas=new El('map canvas');
    canvas.clientWidth=frame.width;canvas.clientHeight=frame.height;
    canvas.getBoundingClientRect=()=>({...frame,right:frame.left+frame.width,bottom:frame.top+frame.height});canvas.addEventListener=(t,fn)=>canvasKeys.set(t,fn);
    doc={body,activeElement:body,createElement:t=>new El(t),addEventListener:(t,f)=>appKeys.set(t,f)};
    const ctx={CITY:CITY_PROFILES[city],CityCamera,fitGroundBox,schematicScaleForZoom,streetZoomForScale,captureMapView,sameHandoffCamera,
        maplibregl,canvas,host,heading,document:doc,navigator:{platform:'MacIntel'},stations:{features:layout.stations},
        stationsToggle:{checked:true},handleLayerToggle(){throw Error('stations should already be shown');},
        stationDetailsPanel:{scrollTop:120,querySelector:k=>k==='[data-station-heading]'?heading:null},
        featureState,fitCalls,resizeCalls,matchMedia:()=>({matches:frame.width<1100}),innerHeight:frame.height,innerWidth:frame.width,
        requestAnimationFrame:f=>frames.push(f),window:{clearTimeout(){},setTimeout(){return 1;}},performance:{now:()=>1}};
    vm.runInNewContext(code,ctx);
    const {map,active}=ctx.p,dialog=body.children[0],input=dialog.querySelector('input');
    const event=(key,over={})=>({key,preventDefault(){this.consumed=true;},...over});
    return {map,active,heading,outside,doc,featureState,fitCalls,resizeCalls,p:ctx.p,ctx,
        find(name,beforeFrame){
            const key=event('k',{metaKey:true});appKeys.get('keydown')(key);assert.ok(dialog.open&&key.consumed);
            input.value=name;input.oninput();assert.equal(dialog.querySelector('[role=listbox]').children.length,1);
            const enter=event('Enter');input.onkeydown(enter);assert.ok(!dialog.open&&enter.consumed);
            assert.strictEqual(doc.activeElement,heading);assert.equal(heading.focusOptions.preventScroll,true);
            assert.equal(frames.length,1);beforeFrame?.();const before=doc.activeElement;frames.shift()();assert.strictEqual(doc.activeElement,before);
        },
        pan(n,key='ArrowRight'){canvas.focus();for(let i=0;i<n;i++){const e=event(key);canvasKeys.get('keydown')(e);assert.ok(e.consumed);}},
    };
}

const cases=[
    ['bangkok',blueCorridorLayout(),'BL30 Sam Yot',{left:0,top:0,width:390,height:740}],
    ['new-york',nycCorridorLayout(),'14 St-Union Sq',{left:0,top:0,width:1360,height:780}],
];
const inMap=(point,frame)=>point.x>=0&&point.x<frame.width&&point.y>=0&&point.y<frame.height;
for(const [city,layout,name,frame] of cases)test(city+': Finder keeps visible reselects still and restores an offscreen exact station',()=>{
    const f=fixture(city,layout,frame),stop=layout.stations.find(s=>s.properties.name===name);assert.ok(stop);
    f.find(name);assert.equal(f.active(),stop.id);assert.equal(f.heading.textContent,name);assert.equal(f.fitCalls.length,1);
    assert.ok(inMap(f.map.project(stop.geometry.coordinates),frame));
    const view=captureMapView(f.map);
    f.find(name);assert.equal(f.fitCalls.length,1);assert.deepEqual(captureMapView(f.map),view);
    f.pan(Math.ceil(frame.width/60)+2);
    assert.ok(f.map.project(stop.geometry.coordinates).x<0,'actual keyboard pan puts the selected station offscreen');
    f.find(name,()=>f.outside.focus());
    assert.equal(f.fitCalls.length,2);
    assert.ok(inMap(f.map.project(stop.geometry.coordinates),frame));
    assert.ok(sameHandoffCamera(captureMapView(f.map),view));
    assert.strictEqual(f.doc.activeElement,f.outside);
    assert.equal(f.active(),stop.id);assert.equal(f.featureState.get(stop.id).selected,true);assert.equal(f.heading.textContent,name);
    f.pan(Math.ceil(frame.height/60)+2,'ArrowDown');
    assert.ok(f.map.project(stop.geometry.coordinates).y<0,'vertical keyboard pan can also take the station offscreen');
    f.find(name);
    assert.equal(f.fitCalls.length,3);
    assert.ok(inMap(f.map.project(stop.geometry.coordinates),frame));
});

test('an indeterminate projection or a superseded inspect request never recenters an existing selection',()=>{
    const [city,layout,name,frame]=cases[0];
    for(const scenario of ['nan','infinite','projection throws','zero canvas width','viewport empty','map not ready','new renderer','new selection','new tool','stations turned off','station moved']){
        const network=structuredClone(layout),f=fixture(city,network,frame);f.find(name);f.pan(Math.ceil(frame.width/60)+2);
        const oldView=captureMapView(f.map);
        f.find(name,()=>{
            if(scenario==='nan')f.map.project=()=>({x:NaN,y:10});
            if(scenario==='infinite')f.map.project=()=>({x:-Infinity,y:10});
            if(scenario==='projection throws')f.map.project=()=>{throw Error('map retired');};
            if(scenario==='zero canvas width')f.map.getCanvas().getBoundingClientRect=()=>({...frame,width:0});
            if(scenario==='viewport empty')f.ctx.innerWidth=0;
            if(scenario==='map not ready')f.map.getSource=()=>undefined;
            if(scenario==='new renderer')f.p.replace({...f.map});
            if(scenario==='new selection')f.p.select(9876);
            if(scenario==='new tool')f.p.mode('draw-track');
            if(scenario==='stations turned off')f.ctx.stationsToggle.checked=false;
            if(scenario==='station moved')network.stations.find(s=>s.properties.name===name).geometry.coordinates[0]+=.001;
        });
        assert.equal(f.fitCalls.length,1,scenario);
        assert.deepEqual(captureMapView(f.map),oldView,scenario);
    }
});

test('Finder still selects a co-located station by its actual directory name and id',()=>{
    const layout=nycCorridorLayout(),active=layout.stations.find(s=>s.id===3),alias=structuredClone(active);
    alias.id=103;alias.properties.id=103;alias.properties.name='Dormant Union Sq alias';
    layout.stations.push(alias);
    const f=fixture('new-york',layout,{left:0,top:0,width:390,height:740});
    for(const stop of [active,alias]){
        f.find(stop.properties.name);
        assert.equal(f.active(),stop.id);assert.equal(f.heading.textContent,stop.properties.name);
    }
});


for(const [city,layout,name,frame] of cases)for(const reselect of [false,true]){
    test(city+': exact later keyboard pan wins over a pending '+(reselect?'offscreen Finder return':'first Finder fit'),()=>{
        const f=fixture(city,layout,frame),stop=layout.stations.find(s=>s.properties.name===name);
        if(reselect){
            f.find(name);
            f.pan(Math.ceil(frame.width/60)+2);
            assert.ok(!inMap(f.map.project(stop.geometry.coordinates),frame));
        }
        const fits=f.fitCalls.length,resizes=f.resizeCalls.length;
        let latest;
        f.find(name,()=>{
            const scheduled=captureMapView(f.map);
            f.pan(1);
            latest=captureMapView(f.map);
            assert.ok(scheduled&&latest&&!sameHandoffCamera(scheduled,latest));
        });
        assert.deepEqual(captureMapView(f.map),latest);
        assert.equal(f.fitCalls.length,fits);assert.equal(f.resizeCalls.length,resizes);
        assert.equal(f.active(),stop.id);assert.equal(f.heading.textContent,name);
        assert.equal(f.featureState.get(stop.id).selected,true);
        assert.strictEqual(f.doc.activeElement,f.map.getCanvas());
    });
}

test('a missing camera reading is not evidence of a newer pose and preserves an ordinary first Finder fit',()=>{
    for(const unreadable of ['when scheduled','during callback']){
        const [city,layout,name,frame]=cases[0],f=fixture(city,layout,frame);
        const getCenter=f.map.getCenter;
        const unavailable=()=>{throw new Error('modeled unreadable camera');};
        if(unreadable==='when scheduled')f.map.getCenter=unavailable;
        f.find(name,()=>{f.map.getCenter=unreadable==='when scheduled'?getCenter:unavailable;});
        f.map.getCenter=getCenter;
        assert.equal(f.fitCalls.length,1);assert.equal(f.resizeCalls.length,1);
        assert.equal(f.heading.textContent,name);assert.strictEqual(f.doc.activeElement,f.heading);
    }
});


test('an intervening input returning to the same effective pose does not suppress the Finder fit',()=>{
    const [city,layout,name,frame]=cases[0],f=fixture(city,layout,frame);
    f.find(name,()=>{
        const scheduled=captureMapView(f.map);
        f.pan(1);
        assert.ok(!sameHandoffCamera(scheduled,captureMapView(f.map)));
        f.map.jumpTo(scheduled);
        assert.ok(sameHandoffCamera(scheduled,captureMapView(f.map)));
    });
    assert.equal(f.fitCalls.length,1);assert.equal(f.resizeCalls.length,1);
    assert.strictEqual(f.doc.activeElement,f.map.getCanvas());
});
