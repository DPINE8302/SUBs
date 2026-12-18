import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {planReply} from '../journey-freshness.ts';
import {stationServiceContext} from '../station-service-context.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const file=name=>new URL('../'+name,import.meta.url);
const app=readFileSync(file('index.tsx'),'utf8');
const part=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+from.length);assert.ok(a>=0&&b>a);return app.slice(a,b);};
const shellHandlers=[
    part('function showPanel(', 'function selectStationForInspection('),
    part('function focusStationServiceReturn(', 'function renderStationDetails('),
    part('    let closePressed=false;', '    leftPanelContainer.appendChild(closePanel);'),
];
const handlers=ts.transpile([...shellHandlers,
    part('    serviceBtn.onclick=event=>{', '    dockItem(layersTrigger,'),
].join('\n'),{target:ts.ScriptTarget.ES2022});

const workerPath=file('simulation.worker.ts'),raw=readFileSync(workerPath,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerPath);
    deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerPath.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function routedService(){
    const selected=nycCorridorLayout(),messages=new Map();let timer;
    const self={postMessage:m=>messages.set(m.type,structuredClone(m)),setInterval:f=>(timer=f,1),clearInterval:()=>{timer=undefined;}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'new-york'});
    send('UPDATE_NETWORK',{...selected,revision:1,persist:false});
    send('WATCH_INSPECTOR',{lineId:1});
    send('START');for(let i=0;i<20;i++)timer();
    const line=messages.get('INSPECTOR_TELEMETRY').payload.line;
    assert.equal(line.id,selected.lines[0].id);assert.equal(line.trains.length,3);
    return {line,stop:selected.stations[0]};
}

function exercise({line,stop},{width=320,detail=0,trusted=true,station=false,workspace='route-details',outside=false,
    duringClose=false,missingDock=false,hiddenDock=false,disabledDock=false,press=true,escape=false,blur='body'}={}){
    const doc={activeElement:null,body:{name:'BODY'},querySelector:()=>null},focusLog=[],noop=()=>{};
    class Button{
        constructor(name){this.name=name;this.isConnected=true;this.disabled=false;}
        setAttribute(k,v){this[k]=v;}
        closest(){return this.name==='Close inspector'&&sheet.inert?sheet:null;}
        getClientRects(){return this.name==='Close inspector'&&sheet.hidden?[]:[{width:44,height:44}];}
        focus(options){focusLog.push([this.name,options?.preventScroll]);doc.activeElement=this;}
    }
    const closePanel=new Button('Close inspector'),serviceBtn=new Button('Service dock'),foreign=new Button('Map Layers');
    const back=new Button('Back to 8 Av');
    const sheet={hidden:true,_inert:true,contains:n=>n===closePanel||n===back,querySelector:()=>null,
        get inert(){return this._inert;},set inert(value){this._inert=value;if(value&&this.contains(doc.activeElement)){
            if(blur==='body')doc.activeElement=doc.body;
            if(blur==='null')doc.activeElement=null;
        }}};
    serviceBtn.disabled=disabledDock;
    const ctx={document:doc,closePanel,serviceBtn,visibleLayerControl,panelOpen:false,leftPanelMode:workspace,
        mode:'none',RUSH_MODE:false,ARL_MODE:false,ordinaryResetComplete:false,
        selectedLineId:line.id,leftPanelContainer:sheet,stationService:station?stationServiceContext(stop,line.id):null,
        uiContainer:{dataset:{panel:'map'},querySelector:q=>q==='#service-dock'&&!missingDock?serviceBtn:null},
        routeDetailsPanel:{scrollTop:30,querySelector:q=>q==='[data-station-return]'&&station?back:null},
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:false}),
        getComputedStyle:n=>({visibility:n===serviceBtn&&hiddenDock?'hidden':'visible'}),
        constructionBtn:null,eraseCohortOverlay:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
        closeMapLayers:noop,draftOptionsOpen:()=>false,map:null,setLeftPanelMode:noop,
        watchInspector(){if(duringClose&&!ctx.panelOpen)doc.activeElement=foreign;},
    };
    const old=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
    try{
        vm.createContext(ctx);vm.runInContext(handlers,ctx);
        if(workspace==='route-details')serviceBtn.onclick({detail:0});
        else ctx.showPanel(true);
        doc.activeElement=outside?foreign:closePanel;
        focusLog.length=0;
        if(escape)ctx.dismissInspector(); // Same function the stock Escape handler calls.
        else{
            if(press&&detail>0)closePanel.onpointerdown();
            closePanel.onclick({detail,isTrusted:trusted,currentTarget:closePanel});
        }
        return {focus:doc.activeElement?.name??null,focusLog,hidden:sheet.hidden,inert:sheet.inert,
            selected:ctx.selectedLineId,expanded:serviceBtn['aria-expanded']};
    }finally{
        if(old===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=old;
    }
}

test('exact current NYC L Service close hands owned compact keyboard focus back to the existing dock',()=>{
    const service=routedService();
    for(const width of [320,390,700])for(const blur of ['body','null','deferred']){
        assert.deepEqual(exercise(service,{width,blur}),{
            focus:'Service dock',focusLog:[['Service dock',true]],hidden:true,inert:true,selected:1,expanded:'false'});
    }
});
test('ordinary wider, pointer, untrusted, Escape and unrelated panel dismissal do not gain a keyboard handoff',()=>{
    const service=routedService();
    for(const option of [{width:701},{width:768},{detail:1},{trusted:false},{escape:true},{workspace:'construction'},
        {missingDock:true},{hiddenDock:true},{disabledDock:true}]){
        const x=exercise(service,option);
        assert.ok(x.hidden&&x.inert);assert.equal(x.focus,'BODY');assert.deepEqual(x.focusLog,[]);assert.equal(x.selected,1);
    }
    assert.equal(exercise(service,{detail:1,press:false}).hidden,false,'synthesized map touch still cannot close the inspector');
    for(const option of [{outside:true},{duringClose:true}]){
        const x=exercise(service,option);
        assert.equal(x.focus,'Map Layers');assert.deepEqual(x.focusLog,[]);
    }
});
test('station-origin Service still hands back exactly once through its existing path',()=>{
    const service=routedService();
    for(const option of [{width:320},{width:768},{escape:true},{detail:1}]){
        const x=exercise(service,{...option,station:true});
        assert.equal(x.focus,'Service dock');assert.deepEqual(x.focusLog,[['Service dock',true]]);
        assert.equal(x.selected,1);
    }
});


const journeyHandlers=ts.transpile([...shellHandlers,
    part('function setLeftPanelMode(', 'function setMode('),
    part('function renderJourneyRailReply(', 'function hideTripMap('),
    part('function resumeTripView(', 'function mapJourneyPoints('),
    part('function showJourneyOnMap(', 'function clearStationHover('),
    'function receive(type,payload){if(false){',
    part("        } else if (type === 'JOURNEY_PLAN_RESULT') {","        } else if(type==='FULL_WALK_RESULT'){"),
    '}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

async function routedTrip(city,career){
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout(),requests=new Map();
    const self={postMessage(packet){
        if(packet.type==='JOURNEY_PLAN_RESULT')requests.get(packet.payload.request)?.(packet.payload);
    },async fetch(url){
        assert.equal(url.protocol,'file:');
        return new Response(gunzipSync(readFileSync(url)));
    }};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    if(career)send('SET_CAREER');
    send('SET_CITY',{city});
    send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    send('RESTORE_PROGRESS',{simTime:25200,budget:career?3e9:5e9,fareCents:60});
    const origin=layout.stations[1].geometry.coordinates,destination=layout.stations.at(-2).geometry.coordinates;
    const plan=(request,from)=>new Promise(resolve=>{
        requests.set(request,resolve);send('PLAN_JOURNEY',{request,dispatchRevision:1,origin:from,destination});
    });
    const old=await plan(20,layout.stations[2].geometry.coordinates);
    const reply=await plan(21,origin);
    assert.deepEqual(Array.from(reply.route.legs,leg=>[leg.fromStationId,leg.toStationId]),[[2,5]]);
    assert.equal(old.route.legs[0].fromStationId,3);
    return {reply,old,layout,origin,destination,career};
}

function closeJourney({reply,old,layout,origin,destination,career},{
    width=390,detail=0,trusted=true,settled=false,key='click',blur='body',occupied=false,duringClose='',
    condition='',mode='none',targetMatches=true,beganOnClose=true,closed=false,
}={}){
    const doc={activeElement:null,body:{name:'BODY'}},focusLog=[],sources=new Map(),noop=()=>{};
    class Button{
        constructor(name,parent=false){Object.assign(this,{name,parent,isConnected:true,disabled:false,hidden:false});}
        setAttribute(k,v){this[k]=v;}
        closest(){return this.parent&&sheet.inert?sheet:null;}
        getClientRects(){return this.hidden||this.parent&&sheet.hidden?[]:[{width:44,height:44}];}
        focus(options){focusLog.push([this.name,options?.preventScroll]);doc.activeElement=this;}
    }
    const closePanel=new Button('Close inspector',true),journey=new Button('Journey dock'),another=new Button('Replacement dock');
    const external=new Button('HUD Run'),log={renders:0,sourceUpdates:0,journeyRequests:0,camera:0};
    let modal=condition==='modal',dock=condition==='missing dock'?null:journey;
    journey.disabled=condition==='disabled dock';
    journey.hidden=condition==='hidden dock';
    doc.querySelector=q=>{assert.equal(q,'dialog[open],.modal-backdrop[style*="flex"]');return modal?{}:null;};
    const sheet={hidden:closed,_inert:closed,contains:n=>n===closePanel,querySelector:()=>null,
        get inert(){return this._inert;},set inert(value){this._inert=value;
            if(value&&this.contains(doc.activeElement)&&blur!=='source')doc.activeElement=blur==='null'?null:doc.body;
        }};
    const ctx={document:doc,closePanel,leftPanelContainer:sheet,visibleLayerControl,panelOpen:!closed,leftPanelMode:'journey-planner',
        mode,RUSH_MODE:condition==='rush',ARL_MODE:condition==='arl',CAREER_MODE:career,stationService:null,planReply,
        map:{resize(){log.camera++;}},uiContainer:{dataset:{panel:closed?'map':'open',inspector:'journey-planner'},
            querySelector:q=>q==='#ac-journey'?dock:null},constructionBtn:null,clearStationService:()=>false,
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:false}),
        getComputedStyle:n=>({visibility:n===journey&&condition==='invisible dock'||n===closePanel&&condition==='invisible source'?'hidden':'visible'}),
        draftOptionsOpen:()=>false,eraseCohortOverlay:noop,updateDraftOptionsToggle:noop,closeMapLayers:noop,updateRidershipVisibility:noop,
        watchInspector(){if(ctx.panelOpen)return;
            if(duringClose==='externally focused')doc.activeElement=external;
            if(duringClose==='dock replaced')dock=another;
            if(duringClose==='modal opened')modal=true;
            if(duringClose==='workspace changed')ctx.leftPanelMode='route-details';
            if(duringClose==='tool armed')ctx.mode='set-destination';
        },
        journeyOrigin:{type:'Point',coordinates:origin},journeyDestination:{type:'Point',coordinates:destination},journeyResult:null,
        journeyRequest:21,dispatchRevision:1,tripChecking:true,tripNeedsRefresh:false,tripAutoRetry:true,groundPair:undefined,
        lines:{features:layout.lines},journeyPlannerPanel:{querySelector:()=>null},
        planJourney(){log.journeyRequests++;},mapDrivingRoute:noop,mapFullWalk:noop,
        renderJourneyPlannerPanel(){log.renders++;},
        updateDataSource(id,data){sources.set(id,structuredClone(data));log.sourceUpdates++;},
    };
    const saved=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
    try{
        vm.createContext(ctx);vm.runInContext(journeyHandlers,ctx);
        if(settled)ctx.receive('JOURNEY_PLAN_RESULT',reply);
        const parked=sources.get('journey-route'),beforeClose={...log};
        doc.activeElement=occupied?external:closePanel;
        if(key==='escape')ctx.dismissInspector();
        else{
            if(detail>0&&beganOnClose)closePanel.onpointerdown();
            closePanel.onclick({detail,isTrusted:trusted,currentTarget:targetMatches?closePanel:external});
        }
        assert.deepEqual(log,beforeClose,'close does not request, render, publish or move the map');
        assert.equal(sources.get('journey-route'),parked,'close does not replace any rail layer');
        assert.equal(ctx.journeyOrigin.coordinates,origin);assert.equal(ctx.journeyDestination.coordinates,destination);
        const initialFocus=doc.activeElement?.name??null;
        if(!settled){
            ctx.receive('JOURNEY_PLAN_RESULT',old);
            assert.equal(ctx.journeyResult,null,'genuine old answer stays ignored');
            ctx.receive('JOURNEY_PLAN_RESULT',reply);
            assert.equal(ctx.journeyResult,reply);
            if(ctx.leftPanelMode==='journey-planner'){
                assert.equal(sources.get('journey-route').features.length,1);
                assert.deepEqual(sources.get('journey-route').features[0].geometry.coordinates,structuredClone(reply.route.legs[0].coords));
            }
        }
        assert.equal(doc.activeElement?.name??null,initialFocus,'a real pending reply does not steal dock or foreign focus');
        const hidden=sheet.hidden,inert=sheet.inert;
        if(initialFocus==='Journey dock'){
            ctx.setLeftPanelMode('journey-planner');
            assert.equal(ctx.panelOpen,true);
            assert.equal(doc.activeElement,journey);
            assert.equal(ctx.journeyResult,reply,'reopening reveals the same actual rail answer');
            assert.equal(ctx.journeyOrigin.coordinates,origin);assert.equal(ctx.journeyDestination.coordinates,destination);
        }
        assert.equal(log.journeyRequests,0);assert.equal(log.camera,0);
        return {initialFocus,focusLog,hidden,inert};
    }finally{
        if(saved===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=saved;
    }
}

for(const city of ['bangkok','new-york'])test(city+' owned compact Journey Close returns to the existing dock around a genuine retained or pending rail plan',async()=>{
    const sandbox=await routedTrip(city,false);
    const career=await routedTrip(city,true);
    for(const data of [sandbox,career])for(const width of [320,390,700])for(const settled of [true,false]){
        const variedBlur=width===700?'source':width===320?'null':'body';
        assert.deepEqual(closeJourney(data,{width,settled,blur:variedBlur}),{
            initialFocus:'Journey dock',focusLog:[['Journey dock',true]],hidden:true,inert:true,
        });
    }
    for(const opt of [{width:701},{width:768},{detail:1},{trusted:false},{key:'escape'},{targetMatches:false},{closed:true},
        ...['rush','arl','modal','missing dock','disabled dock','hidden dock','invisible dock','invisible source'].map(condition=>({condition})),
        ...['dock replaced','modal opened','workspace changed','tool armed'].map(duringClose=>({duringClose})),{mode:'set-destination'}]){
        const state=closeJourney(sandbox,opt);
        assert.deepEqual(state,{initialFocus:'BODY',focusLog:[],hidden:true,inert:true},JSON.stringify(opt));
    }
    for(const opt of [{occupied:true},{duringClose:'externally focused'}]){
        const state=closeJourney(sandbox,opt);
        assert.deepEqual(state,{initialFocus:'HUD Run',focusLog:[],hidden:true,inert:true},JSON.stringify(opt));
    }
    const syntheticTap=closeJourney(sandbox,{detail:1,beganOnClose:false});
    assert.ok(!syntheticTap.hidden&&!syntheticTap.inert,'map tap synthesized over Close must remain suppressed');
    assert.deepEqual(syntheticTap.focusLog,[]);
});
