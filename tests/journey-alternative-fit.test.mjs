import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,fitGroundPoints,clearGroundRect} from '../city-camera.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {CITY_PROFILES} from '../city-profile.ts';
const file=name=>new URL('../'+name,import.meta.url);
const workerUrl=file('simulation.worker.ts'),raw=readFileSync(workerUrl,'utf8'),deps={};
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps[fileName]=await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function engine(city,layout){
    const pending=new Map(),self={postMessage(m){pending.get(m.type)?.(m.payload);},
        async fetch(u){assert.equal(u.protocol,'file:');return new Response(gunzipSync(readFileSync(u)));}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city});send('UPDATE_NETWORK',{revision:1,...layout,persist:false});
    return (type,result,payload)=>new Promise(resolve=>{pending.set(result,resolve);send(type,payload);});
}
const app=readFileSync(file('index.tsx'),'utf8'),mapCode=readFileSync(file('schematic-map.ts'),'utf8');
const slice=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    'const HOME=CITY.center,clamp=(v,a,b)=>Math.min(Math.max(v,a),b);',
    'class SchematicMap {camera=new CityCamera();scale=CITY.scale;scaleMin=1700;scaleMax=370000;pitch=32;bearing=19;center=[...HOME];draw(){};sources=setupSources();canvas=canvas;host=host;',
    'calls=0;getLayer(id){return {source:id};}getSource(id){return this.sources.get(id);}',
    slice(mapCode,'    private syncCamera(){','    getBounds()'),
    slice(mapCode,'    setSceneView(v:{','    setCityBuildings(data:'),
    slice(mapCode,'    focusJourney():boolean{','    private paddedFitRect('),
    slice(mapCode,'    private features(l:Layer)','    queryRenderedFeatures('),
    '}',
    'class Street {sources=setupSources();calls=0;getSource(id){return this.sources.get(id);}fitBounds(){this.calls++;}}',
    'class Bounds {extend(){return this;}};const maplibregl={LngLatBounds:Bounds};let map=new SchematicMap();',
    'const original=map;',
    slice(app,'function updateDataSource(', '// --- LOGIC ---'),
    slice(app,'function mapFullWalk(', 'function requestFullWalk('),
    slice(app,'function mapDrivingRoute(', 'function requestDrive('),
    slice(app,'function mapCurrentJourneyPaths(', 'function clearStationHover('),
    'function renderActions(){const container=journeyPlannerPanel;',
    slice(app,'    const alternativeFit=!journeyResult?.route&&hasVisibleJourneyAlternative();','    const demo=document.getElementById('),
    '}',
    'globalThis.p={get map(){return map;},original,renderActions,fitJourney,refresh(){mapCurrentJourneyPaths();mapJourneyPoints();syncJourneyFitCapability();},street(){map=new Street();},simple(){map=new SchematicMap();}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const paths=['journey-road','journey-full-walk','journey-route','journey-walk','journey-points'];
function fixture(city,width,options){
    const noop=()=>{},fitNodes=[],created=[];
    const focusMoves=[],foreign={};
    const toggle={focus(o){focusMoves.push({...o});document.activeElement=toggle;}};
    const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
    const rect=box(0,0,width,844),obstacles={
        '#map-inspector':width<701?box(8,432,width-8,835):box(8,100,313,676),
        '[aria-label="Map camera"]':box(width-56,224,width-7,392)};
    const planner={querySelector(q){
        if(q==='.journey-result')return {querySelector:()=>({after(actions){fitNodes.push(actions.children[0]);}})};
        if(q==='.journey-map-controls .sf-fit')return fitNodes.at(-1);
        if(q==='[data-journey-fit-state]')return created.find(el=>el.dataset.journeyFitState==='');
        if(q.includes('[data-toggle-driving]'))return toggle;
    }};
    const document={activeElement:foreign,
       createElement(tag){const el={tag,dataset:{},hidden:false,children:[],setAttribute(){},append(...x){this.children.push(...x);}};created.push(el);return el;},
       getElementById(id){assert.equal(id,'journey-results-container');return {append(actions){fitNodes.push(actions.children[0]);}};}};
    const ctx={...options,CityCamera,fitGroundPoints,clearGroundRect,CITY:CITY_PROFILES[city],panelOpen:true,leftPanelMode:'journey-planner',
       drivePending:false,fullWalkPending:false,tripChecking:false,tripNeedsRefresh:false,tripRefreshFocus:false,document,
       canvas:{clientWidth:rect.width,clientHeight:rect.height,getBoundingClientRect:()=>rect},
       host:{ownerDocument:{getElementById:()=>({dataset:{panel:'open'},querySelector:q=>obstacles[q]&&{getBoundingClientRect:()=>obstacles[q]}})}},
       setupSources:()=>new Map(['lines',...paths].map(id=>{const s={data:{features:[]},setData(d){s.data=d;}};return [id,s];})),
       journeyPlannerPanel:planner,leftPanelContainer:{getBoundingClientRect:()=>obstacles['#map-inspector']},
       matchMedia:q=>({matches:q==='(max-width:1099px)'?width<=1099:width>=1100}),
       renderJourneyPlannerPanel:noop,updateJourneyAge:noop};
    vm.runInNewContext(code,ctx);const f={p:ctx.p,ctx,fitNodes,rect,obstacles,document,toggle,foreign,focusMoves};
    return f;
}
const css=readFileSync(file('journey-refresh.css'),'utf8');
assert.match(css,/\[data-journey-fit-alternative\]\[hidden\]\s*\{display:none/);
for(const city of ['bangkok','new-york'])test(`${city}: opted-in mapped alternatives fit in Simple with no rail result`,{timeout:10000},async()=>{
    const ny=city==='new-york',layout={lines:[],stations:[]};
    const origin=ny?[-74.002578,40.739777]:[100.48708,13.7468],destination=ny?[-73.99099,40.73448]:[100.501,13.7489];
    const data={request:5,dispatchRevision:0,origin,destination},send=engine(city,layout);
    const journey=await send('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',data);
    const drive=(await send('PLAN_DRIVE','DRIVE_PLAN_RESULT',data)).road;
    const walk=ny?(await send('PLAN_FULL_WALK','FULL_WALK_RESULT',data)).walk:null;
    assert.equal(journey.route,undefined);assert.equal(drive.state,'routed');if(walk)assert.equal(walk.state,'routed');
    const kinds=walk?['drive','walk','drive+walk']:['drive'];
    for(const width of [390,768,1100])for(const kind of kinds){
        const driveVisible=kind.includes('drive'),fullWalkVisible=kind.includes('walk');
        const settings={journeyResult:journey,driveResult:drive,fullWalk:walk,driveVisible,fullWalkVisible,lines:{features:[]},
            journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination}};
        const f=fixture(city,width,settings),p=f.p;
        p.refresh();p.renderActions();const fit=f.fitNodes.at(-1);
        assert.equal(fit.textContent,'Fit shown paths on map');
        assert.equal(fit.hidden,false);assert.equal(fit.dataset.compactFit,'true');
        f.document.activeElement=fit;p.street();p.refresh();
        assert.equal(fit.hidden,true);assert.equal(fit.dataset.compactFit,undefined);
        assert.strictEqual(f.document.activeElement,f.toggle);
        assert.deepEqual(f.focusMoves,[{preventScroll:true}]);
        fit.onclick();assert.equal(p.map.calls,0,'alternative-only Street Fit is unavailable even at desktop width');
        p.simple();p.refresh();assert.equal(fit.hidden,false);assert.equal(fit.dataset.compactFit,'true');
        assert.strictEqual(f.fitNodes.at(-1),fit);assert.strictEqual(f.document.activeElement,f.toggle);
        const points=[origin,destination,...(driveVisible?drive.coords:[]),...(fullWalkVisible?walk.coords:[])];
        const before=[...p.map.center,p.map.scale];fit.onclick();assert.notDeepEqual([...p.map.center,p.map.scale],before);
        const clear=clearGroundRect({left:19,top:56,right:width-19,bottom:844-(width<701?104:52)},Object.values(f.obstacles));assert.ok(clear);
        const r={left:clear.left+19,top:clear.top+18,right:clear.right-19,bottom:clear.bottom-18};
        assert.ok(points.every(v=>{const xy=p.map.project(v);return xy.x>=r.left&&xy.x<=r.right&&xy.y>=r.top&&xy.y<=r.bottom;}));
        assert.equal(p.map.pitch,32);assert.equal(p.map.bearing,19);
        const fitted=[...p.map.center,p.map.scale];
        f.ctx.tripNeedsRefresh=true;p.refresh();assert.equal(fit.hidden,true);fit.onclick();assert.deepEqual([...p.map.center,p.map.scale],fitted);
        f.ctx.tripNeedsRefresh=false;f.ctx.tripChecking=true;
        p.refresh();assert.equal(fit.hidden,true);fit.onclick();assert.deepEqual([...p.map.center,p.map.scale],fitted);
        f.ctx.tripChecking=false;f.ctx.drivePending=true;f.ctx.fullWalkPending=true;
        p.refresh();assert.equal(fit.hidden,true);fit.onclick();assert.deepEqual([...p.map.center,p.map.scale],fitted);
        f.ctx.drivePending=false;f.ctx.fullWalkPending=false;
        f.ctx.driveVisible=false;f.ctx.fullWalkVisible=false;
        p.refresh();assert.equal(fit.hidden,true);fit.onclick();assert.deepEqual([...p.map.center,p.map.scale],fitted);
        assert.equal(p.map.getSource('journey-points').data.features.length,2);
        assert.equal(p.map.focusJourney(),false,'pins-only is not a path');
        f.fitNodes.length=0;p.renderActions();assert.equal(f.fitNodes.length,0,'no affordance when every alternative is opted out');
    }
});
