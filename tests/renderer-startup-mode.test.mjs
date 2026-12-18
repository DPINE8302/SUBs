import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {captureMapView} from '../map-handoff.ts';
import {DRAFT_KEY,createDraftWriteGuard,saveDraft} from '../scenario-storage.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const source=ts.transpile([
    'let map,preferredBasemapLoaded=false,selectedStationId=null,selectedLineId=null,panelOpen=false,leftPanelMode="construction";',
    'let lastSavedTimestamp=0,savedMinute=0,draftWriteGuard,simulationProgress={simTime:0,budget:5e9};',
    'let lines={features:[]},stations={features:[]};',
    part('async function handleSaveApiConfig(', 'function showApiConfigPanel('),
    part('function readMapSetting(', 'function initSimulationWorker()'),
    part('async function main() {', '\nmain();'),
    'globalThis.p={main,switchMapRenderer,handleSaveApiConfig,get map(){return map;},get network(){return {lines:lines.features,stations:stations.features};},get clock(){return simulationProgress;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const STYLE='https://map-style.fixture.invalid/vector.json', NEXT='https://next-style.fixture.invalid/vector.json';
const PUBLIC='https://public-map.fixture.invalid/style';
function fixture(query='',custom=''){
    const base='https://metro.fixture.invalid/SUBs/',location=new URL(base+query),original=location.href;
    const rows=new Map([['mapStyleUrl',custom],['mapAccessToken','']]),reads=[],writes=[],requests=[],instances=[],notices=[],timers=[],worker=[];
    const localStorage={getItem(k){reads.push(k);return rows.get(k)??null;},setItem(k,v){writes.push([k,v]);rows.set(k,v);}};
    const layout=blueCorridorLayout(),progress={simTime:26900,budget:123456789};
    saveDraft(localStorage,layout,progress,1000);writes.length=0;reads.length=0;
    const saved=rows.get(DRAFT_KEY);assert.ok(saved);
    const noop=()=>{};
    class Node{
        style={};dataset={};children=[];attrs={};value='';
        append(el){this.children.push(el);el.parent=this;}
        remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
        setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}
    }
    const root=new Node(),uiContainer=new Node(),saveBtn=new Node(),modeBtn=new Node(),copy=new Node(),token=new Node(),draftStatus=new Node();
    class Renderer{
        center=[100.50,13.75];zoom=12;pitch=0;bearing=0;sources=new Map();handlers=new Map();
        constructor(host){this.surface=new Node();host.append(this.surface);}
        getSource(k){return this.sources.get(k);}getLayer(){return null;}
        getCenter(){return {lng:this.center[0],lat:this.center[1]};}getZoom(){return this.zoom;}getPitch(){return this.pitch;}getBearing(){return this.bearing;}
        jumpTo(v){this.center=[...v.center];this.zoom=v.zoom;this.pitch=v.pitch;this.bearing=v.bearing;}
        on(k,f){this.handlers.set(k,f);}fire(k){this.handlers.get(k)?.({});}
        remove(){this.surface.remove();}
    }
    class SchematicMap extends Renderer{}
    class Street extends Renderer{constructor(options){super(options.container);this.options=options;instances.push(this);}}
    const ctx={URL,URLSearchParams,AbortSignal,location,localStorage,createDraftWriteGuard,captureMapView,SchematicMap,maplibregl:{Map:Street},
      CITY:{center:[100.5,13.75]},NYC_MODE:false,ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,ordinaryResetComplete:false,isPlaying:false,
      uiContainer,mapModeButton:modeBtn,apiConfigModal:new Node(),
      document:{querySelector:q=>q==='#map'?root:q==='#save-now-btn'?saveBtn:null,
        getElementById:k=>k==='map'?root:k==='style-url-input'?copy:k==='access-token-input'?token:null,createElement:()=>new Node()},
      window:{addEventListener:noop},draftStatus,practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},nycDemandState:'ready',
      fetch:async url=>{requests.push(url);return {ok:true,json:async()=>({version:8,sources:{openmaptiles:{}},layers:[]})};},
      OPENFREEMAP_STYLE:PUBLIC,matchMedia:()=>({matches:false}),setTimeout(fn,ms){timers.push({fn,ms});return timers.length;},
      showBanner:text=>notices.push(text),showErrorBanner:text=>notices.push(text),showApiConfigPanel:noop,hideApiConfigPanel:noop,
      renderUI:noop,initSimulationWorker:noop,updateProgressDisplay:noop,offerEditionMigration:noop,addProgressReset:noop,
      simulationWorker:{postMessage:m=>worker.push(m.type)},loadScenario(l){ctx.p.adopt(l);},
      refreshSix:noop,handleLayerToggle:noop,paintStationQueueHalos:noop,currentStationQueues:()=>null,watchNycBuildingViewport:noop,
      updateDrawingUIState:noop,renderFirstService:noop,syncJourneyFitCapability:noop,removePracticeSites:noop,onMapClick:noop,onMapMouseMove:noop,updateApiBanner:noop};
    vm.runInNewContext(source+"\nglobalThis.p.adopt=l=>{lines={features:l.lines};stations={features:l.stations};};\nfunction setupMapLayers(){map.sources.set('lines',lines);map.sources.set('stations',stations);}",ctx);
    return {p:ctx.p,rows,reads,writes,requests,instances,timers,worker,original,location,saved,layout,progress,copy,uiContainer,
        assertUnchanged(){assert.equal(rows.get(DRAFT_KEY),saved);assert.equal(location.href,original);assert.equal(ctx.p.clock.simTime,progress.simTime);},
        streetReady(){instances.at(-1).fire('style.load');assert.equal(uiContainer.dataset.mapMode,'street');assert.equal(uiContainer.dataset.mapReady,'true');},
        setStyle(value){copy.value=value;return ctx.p.handleSaveApiConfig();}};
}

test('a cold explicit Simple link never instantiates Street because of a saved custom style',async()=>{
    const f=fixture('?city=bangkok&map=simple',STYLE);
    await f.p.main();
    assert.equal(f.uiContainer.dataset.mapMode,'simple');assert.equal(f.uiContainer.dataset.mapReady,'true');
    assert.equal(f.instances.length,0);assert.deepEqual(f.requests,[]);
    assert.equal(f.reads.includes('mapStyleUrl'),false,'saved style is not used to pick the entry renderer');
    assert.deepEqual(f.p.map.getSource('lines').features.map(l=>l.geometry.coordinates),f.layout.lines.map(l=>l.geometry.coordinates));
    assert.deepEqual(f.writes,[]);f.assertUnchanged();
});

test('an explicit Simple start keeps both runtime Street and the intentional custom style Settings action',async()=>{
    const f=fixture('?map=simple',STYLE);await f.p.main();assert.equal(f.instances.length,0);
    await f.p.switchMapRenderer();f.streetReady();assert.equal(f.instances[0].options.style,STYLE);
    assert.deepEqual(f.requests,[]);assert.deepEqual(f.writes,[]);f.assertUnchanged();
    await f.p.switchMapRenderer();assert.equal(f.uiContainer.dataset.mapMode,'simple');
    await f.setStyle(NEXT);f.streetReady();assert.equal(f.instances[1].options.style,NEXT);
    assert.deepEqual(f.writes,[['mapStyleUrl',NEXT],['mapAccessToken','']]);f.assertUnchanged();
    await f.setStyle('');assert.equal(f.uiContainer.dataset.mapMode,'simple');assert.equal(f.instances.length,2);f.assertUnchanged();
});

test('default renderer choice and explicit Street still follow the existing custom and public paths',async()=>{
    for(const [query,custom,expected] of [['',STYLE,'custom'],['?map=street',STYLE,'custom'],['?map=street','','public'],['','','simple']]){
        const f=fixture(query,custom);await f.p.main();
        if(expected==='simple'){assert.equal(f.uiContainer.dataset.mapMode,'simple');assert.equal(f.instances.length,0);}
        else {f.streetReady();assert.equal(f.instances.length,1);}
        if(expected==='custom'){assert.equal(f.instances[0].options.style,STYLE);assert.deepEqual(f.requests,[]);}
        if(expected==='public'){assert.equal(f.instances[0].options.style.version,8);assert.deepEqual(f.requests,[PUBLIC]);}
        assert.deepEqual(f.writes,[]);f.assertUnchanged();
    }
});
