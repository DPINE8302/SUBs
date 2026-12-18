import {readFileSync as read} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {CityCamera} from '../city-camera.ts';
import {editTrackDraft,prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {connectedTrackCount,serviceObjective} from '../first-service.ts';
import {connectedStopCount} from '../shared-service.ts';
import {trackGuidance} from '../track-guidance.ts';
import {normalizeProgress} from '../scenario-storage.ts';
import {pickLayerFocus} from '../layers-focus.ts';
import {surveyClient} from '../construction-survey-client.ts';

const app=read(new URL('../index.tsx',import.meta.url),'utf8'),ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.ESNext,true,ts.ScriptKind.TSX);
const names='renderMapActions onMapClick nearestBuildStation handleFinishLineClick completeFirstManualTrack trackLayoutAtLimit guidedTrackStopCount currentTrackOnlyOffer renderTrackOnlyOffer bindTrackOnlyCheckout updateCostDisplay closedStationTrackHint seekAlignment formatCurrency payForConstruction setPlaying'.split(' ');
const get=name=>ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(ast);
const appCode=ts.transpile(names.map(get).join('\n'),{target:ts.ScriptTarget.ES2022});
const url=new URL('../simulation.worker.ts',import.meta.url),raw=read(url,'utf8'),deps={};
for(const {fileName:f} of ts.preProcessFile(raw).importedFiles){
    if(f.startsWith('.')){const path=new URL(f.endsWith('.json')?f:f+'.ts',url);deps[f]=await import(path.href,f.endsWith('.json')?{with:{type:'json'}}:undefined);}
}
const workerCode=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(url.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const noop=()=>{};

function game(city){
    const nyc=city==='new-york',camera=new CityCamera(),nodes=new Map(),messages=[],commands=[];
    const stocks=nyc?nycCorridorLayout():blueCorridorLayout();
    const coords=(nyc?stocks.stations.slice(2,4):stocks.stations.slice(1,3)).map(s=>s.geometry.coordinates);
    const center=coords[0].map((x,i)=>(x+coords[1][i])/2);
    camera.update(center,35000,Math.cos(center[1]*Math.PI/180),0,0,nyc?390:1120,740);
    const water=createWaterSurvey(JSON.parse(read(new URL('../assets/cities/'+(nyc?'NYC':'BKK')+'/water.json',import.meta.url))));
    let timer,survey='unavailable',rail={setData:noop},stopSource={},modal=false;
    const doc={body:{},activeElement:null,createElement:()=>({querySelector:node,querySelectorAll:()=>[],contains:()=>false}),
        querySelector:s=>s.startsWith('[data-map-')||s==='[data-build-track-only]'?node(s):s.startsWith('dialog')&&modal?{}:null,
        querySelectorAll:s=>s.includes('data-map-track-only')?[node('[data-map-track-only]'),node('[data-build-track-only]')]:[]};
    function node(s){
        if(!nodes.has(s))nodes.set(s,{isConnected:true,hidden:false,disabled:false,dataset:{},focus(){doc.activeElement=this;}});
        return nodes.get(s);
    }
    const self={postMessage:m=>messages.push(structuredClone(m)),setInterval:f=>{timer=f;return 1;},clearInterval:()=>{timer=undefined;}};
    vm.runInNewContext(workerCode,{exports:{},self,URL,require:f=>deps[f],Response,Blob,TextDecoder,DecompressionStream});
    const emit=(type,payload)=>{commands.push({type,payload});self.onmessage({data:{type,payload}});};
    emit('SET_CITY',{city});emit('RESTORE_PROGRESS',{simTime:25200,budget:5e9,fareCents:120});
    const ctx={dispatchGuide:undefined,pendingDemandTap:null,NYC_MODE:nyc,ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,ordinaryResetComplete:false,
        map:{project:p=>camera.project(p),getLayer:()=>({}),getSource:id=>id==='lines'?rail:id==='stations'?stopSource:undefined},
        document:doc,mapGeneration:1,mapActions:null,mapHint:null,mapPrice:null,quickFinish:null,quickUndo:null,
        finishLineBtn:node('Finish inspector'),buildTrackBtn:node('Track'),costDisplay:node('quote'),
        mode:'place-station',uiContainer:{dataset:{mapReady:'true'},querySelector:()=>node('Track'),appendChild:noop},
        matchMedia:q=>({matches:q==='(pointer: coarse)'&&nyc}),
        stations:{features:[]},lines:{features:[]},modeHint:{textContent:''},draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        drawingLinePoints:[],nextStationId:1,nextLineId:1,simulationRevision:0,simulationProgress:{budget:5e9,simTime:25200},STATION_BUILD_COST:25e6,
        trackCount:'parallel',buildMethod:nyc?'cut-and-cover':'tbm',elevation:nyc?0:-21,SNAP_THRESHOLD:15,ROUTE_COLORS:['#2255BB'],
        pickLayerFocus,visibleLayerControl:n=>n.isConnected&&!n.hidden,getComputedStyle:()=>({visibility:'visible'}),
        constructionSurvey:{set:noop,get:()=>survey,getForNewCheckout:()=>survey},paintDraftOverlays:noop,surveyCaption:()=>'',trackGuidance,
        QUOTE_FORMATTER:new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}),
        editTrackDraft,connectedStopCount,connectedTrackCount,serviceObjective,surveyWorker:undefined,updateDataSource:noop,refreshDraftEditor:noop,updateDrawingUIState:noop,
        handleUndoPointClick:noop,normalizeProgress,updateProgressDisplay:noop,simulationWorker:{postMessage:m=>emit(m.type,m.payload)},
        setMode:m=>{ctx.mode=m;if(m==='none')ctx.drawingLinePoints=[];},
        setLeftPanelMode:m=>{ctx.leftPanelMode=m;ctx.panelOpen=true;},showPanel:x=>{ctx.panelOpen=x;},
        renderFirstService:noop,renderRush:noop,renderArl:noop,constructionPanel:{scrollTop:0},
        isPlaying:false,panelOpen:false,leftPanelMode:'construction',playBtn:{style:{}},pauseBtn:{style:{}},
        turfDistance:(a,b)=>prepareTrackAlignment([a,b]).meters||(a[0]===b[0]&&a[1]===b[1]?0:Infinity),
        prepareTrackAlignment,draftAlignmentKey:'',draftAlignment:undefined,
        placedQuote:alignment=>reviewTrackBlueprint(alignment,{tracks:ctx.trackCount,method:ctx.buildMethod,elevation:ctx.elevation},survey,water(alignment.coordinates),ctx.simulationProgress.budget),
        updateSimulationNetwork:()=>{emit('UPDATE_NETWORK',{lines:ctx.lines.features,stations:ctx.stations.features,revision:++ctx.simulationRevision,persist:false});return 'saved';}
    };
    vm.runInNewContext(appCode,ctx);ctx.renderMapActions();
    const mapOnly=node('[data-map-track-only]'),buildOnly=node('[data-build-track-only]');
    ctx.bindTrackOnlyCheckout(buildOnly);
    const click=(point,expected)=>{const g=expected??camera.inverse(point);ctx.onMapClick({point,lngLat:{lng:g[0],lat:g[1]}});};
    for(const c of coords)click(camera.project(c),c);
    function draw(count){
        ctx.setMode('draw-track');
        const margin=(nyc?25:15),a=camera.project(coords[0]),b=camera.project(coords[1]);
        click({x:a.x-(count?0:margin+1),y:a.y});
        click({x:b.x+(count===2?margin:margin+1),y:b.y});
        ctx.updateCostDisplay();
    }
    const invoke=(button,{detail=1,isTrusted=true}={})=>button.onclick({isTrusted,detail,currentTarget:button});
    const press=(button)=>button.onpointerdown({isTrusted:true});
    return {ctx,doc,coords,draw,mapOnly,buildOnly,invoke,press,
        currentLayoutMessages:()=>commands.filter(m=>m.type==='UPDATE_NETWORK'),
        expenses:()=>commands.filter(m=>m.type==='BUILD_INFRASTRUCTURE').map(m=>m.payload.cost),
        withdrawSurvey(next){survey=next;ctx.updateCostDisplay();},makeModal(value){modal=value;},
        replaceRail(){rail={setData:noop};},trainCount:()=>messages.findLast(m=>m.type==='SERVICE_STATE')?.payload?.['1']?.active,
        active:()=>!!timer,tick(){timer();return messages.findLast(m=>m.type==='TICK').payload;}};
}

for(const city of ['bangkok','new-york']){
    test(city+' first manual Finish protects zero and one priced stop, and only intentional purchase buys track',()=>{
        for(const count of [0,1]){
            const g=game(city),{ctx,mapOnly,buildOnly}=g;g.draw(count);
            const before=ctx.simulationProgress.budget,draft=ctx.drawingLinePoints,quote=Number(ctx.costDisplay.dataset.quoteTotal);
            const network=g.currentLayoutMessages().length;
            assert.ok(quote>0);assert.equal(ctx.quickFinish.disabled,true);assert.equal(ctx.finishLineBtn.disabled,true);
            assert.match(ctx.mapHint.textContent,new RegExp(count+' connected stop'));
            assert.match(ctx.modeHint.textContent,/creates no train service/);
            assert.equal(mapOnly.textContent,'Build track only · '+ctx.QUOTE_FORMATTER.format(quote));
            assert.equal(mapOnly.hidden,false);assert.equal(buildOnly.hidden,false);
            // Native Finish and Canvas Enter are the same checkout authority.
            g.invoke(ctx.quickFinish);ctx.handleFinishLineClick();ctx.handleFinishLineClick();
            assert.deepEqual(ctx.lines.features,[]);assert.equal(ctx.drawingLinePoints,draft);
            assert.equal(ctx.simulationProgress.budget,before);assert.equal(g.currentLayoutMessages().length,network);
            const target=count?mapOnly:buildOnly;ctx.panelOpen=!count;
            g.invoke(target,{isTrusted:false});g.invoke(target);assert.deepEqual(g.expenses(),[25e6,25e6]);
            g.press(target);g.invoke(target);g.invoke(target);
            assert.deepEqual(g.expenses(),[25e6,25e6,quote]);
            assert.equal(ctx.simulationProgress.budget,before-quote);assert.equal(g.currentLayoutMessages().length,network+1);
            assert.equal(g.trainCount(),0);ctx.setPlaying(true);assert.equal(g.active(),false);
        }
    });

    test(city+' both exact paid endpoints dispatch normally and permit an immediate next Track',()=>{
        const g=game(city),{ctx}=g;g.draw(2);
        assert.match(ctx.mapHint.textContent,/2 connected stops/);assert.equal(g.mapOnly.hidden,true);
        assert.equal(ctx.quickFinish.disabled,false);assert.equal(ctx.finishLineBtn.disabled,false);
        const quote=Number(ctx.costDisplay.dataset.quoteTotal);
        g.invoke(ctx.quickFinish);assert.deepEqual(g.expenses(),[25e6,25e6,quote]);assert.equal(g.trainCount(),4);
        // No newly imposed delay or stale consent in a working ordinary network.
        g.draw(1);assert.equal(ctx.quickFinish.disabled,false);assert.equal(g.mapOnly.hidden,true);
        const second=Number(ctx.costDisplay.dataset.quoteTotal);
        g.invoke(ctx.quickFinish);assert.deepEqual(g.expenses(),[25e6,25e6,quote,second]);
        assert.equal(ctx.lines.features.length,2);
        ctx.setPlaying(true);assert.equal(g.tick().simTime,25212);assert.equal(g.trainCount(),4);
    });
}

test('a captured track-only press cannot authorize a newly surveyed, changed or foreign draft',()=>{
    for(const change of ['survey','survey worker','revision','source','worker','panel','modal','detached','method']){
        const g=game('bangkok'),{ctx,mapOnly}=g;g.draw(1);g.press(mapOnly);
        switch(change){
            case 'survey':g.withdrawSurvey('pending');g.withdrawSurvey('unavailable');break;
            case 'survey worker':ctx.surveyWorker={};ctx.updateCostDisplay();ctx.updateCostDisplay();break;
            case 'revision':ctx.simulationRevision++;ctx.updateCostDisplay();break;
            case 'source':g.replaceRail();break;
            case 'worker':ctx.simulationWorker={...ctx.simulationWorker};break;
            case 'panel':ctx.panelOpen=true;break;
            case 'modal':g.makeModal(true);break;
            case 'detached':mapOnly.isConnected=false;break;
            case 'method':ctx.elevation=-24;ctx.updateCostDisplay();break;
        }
        g.invoke(mapOnly);assert.deepEqual(g.expenses(),[25e6,25e6],change);assert.equal(ctx.lines.features.length,0,change);
    }
});

test('track only has a genuine current keyboard path but no hidden or repeat activation',()=>{
    const g=game('bangkok'),{ctx,mapOnly,doc}=g;g.draw(1);
    doc.activeElement=mapOnly;mapOnly.onkeydown({key:' ',isTrusted:true,repeat:false});
    let prevented=0;mapOnly.onkeydown({key:' ',isTrusted:true,repeat:true,preventDefault(){prevented++;}});
    assert.equal(prevented,1);const quote=Number(ctx.costDisplay.dataset.quoteTotal);
    g.invoke(mapOnly,{detail:0});g.invoke(mapOnly,{detail:0});
    assert.deepEqual(g.expenses(),[25e6,25e6,quote]);assert.equal(ctx.lines.features.length,1);
});

test('a survey rebind does not expose the accepted old snapshot as a new checkout result',()=>{
    const sent=[],client=surveyClient(()=>{});
    client.fail();assert.equal(client.getForNewCheckout(),'unavailable');
    client.set([[100.51,13.74],[100.52,13.75]]);
    client.bind(m=>sent.push(m));
    assert.equal(client.get(),'unavailable','legacy preview policy remains unchanged');
    assert.equal(client.getForNewCheckout(),'pending');
    client.ready();assert.equal(sent.length,1);
    const observed={coverage:'inside',hits:[]};
    client.receive(sent[0].revision,observed);assert.equal(client.getForNewCheckout(),observed);
    client.bind(m=>sent.push(m));assert.equal(client.getForNewCheckout(),'pending');
    client.fail();assert.equal(client.getForNewCheckout(),'unavailable','legitimate offline checkout is still available');
});
