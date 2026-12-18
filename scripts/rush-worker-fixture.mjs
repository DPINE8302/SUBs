// Run the actual worker clock synchronously with a captured UI message contract.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {RUSH_COHORT,RUSH_START,RUSH_END,finishedRun,rushOpeningProgress,rushObservedOperations,rushReport,rushNetworkKey} from '../rush-hour.ts';
import {SIMULATION_STEP_SECONDS} from '../simulation-clock.ts';
import {rushStarterLayout} from '../rush-advisor.ts';

const worker=new URL('../simulation.worker.ts',import.meta.url);
const source=readFileSync(worker,'utf8');
const deps={};
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const file=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',worker);
    deps[fileName]=await import(file.href,file.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
}
const code=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(worker.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
});
export function workerFixture({captureChoices=false,captureAccounting=false}={}){
    let tick,last,doneTick,choices=[],trip=null,tickets=[],timeline=[];
    // Rush Hour must not depend on ambient stochastic demand or incidents.
    const math=Object.create(Math);math.random=()=>{throw Error('Unexpected random draw in Rush Hour');};
    const self={postMessage(m){if(m.type==='TICK'){
        last=m.payload;
        if(captureAccounting)timeline.push({at:last.simTime,...last.rush});
    }},
        setInterval(f){tick=f;return 1;},clearInterval(){doneTick=true;}};
    const rushSpec=Object.keys(deps).find(name=>name==='./rush-hour'||name==='./rush-hour.ts');
    const rush=rushSpec?deps[rushSpec]:null;
    assert.ok(!captureChoices||rush,'Expected worker Rush choice imports for observation, not separate math');
    const observed=captureChoices?{
        ...rush,
        tripFor(index){
            const coordinates=rush.tripFor(index);
            trip={index,...coordinates};
            return coordinates;
        },
        chooseMode(distance,access,route,salt){
            const mode=rush.chooseMode(distance,access,route,salt);
            assert.equal(trip?.salt,salt);
            choices.push({...trip,mode,access,rideTime:route?.rideTime??null,waitTime:route?.waitTime??null,
                railPath:route?.legs.map(l=>[l.fromStationId,l.toStationId])??[],
                ...(captureAccounting?{railLines:route?.legs.map(l=>l.lineId)??[]}:{})});
            trip=null;
            return mode;
        }
    }:null;
    // Observe the fare boundary without changing the original allocations.
    const ledgerSpec=Object.keys(deps).find(name=>name==='./line-accounts'||name==='./line-accounts.ts');
    const ledger=ledgerSpec?deps[ledgerSpec]:null;
    assert.ok(!captureAccounting||ledger,'Expected real ticket shares so the audit can observe every charge');
    const audited=captureAccounting?{...ledger,ticketShares(fare,legs){
        tickets.push({fare,legs:structuredClone(legs)});
        return ledger.ticketShares(fare,legs);
    }}:null;
    vm.runInNewContext(code,{URL,Math:math,self,TextDecoder,exports:{},require:n=>n===rushSpec&&observed?observed:n===ledgerSpec&&audited?audited:deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    return (fleet,interval,opening,pauseAt=0,layout=rushStarterLayout(),extra={})=>{
        doneTick=false;choices=[];trip=null;tickets=[];timeline=[];
        const {lines,stations}=structuredClone(layout);
        lines[0].properties.fleet=fleet;
        lines[0].properties.interval=interval;
        for(const [name,payload] of extra.beforeRush??[])send(name,payload);
        send('SET_RUSH',{enabled:true});send('RESTORE_PROGRESS',{...extra.restoredFields,...rushOpeningProgress(opening)});
        send('UPDATE_NETWORK',{lines,stations,revision:1,persist:false});
        for(const [name,payload] of extra.beforeStart??[])send(name,payload);
        send('START');
        for(let n=0;n<(RUSH_END-RUSH_START)/SIMULATION_STEP_SECONDS;n++){
            if(n===pauseAt&&pauseAt){
                send('PAUSE');doneTick=false;
                for(const [name,payload] of extra.whilePaused??[])send(name,payload);
                send('START');
            }
            tick();
        }
        assert.equal(last.simTime,RUSH_END);assert.equal(doneTick,true);
        const score={...last.rush};assert.equal(score.rail+score.car+score.walk,RUSH_COHORT);
        const plan={fleet,interval,opening,network:rushNetworkKey(layout)};
        const saved=finishedRun(score,plan);
        assert.ok(saved);
        return {score,budget:last.budget,saved,review:rushReport(score,last.budget),
            operations:rushObservedOperations(interval,last.services[lines[0].id]?.missed,last.fareReceipts,last.operatingSpend),
            ...(captureChoices?{choices}:{}),...(captureAccounting?{accounting:{tickets,timeline,final:structuredClone(last)}}:{})};
    };
}
