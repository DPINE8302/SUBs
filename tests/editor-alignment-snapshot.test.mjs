import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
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
    'globalThis.actions={updateCostDisplay,handleFinishLineClick};',
].join('\n'),{target:ts.ScriptTarget.ES2022});
const subdivide=(coords,n)=>coords.slice(0,-1).flatMap((a,i)=>Array.from({length:n},(_,m)=>m===0?a:
    [a[0]+(coords[i+1][0]-a[0])*m/n,a[1]+(coords[i+1][1]-a[1])*m/n])).concat(coords.slice(-1));
function fixture(city,copies){
    const ny=city==='new-york',staged=ny?nycCorridorLayout():blueCorridorLayout(),lines={features:[]};
    const points=subdivide(staged.lines[0].geometry.coordinates,copies),paid=[],network=[],queries=[],order=[],sources=new Map();
    const opts={pinnedStationAnchors:staged.stations.map(f=>f.geometry.coordinates)};
    const water=JSON.parse(read('assets/cities/'+(ny?'NYC':'BKK')+'/water.json')),runWater=createWaterSurvey(water);
    let keys=0,prepares=0,ctx;
    const survey=surveyClient(()=>ctx.actions.updateCostDisplay());
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:''});return nodes.get(k);};
    ctx={NYC_MODE:ny,nycWater:ny?water:null,bkkWater:ny?null:water,createWaterSurvey,
        prepareTrackAlignment(...args){prepares++;return prepareTrackAlignment(...args);},
        reviewTrackBlueprint,trackGuidance,surveyCaption,QUOTE_FORMATTER,formatDraftSpeed,trackSpeedColor,
        JSON:{stringify(v){if(Array.isArray(v)&&v[0]===ctx.simulationRevision&&v[1]===ctx.drawingLinePoints)keys++;return JSON.stringify(v);}},
        mode:'draw-track',drawingLinePoints:points,moveDraftHandle:6,simulationRevision:9,
        constructionSurvey:{get:survey.get,set(pts){order.push(['survey',pts]);survey.set(pts);}},
        stations:{features:staged.stations},lines,nextLineId:4,ROUTE_COLORS:['#11666a'],
        document:{activeElement:null,querySelector:get},buildMethod:'tbm',elevation:-15,trackCount:'parallel',
        simulationProgress:{budget:5e9},costDisplay:get('cost'),mapPrice:get('amount'),modeHint:get('mode'),mapHint:get('hint'),
        quickFinish:get('quick'),finishLineBtn:get('finish'),formatCurrency:n=>'$'+n,
        payForConstruction(n){paid.push(n);ctx.simulationProgress.budget-=n;},
        setMode:m=>{ctx.mode=m;},updateDataSource(id,fc){order.push([id,fc]);sources.set(id,fc);},
        updateSimulationNetwork:(...args)=>network.push(args)};
    vm.runInNewContext(code,ctx);
    const readout=get('cost');
    return {ctx,points,paid,network,order,sources,queries,readout,
        get keys(){return keys;},get prepares(){return prepares;},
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
