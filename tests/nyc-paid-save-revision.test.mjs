import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {createDraftWriteGuard,DRAFT_KEY} from '../scenario-storage.ts';
import {nycCorridorLayout,nycSixLayout,NYC_SIX_COST} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint} from '../nyc-interchanges.ts';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
import {servedStops} from '../shared-service.ts';

const source=ts.createSourceFile('index.tsx',readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const targets=['captureNYCCappedDraftRefresh','selectAndFitNYCExtension','canExtendNYCSave','addNewYorkSix','addNewYorkQ','showNYCExtensionReceipt','turfDistance','nycLayoutInterchanges'];
const functions=source.statements.filter(node=>ts.isFunctionDeclaration(node)&&targets.includes(node.name?.text));
assert.equal(functions.length,targets.length);
const badge=source.statements.find(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(d=>d.name.getText(source)==='mappedRouteBadge'));
assert.ok(badge);
const code=ts.transpile([badge,...functions].map(node=>node.getText(source)).join('\n'),{target:ts.ScriptTarget.ES2022});
const qPack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
const other='other-mode';
const pointMatches=(a,b)=>a[0]===b[0]&&a[1]===b[1];

function fixture(name,{state='current',preview=false,anchors,reverse=[]}={}){
    const layout=nycCorridorLayout();
    const isQ=name==='Q';
    if(isQ){
        const six=nycSixLayout(7,2);
        layout.stations.push(...six.stations);layout.lines.push(...six.lines);
    }
    if(anchors)layout.stations=layout.stations.filter(s=>anchors.includes(s.id));
    for(const line of layout.lines)if(reverse.includes(line.id))line.geometry.coordinates.reverse();
    const progress={simTime:25200,budget:5000000000},original=JSON.stringify({version:2,savedAt:1000,layout,progress});
    const rows=new Map([[DRAFT_KEY,original],[other,'unrelated save']]);
    let blocked=false;
    const writes=[],changes=[],errors=[],notices=[];
    const storage={
        getItem(key){if(blocked&&key===DRAFT_KEY)throw new Error('denied');return rows.get(key)??null;},
        setItem(key,value){writes.push(key);rows.set(key,value);}
    };
    const guard=createDraftWriteGuard(storage);guard.load();
    if(state==='same-time')rows.set(DRAFT_KEY,JSON.stringify({version:2,savedAt:1000,layout,progress:{...progress,budget:progress.budget-1}}));
    if(state==='later')rows.set(DRAFT_KEY,JSON.stringify({version:2,savedAt:1001,layout,progress}));
    if(state==='deleted')rows.delete(DRAFT_KEY);
    if(state==='denied')blocked=true;
    const expected=rows.get(DRAFT_KEY)??null,length=layout.lines.length;
    const flags={
        NYC_MODE:true,mode:'none',map:{getSource:()=>true,fitBounds:()=>changes.push('fit')},
        unionL:NYC_PLATFORM.L03,unionSix:NYC_PLATFORM[635],usesUnion:route=>route===NYC_PLATFORM.L03||isQ,matchesQ:()=>false,
        qLoading:false,qPack:preview?undefined:qPack,qButton:{},refreshSix(){},
        CAREER_MODE:false,loadNycBrooklynService:async()=>qPack,nextStationId:isQ?17:7,nextLineId:isQ?3:2,
        lines:{features:layout.lines},stations:{features:layout.stations},simulationProgress:{...progress},
        showErrorBanner:s=>errors.push(s),showBanner:message=>{changes.push('success');notices.push(message);},
        nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint,indexTrackStops,walkTrackChainage,servedStops,
        buildQProposal,nycSixLayout,NYC_SIX_COST,samePoint:pointMatches,
        draftWriteGuard:guard,localStorage:storage,
        payForConstruction:cost=>{flags.simulationProgress.budget-=cost;changes.push(cost);},
        updateDataSource:()=>{},updateSimulationNetwork:()=>{changes.push('update');assert.equal(guard.save(()=>layout,flags.simulationProgress,2001).kind,'saved');return 'saved';},
        maplibregl:{LngLatBounds:class{extend(){}}},matchMedia:()=>({matches:false}),
        setSelectedLine:()=>{},isPlaying:false,setPlaying:()=>changes.push('play'),
    };
    vm.createContext(flags);vm.runInContext(code,flags);
    return {flags,rows,changes,errors,writes,notices,expected,progress,length,run:()=>isQ?flags.addNewYorkQ():flags.addNewYorkSix()};
}

for(const name of ['6','Q']){
    test('NYC '+name+' refuses observable stale or denied storage before construction',async()=>{
        for(const state of ['same-time','later','deleted','denied']){
            const f=fixture(name,{state});await f.run();
            assert.deepEqual(f.changes,[],state);
            assert.deepEqual(f.writes,[],state);
            assert.deepEqual(f.flags.simulationProgress,f.progress,state);
            assert.equal(f.flags.lines.features.length,f.length,state);
            assert.equal(f.rows.get(DRAFT_KEY)??null,f.expected,state);
            assert.equal(f.rows.get(other),'unrelated save',state);
            assert.match(f.errors[0],state==='denied'?/Could not check.*Nothing was built or charged/:/changed in another tab.*Nothing was built or charged/);
        }
    });
    test('NYC '+name+' current revision builds once and saves only its active key',async()=>{
        const f=fixture(name);await f.run();
        const cost=name==='Q'?198646800:294746650;
        assert.equal(f.changes.filter(x=>x===cost).length,1);
        assert.equal(f.changes.filter(x=>x==='update').length,1);
        assert.equal(f.changes.includes('play'),false,'paid expansion must not start paused playback');
        assert.equal(f.flags.simulationProgress.budget,f.progress.budget-cost);
        assert.equal(f.flags.lines.features.length,f.length+1);
        assert.deepEqual(f.writes,[DRAFT_KEY]);
        assert.equal(f.rows.get(other),'unrelated save');
    });
}

test('NYC Q still shows its read-only cost before a conflicting paid second click',async()=>{
    const f=fixture('Q',{state:'same-time',preview:true});
    await f.run();
    assert.match(f.flags.qButton.title,/Review the corridor price/);
    assert.deepEqual(f.changes,[]);assert.deepEqual(f.writes,[]);
    await f.run();
    assert.match(f.errors.at(-1),/changed in another tab/);
    assert.deepEqual(f.changes,[]);assert.deepEqual(f.writes,[]);
    assert.equal(f.rows.get(DRAFT_KEY),f.expected);
});


test('paid Q reports only valid mapped connections when the earlier corridors have been edited',async()=>{
    for(const [anchors,reverse,links,message] of [
        [undefined,[],4,'Q now connects to L and 6 via Union Square, and 6 via Canal St.'],
        [undefined,[1,2],4,'Q corridor added. Mapped transfers at Union Square and Canal St.'],
        [undefined,[1],4,'Q corridor added. Mapped transfers at Union Square and Canal St.'],
        [[3,7,11,15,16],[],2,'Q corridor added. Check the map for available transfers.'],
        [[3,11],[],0,'Q corridor added. It has no mapped transfers on this layout.'],
    ]){
        const f=fixture('Q',{anchors,reverse});await f.run();
        assert.equal(f.flags.nycLayoutInterchanges().links.length,links);
        assert.deepEqual(f.notices,[message]);
        assert.deepEqual(f.changes.filter(v=>typeof v==='number'),[198646800]);
        assert.equal(f.flags.simulationProgress.simTime,25200);assert.equal(f.changes.includes('play'),false);
        assert.deepEqual(f.writes,[DRAFT_KEY]);
    }
});
