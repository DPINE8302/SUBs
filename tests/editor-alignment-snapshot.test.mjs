import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {arlCorridorLayout} from '../arl-corridor.ts';
import {createBuildingSurvey} from '../building-survey.ts';
import {MAX_IMPORT_BYTES,normalizeLayout} from '../scenario-storage.ts';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {surveyClient} from '../construction-survey-client.ts';
import {QUOTE_FORMATTER,surveyCaption} from '../construction-quote.ts';
import {trackGuidance} from '../track-guidance.ts';
import {formatDraftSpeed,trackSpeedColor} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const code=ts.transpile([
    part('const surveyWater=createWaterSurvey(','function currentLayout()'),
    part('function handleFinishLineClick(','function refreshDraftEditor('),
    part('let latestImportSelection=0;','// --- UI RENDERING'),
    'globalThis.actions={updateCostDisplay,handleFinishLineClick,handleImportScenario};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const subdivide=(coords,n)=>coords.slice(0,-1).flatMap((a,i)=>Array.from({length:n},(_,m)=>m===0?a:
    [a[0]+(coords[i+1][0]-a[0])*m/n,a[1]+(coords[i+1][1]-a[1])*m/n])).concat(coords.slice(-1));
let bkkBuildings;
function fixture(city,copies,{handles,importFile=false}={}){
    const ny=city==='new-york',staged=ny?nycCorridorLayout():blueCorridorLayout(),lines={features:[]};
    const points=handles??subdivide(staged.lines[0].geometry.coordinates,copies),paid=[],network=[],queries=[],order=[],sources=new Map();
    const opts={pinnedStationAnchors:staged.stations.map(f=>f.geometry.coordinates)};
    const water=JSON.parse(read('assets/cities/'+(ny?'NYC':'BKK')+'/water.json')),runWater=createWaterSurvey(water);
    let keys=0,prepares=0,ctx,input;
    const readers=[],noop=()=>{};
    const survey=surveyClient(()=>ctx.actions.updateCostDisplay());
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:''});return nodes.get(k);};
    ctx={NYC_MODE:ny,nycWater:ny?water:null,bkkWater:ny?null:water,createWaterSurvey,
        prepareTrackAlignment(...args){prepares++;return prepareTrackAlignment(...args);},
        reviewTrackBlueprint,trackGuidance,surveyCaption,QUOTE_FORMATTER,formatDraftSpeed,trackSpeedColor,
        JSON:{parse:JSON.parse,stringify(v){if(Array.isArray(v)&&v[0]===ctx.simulationRevision&&v[1]===ctx.drawingLinePoints)keys++;return JSON.stringify(v);}},
        mode:'draw-track',drawingLinePoints:points,moveDraftHandle:importFile?1:6,simulationRevision:9,
        draftUndo:[points.slice(0,2)],draftRedo:[points.slice()],
        constructionSurvey:{get:survey.get,set(pts){order.push(['survey',pts]);survey.set(pts);}},
        stations:{features:staged.stations},lines,trains:{type:'FeatureCollection',features:[]},nextLineId:4,nextStationId:7,ROUTE_COLORS:['#11666a'],
        document:{activeElement:null,querySelector:get,createElement(tag){assert.equal(tag,'input');return {click(){input=this;}};}},
        buildMethod:'tbm',elevation:importFile?-18:-15,trackCount:importFile?'single':'parallel',
        MAX_IMPORT_BYTES,normalizeLayout,ARL_MODE:false,CAREER_MODE:false,RUSH_MODE:false,suppressSave:false,
        draftStatus:{},selectedStationId:null,hoveredStationId:null,clearStationService:()=>false,
        leftPanelMode:'construction',panelOpen:true,renderRouteDetailsPanel:noop,
        FileReader:class{readAsText(file){readers.push(()=>this.onload({target:{result:file.text}}));}},
        simulationProgress:{budget:5e9},costDisplay:get('cost'),mapPrice:get('amount'),modeHint:get('mode'),mapHint:get('hint'),
        quickFinish:get('quick'),finishLineBtn:get('finish'),formatCurrency:n=>'$'+n,
        payForConstruction(n){paid.push(n);ctx.simulationProgress.budget-=n;},
        setMode:m=>{ctx.mode=m;},updateDataSource(id,fc){order.push([id,fc]);sources.set(id,fc);},
        updateSimulationNetwork(...args){network.push(args);if(importFile)ctx.simulationRevision++;return 'saved';}};
    vm.runInNewContext(code,ctx);
    const readout=get('cost');
    return {ctx,points,paid,network,order,sources,queries,readout,
        get keys(){return keys;},get prepares(){return prepares;},
        pickFile(layout){
            const text=JSON.stringify(layout);ctx.actions.handleImportScenario();
            input.onchange({target:{files:layout?[{text,size:Buffer.byteLength(text)}]:[]}});
        },completeRead:index=>readers[index](),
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
