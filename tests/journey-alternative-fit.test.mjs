import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera,fitGroundPoints,clearGroundRect} from '../city-camera.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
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


const journeyLayerStart=app.lastIndexOf('    map.addLayer({',app.indexOf("        id: 'journey-route',"));
const journeyPaintCode=ts.transpile([
    app.slice(journeyLayerStart,app.indexOf('\n}\n\nfunction readMapSetting',journeyLayerStart)),
    'function journeyInk(layers,ctx,night){',
    slice(mapCode,'        const line=(coords:',"        if(!this.atlas&&ACTIVE_CITY==='bangkok')"),
    slice(mapCode,'        const hasGroundStroke=', '        let paintedExpress='),
    'for(const l of layers){if(l.layout?.visibility==="none")continue;for(const f of this.features(l)){',
    "const prop=f.properties??{},color=prop.color??'#60b7ec';if(false){}",
    slice(mapCode,"                    else if(l.id==='journey-route'){","                    else if(l.id==='drawing-layer-main')"),
    '}}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});
function journeyInk(scene,night,{omit,hide,cohort=false,pointOnly=false}={}){
    const layers=[],strokes=[];
    const ctx={
        beginPath(){this.current=[];},moveTo(x,y){this.current.push({x,y});},lineTo(x,y){this.current.push({x,y});},
        setLineDash(dash){this.dash=[...dash];},
        stroke(){strokes.push({color:this.strokeStyle,width:this.lineWidth,dash:this.dash,path:this.current});},
    };
    const env={map:{addLayer(layer){if(layer.id===omit)return;
        layers.push(layer.id===hide?{...layer,layout:{...layer.layout,visibility:'none'}}:layer);}}};
    vm.runInNewContext(journeyPaintCode,env);
    const layerId=id=>layers.find(l=>l.id===id);
    const features=l=>{
        if(l.type!=='line')return [];
        const data=scene.getSource(l.source)?.data.features??[];
        if(l.id==='journey-road'&&cohort)return data.map(f=>({...f,properties:{...f.properties,cohort:true}}));
        if(l.id==='journey-full-walk'&&pointOnly)return data.map(f=>({...f,
            geometry:{type:'LineString',coordinates:[f.geometry.coordinates[0],f.geometry.coordinates[0]]}}));
        return data;
    };
    env.journeyInk.call({getLayer:layerId,features,project:p=>scene.project(p)},layers,ctx,night);
    return strokes;
}
const rgbLuma=hex=>[1,3,5].reduce((sum,i,c)=>{
    const x=parseInt(hex.slice(i,i+2),16)/255;
    return sum+[.2126,.7152,.0722][c]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
},0);
const contrast=(a,b)=>(Math.max(rgbLuma(a),rgbLuma(b))+.05)/(Math.min(rgbLuma(a),rgbLuma(b))+.05);
function pointSegment(p,a,b){
    const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
}
function measureGroundOverlap(road,walk,soloRoad,soloWalk,rect){
    // Measure road-dash interiors only, not rounded caps or an inferred native raster.
    const distance=p=>Math.min(...walk.path.slice(1).map((b,i)=>pointSegment(p,walk.path[i],b)));
    const area=p=>p.x>rect.left&&p.x<rect.right&&p.y>rect.top&&p.y<rect.bottom;
    const step=.35,period=road.dash.reduce((a,b)=>a+b,0);
    let seen=0,shared=0,bothEdges=0,oldBothEdges=0,separate=0;
    for(let i=1;i<road.path.length;i++){
        const b=road.path[i],a=road.path[i-1],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        if(!len)continue;
        const n=Math.ceil(len/step),part=len/n,ox=-dy/len,oy=dx/len;
        for(let j=0;j<n;j++){
            if((seen+(j+.5)*part)%period>=road.dash[0])continue;
            const p={x:a.x+(j+.5)*dx/n,y:a.y+(j+.5)*dy/n};if(!area(p))continue;
            const nearest=distance(p);
            if(nearest>=walk.width+7){separate+=part;continue;}
            if(nearest>.5)continue;
            shared+=part;
            const clear=(l,r)=>{
                const edge=l.width/2-.4;
                return [edge,-edge].every(x=>distance({x:p.x+x*ox,y:p.y+x*oy})>r.width/2+.15);
            };
            if(clear(road,walk))bothEdges+=part;
            if(clear(soloRoad,soloWalk))oldBothEdges+=part;
        }
        seen+=len;
    }
    return {shared,bothEdges,oldBothEdges,separate};
}

for(const [city,layout,destinationIndex,expected] of [
    ['bangkok',blueCorridorLayout(),1,[65,56]],
    ['new-york',nycCorridorLayout(),5,[295,297]],
])test(city+' actual packed car/walk comparison keeps both traces on shared streets without touching solo ink',async()=>{
    const origin=layout.stations[0].geometry.coordinates,destination=layout.stations[destinationIndex].geometry.coordinates;
    const send=engine(city,layout),params={request:19,dispatchRevision:0,origin,destination};
    const rail=await send('PLAN_JOURNEY','JOURNEY_PLAN_RESULT',params);
    const road=(await send('PLAN_DRIVE','DRIVE_PLAN_RESULT',params)).road;
    const walk=(await send('PLAN_FULL_WALK','FULL_WALK_RESULT',params)).walk;
    assert.equal(rail.route.legs.length,1);assert.equal(road.state,'routed');assert.equal(walk.state,'routed');
    assert.deepEqual([road.coords.length,walk.coords.length],expected);
    const state={journeyResult:rail,driveResult:road,fullWalk:walk,driveVisible:true,fullWalkVisible:true,
        lines:{features:layout.lines},journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination}};
    for(const width of [390,768,1100]){
        const f=fixture(city,width,state),scene=f.p.map;f.p.refresh();f.p.renderActions();f.fitNodes.at(-1).onclick();
        const clear=cameraWindow({rect:f.rect,obstacles:f.obstacles},width<701?104:52);
        const checkFit=[...road.coords,...walk.coords];
        assert.ok(checkFit.every(v=>{const p=scene.project(v);return p.x>=clear.left&&p.x<=clear.right&&p.y>=clear.top&&p.y<=clear.bottom;}));
        for(const pan of [false,true]){
            if(pan){
                scene.setSceneView({pitch:43,bearing:-26});
                assert.ok(scene.focusJourney());
                const [lng,lat]=scene.center;
                scene.setSceneView({center:[lng+.00012,lat-.00006]});
            }
            const before=JSON.stringify([scene.center,scene.scale,scene.pitch,scene.bearing,...paths.map(id=>scene.getSource(id).data)]);
            for(const night of [false,true]){
                const strokes=journeyInk(scene,night);
                const altRoad=journeyInk(scene,night,{hide:'journey-full-walk'});
                const altWalk=journeyInk(scene,night,{hide:'journey-road'});
                assert.deepEqual(altRoad,journeyInk(scene,night,{omit:'journey-full-walk'}));
                assert.deepEqual(altWalk,journeyInk(scene,night,{omit:'journey-road'}));
                assert.deepEqual(strokes.slice(0,2),altRoad.slice(0,2),'existing rail stroke is byte-for-byte');
                assert.deepEqual(strokes.slice(6),altRoad.slice(4),'existing walked station access/egress strokes are byte-for-byte');
                const widths=list=>list.map(x=>x.width);
                assert.deepEqual(widths(altRoad.slice(2,4)),[6,4]);
                assert.deepEqual(widths(altWalk.slice(2,4)),[7,4]);
                assert.deepEqual(widths(strokes.slice(2,6)),[10.6,8.6,5,3]);
                for(let i=2;i<4;i++){
                    assert.deepEqual(strokes[i].path,altRoad[i].path);
                    assert.deepEqual(strokes[i+2].path,altWalk[i].path);
                    assert.deepEqual(strokes[i].dash,altRoad[i].dash);
                    assert.deepEqual(strokes[i+2].dash,altWalk[i].dash);
                    assert.equal(strokes[i].color,altRoad[i].color);assert.equal(strokes[i+2].color,altWalk[i].color);
                }
                assert.ok(contrast(strokes[3].color,strokes[4].color)>4.6&&
                    contrast(strokes[5].color,strokes[4].color)>4.6,'outer road and inner walk both contrast against their separator');
                const measured=measureGroundOverlap(strokes[3],strokes[4],altRoad[3],altWalk[2],shortBox(0,0,width,clear.bottom+18));
                assert.ok(measured.shared>8&&measured.separate>38,JSON.stringify({city,width,pan,measured}));
                assert.ok(measured.bothEdges/measured.shared>.78&&measured.oldBothEdges===0,JSON.stringify({city,width,pan,measured}));
                const cohortPaint=journeyInk(scene,night,{cohort:true});
                assert.deepEqual(widths(cohortPaint.slice(2,6)),[6,3,7,4],'Census road is not a Journey comparison band');
                const flat=journeyInk(scene,night,{pointOnly:true});
                assert.deepEqual(widths(flat.slice(2,6)),[6,4,7,4],'coincident own endpoints do not enable comparison ink');
            }
            assert.equal(JSON.stringify([scene.center,scene.scale,scene.pitch,scene.bearing,...paths.map(id=>scene.getSource(id).data)]),before);
        }
    }
});
