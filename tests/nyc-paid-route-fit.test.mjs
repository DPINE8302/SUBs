import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import ts from 'typescript';
import vm from 'node:vm';
import {CityCamera,fitGroundBox,fitGroundPoints} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {schematicScaleForZoom} from '../map-handoff.ts';
import {trackPath,speedPath,corridorMetrics} from '../city-track-render.ts';
import {serviceFitGeometry,serviceFitInsets} from '../service-fit.ts';
import {nycCorridorLayout,nycSixLayout,NYC_SIX_COST} from '../nyc-corridor.ts';
import {NYC_PLATFORM,nycInterchanges,nycInterchangeServedIds,samePlatformPoint} from '../nyc-interchanges.ts';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
import {servedStops} from '../shared-service.ts';
import {buildQProposal,NYC_Q_HEADER} from '../nyc-q-corridor.ts';
import {createDraftWriteGuard,DRAFT_KEY} from '../scenario-storage.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const node=name=>ts.createSourceFile(name,read(name),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const app=node('index.tsx'),atlas=node('schematic-map.ts');
const find=(file,predicate,label)=>{const result=file.statements.find(predicate);assert.ok(result,label);return result.getText(file);};
const binding=(file,name)=>find(file,x=>ts.isVariableStatement(x)&&x.declarationList.declarations.some(d=>d.name.getText(file)===name),name);
const fn=(file,name)=>find(file,x=>ts.isFunctionDeclaration(x)&&x.name?.text===name,name);
const model=atlas.statements.find(x=>ts.isClassDeclaration(x)&&x.name?.text==='SchematicMap');
const methods=[
    'fitBounds','paddedFitRect','fitScaleLimit','setSceneView','project','syncCamera','fitRoutePath',
    'compactServiceCameraBlocker','serviceFitTouchesCamera','features','fittedCameraStamp','fittedTerminalPoints','getCanvas',
].map(name=>{
    const method=model.members.find(x=>x.name?.getText(atlas)===name);assert.ok(method,name);
    return method.getText(atlas);
});
const program=new vm.Script(ts.transpile([
    binding(atlas,'MAP_LABEL_TOP'),binding(atlas,'clamp'),fn(atlas,'segment'),
    'class SchematicMap {draw(){} getLayer(id){return this.layers.get(id)} getSource(id){return this.sources.get(id)}',
    ...methods,'}\n globalThis.Simple=SchematicMap;',
    ...['unionL','samePoint','matchesQ','usesUnion','mappedRouteBadge'].map(name=>binding(app,name)),
    ...['captureNYCCappedDraftRefresh','selectAndFitNYCExtension','canExtendNYCSave','addNewYorkQ','addNewYorkSix','showNYCExtensionReceipt','turfDistance','nycLayoutInterchanges'].map(name=>fn(app,name)),
].join('\n'),{target:ts.ScriptTarget.ES2022}));

const qPack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
const screen={
    portrait:{canvas:box(0,0,390,740),inspector:box(10,337,380,633),camera:box(339,57,383,245)},
    tall:{canvas:box(0,0,390,844),inspector:box(10,399.4,380,737),camera:box(339,57,383,245)},
    landscape:{canvas:box(308.48,0,667,288),inspector:box(8,56.8,301.48,283),camera:box(568,57,660,149)},
    crowded:{canvas:box(0,0,320,230),inspector:box(10,128,310,220),camera:box(261,54,313,158)},
    wide:{canvas:box(0,0,1120,740),inspector:box(10,100,400,625),camera:box(1030,60,1100,245)},
};
const inside=(point,r)=>point.x>=r.left&&point.x<=r.right&&point.y>=r.top&&point.y<=r.bottom;
const cameraState=scene=>[...scene.center,scene.scale,scene.pitch,scene.bearing];
class Bounds{
    points=[];
    extend(point){this.points.push(point);}
    getWest(){return Math.min(...this.points.map(p=>p[0]));}
    getEast(){return Math.max(...this.points.map(p=>p[0]));}
    getSouth(){return Math.min(...this.points.map(p=>p[1]));}
    getNorth(){return Math.max(...this.points.map(p=>p[1]));}
}

function fixture(which,frame,{compact=true,renderer='simple',onSelect,onUpdate,ready=true}={}){
    const layout=nycCorridorLayout(),isQ=which==='Q',nextStationId=isQ?17:7,nextLineId=isQ?3:2;
    if(isQ){
        const ext=nycSixLayout(7,2);
        layout.stations.push(...ext.stations);layout.lines.push(...ext.lines);
    }
    const original={simTime:25200,budget:5e9},writes=[],charges=[],notices=[],events=[],viewCalls=[],pendingFrames=[];
    const values=new Map([['other-city','keep'],[DRAFT_KEY,JSON.stringify({version:2,savedAt:1000,layout,progress:original})]]);
    const store={getItem:k=>values.get(k)??null,setItem(k,v){values.set(k,v);writes.push(k);}};
    const draftWriteGuard=createDraftWriteGuard(store);draftWriteGuard.load();
    const uiContainer={dataset:{mapReady:ready?'true':'false'},querySelector:()=>({getBoundingClientRect:()=>frame.camera})};
    const leftPanelContainer={getBoundingClientRect:()=>frame.inspector};
    const document={getElementById:()=>uiContainer,defaultView:{matchMedia:()=>({matches:compact}),getComputedStyle:()=>({visibility:'visible'})}};
    const ctx={
        CityCamera,fitGroundPoints,fitGroundBox,schematicScaleForZoom,trackPath,speedPath,corridorMetrics,CITY:CITY_PROFILES['new-york'],
        CAREER_MODE:false,NYC_MODE:true,NYC_PLATFORM,NYC_Q_HEADER,nycSixLayout,NYC_SIX_COST,buildQProposal,serviceFitGeometry,serviceFitInsets,
        nycInterchanges,nycInterchangeServedIds,samePlatformPoint,indexTrackStops,walkTrackChainage,servedStops,
        maplibregl:{LngLatBounds:Bounds},matchMedia:()=>({matches:compact}),uiContainer,leftPanelContainer,
        mode:'none',leftPanelMode:'construction',panelOpen:true,simulationRevision:1,selectedLineId:1,isPlaying:false,
        qPack,qLoading:false,nextLineId,nextStationId,lines:{features:layout.lines},stations:{features:layout.stations},draftWriteGuard,
        simulationProgress:{...original},
        payForConstruction(cost){charges.push(cost);ctx.simulationProgress.budget-=cost;},
        updateDataSource(key,data){ctx.map.getSource(key).data=data;},
        updateSimulationNetwork(persist,additive){
            events.push([persist,additive]);ctx.simulationRevision++;
            assert.equal(draftWriteGuard.save(()=>layout,ctx.simulationProgress,2001).kind,'saved');
            onUpdate?.(ctx);
            return 'saved';
        },
        setSelectedLine(id){
            ctx.selectedLineId=id;
            for(const l of layout.lines)scene.states.set('lines:'+l.id,{selected:l.id===id});
            onSelect?.(ctx);
        },
        setPlaying(){assert.fail('purchase must not resume paused playback');},
        showPanel(){assert.fail('purchase must not change the open Build pane');},
        requestAnimationFrame(fn){pendingFrames.push(fn);},
        showBanner:(message)=>notices.push(message),showErrorBanner:(message)=>assert.fail(message),
    };
    const realm=vm.createContext(ctx);program.runInContext(realm);
    const scene=new ctx.Simple();
    Object.assign(scene,{
        camera:new CityCamera(),center:[-73.9912,40.7465],scale:12200,scaleMin:1700,scaleMax:370000,pitch:0,bearing:0,
        canvas:{clientWidth:frame.canvas.width,clientHeight:frame.canvas.height,getBoundingClientRect:()=>frame.canvas},
        credit:{getBoundingClientRect:()=>box(0,0,0,0)},host:{ownerDocument:document},speedParents:new Map(),states:new Map(),
        sources:new Map([['lines',{data:ctx.lines}],['stations',{data:ctx.stations}]]),
        layers:new Map([['lines-main',{id:'lines-main',source:'lines',layout:{visibility:'visible'}}],
                        ['lines-glow',{id:'lines-glow',source:'lines',layout:{visibility:'visible'}}],
                        ['stations-points',{id:'stations-points',source:'stations',layout:{visibility:'visible'}}]]),
    });
    scene.syncCamera();
    const legacyFit=scene.fitBounds.bind(scene),trueFit=scene.fitRoutePath.bind(scene);
    scene.fitBounds=(bounds,options)=>{viewCalls.push({kind:'legacy',points:bounds.points,options});return legacyFit(bounds,options);};
    scene.fitRoutePath=(...args)=>{const fitted=trueFit(...args);viewCalls.push({kind:'measured',args,fitted});return fitted;};
    ctx.map=renderer==='street'?{getSource:scene.getSource.bind(scene),fitBounds:scene.fitBounds}:scene;
    const started=cameraState(scene);
    const bought=()=>layout.lines.at(-1);
    function resultStops(){
        const geometry=serviceFitGeometry(layout.lines,isQ?bought().id:null),keys=new Set(geometry.points.map(p=>p.join(',')));
        return layout.stations.filter(s=>keys.has(s.geometry.coordinates.join(','))).map(s=>{
            const local=scene.project(s.geometry.coordinates);
            return {name:s.properties.name,point:{x:local.x+frame.canvas.left,y:local.y+frame.canvas.top}};
        });
    }
    return {ctx,frame,scene,viewCalls,started,bought,notices,resultStops,
        async run(){await ctx[isQ?'addNewYorkQ':'addNewYorkSix']();},
        checkInvoice(){
            const cost=isQ?198_646_800:NYC_SIX_COST;
            assert.deepEqual(charges,[cost]);
            assert.deepEqual(events,[[true,true]]);
            assert.deepEqual(writes,[DRAFT_KEY]);
            assert.equal(values.get('other-city'),'keep');
            const saved=JSON.parse(values.get(DRAFT_KEY));
            assert.deepEqual(saved.progress,{...original,budget:original.budget-cost});
            assert.equal(saved.layout.lines.length,isQ?3:2);
            assert.equal(ctx.simulationProgress.simTime,original.simTime);
            assert.equal(ctx.isPlaying,false);assert.deepEqual(notices,[isQ?
                'Q now connects to L and 6 via Union Square, and 6 via Canal St.':
                'Union Square transfer opened · MTA minimum 3 min']);
            assert.deepEqual(pendingFrames,[]);
        },
    };
}

test('confirmed compact Simple purchases show the paid alignment clear of the unchanged open Build sheet',async()=>{
    for(const [which,name] of [['6','portrait'],['Q','portrait'],['6','tall'],['Q','tall'],['Q','landscape']]){
        const f=fixture(which,screen[name]);await f.run();f.checkInvoice();
        assert.equal(f.ctx.panelOpen,true);assert.equal(f.ctx.leftPanelMode,'construction');
        assert.equal(f.ctx.selectedLineId,f.bought().id);
        assert.notDeepEqual(cameraState(f.scene),f.started);
        assert.equal(f.viewCalls.length,1);
        const [call]=f.viewCalls;
        assert.equal(call.kind,'measured');assert.equal(call.fitted,true,which+':'+name);
        const expected=serviceFitGeometry(f.ctx.lines.features,which==='Q'?f.bought().id:null);
        assert.deepEqual([...call.args[0]],expected.points);
        assert.equal(call.args[4],which==='Q'?f.bought().id:null);
        const stops=f.resultStops();
        assert.equal(stops.length,which==='Q'?5:16);
        for(const {point,name:station} of stops){
            assert.ok(inside(point,f.frame.canvas),station+': viewport');
            assert.ok(!inside(point,f.frame.inspector),station+': Build overlap');
            assert.ok(!inside(point,f.frame.camera),station+': camera overlap');
        }
    }
});

test('a paid build keeps its exact camera when space or scene ownership is lost, without undoing payment',async()=>{
    for(const which of ['6','Q']){
        const cramped=fixture(which,screen.crowded);await cramped.run();cramped.checkInvoice();
        assert.deepEqual(cramped.viewCalls,[]);assert.deepEqual(cameraState(cramped.scene),cramped.started);
        for(const options of [
            {ready:false},{onUpdate:ctx=>{ctx.leftPanelMode='journey-planner';}},{onUpdate:ctx=>{ctx.panelOpen=false;}},
            {onUpdate:ctx=>{ctx.map={fitBounds(){assert.fail('replacement renderer must not fit');}};}},
            {onUpdate:ctx=>{ctx.map.sources.set('lines',{data:ctx.lines});}},
            {onSelect:ctx=>{ctx.simulationRevision++;}},{onSelect:ctx=>{ctx.selectedLineId=1;}},
            {onSelect:ctx=>{ctx.mode='draw-track';}},
        ]){
            const f=fixture(which,screen.portrait,options);await f.run();f.checkInvoice();
            assert.deepEqual(f.viewCalls,[],String(options.onUpdate??options.onSelect??options.ready));
            assert.deepEqual(cameraState(f.scene),f.started);
        }
    }
});

test('desktop Simple and compact Street retain the existing automatic purchase fit path',async()=>{
    for(const which of ['6','Q'])for(const [frame,options] of [[screen.wide,{compact:false}],[screen.portrait,{renderer:'street'}]]){
        const f=fixture(which,frame,options);await f.run();f.checkInvoice();
        assert.equal(f.viewCalls.length,1);
        const [call]=f.viewCalls;assert.equal(call.kind,'legacy');
        const expected=serviceFitGeometry(f.ctx.lines.features,which==='Q'?f.bought().id:null);
        assert.deepEqual([...call.points],expected.points);
        assert.deepEqual({...call.options.padding},which==='6'?{top:80,bottom:95,left:55,right:55}:
            options.renderer==='street'?{top:75,bottom:110,left:30,right:45}:{top:85,bottom:100,left:280,right:70});
        assert.equal(f.ctx.panelOpen,true);assert.equal(f.ctx.selectedLineId,f.bought().id);
    }
});
