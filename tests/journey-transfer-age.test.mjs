import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {elapsedEstimate} from '../journey-freshness.ts';

const tree=ts.createSourceFile('index.tsx',readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const fn=tree.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text==='updateJourneyAge');
const c=ts.transpile(fn.getText(tree),{target:ts.ScriptTarget.ES2022});
const panel={textContent:''};
const r={RUSH_MODE:false,ARL_MODE:false,leftPanelMode:'journey-planner',panelOpen:true,journeyPlannerPanel:{querySelector:()=>panel},elapsedEstimate};
vm.createContext(r);vm.runInContext(c,r);
function status(legs,now,plannedAt=12){
    panel.textContent='';
    r.journeyResult={route:{legs},plannedAt};r.simulationProgress={simTime:now};
    r.updateJourneyAge();return panel.textContent;
}

test('a displayed transfer time can expire even when the first leg has no clock',()=>{
    const mixed=[{}, {scheduledBoarding:360}];
    assert.equal(status(mixed,360),'');
    assert.match(status(mixed,372),/estimated boarding time has passed/);
    r.panelOpen=false;
    assert.equal(status(mixed,372),'');
    r.panelOpen=true;
});

test('first displayed forecast beats its nominal value and later legs; no-clock age still works',()=>{
    const timed=[{forecastBoarding:240,scheduledBoarding:228},{forecastBoarding:420}];
    assert.equal(status(timed,240),'');
    assert.match(status(timed,252),/estimated boarding time has passed/);
    assert.equal(status([{},{}],611),'');
    assert.match(status([{},{}],612),/checked at least ten game minutes ago/);
});
