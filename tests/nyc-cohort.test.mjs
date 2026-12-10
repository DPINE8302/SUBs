import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {buildNycDemand,modelNycCohort,nycModeAssumptions,nycCohortHourlyStarts} from '../nyc-demand.ts';
import {createNycCohortIndex,nycTractLabel,nycEntryToll} from '../nyc-cohort.ts';
import {sandboxMode} from '../sandbox-demand.ts';
const read=name=>JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/'+name+'.json.gz',import.meta.url))));
const l=read('nyc-corridor-job-pairs-2024'),both=read('nyc-l-6-job-pairs-2024');
const brooklyn='36047055500',manhattan='36061008300';
const hour=8;
const run={distanceMeters:4000,accessSeconds:70,route:null,fareCents:120,hour,
    ground:{driveMeters:4800,driveSeconds:490,walkMeters:1800}};
test('every published home, work and source pair survives exactly, with stable IDs through expansion',()=>{
    for(const pack of [l,both]){
        const demand=buildNycDemand(pack),idx=demand.cohorts;
        const homes=idx.homes();
        assert.equal(homes.reduce((n,h)=>n+h.jobs,0),pack.meta.primaryJobs);
        let all=0;
        for(const h of homes){
            const works=idx.works(h.id);all+=works.length;
            assert.equal(works.reduce((n,p)=>n+p.jobs,0),h.jobs);
            assert.ok(works.every((w,i)=>!i||works[i-1].jobs>=w.jobs));
        }
        assert.equal(all,pack.jobs.length);
        for(const [a,b,n] of pack.jobs){
            const pair=idx.select(pack.tracts[a][0],pack.tracts[b][0],hour);
            assert.equal(pair.jobs,n);assert.equal(pair.origin.index,a);assert.equal(pair.destination.index,b);
            assert.deepEqual(pair.origin.coords,pack.tracts[a].slice(1));
        }
        assert.equal(idx.select(brooklyn,manhattan,hour).jobs,91);
        assert.equal(idx.nearestHome(idx.select(brooklyn,manhattan,8).home.coords,1).id,brooklyn);
        assert.equal(idx.nearestHome([0,0],1500),null);
        assert.equal(idx.select('unknown',manhattan,8),null);
        assert.equal(idx.suggestedWork('unknown'),null);
        assert.deepEqual(idx.works('unknown'),[]);
        assert.notEqual(idx.suggestedWork(brooklyn).id,brooklyn);
    }
    assert.equal(nycTractLabel('36047000101'),'Brooklyn · Tract 1.01');
});
test('PM uses original published relationship in reverse, not the different reverse source row; draw and inspector agree',()=>{
    const demand=buildNycDemand(l),idx=demand.cohorts,am=idx.select(brooklyn,manhattan,8),pm=idx.select(brooklyn,manhattan,17);
    assert.equal(pm.jobs,am.jobs);
    assert.notEqual(idx.select(manhattan,brooklyn,8)?.jobs,am.jobs);
    assert.equal(pm.origin.id,am.destination.id);assert.equal(pm.destination.id,am.origin.id);
    assert.equal(am.toll,9);assert.equal(pm.toll,0);assert.equal(nycEntryToll(brooklyn,manhattan,40.73,2),2.25);
    for(const h of [3,8,12,17,24,31]){
        for(let i=0;i<200;i++){
            const [from,to,toll,a,b]=demand.draw((i+.5)/200,h);
            const pair=idx.select(l.tracts[h%24>=12?b:a][0],l.tracts[h%24>=12?a:b][0],h);
            assert.deepEqual([pair.origin.coords,pair.destination.coords,pair.toll],[from,to,toll]);
        }
    }
});
test('deterministic preferences use the live chooser, retain denominator, and respond to fare and loss of rail',()=>{
    const idx=createNycCohortIndex(l),p=idx.select(brooklyn,manhattan,8);
    const r={...run,ground:{driveMeters:4200,driveSeconds:380,walkMeters:1800},route:{legs:[{}],rideTime:1250,waitTime:240,transferTime:0,totalTime:1490}};
    function oracle(run){
        const counts={rail:0,car:0,walk:0};for(let i=0;i<p.jobs;i++)
          counts[sandboxMode(run.distanceMeters,run.accessSeconds,run.route,(i+.5)/p.jobs,run.hour,run.fareCents,nycModeAssumptions(run.ground,p.toll))]++;
        return counts;
    }
    let prior=Infinity;
    for(const fareCents of [60,120,240]){
        const opts={...r,fareCents},report=modelNycCohort(p,opts);
        assert.deepEqual(report.counts,oracle(opts));assert.equal(report.denominator,91);assert.ok(report.counts.rail<=prior);
        assert.equal(Math.round(Object.values(report.percentages).reduce((a,b)=>a+b)*10),1000);
        assert.deepEqual(report,modelNycCohort(p,opts));
        prior=report.counts.rail;
    }
    assert.ok(modelNycCohort(p,{...r,fareCents:60}).counts.rail>modelNycCohort(p,{...r,fareCents:240}).counts.rail);
    assert.equal(modelNycCohort(p,{...r,route:null}).counts.rail,0);
    assert.equal(modelNycCohort(p,{...r,ground:{...r.ground,walkMeters:Infinity},route:null}).counts.car,91);
    const local=idx.select(brooklyn,brooklyn,8);
    assert.ok(local.jobs>0);
    assert.deepEqual(modelNycCohort(local,{...run,distanceMeters:0}),{state:'local-distance-unknown',denominator:0,counts:{rail:0,car:0,walk:0},percentages:null});
});
test('actual sampled mode decisions are scoped to exact pair, direction and loaded dataset; zero is not an observed 0% split',()=>{
    const d=buildNycDemand(l),p=d.cohorts.select(brooklyn,manhattan,8);
    assert.equal(d.sampledModes(brooklyn,manhattan,8).percentages,null);
    for(const mode of ['car','rail','walk'])assert.ok(d.recordMode(p.origin.index,p.destination.index,8,mode));
    assert.ok(d.recordMode(p.destination.index,p.origin.index,17,'car'));
    assert.deepEqual(d.sampledModes(brooklyn,manhattan,8),{counts:{rail:1,car:1,walk:1},denominator:3,percentages:{rail:33.4,car:33.3,walk:33.3}});
    assert.deepEqual(d.sampledModes(brooklyn,manhattan,17).counts,{rail:0,car:1,walk:0});
    assert.equal(d.sampledModes(manhattan,brooklyn,8).denominator,0);
    assert.equal(d.recordMode(-1,0,8,'rail'),false);
    assert.equal(buildNycDemand(both).sampledModes(brooklyn,manhattan,8).denominator,0);
    const reported=d.sampledModes(brooklyn,manhattan,8);reported.counts.rail=88;
    assert.equal(d.sampledModes(brooklyn,manhattan,8).counts.rail,1);
});
test('NYC hourly projection follows the active worker cap/sample, not Bangkok demand or measured departures',()=>{
    const projected=nycCohortHourlyStarts(91,l.meta.primaryJobs);
    assert.equal(projected.length,24);assert.equal(projected[3],0);assert.equal(projected[12],0);
    assert.ok(projected[8]>projected[7]);assert.ok(projected[18]>0);
    assert.ok(Math.abs(projected.slice(0,12).reduce((a,b)=>a+b)-91*.22)<1e-6);
    assert.ok(Math.abs(projected.slice(12).reduce((a,b)=>a+b)-91*.22)<1e-6);
    const capped=nycCohortHourlyStarts(91,1e7);
    assert.ok(capped[8]<projected[8]);assert.throws(()=>nycCohortHourlyStarts(91,20));
});
test('missing/duplicate GEOIDs, bad points/weights and duplicate Census rows cannot silently fabricate a population',()=>{
    const data={meta:{primaryJobs:10,year:2024},tracts:[[brooklyn,-73.9,40.7],[manhattan,-74,40.75]],jobs:[[0,1,10]]};
    assert.equal(createNycCohortIndex(data).select(manhattan,brooklyn,8),null);
    for(const patch of [{jobs:[[0,1,1],[0,1,9]]},{jobs:[[0,2,10]]},{jobs:[[0,1,-10]]},{jobs:[[0,1,9]]},
        {tracts:[data.tracts[0],data.tracts[0]]},{tracts:[[brooklyn,0,0],data.tracts[1]]}])
        assert.throws(()=>createNycCohortIndex({...data,...patch}));
});
test('one-call inspector passes actual pair direction to real route and ground adapters; no silent substitute if absent',async()=>{
    const {inspectNycCohort}=await import('../nyc-demand.ts');
    const d=buildNycDemand(l),pair=d.cohorts.select(brooklyn,manhattan,8);
    const options={homeId:brooklyn,workId:manhattan,hour:17,fareCents:120};
    const seen=[];
    const helpers={distance:(a,b)=>5555,rail:p=>{seen.push(p);return null},ground:(a,b)=>{seen.push([a,b]);return {walkMeters:8200,driveMeters:6900,driveSeconds:900}}};
    const r=inspectNycCohort(d,options,helpers);
    assert.equal(r.state,'ready');assert.equal(r.model.denominator,pair.jobs);assert.equal(r.sampled.denominator,0);
    assert.equal(seen[0].origin.id,manhattan);assert.deepEqual(seen[1],[pair.work.index,pair.home.index]);
    assert.equal(r.model.counts.rail,0);assert.equal(r.hourly[3],0);
    assert.equal(inspectNycCohort(d,{...options,workId:'absent'},helpers).state,'missing-pair');
    assert.equal(inspectNycCohort(d,{...options,homeId:undefined,coords:[0,0]},helpers).state,'outside');
    assert.equal(inspectNycCohort(d,{...options,homeId:undefined,coords:pair.home.coords},helpers).pair.home.id,brooklyn);
    assert.equal(inspectNycCohort(d,{...options,workId:brooklyn},helpers).model.state,'local-distance-unknown');
    assert.equal(seen.filter(x=>!Array.isArray(x)).length,2);
});
