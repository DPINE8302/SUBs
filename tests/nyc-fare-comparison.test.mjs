import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {FARE_PLANS,emptyFareComparison} from '../fare-policy.ts';
import {nycFareTrial} from './support/nyc-fare-fixture.mjs';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const names=['renderFareComparison','formatLedger','formatNumber'];
const stateStart=app.indexOf("        } else if(type==='NYC_DATA_STATE'){"),stateEnd=app.indexOf("        } else if (type === 'SERVICE_STATE')",stateStart);
assert.ok(stateStart>0&&stateEnd>stateStart);
const render=new vm.Script(ts.transpile(names.map(n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast)).join('\n')+
    '\nfunction receive(type,payload){if(false){'+app.slice(stateStart,stateEnd)+'}}',{target:ts.ScriptTarget.ES2022}));
function fareDesk(estimateFare,NYC_MODE=true,nycDemandState='ready'){
    const sample={textContent:''},rows=FARE_PLANS.map(({cents})=>({cents,share:{textContent:''},gross:{textContent:''}}));
    const container={querySelector(key){
        if(key==='[data-fare-samples]')return sample;
        const row=rows.find(r=>key===`[data-fare-option="${r.cents}"]`);
        return {querySelector:selector=>selector==='td'?row.share:row.gross};
    }};
    const focus={id:'keep-me'},starter={textContent:''};
    const view={FARE_PLANS,estimateFare,NYC_MODE,nycDemandState,CAREER_MODE:false,panelOpen:true,leftPanelMode:'route-details',
        routeDetailsPanel:container,document:{querySelector:()=>starter,activeElement:focus},demoButton:{},uiContainer:{dataset:{mapReady:'true'}},
        renderFirstService(){}};
    vm.createContext(view);render.runInContext(view);view.renderFareComparison(container);
    return {view,focus,container,display:()=>({sample:sample.textContent,rows:rows.map(r=>[r.cents,r.share.textContent,r.gross.textContent])})};
}
function table(estimateFare,NYC_MODE=true,nycDemandState='ready'){return fareDesk(estimateFare,NYC_MODE,nycDemandState).display();}

test('actual NYC L+6 compares the same modeled trips at every fare while collecting the selected tickets',async()=>{
    const {final,checkpoints,state,scoring}=await nycFareTrial({config:'extended',observeScoring:true});
    assert.deepEqual(state,{state:'ready',jobs:306779,extended:true});
    const expected={samples:7844,rail:{60:975,120:835,240:618}};
    assert.deepEqual(final.fareComparison,expected);
    assert.equal(final.fareComparison.samples,Object.values(final.sandboxModes).reduce((a,b)=>a+b,0));
    assert.deepEqual(final.sandboxModes,{rail:795,car:5844,walk:1205});
    assert.ok(checkpoints[75].fareComparison.samples>0);
    assert.equal(checkpoints[1].fareComparison.samples,53);
    assert.equal(checkpoints[1].totalRidership,0);
    assert.equal(checkpoints[1].fareReceipts,0);
    const earlyTable=table(checkpoints[1].fareComparison);
    assert.match(earlyTable.sample,/53 modeled trip attempts.*not actual sales or profit/);
    assert.deepEqual(earlyTable.rows.map(row=>row[2]),['$5.66','$9.06','$9.06']);
    const heading=app.match(/<th>Choose rail<\/th><th>\$\{([^}]*)\}<\/th>/)?.[1];
    assert.ok(heading);
    assert.equal(vm.runInNewContext(heading,{NYC_MODE:true}),'Est. gross / 100 attempts');
    assert.equal(vm.runInNewContext(heading,{NYC_MODE:false}),'Gross / 100 trips');
    assert.equal(table(checkpoints[1].fareComparison,false).sample,
        '53 modeled trips tested at all three prices. Capacity and running costs are not included here.');
    assert.equal(checkpoints[75].fareCents,60);
    assert.equal(final.fareCents,240);
    assert.equal(final.totalRidership,360);
    assert.ok(Math.abs(final.fareReceipts-248.40)<1e-8);
    // Eligible itineraries need three prices total, impossible ones only the real trip choice.
    assert.equal(scoring.scored,expected.samples+scoring.withRail/3*2);
    assert.ok(scoring.withRail/3<expected.samples);
    assert.deepEqual(table(final.fareComparison),{
        sample:'7,844 modeled trip attempts compared at all three fares, including attempts without a rail route. Gross is estimated fare revenue, not actual sales or profit. Capacity limits and running costs are excluded.',
        rows:[[60,'12.4%','$7.46'],[120,'10.6%','$12.77'],[240,'7.9%','$18.91']],
    });
});

test('real NYC L keeps the compare across a price edit and starts a new sample after an accepted timetable edit',async()=>{
    const {final,checkpoints,state,events}=await nycFareTrial();
    assert.deepEqual(state,{state:'ready',jobs:124492,extended:false});
    assert.equal(checkpoints[50].fareCents,120);
    assert.equal(checkpoints[90].fareCents,240);
    assert.equal(checkpoints[90].fareComparison.samples,1847);
    assert.equal(checkpoints[91].fareComparison.samples,20);
    assert.ok(events.some(m=>m.type==='SERVICE_STATE'&&m.scheduleAck?.id===1&&m.scheduleAck.interval===0));
    assert.deepEqual(final.fareComparison,{samples:922,rail:{60:87,120:82,240:74}});
    assert.equal(final.totalRidership,95);
    assert.ok(Math.abs(final.fareReceipts-127.20)<1e-8);
});

test('NYC missing data leaves the compare empty, and Career still uses its own paid fares without a sample',async()=>{
    const missing=await nycFareTrial({offline:true});
    assert.equal(missing.state.state,'unavailable');
    assert.deepEqual(missing.final.fareComparison,emptyFareComparison());
    assert.deepEqual(table(missing.final.fareComparison,true,missing.state.state),{sample:'New York commute data is unavailable. Trains can still run, but fares can’t be compared without it.',
        rows:[[60,'—','—'],[120,'—','—'],[240,'—','—']]});
    assert.equal(missing.final.totalRidership,0);
    assert.ok(missing.final.trains.features.length>0);
    const career=await nycFareTrial({config:'extended',career:true});
    assert.equal(career.final.fareCents,300);
    assert.deepEqual(career.final.fareComparison,emptyFareComparison());
    assert.ok(career.final.totalRidership>0);
    assert.equal(career.final.fareReceipts,career.final.totalRidership*1095);
    assert.equal(career.final.servicePayments,0);
});

test('accepted NYC availability updates the closed Service fare table without showing stale results or opening it',async()=>{
    const outage=await nycFareTrial({offline:true}),healthy=await nycFareTrial();
    const previous=healthy.final.fareComparison; // an already-rendered table from the earlier valid sample
    assert.ok(previous.samples>0);
    const desk=fareDesk(previous),{view,focus,container}=desk;
    assert.match(desk.display().sample,/922 modeled trip attempts/);
    view.panelOpen=false;
    view.receive('NYC_DATA_STATE',{state:'loading'});
    assert.match(desk.display().sample,/Loading New York commute data/);
    assert.deepEqual(desk.display().rows,[[60,'—','—'],[120,'—','—'],[240,'—','—']]);
    view.receive('NYC_DATA_STATE',outage.state);
    assert.match(desk.display().sample,/unavailable.*Trains can still run/);
    assert.equal(view.panelOpen,false);
    assert.equal(view.document.activeElement,focus);
    assert.equal(view.estimateFare,previous,'old values are hidden, not rewritten');
    assert.equal(outage.final.fareComparison.samples,0);
    assert.ok(outage.final.trains.features.length>0&&outage.final.operatingSpend>0);
    const unavailable=desk.display();
    view.receive('NYC_DATA_STATE',outage.state);
    assert.deepEqual(desk.display(),unavailable,'a repeated outage cannot revive old numbers');
    view.estimateFare=emptyFareComparison();
    view.receive('NYC_DATA_STATE',healthy.state);
    assert.equal(desk.display().sample,'Run trains to compare prices on the same modeled trips.');
    view.estimateFare=healthy.final.fareComparison;
    view.panelOpen=true;view.renderFareComparison(container);
    assert.match(desk.display().sample,/922 modeled trip attempts/);
    assert.equal(view.document.activeElement,focus);

    const bangkok=fareDesk(emptyFareComparison(),false,'unavailable');
    assert.equal(bangkok.display().sample,'Run trains to compare prices on the same modeled trips.');
    const career=fareDesk(emptyFareComparison());career.view.CAREER_MODE=true;
    const initial=career.display();career.view.receive('NYC_DATA_STATE',outage.state);
    assert.deepEqual(career.display(),initial,'availability does not update a Career fare table');
});
