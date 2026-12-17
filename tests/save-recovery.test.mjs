import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
    ARL_DRAFT_KEY,DRAFT_KEY,INITIAL_PROGRESS,MAX_IMPORT_BYTES,MIGRATION_KEY,readSecondEdition,
    resetGameProgress,RUSH_BASELINE_KEY,RUSH_DRAFT_KEY,SANDBOX_DRAFT_KEY,SECOND_EDITION_KEY,loadDraft
} from '../scenario-storage.ts';
import {CITY_SANDBOX_NYC} from '../city-profile.ts';
import {careerSaveKey,CAREER_RULES} from '../career-finance.ts';

const rawDraft=(savedAt,name='Synthetic fixture')=>JSON.stringify({version:2,savedAt,layout:{lines:[],stations:[
    {type:'Feature',id:1,geometry:{type:'Point',coordinates:[100,14]},properties:{id:1,name,cost:20}}
]},progress:{simTime:4321,budget:-356}});
const drafts=[SANDBOX_DRAFT_KEY,CITY_SANDBOX_NYC,RUSH_DRAFT_KEY,ARL_DRAFT_KEY,careerSaveKey('bangkok'),careerSaveKey('new-york')];
const legacy=[RUSH_BASELINE_KEY,SECOND_EDITION_KEY,MIGRATION_KEY,'bangkok-transit.pre-consolidation.v1','bangkok-transit.sandbox-before-reset.v1'];
const fixture=()=>Object.fromEntries([...drafts.map((key,i)=>[key,rawDraft(200+i)]),...legacy.map(key=>[key,'Fixture '+key]),['another-game.scratch','untouched']]);
function fake(entries,fail=()=>false){
    const db=new Map(Object.entries(entries));const operations=[];
    function on(op,key){operations.push([op,key]);if(fail(op,key))throw new Error(op+' failed for '+key);}
    return {
        getItem(key){on('get',key);return db.get(key)??null;},
        setItem(key,value){on('set',key);db.set(key,value);},
        removeItem(key){on('remove',key);db.delete(key);},
        dump:()=>Object.fromEntries(db),operations
    };
}

const source=new URL('../scenario-storage.ts',import.meta.url).href;
function launch(search,entries,name){
    const harness=`
        const p=JSON.parse(process.argv[1]), db=new Map(Object.entries(p.entries));
        const storage={ getItem:k=>db.get(k)??null, setItem:(k,v)=>db.set(k,v), removeItem:k=>db.delete(k) };
        globalThis.location={search:p.search}; globalThis.window={location,localStorage:storage};
        const s=await import(p.source); const prior=s.loadDraft(storage);
        if (p.name) {
            const coords=s.CAREER_CITY==='new-york'?[-73.9858,40.73]:[100.5018,13.7563];
            s.saveDraft(storage,s.normalizeLayout({lines:[],stations:[{type:'Feature',geometry:{type:'Point',coordinates:coords},properties:{id:1,name:p.name}}]}),s.INITIAL_PROGRESS,305);
        }
        console.log(JSON.stringify({key:s.DRAFT_KEY,city:s.CAREER_CITY,name:prior?.layout.stations[0]?.properties.name,entries:Object.fromEntries(db)}));
    `;
    return JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',harness,JSON.stringify({search,entries,name,source})],{encoding:'utf8'}));
}

test('same-origin successive city and mode launches isolate writes and reopen the original network',()=>{
    const keyRoutes=[
        ['?city=bangkok',SANDBOX_DRAFT_KEY,'bangkok','Bangkok fixture'],
        ['?city=new-york',CITY_SANDBOX_NYC,'new-york','NYC fixture'],
        ['?city=bangkok&rules=career',careerSaveKey('bangkok'),'bangkok','Bangkok Career fixture'],
        ['?city=new-york&rules=career',careerSaveKey('new-york'),'new-york','NYC Career fixture'],
        ['?city=new-york&challenge=rush',RUSH_DRAFT_KEY,'bangkok','Rush fixture'],
        ['?city=new-york&challenge=arl2018',ARL_DRAFT_KEY,'bangkok','ARL fixture'],
    ];
    let entries={'another-game.scratch':'untouched'};
    for(const [search,key,city,name] of keyRoutes){
        const out=launch(search,entries,name);
        assert.equal(out.key,key);assert.equal(out.city,city);assert.equal(out.name,undefined);
        assert.equal(JSON.parse(out.entries[key]).layout.stations[0].properties.name,name);
        for(const draft of drafts.filter(k=>k!==key))assert.equal(out.entries[draft],entries[draft]);
        entries=out.entries;
    }
    for(const [search,key,city,name] of keyRoutes){
        const out=launch(search,entries);assert.equal(out.name,name);assert.equal(out.key,key);assert.equal(out.city,city);
        for(const draft of drafts)assert.equal(out.entries[draft],entries[draft]);
    }
    assert.equal(entries['another-game.scratch'],'untouched');
});

test('schema, size, geometry, malformed JSON and read failures do not mutate saved bytes',()=>{
    const records=[
        ['{broken',SyntaxError],['x'.repeat(MAX_IMPORT_BYTES+1),/too large/],
        [JSON.stringify({version:900,savedAt:8}),/not supported/],
        [JSON.stringify({version:2,savedAt:null}),/not supported/],
        [JSON.stringify({version:2,savedAt:8,layout:{lines:[],stations:[{type:'Feature',geometry:{type:'Point',coordinates:[196,90]}}]}}),/invalid map coordinates/]
    ];
    for(const [raw,error] of records){
        const entries={[DRAFT_KEY]:raw,[CITY_SANDBOX_NYC]:rawDraft(101)};
        const storage=fake(entries);assert.throws(()=>loadDraft(storage),error);assert.deepEqual(storage.dump(),entries);
        assert.equal(storage.operations.some(([op])=>op!=='get'),false);
    }
    const inaccessible=fake(fixture(),(op,key)=>op==='get'&&key===DRAFT_KEY);
    assert.throws(()=>loadDraft(inaccessible),/get failed/);assert.equal(inaccessible.operations.some(([op])=>op!=='get'),false);
});

test('legacy format read and explicit full reset each preserve their documented boundaries',()=>{
    const original=fixture();
    const prior={version:2,network:{
        lines:{type:'FeatureCollection',features:[]},
        stations:{type:'FeatureCollection',features:[{type:'Feature',id:123,geometry:{type:'Point',coordinates:[460,14]},properties:{name:'Old fixture',id:123}}]}
    },checkpoint:{elapsed:600,budget:11}};
    const priorRaw=JSON.stringify(prior);original[SECOND_EDITION_KEY]=priorRaw;
    const storage=fake(original);
    assert.deepEqual(readSecondEdition(storage).layout.stations[0].geometry.coordinates,[100,14]);
    assert.deepEqual(readSecondEdition(storage).progress,{simTime:600,budget:11});
    assert.equal(storage.getItem(SECOND_EDITION_KEY),priorRaw,'legacy conversion leaves original copy intact');
    resetGameProgress(storage,100);
    for(const key of drafts){
        const value=JSON.parse(storage.getItem(key));
        assert.equal(value.savedAt,206);assert.deepEqual(value.layout,{lines:[],stations:[]});
        assert.deepEqual(value.progress,key===CITY_SANDBOX_NYC?{...INITIAL_PROGRESS,simTime:25200}:key.includes('.career.')?{simTime:CAREER_RULES.openingTime,budget:CAREER_RULES.openingDollars}:INITIAL_PROGRESS);
    }
    for(const key of legacy)assert.equal(storage.getItem(key),null);
    assert.equal(storage.getItem('another-game.scratch'),'untouched');
});

test('quota failure replacing a later mode rolls back all earlier writes byte-for-byte',()=>{
    const original=fixture();
    const storage=fake(original,(op,key)=>op==='set'&&key===RUSH_DRAFT_KEY);
    assert.throws(()=>resetGameProgress(storage,100),/set failed/);
    assert.deepEqual(storage.dump(),original);
});

test('failure cleaning a legacy key rolls back both draft resets and already-removed copies',()=>{
    const original=fixture();
    const storage=fake(original,(op,key)=>op==='remove'&&key===MIGRATION_KEY);
    assert.throws(()=>resetGameProgress(storage,100),/remove failed/);
    assert.deepEqual(storage.dump(),original);
});

test('inaccessible record aborts reset before the first write',()=>{
    const original=fixture();
    const storage=fake(original,(op,key)=>op==='get'&&key===MIGRATION_KEY);
    assert.throws(()=>resetGameProgress(storage,100),/get failed/);
    assert.equal(storage.operations.some(([op])=>op!=='get'),false);
    assert.deepEqual(storage.dump(),original);
});

test('rollback removes newly introduced draft keys and restores an unparseable original',()=>{
    const original={[CITY_SANDBOX_NYC]:'synthetic malformed record','other-game':'untouched'};
    const store=fake(original,(op,key)=>op==='set'&&key===ARL_DRAFT_KEY);
    assert.throws(()=>resetGameProgress(store,100),/set failed/);
    assert.deepEqual(store.dump(),original);
});

test('when restoration is also blocked the caller sees the underlying reset and rollback errors',()=>{
    const original=fixture();
    let restoration=false;
    const store=fake(original,(op,key)=>{
        if(op==='set'&&key===RUSH_DRAFT_KEY){restoration=true;return true;}
        return restoration&&op==='set'&&key===CITY_SANDBOX_NYC;
    });
    assert.throws(()=>resetGameProgress(store,100),err=>err instanceof AggregateError&&err.errors.length===2
        && /fully restore/.test(err.message) && /backups/.test(err.message));
    assert.equal(store.getItem(SANDBOX_DRAFT_KEY),original[SANDBOX_DRAFT_KEY],
        'rollback proceeds to other keys even if one restore fails');
    assert.notEqual(store.getItem(CITY_SANDBOX_NYC),original[CITY_SANDBOX_NYC]);
});

const parentRail=(id=10,sharedWith)=>({
    type:'Feature',id,geometry:{type:'LineString',coordinates:[[100.5,13.75],[100.53,13.77]]},
    properties:{id,cost:sharedWith===undefined?4_000_000:0,interval:240,fleet:2,...(sharedWith===undefined?{}:{sharedWith})}
});
test('canonical draft never presents a silently shortened network when an express parent is missing',()=>{
    const record={version:2,savedAt:1234,progress:INITIAL_PROGRESS,layout:{stations:[],lines:[parentRail(11,10)]}};
    const original={[DRAFT_KEY]:JSON.stringify(record)};
    const st=fake(original);
    assert.throws(()=>loadDraft(st),/shared service.*physical track/i);
    assert.deepEqual(st.dump(),original);
});
test('earlier-edition import rejects duplicate shared service references rather than dropping one',()=>{
    const original={
        [SECOND_EDITION_KEY]:JSON.stringify({version:1,network:{
            stations:{type:'FeatureCollection',features:[]},
            lines:{type:'FeatureCollection',features:[parentRail(),parentRail(11,10),parentRail(12,10)]}
        }})
    };
    const st=fake(original);assert.throws(()=>readSecondEdition(st),/shared service.*physical track/i);assert.deepEqual(st.dump(),original);
});
test('working mapped corridor geometry, costs and service eligibility round trip with debt',async()=>{
    const {nycCorridorLayout}=await import('../nyc-corridor.ts');
    const {blueCorridorLayout}=await import('../blue-corridor.ts');
    const {normalizeLayout,saveDraft}=await import('../scenario-storage.ts');
    const {connectedTrackCount,serviceObjective}=await import('../first-service.ts');
    const {stations,lines}=blueCorridorLayout(), root=lines[0];
    const bangkok=normalizeLayout({stations,lines:[root,{...root,id:91,
        properties:{...root.properties,id:91,sharedWith:root.id,color:'#c44e25',fleet:2,interval:600}
    }]});
    const nyc=nycCorridorLayout();
    assert.deepEqual(nyc.stations.map(s=>s.properties.name),['8 Av','6 Av','14 St-Union Sq','3 Av','1 Av','Bedford Av']);
    assert.equal(nyc.lines[0].geometry.coordinates.length,22);
    for(const source of [nyc,bangkok]){
        const db=fake({});const progress={simTime:36_770,budget:-2_674_120.75};
        const before=connectedTrackCount(source);assert.equal(before,source.lines.length);
        saveDraft(db,source,progress,9001);
        const record=loadDraft(db);
        assert.deepEqual(record.layout,source);
        assert.deepEqual(record.progress,progress);
        assert.equal(connectedTrackCount(record.layout),before);
        assert.equal(serviceObjective(record.layout,0,false).title,'Run your first line');
        assert.equal(serviceObjective(record.layout,10,true).title,'First service complete');
    }
});
