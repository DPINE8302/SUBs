import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
    createDraftWriteGuard,DRAFT_KEY,INITIAL_PROGRESS,loadDraft,resetGameProgress,saveDraft
} from '../scenario-storage.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

function fake(initial=null){
    const byKey=new Map(initial===null?[]:[[DRAFT_KEY,initial]]);let denied=false;
    let writes=0,reads=0;
    return {
        getItem(k){reads++;return byKey.get(k)??null;},
        setItem(k,value){writes++;if(denied)throw new Error('Synthetic quota failure');byKey.set(k,value);},
        removeItem:k=>byKey.delete(k),
        get writes(){return writes;},get reads(){return reads;},
        set denied(state){denied=state;}
    };
}
const layout=nycCorridorLayout();
const record=(savedAt,budget=-123.375,network=layout,version=2)=>JSON.stringify({
    version,savedAt,layout:network,progress:{simTime:25200,budget}
});
const noGeometry=()=>assert.fail('avoid layout preparation after an observable conflict');

test('same timestamp and distinct checkpoint bytes are not mistaken for the loaded city save',()=>{
    const old=record(1000,-100),remote=record(1000,-600);
    const store=fake(old),writer=createDraftWriteGuard(store);
    const loaded=writer.load();
    assert.equal(loaded.savedAt,1000);
    store.setItem(DRAFT_KEY,remote);
    assert.equal(loadDraft(store).savedAt,loaded.savedAt,'original timestamp-only rule could not see this conflict');
    assert.equal(loadDraft(store).progress.budget,-600);
    const writes=store.writes;
    assert.deepEqual(writer.save(noGeometry,loaded.progress,2000),{kind:'conflict'});
    assert.equal(store.getItem(DRAFT_KEY),remote);assert.equal(store.writes,writes);
});

test('known absence and ordinary same-byte automatic writes preserve exact old-format bytes',()=>{
    const current=fake(),previous=fake(),guard=createDraftWriteGuard(current);
    assert.equal(guard.load(),undefined);let savedAt=0;
    const progression=[INITIAL_PROGRESS,{simTime:25260,budget:-812.625},{simTime:25320,budget:-620.25,fareCents:240,funding:{arrivals:30,transfers:26}}];
    for(const progress of progression){
        const result=guard.save(()=>layout,progress,1000);
        savedAt=Math.max(savedAt+1,1000);assert.deepEqual(result,{kind:'saved',savedAt});
        saveDraft(previous,layout,progress,savedAt);
        assert.equal(current.getItem(DRAFT_KEY),previous.getItem(DRAFT_KEY));
        // Same serialized bytes appearing again are not a conflict.
        current.setItem(DRAFT_KEY,(' '+current.getItem(DRAFT_KEY)).slice(1));
    }
    assert.equal(loadDraft(current).savedAt,1002);
});

test('two tabs opened to empty mode: the stale empty tab cannot replace the first build',()=>{
    const store=fake(),a=createDraftWriteGuard(store),b=createDraftWriteGuard(store);
    assert.equal(a.load(),undefined);assert.equal(b.load(),undefined);
    assert.equal(a.save(()=>layout,INITIAL_PROGRESS,1000).kind,'saved');
    const first=store.getItem(DRAFT_KEY),writes=store.writes;
    assert.deepEqual(b.save(noGeometry,INITIAL_PROGRESS,2000),{kind:'conflict'});
    assert.equal(store.getItem(DRAFT_KEY),first);assert.equal(store.writes,writes);
});

test('a competing rewrite while producing geometry still blocks the final write',()=>{
    const original=record(1000),changed=record(1000,-333);
    const store=fake(original),guard=createDraftWriteGuard(store);
    guard.load();
    const result=guard.save(()=>{store.setItem(DRAFT_KEY,changed);return layout;},INITIAL_PROGRESS,2000);
    assert.deepEqual(result,{kind:'conflict'});
    assert.equal(store.getItem(DRAFT_KEY),changed);assert.equal(store.writes,1,'only the competing writer wrote');
});

test('unreadable or unloaded draft has no eligible baseline; no attempt to overwrite it',()=>{
    for(const broken of ['{malformed',record(1000,-12,layout,8),'{other bogus fixture']){
        const store=fake(broken),writer=createDraftWriteGuard(store);
        assert.deepEqual(writer.save(noGeometry,INITIAL_PROGRESS,2000),{kind:'unavailable'});
        assert.throws(()=>writer.load());
        assert.deepEqual(writer.save(noGeometry,INITIAL_PROGRESS,2000),{kind:'unavailable'});
        assert.equal(store.writes,0);assert.equal(store.getItem(DRAFT_KEY),broken);
    }
});

test('v1 restores without a write, quota rejects without rebasing, later valid save proceeds',()=>{
    const legacy=record(1000,-66,layout,1);
    const store=fake(legacy),writer=createDraftWriteGuard(store),loaded=writer.load();
    assert.deepEqual(loaded.progress,INITIAL_PROGRESS);assert.equal(store.getItem(DRAFT_KEY),legacy);
    store.denied=true;
    assert.throws(()=>writer.save(()=>layout,{simTime:26000,budget:-180},2000),/quota failure/);
    assert.equal(store.getItem(DRAFT_KEY),legacy);
    store.denied=false;
    assert.deepEqual(writer.save(()=>layout,{simTime:26000,budget:-180},3000),{kind:'saved',savedAt:3000});
    assert.equal(loadDraft(store).progress.budget,-180);
});

test('a full reset changes the mode bytes and a lagging pagehide attempt cannot resurrect the old network',()=>{
    const store=fake(record(1000)),writer=createDraftWriteGuard(store),loaded=writer.load();
    resetGameProgress(store,50);
    const reset=store.getItem(DRAFT_KEY),writes=store.writes;
    assert.deepEqual(writer.save(noGeometry,loaded.progress,2000),{kind:'conflict'});
    assert.equal(store.getItem(DRAFT_KEY),reset);assert.equal(store.writes,writes);assert.equal(loadDraft(store).layout.lines.length,0);
    const resetOpened=writer.load();
    assert.equal(resetOpened.layout.stations.length,0);
    assert.equal(writer.save(()=>resetOpened.layout,resetOpened.progress,2000).kind,'saved');
    assert.equal(loadDraft(store).layout.lines.length,0);
});

test('active save guard excludes other city/mode records even when their bytes or timestamps change',()=>{
    const source=new URL('../scenario-storage.ts',import.meta.url).href;
    const ordinary=[
        ['?city=bangkok','subway-builder.layout.v1'],['?city=new-york','metro-atlas.new-york.sandbox.v1'],
        ['?city=bangkok&rules=career','metro-atlas.bangkok.career.v1'],['?city=new-york&rules=career','metro-atlas.new-york.career.v1'],
        ['?city=new-york&challenge=rush','bangkok-transit.rush.v1'],['?city=bangkok&challenge=arl2018','bangkok-transit.arl2018.v1']
    ];
    const initial=Object.fromEntries(ordinary.map(([,key],i)=>[key,record(1000,-i)]));
    const script=`
      const p=JSON.parse(process.argv[1]),data=new Map(Object.entries(p.initial)),events=[];
      const storage={getItem(k){events.push(['get',k]);return data.get(k)??null;},setItem(k,v){events.push(['set',k]);data.set(k,v);}};
      globalThis.location={search:p.search};globalThis.window={location,localStorage:storage};
      const mod=await import(p.source);events.length=0;
      const writer=mod.createDraftWriteGuard(storage);const loaded=writer.load();
      // Other tabs can save unrelated modes at any time.
      data.set(p.other,p.otherRaw);
      const status=writer.save(()=>loaded.layout,loaded.progress,1500);
      console.log(JSON.stringify({key:mod.DRAFT_KEY,status,events,out:Object.fromEntries(data)}));
    `;
    for(const [search,key] of ordinary){
        const other=ordinary.find(([,k])=>k!==key)[1],otherRaw=record(2500,-555);
        const r=JSON.parse(execFileSync(process.execPath,[
            '--experimental-strip-types','--input-type=module','-e',script,JSON.stringify({search,initial,source,other,otherRaw})
        ],{encoding:'utf8',timeout:5000}));
        assert.equal(r.key,key);assert.deepEqual(r.status,{kind:'saved',savedAt:1500});
        assert.equal(r.out[other],otherRaw);
        const keys=Object.keys(initial);
        for(const untouched of keys.filter(k=>k!==key&&k!==other))assert.equal(r.out[untouched],initial[untouched]);
        assert.deepEqual(r.events,[['get',key],['get',key],['get',key],['set',key]]);
    }
});

test('revision status is an advisory read only and never adopts a different record',()=>{
 let raw=record(1000,-100),deny=false;
 const guard=createDraftWriteGuard({getItem(){if(deny)throw Error('synthetic read block');return raw;},setItem(){assert.fail('status must never write');}});
 assert.equal(guard.revisionStatus(),'unavailable');
 guard.load();assert.equal(guard.revisionStatus(),'current');
 raw=record(1000,-600);assert.equal(guard.revisionStatus(),'conflict');
 deny=true;assert.equal(guard.revisionStatus(),'unavailable');
 deny=false;assert.equal(guard.revisionStatus(),'conflict');
});

test('invalid canonical v2 cash or clock and empty stored bytes are never adopted',()=>{
    const bare={version:2,savedAt:1000,layout};
    for(const raw of ['',JSON.stringify(bare),
        JSON.stringify({...bare,progress:{simTime:25200,budget:null}}),
        JSON.stringify({...bare,progress:{simTime:-1,budget:-400.35}})]){
        const store=fake(raw),guard=createDraftWriteGuard(store);
        assert.throws(()=>guard.load());
        assert.equal(guard.revisionStatus(),'unavailable');
        assert.deepEqual(guard.save(noGeometry,INITIAL_PROGRESS,2000),{kind:'unavailable'});
        assert.equal(store.writes,0);
        assert.equal(store.getItem(DRAFT_KEY),raw);
    }
    const genuineV1=JSON.stringify({version:1,savedAt:1000,layout});
    for(const [raw,progress] of [[genuineV1,INITIAL_PROGRESS],
        [record(1000,-400.35),{simTime:25200,budget:-400.35}],
        [record(1000,0),{simTime:25200,budget:0}]]){
        const store=fake(raw);
        assert.deepEqual(createDraftWriteGuard(store).load().progress,progress);
        assert.equal(store.writes,0);
        assert.equal(store.getItem(DRAFT_KEY),raw);
    }
});
