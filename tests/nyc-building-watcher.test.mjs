import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as building from '../nyc-building-geometry.ts';
import * as camera from '../map-handoff.ts';

const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const downloads=[],originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch;});
globalThis.fetch=async url=>{
    assert.equal(url.protocol,'file:');
    assert.match(url.pathname,/\/assets\/cities\/NYC\/nyc-building-[a-z-]+\.json\.gz$/);
    downloads.push(url.pathname.split('/').at(-1));
    return new Response(readFileSync(url));
};
function fixture(){
    const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
    const code=ts.transpile([
        'let map,preferredBasemapLoaded=false,selectedStationId=null,selectedLineId=null,nycBuildingRequest=0;',
        'let panelOpen=false,leftPanelMode="construction",lines={features:[]},stations={features:[]};',
        part(app,'function watchNycBuildingViewport(', 'const surveyWater='),
        part(app,'function readMapSetting(', 'function initSimulationWorker()'),
        'startSchematic();globalThis.p={switchMapRenderer,get current(){return map;}};',
    ].join('\n'),{target:ts.ScriptTarget.ES2022});
    class Node{
        parent=null;children=[];attributes={};style={};dataset={};
        append(el){el.parent=this;this.children.push(el);}
        remove(){if(this.parent)this.parent.children=this.parent.children.filter(el=>el!==this);}
        setAttribute(k,v){this.attributes[k]=v;}removeAttribute(k){delete this.attributes[k];}
    }
    const bounds0=[-73.9945,40.735,-73.987,40.7392],bounds1=[-73.985,40.716,-73.977,40.720];
    const root=new Node(),uiContainer=new Node(),mapModeButton=new Node(),tilt=new Node(),native=[];
    class Renderer{
        events=new Map();sources=new Map();surface=new Node();tileLoads=[];styleChanges=[];
        center=[-73.99,40.736];zoom=13.5;pitch=15;bearing=0;bbox=bounds0.slice();
        constructor(host){this.host=host;host.append(this.surface);}
        getCenter(){return {lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}
        getPitch(){return this.pitch;}getBearing(){return this.bearing;}getCanvas(){return this.surface;}
        jumpTo(v){this.center=v.center.slice();this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
        getBounds(){const [w,s,e,n]=this.bbox;return {getWest:()=>w,getSouth:()=>s,getEast:()=>e,getNorth:()=>n};}
        on(k,fn){if(!this.events.has(k))this.events.set(k,new Set());this.events.get(k).add(fn);}
        off(k,fn){this.events.get(k)?.delete(fn);}
        fire(k,e={}){for(const fn of [...(this.events.get(k)??[])])fn(e);}
        getSource(id){return this.sources.get(id);}
        remove(){this.surface.remove();this.removed=true;}
    }
    let failNext=false,holdNext=null;
    class SchematicMap extends Renderer{setCityBuildings(pack){this.tileLoads.push(pack.features.length);}}
    class Street extends Renderer{
        constructor(opts){super(opts.container);if(failNext){failNext=false;throw Error('test native construction failure');}native.push(this);}
        setStyle(style,options){this.styleChanges.push({style,options});this.sources.clear();}
    }
    const noop=()=>{},timers=new Map(),loads=[],pending=[],listeners=new Set(),streetWrites=[];
    let i=0;
    const buildingsToggle={checked:true,addEventListener(k,fn){assert.equal(k,'change');listeners.add(fn);},
        removeEventListener(k,fn){listeners.delete(fn);},fire(){for(const fn of [...listeners])fn();}};
    const doc={activeElement:null,createElement:()=>new Node(),querySelector:k=>k==='#map'?root:null,
        getElementById:k=>k==='map'?root:k==='atlas-camera-mode'?tilt:null};
    const ctx={SchematicMap,maplibregl:{Map:Street},document:doc,uiContainer,mapModeButton,simulationWorker:{postMessage(){}},
        NYC_MODE:true,ARL_MODE:false,RUSH_MODE:false,isPlaying:false,cityVolumeVisibility:true,ACTIVE_CITY:'new-york',CITY:{center:[-73.9858,40.73]},
        ...camera,buildingsToggle,chooseMapMode:noop,
        showBanner:noop,removePracticeSites:noop,onMapClick:noop,onMapMouseMove:noop,updateApiBanner:noop,
        setupMapLayers(){vm.runInContext("map.sources.set('lines',{});",ctx);},refreshSix:noop,handleLayerToggle:noop,
        paintStationQueueHalos:noop,currentStationQueues:()=>null,updateDrawingUIState:noop,
        practiceButton:{},demoButton:{},nycDemandState:'ready',expressDemoButton:{},blueCorridorButton:{},
        renderFirstService:noop,fitCityCorridor:noop,syncJourneyFitCapability:noop,
        loadNycBuildings(box){
            loads.push(box);const raw=building.loadNycBuildings(box);
            const work=holdNext?Promise.all([raw,holdNext]).then(([pack])=>pack):raw;
            holdNext=null;pending.push(work);return work;
        },
        updateDataSource(name,data){assert.equal(name,'mapped-buildings');streetWrites.push(data.features.length);},
        localStorage:{getItem:()=>null},location:{search:'?map=simple',href:'https://fixture.invalid/'},
        URL,URLSearchParams,AbortSignal,OPENFREEMAP_STYLE:'https://style.invalid/v8',
        fetch:async url=>{assert.equal(url,'https://style.invalid/v8');return {ok:true,json:async()=>({version:8,glyphs:'font',sources:{openmaptiles:{}},layers:[]})};},
        setTimeout:()=>1,matchMedia:()=>({matches:false}),
        window:{setTimeout(fn){timers.set(++i,fn);return i;},clearTimeout(n){timers.delete(n);}},
    };
    vm.createContext(ctx);vm.runInContext(code,ctx);
    const runTimers=()=>{const queued=[...timers.values()];timers.clear();for(const run of queued)run();return queued.length;};
    const settle=async()=>{await Promise.all(pending.splice(0));await Promise.resolve();};
    return {p:ctx.p,native,buildingsToggle,loads,streetWrites,timers,listeners,bounds1,tilt,runTimers,settle,
        failNextStreet(){failNext=true;},
        holdOne(){let release;holdNext=new Promise(r=>{release=r;});return release;},
        async flush(){const n=runTimers();await settle();return n;}};
}
test('one active watcher survives public Street style restarts and native fallback, using the real viewport pack once',async()=>{
    const f=fixture();await f.flush();
    assert.equal(f.listeners.size,1);
    const old=f.p.current,view=camera.captureMapView(old);
    await f.p.switchMapRenderer();
    assert.equal(old.removed,true);assert.equal(f.listeners.size,0);
    const street=f.native.at(-1);
    street.fire('style.load');await f.flush();
    assert.equal(f.listeners.size,1);
    const painted=f.streetWrites.length;
    street.fire('error',{error:{message:'glyphs unavailable'}});
    assert.equal(street.styleChanges.length,1);assert.equal(f.listeners.size,0);
    street.fire('style.load');assert.equal(await f.flush(),1);
    assert.equal(f.listeners.size,1);assert.equal(f.streetWrites.length,painted+1,'new style must rehydrate even the same viewport');
    const loads=f.loads.length,files=downloads.length;
    street.bbox=f.bounds1.slice();street.fire('moveend');
    assert.equal(await f.flush(),1);
    assert.equal(f.loads.length-loads,1);assert.equal(f.streetWrites.at(-1),893);
    assert.ok(downloads.length-files<=1,'underlying tile cache is unchanged');
    const styleWrites=f.streetWrites.length;
    street.setStyle({version:8},{diff:false});street.fire('style.load');
    assert.equal(f.listeners.size,1,'a new style replaces the same renderer watcher even outside the glyph workaround');
    assert.equal(await f.flush(),1);assert.equal(f.streetWrites.length,styleWrites+1);
    street.fire('webglcontextlost');
    const simple=f.p.current;assert.notStrictEqual(simple,old);assert.equal(street.removed,true);
    assert.equal(f.listeners.size,1);assert.equal(await f.flush(),1);
    assert.deepEqual(camera.captureMapView(simple),view);
    const tilt=f.tilt.textContent;street.pitch=0;street.fire('moveend');
    assert.equal(f.tilt.textContent,tilt);assert.equal(f.timers.size,0);
    f.buildingsToggle.checked=false;f.buildingsToggle.fire();
    const after=f.loads.length;
    assert.equal(await f.flush(),1);assert.equal(f.loads.length,after);
});

test('retiring or reloading the same native map refuses late pack writes and cancels queued viewport work',async()=>{
    const f=fixture();await f.flush();
    await f.p.switchMapRenderer();const street=f.native.at(-1);
    street.fire('style.load');await f.flush();const painted=f.streetWrites.length;
    const release=f.holdOne();street.bbox=f.bounds1.slice();street.fire('moveend');
    assert.equal(f.runTimers(),1);
    street.fire('error',{error:{message:'glyphs unavailable'}});
    release();await f.settle();
    assert.equal(f.streetWrites.length,painted,'old result cannot publish while the styles are being replaced');
    street.fire('style.load');await f.flush();
    assert.equal(f.streetWrites.length,painted+1);
    street.bbox=[-73.989,40.746,-73.984,40.749];street.fire('moveend');
    assert.equal(f.timers.size,1);
    const paints=f.streetWrites.length;
    street.fire('webglcontextlost');
    assert.equal(f.timers.size,1,'only the new Simple viewport timer remains');
    assert.equal(await f.flush(),1);assert.equal(f.streetWrites.length,paints);
    assert.equal(f.listeners.size,1);
});

test('a failed native constructor keeps the active Simple watcher and its real viewport working',async()=>{
    const f=fixture();await f.flush();
    const simple=f.p.current,count=simple.tileLoads.length;
    f.failNextStreet();await f.p.switchMapRenderer();
    assert.strictEqual(f.p.current,simple);assert.notEqual(simple.removed,true);
    assert.equal(f.listeners.size,1);
    simple.bbox=f.bounds1.slice();simple.fire('moveend');
    assert.equal(await f.flush(),1);
    assert.equal(simple.tileLoads.length,count+1);
    assert.equal(simple.tileLoads.at(-1),893);
});
