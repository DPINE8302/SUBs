import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_KEY, INITIAL_PROGRESS, loadDraft, normalizeLayout, normalizeProgress, saveDraft } from '../scenario-storage.ts';

function storageWith(draft) {
    const data = new Map(draft === undefined ? [] : [[DRAFT_KEY, JSON.stringify(draft)]]);
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

const coordinates = [[100.5, 13.75], [100.53, 13.77]];
const layout = normalizeLayout({
    stations: coordinates.map((coords, i) => ({
        type: 'Feature', id: i + 1,
        geometry: {type: 'Point', coordinates: coords},
        properties: {id: i + 1, name: 'Station ' + (i + 1)}
    })),
    lines: [{
        type: 'Feature', id: 1,
        geometry: {type: 'LineString', coordinates},
        properties: {id: 1, color: '#007AFF'}
    }]
});

test('old layout-only draft migrates without altering network IDs or geometry', () => {
    const storage = storageWith({version:1, savedAt:1234, layout});
    assert.deepEqual(loadDraft(storage), {version:2, savedAt:1234, layout, progress:INITIAL_PROGRESS});
    assert.equal(JSON.parse(storage.getItem(DRAFT_KEY)).version,1,'reading a draft never overwrites it');
});

test('balance and elapsed time round-trip exactly with the layout', () => {
    const storage = storageWith();
    assert.equal(loadDraft(storage),undefined);
    const progress = {simTime:86_412, budget:4_839_261_785.25};
    saveDraft(storage,layout,progress,5678);
    assert.deepEqual(loadDraft(storage),{version:2,savedAt:5678,layout,progress});
});

test('debt is valid, but malformed or non-finite progress is not applied', () => {
    assert.deepEqual(normalizeProgress({simTime:96,budget:-425_000}),{simTime:96,budget:-425_000});
    assert.deepEqual(normalizeProgress({simTime:-1,budget:NaN}),INITIAL_PROGRESS);
    assert.deepEqual(normalizeProgress({simTime:'60',budget:'25'}),INITIAL_PROGRESS);
});

test('unknown versions fail without removing the stored draft', () => {
    const original = {version:3,savedAt:88,layout,progress:INITIAL_PROGRESS};
    const storage = storageWith(original);
    assert.throws(()=>loadDraft(storage),/not supported/);
    assert.deepEqual(JSON.parse(storage.getItem(DRAFT_KEY)),original);
});

test('earned funding milestones can be restored without paying for them a second time',async()=>{
    const {fundArrival, fundingEarned, normalizeFunding}=await import('../city-funding.ts');
    const {normalizeProgress}=await import('../scenario-storage.ts');
    const first=fundArrival({arrivals:29,transfers:0},false);
    assert.equal(first.award,25_000_000);
    const progress=normalizeProgress(JSON.parse(JSON.stringify({simTime:5,budget:25e6,funding:first.funding})));
    assert.equal(fundingEarned(progress.funding),25_000_000);
    const next=fundArrival(progress.funding,false);
    assert.equal(next.award,0);
    const transfer=fundArrival({arrivals:51,transfers:24},true);
    assert.equal(transfer.award,50_000_000);
    assert.deepEqual(normalizeFunding({arrivals:Infinity,transfers:-1}),{arrivals:0,transfers:0});
});

test('full fresh start wipes both modes, prior copies, and scores without touching unrelated data',async()=>{
    const {resetGameProgress,RUSH_DRAFT_KEY,RUSH_BASELINE_KEY,SECOND_EDITION_KEY,MIGRATION_KEY}=await import('../scenario-storage.ts');
    const map=new Map();
    const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
    const old=JSON.stringify({version:2,savedAt:1234,layout,progress:{simTime:600,budget:47}});
    const prior=[RUSH_BASELINE_KEY,SECOND_EDITION_KEY,MIGRATION_KEY,'bangkok-transit.pre-consolidation.v1','bangkok-transit.sandbox-before-reset.v1'];
    for(const key of [DRAFT_KEY,RUSH_DRAFT_KEY,...prior])map.set(key,old);
    map.set('another-game','untouched');
    resetGameProgress(storage,1000);
    for(const key of [DRAFT_KEY,RUSH_DRAFT_KEY]){
        const next=JSON.parse(map.get(key));
        assert.deepEqual(next.layout,{lines:[],stations:[]});
        assert.deepEqual(next.progress,INITIAL_PROGRESS);
        assert.ok(next.savedAt>1234);
    }
    for(const key of prior)assert.equal(map.has(key),false);
    assert.equal(map.get('another-game'),'untouched');
    assert.equal([...map.values()].includes(old),false);
});

test('old saves keep the standard fare and chosen Sandbox fares survive storage',()=>{
    const storage=storageWith();
    assert.equal(normalizeProgress(INITIAL_PROGRESS).fareCents,undefined);
    saveDraft(storage,layout,{...INITIAL_PROGRESS,fareCents:240});
    assert.equal(loadDraft(storage).progress.fareCents,240);
    assert.equal(normalizeProgress({...INITIAL_PROGRESS,fareCents:-1}).fareCents,undefined);
});
