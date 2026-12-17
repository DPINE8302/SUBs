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
function fixture(city,width,options,frame){
    const noop=()=>{},fitNodes=[],created=[];
    const focusMoves=[],foreign={};
    const toggle={focus(o){focusMoves.push({...o});document.activeElement=toggle;}};
    const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
    const rect=frame?.rect??box(0,0,width,844),obstacles=frame?.obstacles??{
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

const compactCss=readFileSync(file('atlas-appearance.css'),'utf8');
assert.match(compactCss,/@media\(min-width:540px\) and \(max-width:700px\) and \(max-height:500px\)/);
assert.match(compactCss,/--atlas-short-panel:clamp\(246px,44vw,306px\)/);
assert.match(compactCss,/left:calc\(var\(--atlas-short-panel\) \+ 15px\);right:0;bottom:var\(--atlas-stack\)/);
const shortBox=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
function shortFrame(width,height,form='below'){
    const landscape=width>=540;
    const panelWidth=landscape?Math.min(306,Math.max(246,width*.44)):width-16;
    const panelHeight=Math.min(250,Math.max(166,height*.58),height-102-58);
    const rect=shortBox(landscape?panelWidth+15:0,0,width,landscape||form==='cropped-portrait'?height-102:height);
    const obstacles={
        '#map-inspector':shortBox(8,height-107-panelHeight,8+panelWidth,height-107),
        '[aria-label="Map camera"]':shortBox(width-99,57,width-7,149),
    };
    if(form==='inspector-covers')obstacles['#map-inspector']=shortBox(rect.left,0,rect.right,rect.bottom);
    if(form==='overlap')obstacles['.transit-dock']=shortBox(0,rect.bottom-1,width,rect.bottom+53);
    else if(form==='above')obstacles['.transit-dock']=shortBox(0,rect.bottom-56,width,rect.bottom-2);
    else if(form==='beside')obstacles['.transit-dock']=shortBox(0,rect.bottom,rect.left-1,rect.bottom+54);
    else if(form==='unmeasurable')obstacles['.transit-dock']=shortBox(0,rect.bottom,width,rect.bottom);
    else if(form!=='missing')obstacles['.transit-dock']=shortBox(0,height-102,width,height-48);
    return {rect,obstacles};
}
function cameraWindow(frame,inset){
    const {rect,obstacles}=frame;
    const covered=Object.entries(obstacles).filter(([id])=>id!=='.transit-dock')
        .map(([,r])=>shortBox(r.left-rect.left,r.top-rect.top,r.right-rect.left,r.bottom-rect.top));
    const clear=clearGroundRect({left:19,top:56,right:rect.width-19,bottom:rect.height-inset},covered);
    return clear&&{left:clear.left+19,top:clear.top+18,right:clear.right-19,bottom:clear.bottom-18};
}
test('actual L Journey short landscape fits only with a measurable dock wholly below its side-by-side canvas',async()=>{
    const layout=nycCorridorLayout(),origin=layout.stations[0].geometry.coordinates,destination=layout.stations.at(-1).geometry.coordinates;
    const send=engine('new-york',layout),journeyResult=await send('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',
        {request:57,dispatchRevision:0,origin,destination});
    assert.deepEqual([...journeyResult.route.legs.map(l=>l.lineId)],[layout.lines[0].id]);
    const vertices=[origin,destination,...journeyResult.route.legs.flatMap(l=>l.coords),...(journeyResult.walkAccess??[]).flatMap(w=>w.coords)];
    assert.ok(vertices.length>6);
    const source={journeyResult,driveResult:null,fullWalk:null,driveVisible:false,fullWalkVisible:false,
        lines:{features:layout.lines},journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination}};
    for(const [width,height,form,expected] of [
        [640,300,'below',true],[667,310,'below',true],[667,320,'below',true],[667,375,'below',true],
        [667,320,'overlap',false],[667,320,'above',false],[667,320,'beside',false],
        [667,320,'unmeasurable',false],[667,320,'missing',false],[667,320,'inspector-covers',false],
        [390,320,'cropped-portrait',false],[390,740,'overlap',true],
    ]){
        const frame=shortFrame(width,height,form);
        const f=fixture('new-york',width,source,frame);
        const map=f.p.map,oldCamera=[...map.center,map.scale,map.pitch,map.bearing];
        f.p.refresh();f.p.renderActions();
        const fit=f.fitNodes.at(-1);
        assert.equal(fit.textContent,'Show whole trip on map');
        assert.equal(fit.dataset.compactFit,'true');
        fit.onclick();
        const status=f.ctx.journeyPlannerPanel.querySelector('[data-journey-fit-state]').textContent;
        if(!expected){
            assert.match(status,/Not enough map is visible/);
            assert.deepEqual([...map.center,map.scale,map.pitch,map.bearing],oldCamera);
            assert.equal(cameraWindow(frame,104),null);
            if(form==='inspector-covers')assert.equal(cameraWindow(frame,24),null);
            continue;
        }
        assert.equal(status,'');assert.notDeepEqual([...map.center,map.scale,map.pitch,map.bearing],oldCamera);
        assert.deepEqual([map.pitch,map.bearing],oldCamera.slice(-2));
        const area=cameraWindow(frame,width>=540?24:104);
        assert.ok(area);
        assert.ok(vertices.every(v=>{const p=map.project(v);return p.x>=area.left&&p.x<=area.right&&p.y>=area.top&&p.y<=area.bottom;}));
        if(height===375)assert.ok(Math.abs(map.scale-5274.206161499023)<.001,'normal-height landscape fit matches the original camera scale');
    }
});
