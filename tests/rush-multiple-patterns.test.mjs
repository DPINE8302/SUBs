import test from 'node:test';
import assert from 'node:assert/strict';
import {adviseRush,rushStarterLayout} from '../rush-advisor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {RUSH_COHORT,RUSH_DEMAND_END,RUSH_END,TRAIN_PURCHASE,rushChallengeLine,rushShareText} from '../rush-hour.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

function rebuiltPatterns(localFleet,expressSpacing){
    const layout=rushStarterLayout(),local=layout.lines[0];
    local.id=local.properties.id=2;
    local.properties.fleet=localFleet;
    local.properties.interval=0;
    if(expressSpacing!==null){
        const express=structuredClone(local);
        express.id=express.properties.id=3;
        Object.assign(express.properties,{sharedWith:2,fleet:2,interval:expressSpacing});
        layout.lines.push(express);
    }
    return normalizeLayout(layout);
}
const inputs=run=>run.choices.map(({index,from,to,salt})=>[index,from,to,salt]);
const cashNear=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} differs from ${b}`);

function acceptReceipts(run,opening){
    const {timeline,final,tickets}=run.accounting;
    assert.deepEqual(run.choices.map(x=>x.index),Array.from({length:RUSH_COHORT},(_,i)=>i));
    assert.equal(new Set(run.choices.map(x=>x.salt)).size,RUSH_COHORT);
    const lastRelease=timeline.find(x=>x.at===RUSH_DEMAND_END);
    assert.equal(lastRelease.rail+lastRelease.car+lastRelease.walk,RUSH_COHORT);
    assert.equal(timeline.at(-1).at,RUSH_END);
    assert.ok(timeline.slice(0,-1).every(s=>!s.done&&!s.passed),'no partial or early cohort can report a clear');
    assert.equal(final.totalRidership,run.score.arrived);
    assert.equal(tickets.length,run.score.arrived,'fare only on completed journeys, not each rail choice or leg');
    assert.equal(final.servicePayments,0);
    for(const {fare,legs} of tickets){cashNear(fare,.15*legs.reduce((m,leg)=>m+leg.meters,0)/1000);}
    cashNear(tickets.reduce((d,t)=>d+t.fare,0),final.fareReceipts);
    cashNear(Object.values(final.lineAccounts).reduce((d,l)=>d+l.revenue,0),final.fareReceipts);
    assert.ok(Object.values(final.lineAccounts).every(l=>l.support===0));
    cashNear(opening+final.fareReceipts-final.operatingSpend,final.budget,1e-5);
}

test('parallel automatic Rush service counts each fixed trip once and reconciles each completed ticket',()=>{
    const board=rebuiltPatterns(2,0);
    assert.equal(rushChallengeLine(board.lines),undefined,'no starter, so the player manages each rebuilt pattern separately');
    const run=workerFixture({captureChoices:true,captureAccounting:true});
    const x=run(2,0,28e6,0,board);
    acceptReceipts(x,28e6);
    assert.deepEqual(x.score,{rail:450,car:20,walk:30,arrived:446,done:true,passed:true});
    assert.equal(rushShareText(x.score),'90.0%');
    const apparentEarlyPass=x.accounting.timeline.find(s=>s.at===7*3600+21*60);
    assert.deepEqual(apparentEarlyPass,{at:26460,rail:378,car:17,walk:25,arrived:280,done:false,passed:false},
        'both ridership thresholds have already been exceeded on a partial cohort, but it is not a result');
    assert.equal(x.operations.scheduled,null,'automatic departures are not requested slots');
    const {lineAccounts}=x.accounting.final;
    assert.deepEqual([lineAccounts[2].paidTrips,lineAccounts[3].paidTrips],[25,421]);
    const pattern=x.choices.filter(v=>v.mode==='rail').reduce((p,v)=>{
        assert.equal(v.railLines.length,1);
        const id=v.railLines[0];p[id]=(p[id]??0)+1;return p;
    },{});
    assert.deepEqual(pattern,{2:25,3:425},'four express choices were still unserved at the deadline');
    assert.deepEqual(adviseRush(x.score,undefined,undefined),{kind:'unverified',reason:'unmeasured'});
});

test('auto, paused replay, timed express and exhausted cash keep the same 500 riders',()=>{
    const run=workerFixture({captureChoices:true,captureAccounting:true});
    const localOpening=46e6,opening=localOpening-2*TRAIN_PURCHASE;
    const local=run(1,0,localOpening,0,rebuiltPatterns(1,null));
    const autoBoard=rebuiltPatterns(1,0);
    const auto=run(1,0,opening,0,autoBoard);
    const paused=run(1,0,opening,91,autoBoard);
    const timed=run(1,0,opening,0,rebuiltPatterns(1,480));
    const noReserve=run(1,0,0,0,autoBoard);
    for(const [v,cash] of [[local,localOpening],[auto,opening],[paused,opening],[timed,opening],[noReserve,0]]){
        acceptReceipts(v,cash);
        assert.deepEqual(inputs(local),inputs(v));
    }
    assert.deepEqual([local.score.arrived,local.score.rail,local.score.passed],[124,148,false]);
    assert.deepEqual([auto.score.arrived,auto.score.rail,auto.score.passed],[421,425,true]);
    assert.deepEqual([timed.score.arrived,timed.score.rail,timed.score.passed],[316,316,true]);
    assert.deepEqual(auto.score,paused.score);assert.deepEqual(auto.choices,paused.choices);assert.deepEqual(auto.accounting.tickets,paused.accounting.tickets);
    assert.equal(auto.budget,paused.budget);
    assert.deepEqual(auto.choices,noReserve.choices);assert.deepEqual(auto.accounting.tickets,noReserve.accounting.tickets);
    assert.deepEqual(noReserve.review.checks,{arrivals:true,railShare:true,budget:false});
    assert.equal(noReserve.score.passed,false);
});
