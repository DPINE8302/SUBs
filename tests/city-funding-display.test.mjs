import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {CITY_CONTRACTS,fundingEarned,normalizeFunding} from '../city-funding.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);};
const code=new vm.Script(ts.transpile([
    part('function formatCurrency(','function formatCashflow('),
    part('function updateFundingDisplay(','function renderFareComparison('),
].join("\n"),{target:ts.ScriptTarget.ES2022}));
// A fixture mounts only the owning card; this checks its real rendering callback.
function surface(mount=true){
    let text='',updates=0;
    const label={get textContent(){return text;},set textContent(next){text=next;updates++;}};
    const ctx={CITY_CONTRACTS,fundingEarned,normalizeFunding,
        document:{querySelector(key){assert.equal(key,'[data-city-funding]');return mount?label:null;}},
        simulationProgress:{simTime:25200,budget:5e9}};
    // Transpile the declarations together, retaining the actual currency formatter.
    code.runInNewContext(ctx);
    return {ctx,observe(funding){ctx.simulationProgress.funding=funding;ctx.updateFundingDisplay();return text;},updates:()=>updates};
}

test('Sandbox funding shows the still-attainable arrival goal while the prioritized transfer goal is unmet',()=>{
    const f=surface();
    assert.equal(f.observe({arrivals:0,transfers:0}),'$25.0M at 30 arrivals · 0/30');
    assert.equal(f.observe({arrivals:31,transfers:0}),
        '$25.0M earned · Transfers 0/25 ($50.0M) · Arrivals 31/500 ($100.0M)');
    assert.equal(f.observe({arrivals:498,transfers:24}),
        '$25.0M earned · Transfers 24/25 ($50.0M) · Arrivals 498/500 ($100.0M)');
    const writes=f.updates();f.observe({arrivals:498,transfers:24});assert.equal(f.updates(),writes);
    assert.equal(f.observe({arrivals:500,transfers:24}),'$125.0M earned · $50.0M at 25 transfers · 24/25');
    assert.equal(f.observe({arrivals:500,transfers:25}),'$175.0M earned · All contracts complete');
    assert.equal(f.ctx.simulationProgress.budget,5e9);assert.equal(f.ctx.simulationProgress.simTime,25200);
});

test('already-earned transfers and modes without the ordinary funding card keep their existing readout',()=>{
    const f=surface();
    assert.equal(f.observe({arrivals:499,transfers:25}),'$75.0M earned · $100.0M at 500 arrivals · 499/500');
    assert.equal(f.observe({arrivals:500,transfers:25}),'$175.0M earned · All contracts complete');
    assert.match(app,/RUSH_MODE\|\|ARL_MODE\|\|CAREER_MODE\?'':`<div class="ledger-inline city-funding-card"/);
    for(const mode of ['Rush','ARL','Career']){
        const hidden=surface(false);
        assert.equal(hidden.observe({arrivals:100,transfers:0}),'',mode);
        assert.equal(hidden.updates(),0,mode);
    }
});
