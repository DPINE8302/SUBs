import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {createWaterSurvey} from '../water-survey.ts';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {QUOTE_FORMATTER,surveyCaption} from '../construction-quote.ts';
import {trackGuidance} from '../track-guidance.ts';
import {formatDraftSpeed,trackSpeedColor} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),start=app.indexOf('const surveyWater=createWaterSurvey('),end=app.indexOf('function currentLayout()',start);
assert.ok(start>=0&&end>start);
const quoteCode=new vm.Script(ts.transpile(app.slice(start,end),{target:ts.ScriptTarget.ES2022}));
const noop=()=>{};
function fixture(city,points,available=true){
    const water=JSON.parse(read('assets/cities/'+city+'/water.json'));
    const nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,{dataset:{},textContent:''});return nodes.get(k);};
    const ctx={NYC_MODE:city==='NYC',CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,nycWater:water,bkkWater:water,createWaterSurvey:available?createWaterSurvey:()=>()=>undefined,
        prepareTrackAlignment,reviewTrackBlueprint,QUOTE_FORMATTER,surveyCaption,trackGuidance,formatDraftSpeed,trackSpeedColor,
        drawingLinePoints:points,moveDraftHandle:-1,stations:{features:[]},lines:{features:[]},simulationRevision:1,
        mode:'draw-track',buildMethod:'viaduct',elevation:12,trackCount:'single',
        constructionSurvey:{get:()=> 'unavailable',set:noop},simulationProgress:{budget:5e9},
        costDisplay:get('price'),mapPrice:get('mapPrice'),mapHint:get('mapHint'),modeHint:get('inspector'),
        quickFinish:get('quick'),finishLineBtn:get('finish'),document:{querySelector:get},
        updateDataSource:noop,formatCurrency:n=>'$'+n,map:null};
    quoteCode.runInNewContext(ctx);
    const result=()=>({note:get('[data-site-survey]').textContent,total:get('price').dataset.quoteTotal,
        status:get('mapHint').textContent,blocked:ctx.quickFinish.disabled});
    return {ctx,get,run(){ctx.updateCostDisplay();return result();},price(){return ctx.placedQuote();}};
}

for(const [city,paths,observed,outside,total,fee] of [
    ['BKK',{partial:[[100.496,13.747],[100.574,13.746]],inside:[[100.489,13.748],[100.522,13.743]],outside:[[100.555,13.727],[100.598,13.732]]},
        93,'2,592','95930990',1565302],
    ['NYC',{partial:[[-74.009,40.705],[-73.948,40.704]],inside:[[-74.005,40.706],[-73.989,40.709]],outside:[[-73.976,40.73],[-73.937,40.731]]},
        1265,'3,120','78852266',21248461],
]) test(city+' exact packaged partial water quote reports only confirmed outside-map distance',()=>{
    const f=fixture(city,paths.partial),a=f.run();
    assert.ok(a.note.includes(observed+' m of mapped water crossed.'));
    assert.ok(a.note.includes('About '+outside+' m lie outside the water map. Impacts there are unknown.'));
    assert.equal(a.total,total);assert.equal(f.price().quote.crossing.surcharge,fee);
    assert.equal(a.blocked,false);assert.equal(f.ctx.finishLineBtn.disabled,false);
    assert.doesNotMatch(f.ctx.mapPrice.title,/lie outside the water map/);

    f.ctx.constructionSurvey.get=()=> 'pending';
    const pending=f.run();
    assert.match(pending.note,/Surveying the placed alignment/);assert.equal(pending.blocked,true);
    assert.ok(pending.note.includes('About '+outside+' m lie outside'));
    f.ctx.constructionSurvey.get=()=> 'unavailable';
    f.ctx.buildMethod='cut-and-cover';f.ctx.elevation=0;
    const rejected=f.run();
    assert.match(rejected.status,/Water crossing blocked/);assert.equal(rejected.blocked,true);
    assert.equal(rejected.total,'');assert.ok(rejected.note.includes('About '+outside+' m lie outside'));
    f.ctx.buildMethod='viaduct';f.ctx.elevation=12;

    f.ctx.drawingLinePoints=paths.inside;
    const inside=f.run();assert.match(inside.note,/m of mapped water crossed/);
    assert.doesNotMatch(inside.note,/outside the water map|Unmapped water impacts are unknown/);
    f.ctx.drawingLinePoints=paths.outside;
    const far=f.run();
    assert.doesNotMatch(far.note,/m of mapped water crossed|m lie outside the water map/);
    assert.match(far.note,/Unmapped water impacts are unknown/);
    assert.equal(f.price().quote.crossing.surcharge,0);

    const missing=fixture(city,paths.partial,false).run();
    assert.match(missing.note,/Unmapped water impacts are unknown/);
    assert.doesNotMatch(missing.note,/m of mapped water crossed|m lie outside the water map/);
});

test('zero known wet metres in partial coverage never produces a dry or zero-outside report',()=>{
    for(const [city,coords,outside] of [
        ['BKK',[[100.549,13.72453333],[100.56,13.72453333]],'1,080'],
        ['NYC',[[-73.986,40.7016],[-73.975,40.7016]],'843'],
    ]){
        const f=fixture(city,coords),result=f.run();
        assert.equal(f.price().quote.crossing.wetMeters,0);
        assert.match(result.note,/Impacts there are unknown/);
        assert.ok(result.note.includes('About '+outside+' m lie outside the water map'));
        assert.doesNotMatch(result.note,/m of mapped water crossed|\bdry\b/);
    }
    const narrow=fixture('BKK',[[100.5499,13.72453333],[100.550005,13.72453333]]).run();
    assert.match(narrow.note,/Less than 1 m lies outside the water map/);
});

test('an exact positive sub-metre water crossing is never reported as zero',()=>{
    for(const [city,start,nearShore,subMetre,longer,total] of [
        ['BKK',[100.496,13.747],[100.4961935,13.746997519],[100.49619592777238,13.746997488105482],
            [100.49620759237592,13.746997338559282],'188334'],
        ['NYC',[-74.009,40.705],[-74.00468261,40.704929223],[-74.00467950776685,40.704929172258474],
            [-74.00466456365007,40.70492892727295],'3190587'],
    ]){
        const f=fixture(city,[start,nearShore]);
        f.ctx.elevation=5;
        assert.doesNotMatch(f.run().note,/mapped water crossed/);
        assert.equal(f.price().quote.crossing.wetMeters,0);
        f.ctx.drawingLinePoints=[start,subMetre];
        const small=f.run();
        assert.match(small.note,/Less than 1 m of mapped water crossed/);
        assert.doesNotMatch(small.note,/ 0 m of mapped water crossed/);
        assert.equal(small.total,total);
        assert.equal(f.price().quote.crossing.surcharge,3150);
        f.ctx.elevation=0;f.ctx.buildMethod='cut-and-cover';
        const blocked=f.run();
        assert.match(blocked.note,/Less than 1 m of mapped water crossed/);
        assert.match(blocked.status,/Water crossing blocked/);
        assert.equal(blocked.blocked,true);assert.equal(blocked.total,'');
        f.ctx.elevation=5;f.ctx.buildMethod='viaduct';f.ctx.drawingLinePoints=[start,longer];
        assert.match(f.run().note,/2 m of mapped water crossed/);
    }
});
