import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {stationLive,stationQueueHeadline} from '../atlas-inspector-views.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const watch=app.slice(app.indexOf('let selectedReadyQueue:'),app.indexOf('function showPanel('));
const receive=app.slice(app.indexOf("} else if(type==='INSPECTOR_TELEMETRY'){"),app.indexOf("} else if(type==='NYC_EXTENDED_UNAVAILABLE'){"));
assert.ok(watch&&receive);
const replay=ts.transpile(
    'let inspectorWatch="",inspectorTelemetry=null,simulationRevision=1,selectedStationId=1,selectedLineId=null, panelOpen=true,leftPanelMode="station-details";\n'+watch+
    '\nfunction receive(type,payload){const owner=simulationWorker;if(false){'+receive+'}}\n'+
    'globalThis.witness={receive,watch:watchInspector,edit(){simulationRevision++;inspectorWatch="";watchInspector();},select(id){selectedStationId=id;watchInspector();}};',
    {target:ts.ScriptTarget.ES2022});
const station=(id,waiting)=>({id,waiting,waitingTransfers:0,byLine:{},recent:[],upcoming:[]});
const packet=(revision,id,n)=>({revision,at:25_296,day:1,station:station(id,n),line:null});
function appFixture(){
    const count={textContent:'',hidden:true},label={textContent:'Count pending'},
        body={dataset:{},innerHTML:'',ownerDocument:{activeElement:null},querySelector:()=>null};
    const writes=[];
    const context={ARL_MODE:false,RUSH_MODE:false,CAREER_MODE:false,stationDetailsPanel:{querySelector:s=>({
        '[data-station-queue]':count,'[data-station-queue-label]':label,'[data-observed-station]':body
    }[s])},routeDetailsPanel:null,atlasLabels:{station:id=>String(id),route:()=>null},
        simulationWorker:{postMessage:m=>writes.push(m)},simulationProgress:{simTime:25_296},
        stationQueueHeadline,stationLive,renderRouteDetailsPanel(){},serviceLive(){}};
    vm.runInNewContext(replay,context);
    return {...context.witness,count,label,body,writes};
}
test('a paused edit updates the headline from the same current-revision inspector as its body, without TICK',()=>{
    const view=appFixture(),previous=packet(1,1,1);
    view.watch();
    assert.equal(view.count.hidden,true);assert.equal(view.label.textContent,'Count pending');
    assert.match(view.body.innerHTML,/Waiting for the simulation/);assert.doesNotMatch(view.body.innerHTML,/Waiting now/);
    view.receive('INSPECTOR_TELEMETRY',previous);
    assert.equal(view.count.textContent,'1');assert.equal(view.count.hidden,false);
    assert.match(view.body.innerHTML,/Waiting now<\/span><strong>1</);
    view.edit();
    assert.equal(view.count.hidden,true);assert.equal(view.count.textContent,'');
    view.receive('INSPECTOR_TELEMETRY',previous);
    view.receive('INSPECTOR_TELEMETRY',packet(undefined,1,9));
    assert.equal(view.count.hidden,true,'old or absent topology revision is not evidence of a queue');
    view.receive('INSPECTOR_TELEMETRY',packet(2,1,0));
    assert.equal(view.count.hidden,false);assert.equal(view.count.textContent,'0');
    assert.match(view.body.innerHTML,/Waiting now<\/span><strong>0</);
    view.receive('INSPECTOR_TELEMETRY',previous);
    assert.equal(view.count.textContent,'0');
    assert.deepEqual(view.writes.map(m=>[m.type,m.payload.stationId]),[['WATCH_INSPECTOR',1],['WATCH_INSPECTOR',1]]);
});
test('the selected station stays pending rather than using another station’s count at the same revision',()=>{
    const view=appFixture();
    view.select(2);
    view.receive('INSPECTOR_TELEMETRY',packet(1,1,5));
    assert.equal(view.count.hidden,true);
    assert.match(view.body.innerHTML,/Waiting for the simulation/);
    view.receive('INSPECTOR_TELEMETRY',packet(1,2,12));
    assert.equal(view.count.textContent,'12');assert.equal(view.label.textContent,'waiting');
    view.receive('INSPECTOR_TELEMETRY',packet(1,1,8));
    assert.equal(view.count.textContent,'12');
});
