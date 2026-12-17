
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
import {connectedTrackCount,firstDispatchStep,serviceObjective} from '../first-service.ts';
import {loadDraft,normalizeLayout,saveDraft} from '../scenario-storage.ts';

const packedQ=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
function realLayout(city){
    if(city==='Bangkok')return blueCorridorLayout();
    const l=nycCorridorLayout(),six=nycSixLayout(7,2),q=buildQProposal(packedQ,17,3).layout;
    return {stations:[...l.stations,...six.stations,...q.stations],lines:[...l.lines,...six.lines,...q.lines]};
}
function roundTrip(layout){
    const scratch=new Map();
    saveDraft({setItem:(k,v)=>scratch.set(k,v)},normalizeLayout(layout),{simTime:25200,budget:5e9,fareCents:120},77);
    return loadDraft({getItem:k=>scratch.get(k)??null}).layout;
}
function measured(layout){
    const network=roundTrip(layout);let reads=0;
    for(const line of network.lines)for(const coordinates of line.geometry.coordinates)
        Object.defineProperty(coordinates,'join',{value:function(...args){reads++;return Array.prototype.join.apply(this,args);}});
    return {network,run(riders=0,running=true){
        const before=reads,goal=serviceObjective(network,riders,running);
        return {goal,cost:reads-before,step:firstDispatchStep(goal,running)};
    },fullCost(){const before=reads,count=connectedTrackCount(network);return {count,cost:reads-before};}};
}
/** Deliberately unserved, synthetic save extensions. The starting corridors remain their packed geometry. */
function dormantExtensions(layout){
    return Array.from({length:208},(_,i)=>{
        const line=layout.lines[i%layout.lines.length],id=100+i;
        const path=line.geometry.coordinates.map(p=>[p[0]+.000374*(i%16+1),p[1]+.000527*(Math.floor(i/16)+1)]);
        const coords=path.slice(0,-1).flatMap((a,j)=>[
            a,[(a[0]+path[j+1][0])/2,(a[1]+path[j+1][1])/2]
        ]).concat(path.slice(-1));
        return {...line,id,geometry:{type:'LineString',coordinates:coords},properties:{...line.properties,id}};
    });
}
for(const [city,connectionCount,firstTwo,stockVertices,largeVertices] of [
    ['Bangkok',1,11,90,37322],['New York',3,2,361,50015],
]){
    test(city+' restored layout checks only the first exact connection for routine First Service readiness',()=>{
        const layout=realLayout(city),extra=dormantExtensions(layout);
        for(const [lines,allVertices] of [[layout.lines,stockVertices],[[...layout.lines,...extra],largeVertices]]){
            const m=measured({...layout,lines}),initial=m.run(0,false);
            assert.deepEqual(initial.goal,{stage:'service',title:'Run your first line',detail:'0 / 10 passengers delivered',percent:50});
            assert.deepEqual(m.fullCost(),{count:connectionCount,cost:allVertices});
            for(const [riders,stage,percent,action] of [[0,'service',50,'pause'],[9,'service',68,'pause'],[10,'commuter',70,'pause'],[49,'commuter',99,'pause'],[50,'complete',100,'inspect']]){
                const live=m.run(riders);
                assert.equal(live.cost,firstTwo);
                assert.equal(live.goal.stage,stage);assert.equal(live.goal.percent,percent);assert.equal(live.step.action,action);
            }
        }

        const late=measured({...layout,lines:[...extra,...layout.lines]});
        const dormantVertices=largeVertices-stockVertices;
        assert.equal(late.run().goal.stage,'service');assert.equal(late.run().cost,dormantVertices+firstTwo);
        assert.deepEqual(late.fullCost(),{count:connectionCount,cost:largeVertices});
        const reverse=measured({...layout,lines:layout.lines.slice().reverse().map(line=>
            ({...line,geometry:{...line.geometry,coordinates:line.geometry.coordinates.slice().reverse()}}))});
        assert.equal(reverse.run().goal.stage,'service');assert.equal(reverse.fullCost().count,connectionCount);
    });

    test(city+' disconnected, duplicate and parked exact anchors do not unlock First Service',()=>{
        const layout=realLayout(city),dormant=dormantExtensions(layout),{stations}=layout;
        const noService=measured({stations,lines:dormant});
        assert.equal(noService.run().goal.stage,'track');assert.equal(noService.fullCost().count,0);
        const single=measured({stations:stations.slice(0,1),lines:dormant});
        const result=single.run();
        assert.equal(result.goal.stage,'stations');assert.equal(result.cost,0);
        const orig=stations[0],alias={...orig,id:798,properties:{...orig.properties,id:798,name:'Same exact anchor'}};
        const duplicates=measured({stations:[orig,alias],lines:layout.lines});
        assert.equal(duplicates.run().goal.stage,'track');assert.equal(duplicates.fullCost().count,0);
        const memory=new BlueprintMemory();
        const parked=layout.lines[0].geometry.coordinates;
        assert.equal(memory.suspend({points:parked,undo:[],redo:[],moveHandle:-1}),true);
        assert.equal(noService.run().goal.stage,'track');
        assert.deepEqual(memory.resume().points,parked);
        assert.equal(noService.run().goal.stage,'track');
        assert.equal(measured({stations,lines:[layout.lines[0],...dormant]}).run().goal.stage,'service');
    });
}
