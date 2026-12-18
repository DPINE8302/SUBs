import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {elapsedEstimate} from '../journey-freshness.ts';

const tree=ts.createSourceFile('index.tsx',readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const functions=(...names)=>names.map(name=>tree.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===name).getText(tree)).join('\n');
const c=ts.transpile(functions('updateJourneyAge'),{target:ts.ScriptTarget.ES2022});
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

test('bare ordinary Journey reopen recomputes only the existing estimate age at the accepted game clock',()=>{
    const code=ts.transpile(functions('showPanel','updateJourneyAge'),{target:ts.ScriptTarget.ES2022});
    // Captured from actual packed Blue and L forecasts at 07:04.
    for(const [city,boarding] of [['Bangkok',25680],['New York',25560]]){
        for(const variant of ['expired','at-board','current','wrong pane','no route','no age node','rebuild','career','Rush','historical','already open']){
            let written=0,read=0,text='';
            const note={get textContent(){return text;},set textContent(value){text=value;written++;}};
            const noOp=()=>{};
            const live=variant==='expired'||variant==='at-board'||variant==='current'||variant==='no age node';
            const leftPanelContainer={hidden:true,inert:true,querySelector:()=>null};
            const route={legs:[{forecastBoarding:boarding}]};
            const result=variant==='no route'?null:{route,plannedAt:25440,request:21,dispatchRevision:1};
            const state={leftPanelMode:variant==='wrong pane'?'station-details':'journey-planner',
                panelOpen:variant==='already open',leftPanelContainer,uiContainer:null,constructionBtn:null,
                RUSH_MODE:variant==='Rush',ARL_MODE:variant==='historical',CAREER_MODE:variant==='career',
                journeyPlannerPanel:{querySelector(key){assert.equal(key,'[data-journey-age]');read++;
                    return variant==='no age node'?null:note;}},
                journeyResult:result,simulationProgress:{simTime:boarding+
                    (variant==='at-board'?0:variant==='current'?-12:12)},elapsedEstimate,
                updateDraftOptionsToggle:noOp,watchInspector:noOp,updateRidershipVisibility:noOp,
                matchMedia:()=>({matches:false}),closeMapLayers:noOp};
            vm.runInNewContext(code,state);
            state.showPanel(true,variant!=='rebuild');
            assert.equal(state.panelOpen,true);
            assert.equal(state.journeyResult,result);
            assert.equal(leftPanelContainer.hidden,false);
            assert.equal(leftPanelContainer.inert,false);
            assert.equal(read,Number(live),city+' '+variant);
            assert.equal(written,Number(variant==='expired'),city+' '+variant);
            assert.equal(text,variant==='expired'?
                'The estimated boarding time has passed. Refresh times to plan from the current game clock.':'');
            state.showPanel(true,true);
            assert.equal(read,Number(live),'already-open does not repeat');
        }
    }
});
