import {connectedStopCount} from '../shared-service.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {createBuildingSurvey} from '../building-survey.ts';
import {decodeNycBuildings} from '../nyc-building-geometry.ts';
import {createDraftWriteGuard,MAX_IMPORT_BYTES,normalizeLayout,saveDraft} from '../scenario-storage.ts';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {surveyClient} from '../construction-survey-client.ts';
import {QUOTE_FORMATTER,surveyCaption} from '../construction-quote.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {trackGuidance} from '../track-guidance.ts';
import {formatDraftSpeed,trackSpeedColor} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const code=ts.transpile([
    part('const surveyWater=createWaterSurvey(','function currentLayout()'),
    part('function handleFinishLineClick(','function refreshDraftEditor('),
    part('function storeLayout(','function showStarterSaveReceipt('),
    part('let latestImportSelection=0;','// --- UI RENDERING'),
    'globalThis.actions={updateCostDisplay,handleFinishLineClick,handleImportScenario,storeLayout};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const subdivide=(coords,n)=>coords.slice(0,-1).flatMap((a,i)=>Array.from({length:n},(_,m)=>m===0?a:
    [a[0]+(coords[i+1][0]-a[0])*m/n,a[1]+(coords[i+1][1]-a[1])*m/n])).concat(coords.slice(-1));
let bkkBuildings;
function fixture(city,copies,{handles,importFile=false,finishSave}={}){
    const ny=city==='new-york',staged=ny?nycCorridorLayout():blueCorridorLayout(),lines={features:[]};
    const points=handles??subdivide(staged.lines[0].geometry.coordinates,copies),paid=[],network=[],queries=[],order=[],sources=new Map();
    const opts={pinnedStationAnchors:staged.stations.map(f=>f.geometry.coordinates)};
    const water=JSON.parse(read('assets/cities/'+(ny?'NYC':'BKK')+'/water.json')),runWater=createWaterSurvey(water);
    let keys=0,prepares=0,ctx,input,drawingSource={};
    const readers=[],noop=()=>{};
    const survey=surveyClient(()=>ctx.actions.updateCostDisplay());
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:''});return nodes.get(k);};
    const hint=get('visibleStatus');hint.isConnected=!!finishSave;
    const records=new Map(),writes=[];let quota=finishSave==='quota',activeLinesSource={setData(){}};
    const notices=[];
    const storage={getItem:key=>records.get(key)??null,setItem(key,raw){writes.push(raw);if(quota)throw Error('synthetic quota');records.set(key,raw);}};
    const draftWriteGuard=createDraftWriteGuard(storage);draftWriteGuard.load();
    if(finishSave==='conflict')saveDraft(storage,{lines:[],stations:[]},{simTime:0,budget:4e9},1);
    writes.length=0;
    const scene={getSource:id=>id==='drawing-line'?drawingSource:activeLinesSource};
    ctx={completeFirstManualTrack:noop,connectedStopCount,NYC_MODE:ny,nycWater:ny?water:null,bkkWater:ny?null:water,createWaterSurvey,
        prepareTrackAlignment(...args){prepares++;return prepareTrackAlignment(...args);},
        reviewTrackBlueprint,trackGuidance,surveyCaption,QUOTE_FORMATTER,formatDraftSpeed,trackSpeedColor,
        JSON:{parse:JSON.parse,stringify(v){if(Array.isArray(v)&&v[0]===ctx.simulationRevision&&v[1]===ctx.drawingLinePoints)keys++;return JSON.stringify(v);}},
        mode:'draw-track',mapGeneration:1,drawingLinePoints:points,moveDraftHandle:importFile?1:6,simulationRevision:9,
        draftUndo:[points.slice(0,2)],draftRedo:[points.slice()],
        constructionSurvey:{get:survey.get,set(pts){order.push(['survey',pts]);survey.set(pts);}},
        stations:{features:staged.stations},lines,trains:{type:'FeatureCollection',features:[]},nextLineId:4,nextStationId:7,ROUTE_COLORS:['#11666a'],
        document:{activeElement:null,querySelector:get,createElement(tag){assert.equal(tag,'input');return {click(){input=this;}};}},
        buildMethod:'tbm',elevation:importFile?-18:-15,trackCount:importFile?'single':'parallel',
        MAX_IMPORT_BYTES,normalizeLayout,ARL_MODE:false,CAREER_MODE:false,RUSH_MODE:false,suppressSave:false,
        draftStatus:{},draftWriteGuard,manualSaveMessage,lastProgressSave:0,lastSavedTimestamp:0,savedMinute:-1,
        selectedStationId:null,hoveredStationId:null,clearStationService:()=>false,
        leftPanelMode:'construction',panelOpen:!finishSave,renderRouteDetailsPanel:noop,map:scene,dispatchGuide:finishSave?{setTrackSaveDetail:msg=>notices.push(msg)}:null,
        uiContainer:{dataset:{mapReady:'true',panel:'map'}},mapActions:{contains:node=>node===hint},matchMedia:()=>({matches:true}),
        FileReader:class{readAsText(file){readers.push(error=>error?this.onerror():this.onload({target:{result:file.text}}));}},
        simulationProgress:{simTime:0,budget:5e9},costDisplay:get('cost'),mapPrice:get('amount'),modeHint:get('mode'),mapHint:hint,
        quickFinish:get('quick'),finishLineBtn:get('finish'),formatCurrency:n=>'$'+n,
        payForConstruction(n){paid.push(n);ctx.simulationProgress.budget-=n;},
        setMode:m=>{ctx.mode=m;if(finishSave&&m==='none')hint.textContent='Tap a station or line to inspect it';},updateDataSource(id,fc){order.push([id,fc]);sources.set(id,fc);},
        updateSimulationNetwork(...args){network.push(args);if(importFile||finishSave)ctx.simulationRevision++;
            return finishSave?ctx.actions.storeLayout():'saved';}};
    vm.runInNewContext(code,ctx);
    const readout=get('cost');
    return {ctx,points,paid,network,order,sources,queries,readout,hint,writes,notices,addPeer(){saveDraft({getItem:storage.getItem,setItem:(key,raw)=>records.set(key,raw)},{lines:[],stations:[]},{simTime:0,budget:4e9},1);},allowSave(){quota=false;},replaceLinesSource(){activeLinesSource={setData(){}};},
        get keys(){return keys;},get prepares(){return prepares;},
        pickFile(layout){
            const text=JSON.stringify(layout);ctx.actions.handleImportScenario();
            input.onchange({target:{files:layout?[{text,size:Buffer.byteLength(text)}]:[]}});
        },completeRead:(index,error=false)=>readers[index](error),replaceDrawingSource(){drawingSource={};},
        replyBuilding(query){
            if(!bkkBuildings){
                const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/bangkok-real-places.json.gz',import.meta.url))));
                bkkBuildings=createBuildingSurvey(pack.footprints,pack.meta.bbox);
            }
            survey.receive(query.revision,bkkBuildings.survey(query.points));
        },
        projected:()=>sources.get('drawing-line')?.features[0]?.geometry.coordinates,
        activateSurvey(){survey.bind(message=>queries.push(message));survey.ready();},reply:(id,packet='unavailable')=>survey.receive(id,packet),
        expected:()=>{
            const a=prepareTrackAlignment(ctx.drawingLinePoints,opts);
            const q=reviewTrackBlueprint(a,{method:ctx.buildMethod,elevation:ctx.elevation,tracks:ctx.trackCount},survey.get(),
                a.coordinates.length>=2?runWater(a.coordinates):undefined,ctx.simulationProgress.budget);
            return {a,q};
        }};
}

for(const [city,copies,long,prepared] of [['bangkok',3,268,435],['new-york',20,421,453]]){
 test(city+' reuses the current alignment only within each long-quote update and exact Finish',()=>{
    const f=fixture(city,copies);assert.equal(f.points.length,long);
    f.activateSurvey();f.reply(f.queries[0].revision);
    assert.equal(f.expected().a.coordinates.length,prepared);
    assert.equal(f.prepares,1);
    const shownBase=f.projected(),key0=f.keys;
    for(const [method,level] of [['tbm',-16],['tbm',-17],['cut-and-cover',-3],['viaduct',11],['tbm',-15],['tbm',-16]]){
        f.ctx.buildMethod=method;f.ctx.elevation=level;
        const next=f.expected(),last=f.order.length;
        f.ctx.actions.updateCostDisplay();
        assert.strictEqual(f.projected(),shownBase);
        assert.strictEqual(f.order[last][1],shownBase,'survey receives the exact drawn coordinates first');
        assert.deepEqual(f.order.slice(last).map(r=>r[0]),['survey','drawing-line','blueprint-conflicts','blueprint-speeds','blueprint-armed-handle']);
        assert.equal(f.readout.dataset.quoteTotal,String(next.q.breakdown.total));
        assert.equal(f.ctx.quickFinish.disabled,!next.q.ready);assert.equal(f.paid.length,0);
    }
    assert.equal(f.keys-key0,6);assert.equal(f.prepares,1);assert.equal(f.queries.length,1);
    const expected=f.expected(),before=f.keys;f.ctx.actions.handleFinishLineClick();
    assert.equal(f.keys-before,1);assert.deepEqual(f.paid,[expected.q.quote.total]);assert.equal(f.ctx.lines.features.length,1);
    const built=f.ctx.lines.features[0];
    assert.strictEqual(built.geometry.coordinates,shownBase);
    assert.deepEqual(built.properties.speedZones.map(z=>[z.fromIndex,z.toIndex,z.speedKph]),expected.a.curves.map(z=>[z.fromIndex,z.toIndex,z.speedKph]));
    assert.deepEqual(f.network,[[true,true]]);
 });
 test(city+' draft edit while a survey is pending never adopts the old reply or charges the previous shape',()=>{
    const f=fixture(city,1);f.activateSurvey();
    const old=f.queries[0],first=f.projected(),start=f.keys;
    const p=f.points.at(-1),moved=editTrackDraft(f.points,{kind:'move',index:f.points.length-1,point:[p[0]+.0003,p[1]+.0001]});
    f.ctx.drawingLinePoints=moved;f.ctx.actions.updateCostDisplay();
    assert.equal(f.keys-start,1);
    assert.notStrictEqual(f.projected(),first);assert.deepEqual(f.projected(),f.expected().a.coordinates);
    assert.equal(f.queries.length,1);assert.equal(f.ctx.quickFinish.disabled,true);assert.equal(f.paid.length,0);
    f.ctx.actions.handleFinishLineClick();assert.equal(f.paid.length,0);
    f.reply(old.revision);
    const next=f.queries[1];
    assert.ok(next.revision>old.revision);assert.deepEqual(next.points,f.projected());
    assert.equal(f.ctx.quickFinish.disabled,true);
    const before=f.keys;f.reply(next.revision);
    assert.equal(f.keys-before,1);
    assert.equal(f.readout.dataset.quoteTotal,String(f.expected().q.breakdown.total));
    assert.equal(f.prepares,2);
    const fresh=f.projected(),due=f.expected().q.quote.total;
    f.ctx.actions.handleFinishLineClick();assert.deepEqual(f.paid,[due]);assert.strictEqual(f.ctx.lines.features[0].geometry.coordinates,fresh);
 });
}
test('an accepted file import refreshes a station-anchored live draft without replacing its current handles',()=>{
 const blue=blueCorridorLayout(),[a,b]=blue.stations.map(s=>s.geometry.coordinates);
 for(const outstanding of [false,true]){
  const f=fixture('bangkok',1,{handles:[a,b,[b[0]+.005,b[1]+.005]],importFile:true});
  const {ctx}=f,points=ctx.drawingLinePoints,undo=ctx.draftUndo,redo=ctx.draftRedo;
  f.activateSurvey();
  const old=f.queries[0];
  assert.equal(old.points.length,3);
  if(!outstanding)f.replyBuilding(old);
  const unchanged=f.projected(),orders=f.order.length,priorQuote=f.readout.dataset.quoteTotal;
  f.pickFile(blue);f.completeRead(0);
  assert.equal(f.queries.length,1,'identical station anchors have no duplicate survey');
  assert.deepEqual(f.order.slice(orders).map(x=>x[0]),['lines','stations'],'identical derived geometry needs no blueprint repaint');
  assert.strictEqual(f.projected(),unchanged);
  assert.equal(f.readout.dataset.quoteTotal,priorQuote);
  if(!outstanding){
   assert.equal(priorQuote,'29638232');assert.equal(ctx.quickFinish.disabled,false);
  }
  // Keep the actual point move during file read; if its old survey is still
  // in flight, the accepted import must supersede that survey, not the edit.
  f.pickFile(arlCorridorLayout());
  const newer=outstanding?editTrackDraft(points,{kind:'move',index:2,point:[b[0]+.00514,b[1]+.00508]}):points;
  if(outstanding){ctx.drawingLinePoints=newer;ctx.actions.updateCostDisplay();}
  const priceWrites=f.order.length;
  f.completeRead(1);
  assert.equal(ctx.simulationRevision,11);assert.equal(f.projected().length,21);
  assert.equal(ctx.quickFinish.disabled,true);assert.equal(ctx.finishLineBtn.disabled,true);
  assert.equal(f.readout.textContent,'Pricing placed track…');
  assert.deepEqual(f.order.slice(priceWrites).map(x=>x[0]),
   ['lines','stations','survey','drawing-line','blueprint-conflicts','blueprint-speeds','blueprint-armed-handle']);
  assert.strictEqual(ctx.drawingLinePoints,newer);
  assert.strictEqual(ctx.draftUndo,undo);assert.strictEqual(ctx.draftRedo,redo);
  assert.equal(ctx.moveDraftHandle,1);assert.equal(ctx.mode,'draw-track');
  assert.deepEqual(f.paid,[]);assert.equal(ctx.simulationProgress.budget,5e9);
  if(outstanding){
   assert.equal(f.queries.length,1);
   f.replyBuilding(old);
   assert.equal(ctx.quickFinish.disabled,true);
   assert.equal(f.readout.textContent,'Pricing placed track…');
  }
  assert.equal(f.queries.length,2);
  const current=f.queries[1];
  assert.notEqual(current.revision,old.revision);
  assert.deepEqual(current.points,f.projected());
  f.replyBuilding(current);
  assert.equal(f.readout.dataset.quoteTotal,outstanding?'27184431':'26915404');
  assert.equal(ctx.quickFinish.disabled,false);
  assert.equal(f.sources.get('blueprint-speeds').features.length,1);
  assert.deepEqual(f.network,[[true,false,undefined,true],[true,false,undefined,true]],
   'one existing network update per accepted file import, with imported line provenance');
 }
});

test('canceled, invalid, superseded and parked cases do not reprice an open draft',()=>{
 const blue=blueCorridorLayout(),[a,b]=blue.stations.map(s=>s.geometry.coordinates);
 for(const choice of ['canceled','bad latest','parked']){
  const f=fixture('bangkok',1,{handles:[a,b,[b[0]+.005,b[1]+.005]],importFile:true});
  f.activateSurvey();f.replyBuilding(f.queries[0]);
  const line=f.projected(),price=f.readout.dataset.quoteTotal,orders=f.order.length;
  if(choice==='canceled')f.pickFile(null);
  if(choice==='bad latest'){
   f.pickFile(arlCorridorLayout());f.pickFile({invalid:true});
   f.completeRead(1);f.completeRead(0);
  }
  if(choice==='parked'){
   f.ctx.mode='none';f.pickFile(arlCorridorLayout());f.completeRead(0);
  }
  assert.equal(f.queries.length,1);
  assert.strictEqual(f.projected(),line);
  assert.equal(f.readout.dataset.quoteTotal,price);
  assert.deepEqual(f.order.slice(orders).map(x=>x[0]),choice==='parked'?['lines','stations']:[]);
  assert.equal(f.paid.length,0);
 }
});


test('accepted ordinary compact Finish reports actual save failure on the map and clears it only on an owned successful save',()=>{
    const generic='Tap a station or line to inspect it';
    for(const [city,fault] of [['bangkok','quota'],['new-york','quota'],['bangkok','conflict'],['new-york','healthy']]){
        const f=fixture(city,1,{finishSave:fault});
        f.activateSurvey();f.reply(f.queries[0].revision);
        const quote=f.expected().q.quote.total;
        f.ctx.actions.handleFinishLineClick();
        assert.deepEqual(f.paid,[quote]);assert.deepEqual(f.network,[[true,true]]);assert.equal(f.ctx.lines.features.length,1);
        if(fault==='healthy')assert.equal(f.hint.textContent,generic);
        else if(fault==='conflict'){
            assert.match(f.hint.textContent,/Save changed elsewhere.*Export layout before reloading/);
            assert.deepEqual(f.notices,[f.hint.textContent]);
            assert.equal(f.writes.length,0);
        }else{
            assert.match(f.hint.textContent,/Track built, but couldn’t save it/);
            assert.equal(f.writes.length,1);
            f.allowSave();assert.equal(f.ctx.actions.storeLayout(),'saved');
            assert.equal(f.hint.textContent,generic);
            assert.equal(f.hint.dataset.finishSaveReceipt,undefined);
            assert.equal(f.notices.at(-1),'');
            assert.equal(f.ctx.draftStatus.reflectTrackFinishSave,undefined);
            assert.deepEqual(f.paid,[quote]);assert.deepEqual(f.network,[[true,true]]);
        }
    }
});

test('later successful saves never overwrite another map hint or a retired scene, route, tool or drawer',()=>{
    for(const lose of ['message','scene','source','line','revision','tool','drawer','workspace','node']){
        const f=fixture('bangkok',1,{finishSave:'quota'});
        f.activateSurvey();f.reply(f.queries[0].revision);f.ctx.actions.handleFinishLineClick();
        assert.match(f.hint.textContent,/couldn’t save/);
        if(lose==='message')f.hint.textContent='A different map notice.';
        if(lose==='scene')f.ctx.map={...f.ctx.map};
        if(lose==='source')f.replaceLinesSource();
        if(lose==='line')f.ctx.lines.features[0]=structuredClone(f.ctx.lines.features[0]);
        if(lose==='revision')f.ctx.simulationRevision++;
        if(lose==='tool')f.ctx.mode='place-station';
        if(lose==='drawer')f.ctx.panelOpen=true;
        if(lose==='workspace')f.ctx.leftPanelMode='journey-planner';
        if(lose==='node')f.ctx.mapHint={textContent:'Replacement'};
        const text=f.hint.textContent;
        f.allowSave();assert.equal(f.ctx.actions.storeLayout(),'saved');
        assert.equal(f.hint.textContent,lose==='message'?text:'Tap a station or line to inspect it',lose);
        assert.equal(f.notices.at(-1),'');
        assert.equal(f.ctx.draftStatus.reflectTrackFinishSave,undefined);
    }
});

test('owned Finish receipt distinguishes a later actual equal-time save conflict without another charge',()=>{
    const f=fixture('bangkok',1,{finishSave:'quota'});
    f.activateSurvey();f.reply(f.queries[0].revision);f.ctx.actions.handleFinishLineClick();
    assert.match(f.hint.textContent,/couldn’t save/);
    f.addPeer();f.allowSave();
    assert.equal(f.ctx.actions.storeLayout(),'updated-elsewhere');
    assert.match(f.hint.textContent,/Save changed elsewhere.*Export layout before reloading/);
    assert.equal(f.notices.at(-1),f.hint.textContent);
    assert.equal(f.writes.length,1); assert.equal(f.paid.length,1);
    const count=f.notices.length;
    assert.equal(f.ctx.actions.storeLayout(),'updated-elsewhere');assert.equal(f.notices.length,count);
});

function savedItemLayout(total){
    const layout=blueCorridorLayout();
    for(let i=0;layout.stations.length+layout.lines.length<total;i++){
        const id=layout.stations.length+1;
        layout.stations.push({type:'Feature',id,
            geometry:{type:'Point',coordinates:[100.70+(i%32)*.0004,13.59+Math.floor(i/32)*.0004]},
            properties:{id,name:'Synthetic remote stop '+id,cost:25e6}});
    }
    return normalizeLayout(layout);
}

function retainedPaidDraftAt(total){
    const layout=savedItemLayout(total);
    const f=fixture('bangkok',1,{handles:layout.stations.slice(0,3).map(stop=>stop.geometry.coordinates),importFile:true});
    f.ctx.lines.features=layout.lines;f.ctx.stations.features=layout.stations;
    f.ctx.moveDraftHandle=-1;f.activateSurvey();f.reply(f.queries[0].revision);
    assert.ok(Number(f.readout.dataset.quoteTotal)>0);
    assert.equal(f.ctx.finishLineBtn.disabled,total===1000);
    assert.equal(f.ctx.quickFinish.disabled,total===1000);
    return f;
}

test('an accepted ordinary import updates the unchanged owned Track draft only across the saved-item cap',()=>{
    for(const [from,to] of [[1000,999],[999,1000],[999,999],[1000,1000]]){
        const f=retainedPaidDraftAt(from),ctx=f.ctx,amount=f.readout.dataset.quoteTotal;
        const before=ctx.modeHint.textContent,points=ctx.drawingLinePoints,undo=ctx.draftUndo,redo=ctx.draftRedo,orders=f.order.length,queries=f.queries.length;
        f.pickFile(savedItemLayout(to));f.completeRead(0);
        assert.equal(ctx.lines.features.length+ctx.stations.features.length,to);
        assert.equal(ctx.quickFinish.disabled,to===1000);assert.equal(ctx.finishLineBtn.disabled,to===1000);
        if(to===1000)assert.match(ctx.mapHint.textContent,/Layout limit reached/);
        else assert.doesNotMatch(ctx.mapHint.textContent,/Layout limit reached/);
        assert.equal(ctx.modeHint.textContent===before,from===to);
        assert.equal(f.readout.dataset.quoteTotal,amount);assert.equal(f.queries.length,queries,'same survey geometry');
        assert.strictEqual(ctx.drawingLinePoints,points);assert.strictEqual(ctx.draftUndo,undo);assert.strictEqual(ctx.draftRedo,redo);
        assert.deepEqual(f.order.slice(orders).map(o=>o[0]),from===to?['lines','stations']:
            ['lines','stations','survey','drawing-line','blueprint-conflicts','blueprint-speeds','blueprint-armed-handle']);
        assert.deepEqual(f.network,[[true,false,undefined,true]]);assert.deepEqual(f.paid,[]);
        ctx.actions.handleFinishLineClick();
        assert.deepEqual(f.paid,to===1000?[]:[Number(amount)]);
    }
});

test('a failed or superseded file or a retired map source never changes the owned cap display',()=>{
    for(const stop of ['file error','superseded by invalid file','retired map']){
        const f=retainedPaidDraftAt(1000),ctx=f.ctx;
        const before=ctx.modeHint.textContent,orders=f.order.length,queries=f.queries.length;
        f.pickFile(savedItemLayout(999));
        if(stop==='file error')f.completeRead(0,true);
        if(stop==='superseded by invalid file'){
            f.pickFile({invalid:true});f.completeRead(1);f.completeRead(0);
        }
        if(stop==='retired map'){
            const apply=ctx.updateSimulationNetwork;
            ctx.updateSimulationNetwork=(...args)=>{f.replaceDrawingSource();return apply(...args);};
            f.completeRead(0);
        }
        assert.equal(ctx.modeHint.textContent,before);assert.equal(ctx.finishLineBtn.disabled,true);assert.equal(ctx.quickFinish.disabled,true);
        assert.equal(f.queries.length,queries);assert.deepEqual(f.paid,[]);
        assert.deepEqual(f.order.slice(orders).map(o=>o[0]),stop==='retired map'?['lines','stations']:[]);
    }
});

test('a current NYC viaduct quote reports positive crossed roof heights once, without changing its price or permission',()=>{
 const f=fixture('new-york',1,{handles:[[-74.0123,40.70482],[-74.0116,40.70482]]});
 const site=f.ctx.document.querySelector('[data-site-survey]');
 const file=new URL('../assets/cities/NYC/nyc-building-financial-district.json.gz',import.meta.url);
 const pack=JSON.parse(gunzipSync(readFileSync(file)));
 const buildings=createBuildingSurvey(decodeNycBuildings(pack).features,[-74.017,40.699,-74.001,40.714]);
 Object.assign(f.ctx,{buildMethod:'viaduct',elevation:12,trackCount:'quad'});
 f.activateSurvey();
 assert.match(site.textContent,/Surveying/);assert.doesNotMatch(site.textContent,/reported roof height/);
 const draw=f.queries[0];
 f.reply(draw.revision,buildings.survey(draw.points));
 assert.match(site.textContent,/At 5 crossed footprints, planned rail is at or below the reported roof height\. Modeled comparison, not an engineering clearance check\./);
 assert.equal((site.textContent.match(/reported roof height/g)||[]).length,1);
 assert.doesNotMatch(f.ctx.mapPrice.title,/reported roof height/);
 assert.doesNotMatch(f.ctx.mapHint.textContent,/reported roof height/);
 assert.equal(f.readout.dataset.quoteTotal,'2673044');
 assert.equal(f.ctx.quickFinish.disabled,false);
 f.ctx.elevation=40;
 f.ctx.actions.updateCostDisplay();
 assert.match(site.textContent,/At 1 crossed footprint, planned rail/);
 assert.equal(f.queries.length,1,'only the elevation changed, not the surveyed alignment');
 f.ctx.buildMethod='tbm';f.ctx.elevation=-17;f.ctx.actions.updateCostDisplay();
 assert.doesNotMatch(site.textContent,/reported roof height/);
 f.ctx.buildMethod='viaduct';f.ctx.elevation=12;f.ctx.actions.updateCostDisplay();
 f.ctx.actions.handleFinishLineClick();
 assert.deepEqual(f.paid,[2673044]);assert.deepEqual(f.network,[[true,true]]);
 assert.equal(f.ctx.lines.features[0].properties.elevation,12);
});

test('a discarded NYC footprint reply and real Bangkok footprints without heights do not imply a roof finding',()=>{
 const f=fixture('new-york',1,{handles:[[-74.0123,40.70482],[-74.0116,40.70482]]});
 const site=f.ctx.document.querySelector('[data-site-survey]');
 const file=new URL('../assets/cities/NYC/nyc-building-financial-district.json.gz',import.meta.url);
 const pack=JSON.parse(gunzipSync(readFileSync(file)));
 const buildings=createBuildingSurvey(decodeNycBuildings(pack).features,[-74.017,40.699,-74.001,40.714]);
 Object.assign(f.ctx,{buildMethod:'viaduct',elevation:12});
 f.activateSurvey();
 const old=f.queries[0];
 f.ctx.drawingLinePoints=[[-73.969,40.758],[-73.967,40.759]];
 f.ctx.actions.updateCostDisplay();
 f.reply(old.revision,buildings.survey(old.points));
 assert.match(site.textContent,/Surveying/);assert.doesNotMatch(site.textContent,/roof height|clearance/);
 assert.equal(f.ctx.quickFinish.disabled,true);
 const next=f.queries[1];
 f.reply(next.revision,buildings.survey(next.points));
 assert.match(site.textContent,/Outside the footprint map/);
 assert.doesNotMatch(site.textContent,/roof height|clearance/);
 assert.equal(f.paid.length,0);

 const bkk=fixture('bangkok',1);
 Object.assign(bkk.ctx,{buildMethod:'viaduct',elevation:12});
 bkk.activateSurvey();bkk.replyBuilding(bkk.queries[0]);
 const bangkokSite=bkk.ctx.document.querySelector('[data-site-survey]').textContent;
 assert.match(bangkokSite,/mapped footprints/);
 assert.doesNotMatch(bangkokSite,/roof height|clearance/);
 assert.equal(bkk.paid.length,0);
});
