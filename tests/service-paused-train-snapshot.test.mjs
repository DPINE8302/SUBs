import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {connectedTrackCount} from '../first-service.ts';
import {serviceLive} from '../atlas-inspector-views.ts';
const noop=()=>{};
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
const workerUrl=new URL('../simulation.worker.ts',import.meta.url),raw=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName:name} of ts.preProcessFile(raw).importedFiles){
    if(!name.startsWith('.'))continue;
    const url=new URL(name.endsWith('.json')?name:name+'.ts',workerUrl);
    deps.set(name,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const compile=code=>new vm.Script(ts.transpile(code,{target:ts.ScriptTarget.ES2022}));
const workerCode=new vm.Script(ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}));
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const extract=name=>{const f=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name);assert.ok(f,name);return f.getText(ast);};
const body=app.slice(app.indexOf("} else if(type==='INSPECTOR_TELEMETRY'){"),app.indexOf("} else if(type==='NYC_EXTENDED_UNAVAILABLE'){"));
function fixture(city,layout,width,{opening=25200,nycUnavailable=false}={}){
    let seed=627,timer,lastTick,ready;
    const inspects=[],events=[],checkpoints=[];
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const loaded=new Promise(resolve=>ready=resolve);
    const self={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=undefined;},postMessage({type,payload}){
        if(type==='INSPECTOR_TELEMETRY')inspects.push(structuredClone(payload));
        if(type==='TICK')lastTick=structuredClone(payload);
        if(type==='CHECKPOINT')checkpoints.push(structuredClone(payload));
        if(type==='PLACEMAP_DATA'||type==='NYC_DATA_STATE'&&payload.state!=='loading')ready();
    },async fetch(url){
        if(nycUnavailable&&url.pathname.endsWith('nyc-corridor-job-pairs-2024.json.gz'))return new Response('',{status:503});
        return new Response(gunzipSync(readFileSync(url)));
    }};
    workerCode.runInNewContext({self,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:name=>deps.get(name)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    const button={id:'Departures'};
    let writes=0,lastHtml='';
    const target={dataset:{},set innerHTML(v){writes++;lastHtml=v;},get innerHTML(){return lastHtml;}, ownerDocument:{activeElement:button}};
    const ctx={RUSH_MODE:false,ARL_MODE:false,CAREER_MODE:false,selectedReadyQueue:undefined,renderSelectedReadyQueue:noop,connectedTrackCount,lines:{features:layout.lines},stations:{features:layout.stations},
        leftPanelMode:'route-details',panelOpen:true,selectedLineId:layout.lines[0].id,selectedStationId:null,simulationRevision:1,
        inspectorWatch:'',inspectorTelemetry:null,previousServiceTick:undefined,simulationProgress:{simTime:opening},isPlaying:false,
        routeDetailsPanel:{querySelector:s=>s==='[data-observed-route]'?target:null},stationDetailsPanel:null,
        leftPanelContainer:{querySelector:()=>null},constructionBtn:null,uiContainer:null,
        playBtn:{style:{}},pauseBtn:{style:{}},
        watchInspector:null,send,atlasLabels:{station:id=>layout.stations.find(s=>s.id===id)?.properties.name??String(id)},
        updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,closeMapLayers:noop,
        requestAnimationFrame(fn){fn();},map:null,
        matchMedia:s=>({matches:s==='(min-width:1100px)'?width>=1100:width<=700}),
        renderFirstService:noop,renderRush:noop,renderArl:noop,
        serviceLive,
        simulationWorker:{postMessage({type,payload}){events.push(type);send(type,payload);}},
        renderRouteDetailsPanel(){ctx.renderLiveInspector();}
    };
    vm.createContext(ctx);
    compile(['watchInspector','showPanel','setPlaying'].map(extract).join('\n')+'\n'+extract('renderLiveInspector')+
       '\nfunction receive(type,payload){const owner=simulationWorker;if(false){'+body+'}}\n').runInContext(ctx);
    const deliver=packet=>{ctx.receive('INSPECTOR_TELEMETRY',packet);};
    function flush(){for(const packet of inspects.splice(0))deliver(packet);}
    function render(){
        const html=target.innerHTML.match(/<section aria-label="(?:Active trains|Trains · paused snapshot)">[\s\S]+?<\/section>/)?.[0];
        assert.ok(html,target.innerHTML);assert.equal(target.ownerDocument.activeElement,button);
        assert.doesNotMatch(html,/aria-live|role="status"|tabindex|<button|<input|<select/);
        const title=html.match(/<section aria-label="([^"]+)"><h4>([^<]+)<\/h4>/); assert.equal(title[1],title[2]);
        return html;
    }
    async function start(){
        send('SET_CITY',{city});send('RESTORE_PROGRESS',{simTime:opening,budget:5e9,fareCents:120});
        send('UPDATE_NETWORK',{...layout,revision:1,persist:false});send('GET_DEMAND_GRID');
        await loaded;ctx.watchInspector();flush();ctx.setPlaying(true);
        if(!ctx.panelOpen){ctx.showPanel(true);ctx.renderRouteDetailsPanel();flush();}
    }
    function renderTotals(){
        const html=target.innerHTML.match(/<section aria-label="Station totals">[\s\S]+?<\/section>/)?.[0];
        assert.ok(html,target.innerHTML);
        assert.doesNotMatch(html,/role="status"|aria-live/);
        return html;
    }
    return {ctx,render,renderTotals,events,checkpoints,flush,deliver,start,get active(){return !!timer;},get lastTick(){return lastTick;},
        get writes(){return writes;},step(n){for(let i=0;i<n;i++)timer();ctx.simulationProgress.simTime=lastTick.simTime;flush();}};
}

const pausedTitle='Trains · paused snapshot';
const withoutStatus=html=>html.replaceAll(pausedTitle,'Active trains');
for(const [city,layout,width] of [['bangkok',blueCorridorLayout(),320],['new-york',nycCorridorLayout(),390],['new-york',nycCorridorLayout(),1120]]){
    test(city+' watched Service uses last reported train values through Pause and Resume at '+width,{timeout:14000},async()=>{
        const f=fixture(city,layout,width),{ctx}=f;
        await f.start();f.step(110);
        assert.equal(f.lastTick.simTime,26520);
        const playing=f.render(),observation=structuredClone(ctx.inspectorTelemetry);
        assert.match(playing,/69 km\/h/);assert.match(playing,/aria-label="Active trains"/);
        const before=f.events.length;
        ctx.setPlaying(false);
        assert.equal(f.active,false);
        assert.equal(f.checkpoints.at(-1).reason,'pause');
        assert.equal(f.checkpoints.at(-1).progress.simTime,26520);
        assert.deepEqual(f.events.slice(before),['PAUSE']);
        assert.deepEqual(ctx.inspectorTelemetry,observation);
        const paused=f.render();
        assert.ok(paused.includes(pausedTitle));
        assert.equal(withoutStatus(paused),playing,'same destination, speed, loads, and row order');
        const writes=f.writes;
        ctx.renderRouteDetailsPanel();
        assert.equal(f.writes,writes,'an unchanged observation is not re-rendered');
        ctx.setPlaying(true);
        assert.ok(f.active);
        if(width<1100){
            assert.equal(ctx.panelOpen,false);
            ctx.showPanel(true);ctx.renderRouteDetailsPanel();f.flush();
        }else assert.equal(ctx.panelOpen,true);
        assert.equal(f.render(),playing,'resume removes the status before the next Worker tick');
        f.step(1);
        assert.equal(f.lastTick.simTime,26532);
        assert.match(f.render(),/aria-label="Active trains"/);
        assert.notEqual(f.render(),playing);
        ctx.setPlaying(false);
        const current=structuredClone(ctx.inspectorTelemetry);
        assert.equal(current.at,26532);
        ctx.simulationRevision++;
        ctx.inspectorTelemetry=null;
        ctx.renderRouteDetailsPanel();
        const waiting=f.render();
        assert.match(waiting,/Waiting for train data\./);
        f.deliver(observation);
        assert.equal(ctx.inspectorTelemetry,null,'retired revision is rejected by the app');
        assert.equal(f.render(),waiting);
        f.deliver({...current,revision:2,line:{...current.line,id:1000}});
        assert.equal(f.render(),waiting,'other route is not a selected observation');
        f.deliver({...current,revision:2,line:{...current.line,trains:[]}});
        assert.match(f.render(),/No trains present\./);
        assert.ok(!f.render().includes(pausedTitle));
    });
}

test('protected modes and a closed Service never infer a paused state from cached train rows',async()=>{
    const layout=blueCorridorLayout(),f=fixture('bangkok',layout,320),{ctx}=f;
    await f.start();f.step(110);ctx.setPlaying(false);
    const observed=structuredClone(ctx.inspectorTelemetry),paused=f.render();
    assert.ok(paused.includes(pausedTitle));
    const unchanged=withoutStatus(paused);
    const sent=f.events.length;
    let writes=f.writes;
    ctx.RUSH_MODE=true;ctx.renderRouteDetailsPanel();
    assert.equal(f.render(),unchanged);assert.equal(f.writes,++writes);
    ctx.RUSH_MODE=false;ctx.ARL_MODE=true;ctx.renderRouteDetailsPanel();
    assert.equal(f.render(),unchanged);assert.equal(f.writes,writes);
    ctx.ARL_MODE=false;ctx.panelOpen=false;ctx.renderRouteDetailsPanel();
    assert.equal(f.render(),unchanged);assert.equal(f.writes,writes);
    ctx.panelOpen=true;ctx.simulationRevision=2;ctx.inspectorTelemetry=observed;ctx.renderRouteDetailsPanel();
    assert.equal(f.render(),unchanged,'even a directly retained old cache may not acquire the new status');
    assert.equal(f.writes,writes);
    assert.equal(f.events.length,sent);
});

test('Service totals distinguish no current station report from a genuine recorded zero during real running service',async()=>{
    const pending='Waiting for station totals.';
    const empty='No boardings or alightings recorded yet.';
    const network=nycCorridorLayout();
    for(const [opening,nycUnavailable] of [[7200,false],[25200,true],[25200,false]]){
        const f=fixture('new-york',network,390,{opening,nycUnavailable}),{ctx}=f;
        ctx.renderRouteDetailsPanel();
        assert.ok(f.renderTotals().includes(pending));
        assert.ok(!f.renderTotals().includes(empty));
        await f.start();
        assert.ok(f.renderTotals().includes(empty),'real first watch confirms no station totals before first tick');
        f.step(130);
        assert.equal(f.active,true);
        assert.equal(f.lastTick.simTime,opening+1560);
        assert.equal(f.lastTick.nycDemand.state,nycUnavailable?'unavailable':'ready');
        const totals=f.renderTotals();
        assert.ok(!totals.includes(pending));
        if(opening===7200||nycUnavailable){
            assert.ok(f.lastTick.services[1].recent.length>0,'real terminal departures');
            assert.ok(ctx.inspectorTelemetry.line.trains.some(train=>train.speedKmh>0),'real train moving with no boardings');
            assert.deepEqual(Object.values(ctx.inspectorTelemetry.line.byStation),[]);
            assert.ok(totals.includes(empty));
            assert.doesNotMatch(totals,/Run the line|unavailable|offline|overnight/);
        }else{
            assert.ok(Object.values(ctx.inspectorTelemetry.line.byStation).some(s=>s.boarded+s.alighted>0));
            assert.match(totals,/class="ai-bar"/);
            assert.ok(!totals.includes(empty));
        }
        const before=f.events.length;
        const writes=f.writes;ctx.renderRouteDetailsPanel();
        assert.equal(f.writes,writes);assert.equal(f.events.length,before);
        ctx.setPlaying(false);
    }
});


const railwaySource=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const chunk=(src,begin,end)=>{
    const a=src.indexOf(begin),b=src.indexOf(end,a+begin.length);assert.ok(a>=0&&b>a,begin);return src.slice(a,b);
};
const trainMapCode=compile([
    'class SchematicMap{sources=new Map();layers=[];states=new Map();frame=0;headingIndex=new Map();',
    chunk(railwaySource,'    addSource(','    private paintAtlas('),
    'project(coord){return camera.project(coord);} paint(){settle();}}',
    'let map=null,stationsToggle,trainsToggle,tracksToggle,depthToggle,demandToggle,buildingsToggle,speedToggle;',
    ...['updateDataSource','clearTrainsFromCurrentServiceSnapshot','handleLayerToggle','updateRidershipVisibility'].map(extract),
    chunk(app,'    function createToggle(', '    attachNetworkPrint(rightPanel'),
    'function tick(payload){if(payload.revision!==simulationRevision)return;const trainData=payload.trains;',
    chunk(app,'            trains.features = trainData.features;', '            ridershipDisplay.textContent'),'}',
    'function mount(scene){map=scene;scene.addLayer({id:"lines-main"});',
    chunk(app,"    map.addSource('trains',","    map.addSource('demand-grid',"),
    'scene.addLayer({id:"trains-layer",source:"trains"});handleLayerToggle(false);}',
    'globalThis.scene={make:()=>new SchematicMap(),mount,tick,detach:()=>{map=null;},clear:clearTrainsFromCurrentServiceSnapshot};',
].join('\n'));
function trainLayer(city,layout){
    const nodes=new Map(),queue=[],camera=new CityCamera(),end=layout.stations.at(-1).geometry.coordinates;
    camera.update(end,17000,CITY_PROFILES[city].longitudeScale,21,15,390,740);
    let paints=0;
    class El {
        children=[]; id=''; setAttribute(){}
        appendChild(node){this.children.push(node);if(node.id)nodes.set(node.id,node);}
    }
    const document={createElement:()=>new El()};
    const ctx={document,requestAnimationFrame:cb=>{queue.push(cb);return 1;},settle:()=>paints++,
        camera,rightPanel:new El(),NYC_MODE:city==='new-york',clearTrackAnchorCue:noop,mode:'none',renderTrackLegend:noop,
        refreshTrackSpeeds:noop,routeDetailsPanel:null,panelOpen:false,cohortOverlayActive:false,isPlaying:true,
        trains:{type:'FeatureCollection',features:[]},trainsCountDisplay:{},simulationRevision:1,lines:{features:layout.lines}};
    trainMapCode.runInNewContext(ctx);
    const activate=(name,value)=>{
        const node=nodes.get('layer-'+name);assert.ok(node);node.checked=value;node.onchange({target:node,currentTarget:node});
    };
    const flush=()=>{while(queue.length)queue.shift()();};
    const install=()=>{const surface=ctx.scene.make();ctx.scene.mount(surface);flush();return surface;};
    return {ctx,activate,flush,install,queue,get paints(){return paints;}};
}
for(const [city,stock] of [['bangkok',blueCorridorLayout],['new-york',nycCorridorLayout]]){
    test(city+' hidden Simple train snapshots do not paint, but Show uses the latest exact Worker positions', {timeout:14000},async()=>{
        const layout=stock(),service=fixture(city,layout,390),f=trainLayer(city,layout),{scene}=f.ctx;
        await service.start();service.step(60);
        const first=f.install(),before=service.lastTick;
        scene.tick(before);f.flush();
        const trainPayload=surface=>surface.getSource('trains').data;
        const copy=x=>JSON.stringify(x);
        assert.equal(copy(trainPayload(first)),copy(before.trains));

        f.activate('trains',false);f.flush();
        const paintCount=f.paints,hiddenHashes=[];
        for(let n=0;n<12;n++){
            service.step(1);const tick=service.lastTick;scene.tick(tick);
            hiddenHashes.push(copy(tick.trains));
            assert.equal(copy(f.ctx.trains),copy(tick.trains));
            assert.equal(f.ctx.trainsCountDisplay.textContent,String(tick.trains.features.length));
            assert.equal(f.queue.length,0);
        }
        assert.ok(new Set(hiddenHashes).size>1);assert.equal(f.paints,paintCount);
        assert.equal(copy(trainPayload(first)),copy(before.trains));
        const latest=service.lastTick;
        scene.tick({...before,revision:0}); // stale packets do not replace canonical positions.
        const sample=latest.trains.features[0];assert.ok(sample);
        const point=first.project(sample.geometry.coordinates);
        assert.equal(first.queryRenderedFeatures(point,{layers:['trains-layer']}).length,0);
        f.activate('trains',true);
        assert.equal(copy(trainPayload(first)),copy(latest.trains),'latest source is set before the first available frame');
        assert.ok(first.queryRenderedFeatures(point,{layers:['trains-layer']}).some(x=>x.properties.id===sample.properties.id));
        assert.equal(f.queue.length,1);f.flush();

        f.activate('trains',false);f.flush();scene.detach();
        service.step(1);scene.tick(service.lastTick);
        const next=f.install();
        assert.equal(next.getLayer('trains-layer').layout.visibility,'none');
        assert.equal(copy(trainPayload(next)),copy(service.lastTick.trains));
        service.step(1);scene.tick(service.lastTick);
        f.activate('trains',true);
        assert.equal(copy(trainPayload(next)),copy(service.lastTick.trains));
        assert.equal(copy(trainPayload(first)),copy(latest.trains),'retired source did not receive later positions');
        f.flush();

        f.activate('trains',false);f.flush();f.ctx.isPlaying=false;
        scene.clear(Object.fromEntries(layout.lines.map(l=>[l.id,{active:0,retiring:0}])));
        f.activate('trains',true);
        assert.equal(trainPayload(next).features.length,0,'explicit authoritative pause clears even when hidden');
        assert.equal(f.ctx.trains.features.length,0);
    });
}
