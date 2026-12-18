import test from 'node:test';
import assert from 'node:assert/strict';
import {RUSH_BUDGET,TRAIN_PURCHASE} from '../rush-hour.ts';
import {adviseRush,previewRushSetup,rushStudyMatched,RUSH_TRIALS} from '../rush-advisor.ts';
import {workerFixture} from '../scripts/rush-worker-fixture.mjs';

test('every Rush trial certifies the first fundable whole cent against the real worker',()=>{
    const run=workerFixture();
    for(const t of RUSH_TRIALS){
        const insufficient=run(t.fleet,t.interval,(t.minOpeningCents-1)/100);
        const exact=run(t.fleet,t.interval,t.minOpeningCents/100);
        assert.equal(insufficient.operations.netCents,t.netCents);
        assert.equal(exact.operations.netCents,t.netCents);
        assert.ok(insufficient.budget<0,`one cent below ${t.fleet}/${t.interval} must fail the actual cash goal`);
        assert.ok(exact.budget>=0,`the minimum for ${t.fleet}/${t.interval} must cover actual running costs`);
        assert.equal(previewRushSetup(insufficient.saved.plan).coversCosts,false);
        assert.equal(previewRushSetup(exact.saved.plan).coversCosts,true);
        assert.equal(previewRushSetup(exact.saved.plan).clearsTargets,exact.score.passed);
    }
});

test('the five-minute trial cannot spend zero reserve or recommend the same unfunded plan',()=>{
    const run=workerFixture();
    const check=(fleet,interval,opening)=>{
        const v=run(fleet,interval,opening);
        return {v,advice:adviseRush(v.score,v.saved.plan,v.operations),trial:previewRushSetup(v.saved.plan)};
    };
    const below=check(2,300,62.25);
    assert.equal(below.v.operations.netCents,-6225);
    assert.equal(below.trial.closingCents,0,'the displayed rounded ledger cannot certify affordability');
    assert.equal(below.trial.clearsTargets,false);
    assert.equal(below.v.score.passed,false);
    assert.equal(below.advice.kind,'reserve');
    assert.equal(below.advice.deficitCents,1);
    assert.equal(below.advice.capital,0);
    const fraction=check(2,300,62.2555);
    assert.equal(fraction.v.score.passed,true);
    assert.equal(fraction.trial.clearsTargets,false,'keep the whole-cent prediction conservative');
    assert.equal(fraction.advice.kind,'efficient','an actual pass overrides the conservative prediction');
    assert.equal(rushStudyMatched(fraction.trial,fraction.v.score,fraction.v.operations,fraction.v.budget),false,
        'rounded totals cannot conceal disagreement on an actual scored goal');
    const affordable=check(2,300,62.26);
    assert.equal(affordable.v.score.passed,true);
    assert.equal(affordable.advice.kind,'efficient');
    const inaccurate=adviseRush({...affordable.v.score,passed:false},affordable.v.saved.plan,affordable.v.operations);
    assert.deepEqual(inaccurate,{kind:'unverified',reason:'unmatched'},'no same-plan replay if a future run still mismatches');

    const noReserve=check(1,300,TRAIN_PURCHASE);
    assert.equal(noReserve.advice.kind,'reserve');
    assert.equal(noReserve.advice.priceShortCents,0,'the train itself is affordable');
    assert.equal(noReserve.advice.deficitCents,6226,'buying it leaves no cash to run');
    assert.equal(noReserve.trial.alternativeCoversCosts,false);
    const oneCentShort=check(1,300,TRAIN_PURCHASE+62.25);
    assert.equal(oneCentShort.advice.kind,'reserve');
    assert.equal(oneCentShort.advice.deficitCents,1);
    assert.equal(oneCentShort.trial.alternativeCoversCosts,false);
    const funded=check(1,300,TRAIN_PURCHASE+62.26);
    assert.equal(funded.advice.kind,'fleet');
    assert.equal(funded.advice.recommended.nextOpeningCents,6226);
    assert.equal(funded.trial.alternativeCoversCosts,true);
    assert.equal(run(2,300,TRAIN_PURCHASE+62.26-funded.advice.recommended.capital).score.passed,true);
    const standard=check(2,180,RUSH_BUDGET-TRAIN_PURCHASE);
    assert.equal(standard.advice.kind,'economy');
    assert.equal(standard.advice.recommended.trial.interval,300);
});
