import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {captureUi} from './support/save-flow-source.mjs';
import {
    SANDBOX_DRAFT_KEY as BKK,ARL_DRAFT_KEY as ARL,RUSH_DRAFT_KEY as RUSH,
    RUSH_BASELINE_KEY,SECOND_EDITION_KEY,MIGRATION_KEY
} from '../scenario-storage.ts';
import {CITY_SANDBOX_NYC as NYC} from '../city-profile.ts';
import {careerSaveKey} from '../career-finance.ts';

const BKK_C=careerSaveKey('bangkok'),NYC_C=careerSaveKey('new-york');
const recoveryKey='bangkok-transit.pre-consolidation.v1';
const keys=[BKK,NYC,BKK_C,NYC_C,RUSH,ARL];
const which=k=>k===NYC||k===NYC_C;
const stats=index=>({simTime:25200+index*60,budget:-1000-index-.375});
const trackFor=k=>which(k)?[[-73.99,40.74],[-73.97,40.73]]:[[100.5,13.75],[100.51,13.76]];
const source=name=>fileURLToPath(new URL('./support/'+name,import.meta.url));
const ui=captureUi(process.env.METRO_SAVE_MATRIX_UI_ROOT);
const record=(k,index=keys.indexOf(k),savedAt=1000)=>JSON.stringify({
    version:2,savedAt,progress:stats(index),layout:{
        lines:[{type:'Feature',id:1,geometry:{type:'LineString',coordinates:trackFor(k)},properties:{id:1,interval:360,fleet:3}}],
        stations:[{type:'Feature',id:1,geometry:{type:'Point',coordinates:trackFor(k)[0]},properties:{id:1,name:'Synthetic '+k}}]
    }
});
const oldEdition=JSON.stringify({version:2,network:{
    lines:{type:'FeatureCollection',features:[]},
    stations:{type:'FeatureCollection',features:[{type:'Feature',id:37,
        geometry:{type:'Point',coordinates:[460,14]},properties:{id:37,name:'Synthetic earlier Bangkok'}}]}
},checkpoint:{elapsed:600,budget:-27.25}});
const defaults=()=>Object.fromEntries([
    ...keys.map((k,i)=>[k,record(k,i)]),[SECOND_EDITION_KEY,oldEdition],[RUSH_BASELINE_KEY,'same fixture score'],['outside-game','unrelated fixture']
]);
const play=(search,operation,options={})=>JSON.parse(execFileSync(process.execPath,[
    '--experimental-strip-types',source('save-flow-harness.mjs'),JSON.stringify({search,operation,values:defaults(),ui,...options})
],{encoding:'utf8',timeout:10000}));
const effects=result=>result.access.filter(([op])=>op!=='get');

test('six active paths restore debt and manual save can identify and update only their own key',()=>{
    const cases=[
        ['?city=bangkok',BKK,'bangkok',false],['?city=new-york',NYC,'new-york',false],
        ['?city=bangkok&rules=career',BKK_C,'bangkok',true],['?city=new-york&rules=career',NYC_C,'new-york',true],
        ['?city=new-york&rules=career&challenge=rush',RUSH,'bangkok',false],
        ['?city=new-york&rules=career&challenge=arl2018',ARL,'bangkok',false],
    ];
    for(const [search,key,city,career] of cases){
        const out=play(search,'manual',{unfinished:true});
        assert.equal(out.key,key);assert.equal(out.city,city);assert.equal(out.career,career);
        assert.deepEqual(out.worker[0],{type:'RESTORE_PROGRESS',payload:stats(keys.indexOf(key))});
        assert.deepEqual(out.installed,['Synthetic '+key]);
        assert.deepEqual(JSON.parse(out.after[key]).progress,key===RUSH&&ui.rushSetupOnly
            ? {...stats(keys.indexOf(key)),simTime:25200} : stats(keys.indexOf(key)));
        assert.notEqual(out.after[key],out.prior[key]);assert.deepEqual(effects(out),[['set',key]]);
        for(const k of Object.keys(out.prior).filter(k=>k!==key))assert.equal(out.after[k],out.prior[k],k+' untouched');
        if(out.manual){assert.equal(out.banners.at(-1).kind,'info-banner');assert.match(out.status,/Unfinished drawing was not saved/);}
        else assert.match(out.status,/saved on this device/);
        assert.deepEqual(out.reloads,[]);
    }
});

test('manual save explicitly warns that a suspended blueprint is not written to the city save',()=>{
    if(!ui.manual) return;
    const out=play('?city=bangkok','manual',{suspendedDraft:true});
    assert.match(out.status,/Unfinished drawing was not saved/);
    assert.deepEqual(effects(out),[['set',BKK]]);
    const featureGeometry=record=>Object.fromEntries(Object.entries(JSON.parse(record).layout).map(([key, features])=>[
        key,features.map(({ id, geometry })=>({ id, geometry })),
    ]));
    assert.deepEqual(featureGeometry(out.after[BKK]),featureGeometry(out.prior[BKK]));
});

test('unrecognized city and rules tokens fall back without writing a foreign save mode',()=>{
    const badCity=play('?city=typo','manual',{values:{...defaults(),'metro-atlas.last-city':'new-york'}});
    assert.equal(badCity.city,'new-york');assert.equal(badCity.key,NYC);assert.deepEqual(effects(badCity),[['set',NYC]]);
    const badRules=play('?city=bangkok&rules=typo','manual');
    assert.equal(badRules.career,false);assert.equal(badRules.key,BKK);assert.deepEqual(effects(badRules),[['set',BKK]]);
    const fresh=play('?city=typo','none',{values:{}});assert.equal(fresh.city,'new-york');assert.equal(fresh.key,NYC);
});

test('v1 city layouts open unchanged, then explicit save upgrades only that city without inventing old progress',()=>{
    for(const [city,key,other] of [['bangkok',BKK,NYC],['new-york',NYC,BKK]]){
        const old=JSON.parse(record(key));
        const v1=JSON.stringify({version:1,savedAt:1000,layout:old.layout});
        const values={...defaults(),[key]:v1};
        const opened=play('?city='+city,'none',{values});
        assert.deepEqual(opened.installed,['Synthetic '+key]);
        assert.deepEqual(opened.worker[0].payload,{simTime:0,budget:5_000_000_000});
        assert.equal(opened.prior[key],v1);assert.equal(opened.after[key],v1);
        assert.ok(!opened.startupAccess.some(([op,k])=>op!=='get'&&keys.includes(k)));
        const saved=play('?city='+city,'manual',{values});
        assert.deepEqual(effects(saved),[['set',key]]);
        assert.equal(saved.after[other],values[other]);
        const entry=JSON.parse(saved.after[key]);
        assert.equal(entry.version,2);assert.ok(entry.savedAt>1000);
        assert.equal(entry.layout.stations[0].id,old.layout.stations[0].id);
        assert.equal(entry.layout.stations[0].properties.name,old.layout.stations[0].properties.name);
        assert.deepEqual(entry.layout.lines.map(l=>l.geometry),old.layout.lines.map(l=>l.geometry));
        assert.deepEqual(entry.progress,{simTime:0,budget:5_000_000_000});
    }
});

test('older Bangkok layout with missing city preference still opens in Bangkok, not the NYC save',()=>{
    const old=JSON.parse(record(BKK));
    const values={...defaults(),[BKK]:JSON.stringify({version:1,savedAt:1000,layout:old.layout})};
    const out=play('?city=bogus&challenge=typo','none',{values});
    assert.equal(out.city,'bangkok');assert.equal(out.key,BKK);
    assert.deepEqual(out.installed,['Synthetic '+BKK]);
    assert.deepEqual(out.startupAccess.filter(([op])=>op!=='get'),[]);
    assert.deepEqual(out.after,values);
});

test('malformed Career launch never opens an older Sandbox layout when the Career save is empty',{
    skip:!existsSync(new URL('../launch-selection.ts',import.meta.url))&&'strict launch validator is not present in the older source'
},()=>{
    const old=JSON.parse(record(NYC));
    const sandbox=JSON.stringify({version:1,savedAt:1000,layout:old.layout});
    const values={[NYC]:sandbox,'outside-game':'same fixture'};
    const out=play('?city=new-york&rules=career&challenge=typo','none',{values});
    assert.equal(out.key,NYC_C);assert.equal(out.career,true);
    assert.deepEqual(out.installed,[]);assert.deepEqual(out.worker,[]);
    assert.deepEqual(out.startupAccess.filter(([op])=>op!=='get'),[]);
    assert.deepEqual(out.after,values);
});

test('manual save preserves bytes and gives an honest outcome on stale, corrupt and quota-blocked data',()=>{
    const newer=record(NYC,1,1250),broken='{synthetic corrupted bytes';
    for(const [name,options,expected] of [
        ['save changed in another tab',{attach:newer},newer],
        ['save changed in another tab',{attach:broken},broken],
        ['(could not|failed)',{fault:{op:'set',key:NYC}},defaults()[NYC]],
    ]){
        const out=play('?city=new-york','manual',options);
        assert.equal(out.after[NYC],expected);
        assert.equal(out.state.budget,stats(1).budget);
        assert.match(out.status,new RegExp(name,'i'));
        assert.equal(effects(out).length,options.fault?1:0);
        if(out.manual)assert.equal(out.banners.at(-1).kind,'error-banner');
        for(const other of keys.filter(k=>k!==NYC))assert.equal(out.after[other],out.prior[other]);
    }
});

test('initial corrupt record shows recovery status and Fit neither writes nor manufactures a route',()=>{
    const broken='{synthetic corrupted bytes';
    const out=play('?city=new-york','fit',{values:{...defaults(),[NYC]:broken}});
    assert.equal(out.after[NYC],broken);assert.deepEqual(out.fits,[]);assert.deepEqual(out.installed,[]);
    assert.match(out.status,/could not be read/i);
    assert.doesNotMatch(out.status,/Browser storage is blocked|reset|restoring from a backup/);
    assert.deepEqual(effects(out),[]);
});

test('Fit in a restored NYC layout uses only current route coordinates and no stored bytes',()=>{
    const out=play('?city=new-york','fit',{phone:true});
    assert.equal(out.fits.length,1);
    assert.deepEqual(out.fits[0].points,trackFor(NYC));
    assert.notDeepEqual(out.fits[0].points,trackFor(BKK));
    assert.deepEqual(out.access,[]);assert.deepEqual(out.after,out.prior);assert.deepEqual(out.reloads,[]);
});

test('earlier Bangkok edition is a confirmed operation: no write on first click or in the other city',()=>{
    const first=play('?city=bangkok&continue','migration');
    assert.equal(first.migration.button,'Confirm switch');assert.deepEqual(effects(first),[]);
    const other=play('?city=new-york&continue','migration',{choice:'confirm'});
    assert.equal(other.migration,null);assert.deepEqual(effects(other),[]);
    const confirm=play('?city=bangkok&continue','migration',{choice:'confirm'});
    assert.equal(confirm.reloads.length,1);
    assert.equal(confirm.after[recoveryKey],confirm.prior[BKK]);
    assert.equal(confirm.after[SECOND_EDITION_KEY],oldEdition);
    assert.equal(confirm.after[NYC],confirm.prior[NYC]);
    assert.equal(confirm.after[MIGRATION_KEY],'yes');
    const restored=JSON.parse(confirm.after[BKK]);
    assert.deepEqual(restored.progress,{simTime:600,budget:-27.25});
    assert.deepEqual(restored.layout.stations[0].geometry.coordinates,[100,14]);
});

test('interleaved newer Bangkok data or corrupt earlier edition makes migration non-destructive',()=>{
    const later=record(BKK,0,5000);
    const stale=play('?city=bangkok&continue','migration',{choice:'confirm',attach:later});
    assert.equal(stale.after[BKK],later);assert.equal(stale.after[recoveryKey],undefined);
    assert.equal(stale.reloads.length,0);assert.match(stale.migration.info,/Another tab updated/);
    const corrupted='Synthetic non-JSON previous edition';
    const corrupt=play('?city=bangkok&continue','migration',{choice:'confirm',values:{...defaults(),[SECOND_EDITION_KEY]:corrupted}});
    assert.equal(corrupt.migration.hidden,true);assert.match(corrupt.migration.info,/original data is unchanged/);
    assert.deepEqual(corrupt.after,corrupt.prior);
});

test('legacy replacement explains when it cannot make a new current backup and keeps existing recovery data',()=>{
    const search='?city=bangkok&continue&map=simple';
    const current=defaults()[BKK],older=record(BKK,10,700),peer=record(BKK,12,1000);
    for(const savedRecovery of [undefined,current,older]){
        const values={...defaults(),...(savedRecovery===undefined?{}:{[recoveryKey]:savedRecovery})};
        const offered=play(search,'migration',{values});
        assert.equal(offered.migration.button,'Confirm switch');
        assert.equal(offered.after[BKK],current);assert.deepEqual(effects(offered),[]);
        assert.match(offered.migration.info,/replaces your current Bangkok Sandbox save/);
        assert.match(offered.migration.info,/only if none exists when you switch.*existing copy will be kept instead/);
        assert.match(offered.migration.info,/tracks and stations, not balance or clock/);
        const confirmed=play(search,'migration',{values,choice:'confirm',pagehide:true});
        assert.equal(confirmed.after[recoveryKey],savedRecovery??current);
        assert.notEqual(confirmed.after[BKK],current);
        assert.equal(confirmed.after[SECOND_EDITION_KEY],oldEdition);
        assert.equal(confirmed.reloads.length,1);
        assert.equal(effects(confirmed).filter(([,key])=>key===recoveryKey).length,Number(savedRecovery===undefined));
    }
    const blocked=play(search,'migration',{values:{...defaults(),[recoveryKey]:older},choice:'confirm',attach:peer});
    assert.equal(blocked.after[BKK],peer);assert.equal(blocked.after[recoveryKey],older);
    assert.equal(blocked.after[MIGRATION_KEY],undefined);assert.deepEqual(effects(blocked),[]);
    assert.deepEqual(blocked.reloads,[]);assert.match(blocked.migration.info,/Another tab updated.*No switch was made/);
});

test('quota during confirmed migration keeps the current save, the legacy source and the recovery copy',()=>{
    const out=play('?city=bangkok&continue','migration',{choice:'confirm',fault:{op:'set',key:BKK}});
    assert.equal(out.after[BKK],out.prior[BKK]);assert.equal(out.after[NYC],out.prior[NYC]);
    assert.equal(out.after[SECOND_EDITION_KEY],out.prior[SECOND_EDITION_KEY]);
    assert.equal(out.after[recoveryKey],out.prior[BKK]);
    assert.equal(out.after[MIGRATION_KEY],undefined);assert.deepEqual(out.reloads,[]);
    assert.match(out.migration.info,/quota failure/i);
});

test('reset query opens confirmation only; Cancel writes nothing; failure rolls back and keeps original debt',()=>{
    const parked=play('?city=new-york&reset=all','none');
    assert.equal(parked.reset.open,true);assert.equal(parked.focused,'[data-reset-cancel]');assert.doesNotMatch(parked.search,/reset=/);
    assert.deepEqual(parked.after,parked.prior);
    const cancel=play('?city=new-york&reset=all','reset',{choice:'cancel'});
    assert.equal(cancel.reset.open,false);assert.deepEqual(effects(cancel),[]);
    const rollback=play('?city=new-york','reset',{choice:'confirm',fault:{op:'set',key:RUSH}});
    assert.deepEqual(rollback.after,rollback.prior);assert.match(rollback.reset.error,/could not be fully erased/i);
    assert.equal(rollback.suppress,false);assert.deepEqual(rollback.reloads,[]);assert.equal(JSON.parse(rollback.after[NYC]).progress.budget,stats(1).budget);
});

test('a live reset confirmation has no effect until confirmed and refuses a same-timestamp peer save',()=>{
    const search='?city=bangkok&rules=career';
    for(const choice of ['open','cancel']){
        const out=play(search,'reset',{choice,running:true});
        assert.equal(out.reset.open,choice==='open');
        assert.ok(!out.phases.includes('paused'));assert.deepEqual(effects(out),[]);
        assert.deepEqual(out.after,out.prior);assert.deepEqual(out.reloads,[]);
    }
    const peer=record(BKK_C,19,1000);
    const conflicted=play(search,'reset',{choice:'confirm',running:true,attach:peer});
    assert.deepEqual(conflicted.after,{...conflicted.prior,[BKK_C]:peer});
    assert.match(conflicted.reset.error,/Another tab changed this save/);assert.deepEqual(effects(conflicted),[]);
    assert.ok(!conflicted.phases.includes('paused'));assert.deepEqual(conflicted.reloads,[]);
    const failed=play(search,'reset',{choice:'confirm',running:true,fault:{op:'set',key:RUSH}});
    assert.deepEqual(failed.after,failed.prior);assert.ok(!failed.phases.includes('paused'));
    const confirmed=play(search,'reset',{choice:'confirm',running:true,pagehide:true});
    assert.equal(confirmed.phases.filter(p=>p==='paused').length,1);
    assert.equal(confirmed.reloads.length,1);assert.equal(confirmed.suppress,true);
    assert.deepEqual(JSON.parse(confirmed.after[BKK_C]).layout,{lines:[],stations:[]});
});

test('confirmed test-only reset clears expected keys and late pagehide cannot recreate old balances',()=>{
    const out=play('?city=new-york','reset',{choice:'confirm',pagehide:true});
    assert.equal(out.reloads.length,1);assert.equal(out.suppress,true);
    assert.equal(out.after[SECOND_EDITION_KEY],undefined);assert.equal(out.after[RUSH_BASELINE_KEY],undefined);
    assert.equal(out.after['outside-game'],'unrelated fixture');
    for(const key of keys){
        const next=JSON.parse(out.after[key]);assert.deepEqual(next.layout,{lines:[],stations:[]});
        assert.ok(next.savedAt>1000);assert.ok(next.progress.budget>0);
    }
});

test('a pending Reset All never erases changed, newly created, or removed inactive saves',()=>{
    for(const [values,key,raw] of [
        [defaults(),NYC_C,record(NYC_C,27,1000)],
        [{...defaults(),[ARL]:undefined},ARL,record(ARL,4,2000)],
        [defaults(),RUSH_BASELINE_KEY,null],
    ]){
        const out=play('?city=bangkok','reset',{choice:'confirm',running:true,values,siblingPeer:{key,raw}});
        const expected={...out.prior};if(raw===null)delete expected[key];else expected[key]=raw;
        assert.deepEqual(out.after,expected);
        assert.match(out.reset.error,/Another tab changed a save. Close and reopen Reset/);
        assert.equal(out.reset.disabled,true);
        assert.deepEqual(effects(out),[]);assert.deepEqual(out.reloads,[]);
        assert.ok(!out.phases.includes('paused'));assert.equal(out.suppress,false);
    }
});

test('reopening explicitly adopts the new inactive snapshot; an own running autosave does not invalidate it',()=>{
    const peer=record(NYC_C,27,1111);
    const out=play('?city=bangkok','reset',{choice:'confirm',running:true,reopen:true,siblingPeer:{key:NYC_C,raw:peer}});
    assert.equal(out.reloads.length,1);
    assert.deepEqual(JSON.parse(out.after[NYC_C]).layout,{lines:[],stations:[]});
    assert.equal(effects(out).filter(([op,key])=>op==='set'&&key===NYC_C).length,1);
    const running=play('?city=bangkok','reset',{choice:'confirm',running:true,liveProgress:{simTime:27200,budget:3000}});
    assert.equal(running.reloads.length,1);
    assert.equal(effects(running).filter(([op,key])=>op==='set'&&key===BKK).length,2);
});

test('Reset All cannot confirm without a readable pending inactive snapshot',()=>{
    for(const options of [{openFault:{op:'get',key:NYC}}, {confirmFault:{op:'get',key:NYC}}]){
        const out=play('?city=bangkok','reset',{choice:'confirm',running:true,...options});
        assert.deepEqual(out.after,out.prior);assert.deepEqual(effects(out),[]);assert.deepEqual(out.reloads,[]);
        assert.match(out.reset.error,/could not (check|be fully erased)/i);
        assert.ok(!out.phases.includes('paused'));
    }
});

test('after a real erase the dialog keeps the terminal receipt and cannot repeat a blocked reload',()=>{
    const out=play('?city=bangkok&rules=career','reset',{choice:'confirm',running:true,denyReload:true,repeatConfirm:true,pagehide:true});
    assert.equal(out.reset.open,true);assert.equal(out.reset.disabled,true);assert.equal(out.reset.hidden,false);
    assert.equal(out.focused,'[data-reset-cancel]');
    assert.equal(out.reset.error,'Game progress was erased. Reload the page to start fresh.');
    assert.equal(out.reloads.length,1);assert.equal(out.suppress,true);
    assert.equal(effects(out).filter(([op,k])=>op==='set'&&k===BKK_C).length,1);
    assert.equal(out.phases.filter(p=>p==='paused').length,1);
    assert.deepEqual(JSON.parse(out.after[BKK_C]).layout,{lines:[],stations:[]});
});

test('an incomplete ordinary reset rollback gives its own cautious warning and preserves a newer sibling',()=>{
    const peer=record(NYC,23,5500);
    const out=play('?city=bangkok&rules=career','reset',{
        choice:'confirm',running:true,fault:{op:'set',key:RUSH},rollbackPeer:{key:NYC,raw:peer},
    });
    assert.equal(out.reset.error,'Reset stopped before all original saves could be restored. Check your saves before trying again.');
    assert.deepEqual(out.after,{...out.prior,[NYC]:peer});
    assert.equal(out.suppress,false);assert.deepEqual(out.reloads,[]);assert.ok(!out.phases.includes('paused'));
});

test('valid Career intent is not silently redirected to Sandbox by an unknown challenge token',{
    skip:!existsSync(new URL('../launch-selection.ts',import.meta.url))&&'strict launch validator is not present in the older source'
},()=>{
    const out=play('?city=new-york&rules=career&challenge=typo','manual');
    assert.equal(out.career,true);
    assert.equal(out.key,NYC_C);
    assert.equal(out.after[NYC],out.prior[NYC]);
    assert.deepEqual(effects(out),[['set',NYC_C]]);
    const bangkok=play('?city=bangkok&rules=career&challenge=typo&continue','migration',{choice:'confirm'});
    assert.equal(bangkok.key,BKK_C);assert.equal(bangkok.importerDisabled,true);
    assert.equal(bangkok.migration,null,'malformed challenge should not expose the earlier-edition Sandbox replacement flow');
    assert.deepEqual(bangkok.after,bangkok.prior);
});

test('Rush opening save records setup capital and 07:00 rather than the mid-run snapshot',{
    skip:!ui.rushSetupOnly&&'setup-only save is not present in the older source'
},()=>{
    const out=play('?city=bangkok&challenge=rush','manual',{liveProgress:{simTime:26000,budget:4028}});
    assert.deepEqual(JSON.parse(out.after[RUSH]).progress,{simTime:25200,budget:stats(4).budget});
    assert.deepEqual(effects(out),[['set',RUSH]]);
    assert.equal(out.after[BKK],out.prior[BKK]);
});

test('Rush manual save accurately says reload restarts the setup at 07:00',{
    skip:!ui.rushSetupOnly&&'setup-only save is not present in the older source'
},()=>{
    const out=play('?city=bangkok&challenge=rush','manual',{liveProgress:{simTime:26000,budget:4028}});
    assert.match(out.status,/07:00/);assert.doesNotMatch(out.status,/clock saved/i);
});


test('whole trip fit uses all active transport and walking legs and changes no city save',{
    skip:!ui.journeyFit&&'whole trip fit is not present in the older source'
},()=>{
    const rail1=[[-73.99,40.74],[-73.98,40.73]],rail2=[[-73.98,40.73],[-73.95,40.72]];
    const origin=[-74.02,40.747],destination=[-73.94,40.71];
    const walk1=[origin,rail1[0]],walk2=[rail2.at(-1),destination];
    const journey={route:{legs:[{coords:rail1},{coords:rail2}]},walkAccess:[{coords:walk1},{coords:walk2}]};
    const args={journey,journeyOrigin:{coordinates:origin},journeyDestination:{coordinates:destination}};
    const street=play('?city=new-york','journey-fit',args);
    assert.deepEqual(street.fits[0].points,[...rail1,...rail2,...walk1,...walk2,origin,destination]);
    assert.equal(street.fits[0].options.retainPadding,false);
    assert.deepEqual(street.access,[]);assert.deepEqual(street.after,street.prior);

    const compact=play('?city=new-york','journey-fit',{...args,phone:true,schematic:true,focusResult:false});
    assert.equal(compact.phases.at(-1),'schematic-focus-journey');
    assert.match(compact.journeyFitStatus,/Not enough map is visible/);
    assert.deepEqual(compact.fits,[]);assert.deepEqual(compact.access,[]);assert.deepEqual(compact.after,compact.prior);

    const empty=play('?city=new-york','journey-fit',{phone:true,schematic:true});
    assert.ok(!empty.phases.includes('schematic-focus-journey'));
    assert.deepEqual(empty.access,[]);assert.deepEqual(empty.after,empty.prior);
});


test('an equal-timestamp foreign write is unmodified by the actual Manual Save handler',()=>{
    const remote=record(NYC,92,1000);
    const out=play('?city=new-york','manual',{attach:remote});
    assert.equal(out.after[NYC],remote);
    assert.deepEqual(effects(out),[]);
    assert.doesNotMatch(out.status,/saved on this device/);
});


test('actual pagehide saves unchanged data, never a same-timestamp different network',()=>{
 const liveProgress={simTime:28800,budget:905.125};
 const saved=play('?city=new-york','pagehide',{liveProgress});
 assert.deepEqual(effects(saved),[['set',NYC]]);
 assert.deepEqual(JSON.parse(saved.after[NYC]).progress,liveProgress);
 const replaced=record(NYC,49,1000);
 const conflict=play('?city=new-york','pagehide',{attach:replaced,liveProgress});
 assert.equal(conflict.after[NYC],replaced);
 assert.deepEqual(effects(conflict),[]);
 assert.match(conflict.status,/save changed in another tab/);
});

test('migration preserves identical-timestamp foreign data before making a backup or reload',()=>{
 const external=record(BKK,91,1000);
 const conflict=play('?city=bangkok&continue','migration',{choice:'confirm',attach:external,pagehide:true});
 assert.equal(conflict.after[BKK],external);
 assert.deepEqual(effects(conflict),[]);
 assert.equal(conflict.after[recoveryKey],undefined);
 assert.equal(conflict.after[MIGRATION_KEY],undefined);
 assert.deepEqual(conflict.reloads,[]);
});

test('successful legacy switch suppresses the old tab pagehide and keeps recovery bytes',()=>{
 const migrated=play('?city=bangkok&continue','migration',{choice:'confirm',pagehide:true});
 assert.equal(migrated.suppress,true);assert.equal(migrated.reloads.length,1);
 assert.deepEqual(JSON.parse(migrated.after[BKK]).progress,{simTime:600,budget:-27.25});
 assert.equal(migrated.after[recoveryKey],migrated.prior[BKK]);
 assert.equal(migrated.after[SECOND_EDITION_KEY],oldEdition);
 assert.equal(effects(migrated).filter(([op,k])=>op==='set'&&k===BKK).length,1);
});

test('Rush conflicted pagehide leaves same-timestamp setup bytes and the first result unchanged',()=>{
 const external=record(RUSH,95,1000);
 const conflict=play('?challenge=rush','pagehide',{attach:external,liveProgress:{simTime:25999,budget:700}});
 assert.equal(conflict.after[RUSH],external);assert.equal(conflict.after[RUSH_BASELINE_KEY],conflict.prior[RUSH_BASELINE_KEY]);
 assert.deepEqual(effects(conflict),[]);assert.match(conflict.status,/save changed in another tab/);
});

test('browser-denied startup keeps existing bytes after permission returns until explicit reload',()=>{
    const out=play('?city=new-york','manual',{
        fault:{op:'get',key:NYC},startupOnly:true,pagehide:true,
        liveProgress:{simTime:25300,budget:-601}
    });
    const startup=out.banners.find(x=>x.id==='metro-save-startup');
    assert.match(startup.message,/Browser storage is blocked.*not balance or time/);
    assert.equal(startup.timeout,0);
    assert.match(out.status,/Save failed.*not balance or time/);
    assert.deepEqual(out.installed,[]);
    assert.deepEqual(effects(out),[]);
    assert.deepEqual(out.after,out.prior);
});

test('earlier edition switch asks before discarding unsaved geometry when no current save exists',()=>{
    const values=defaults();delete values[BKK];
    const unsavedLayout=JSON.parse(record(BKK)).layout;
    const out=play('?city=bangkok&continue','migration',{values,unsavedLayout});
    assert.equal(out.migration.button,'Confirm switch');
    assert.match(out.migration.info,/unsaved work.*Export layout.*unfinished drawings are not included/);
    assert.deepEqual(out.reloads,[]);
    assert.deepEqual(effects(out),[]);
    assert.deepEqual(out.after,out.prior);

    const peer=record(BKK,1,2000);
    const stale=play('?city=bangkok&continue','migration',{values,unsavedLayout,choice:'confirm',attach:peer});
    assert.match(stale.migration.info,/Another tab updated/);
    assert.equal(stale.after[BKK],peer);
    assert.deepEqual(stale.reloads,[]);
    assert.deepEqual(effects(stale),[]);

    const changedLegacy=oldEdition.replace('Synthetic earlier Bangkok','Changed earlier Bangkok');
    const changed=play('?city=bangkok&continue','migration',{values,unsavedLayout,choice:'confirm',legacyAttach:changedLegacy});
    assert.match(changed.migration.info,/earlier network changed/);
    assert.equal(changed.after[SECOND_EDITION_KEY],changedLegacy);
    assert.deepEqual(changed.reloads,[]);
    assert.deepEqual(effects(changed),[]);

    const accepted=play('?city=bangkok&continue','migration',{values,unsavedLayout,choice:'confirm'});
    assert.equal(accepted.reloads.length,1);
    assert.equal(accepted.after[recoveryKey],undefined);
    assert.equal(accepted.after[SECOND_EDITION_KEY],oldEdition);
});

test('Rush reset leaves newer setup and comparison bytes in other tabs untouched',()=>{
    const otherBaseline=JSON.stringify({arrived:256,rail:317,car:171,walk:12});
    const otherSetup=record(RUSH,95,2000);
    for(const [options,key,expected] of [
        [{baselineAttach:otherBaseline},RUSH_BASELINE_KEY,otherBaseline],
        [{attach:otherSetup},RUSH,otherSetup],
    ]){
        // On a baseline-only conflict the current setup remains independently saveable.
        const out=play('?challenge=rush','rush-reset',{...options,pagehide:key===RUSH});
        assert.equal(out.after[key],expected);
        assert.match(out.banners.at(-1).message,/changed in another tab.*Nothing was reset/);
        assert.deepEqual(effects(out),[]);
        assert.deepEqual(out.reloads,[]);
    }
    const unknown=play('?challenge=rush','rush-reset',{
        fault:{op:'get',key:RUSH_BASELINE_KEY},startupOnly:true
    });
    assert.match(unknown.banners.at(-1).message,/Could not check.*Nothing was reset/);
    assert.deepEqual(effects(unknown),[]);
    assert.deepEqual(unknown.reloads,[]);
    assert.deepEqual(unknown.after,unknown.prior);
});

test('an explicit current Rush reset clears its own setup and comparison only',()=>{
    const values=defaults();delete values[RUSH_BASELINE_KEY];
    const out=play('?challenge=rush','rush-reset',{
        values,score:{arrived:234,rail:302,car:185,walk:13,done:true,passed:false},pagehide:true
    });
    assert.deepEqual(effects(out),[['set',RUSH_BASELINE_KEY],['remove',RUSH],['remove',RUSH_BASELINE_KEY]]);
    assert.equal(out.after[RUSH],undefined);
    assert.equal(out.after[RUSH_BASELINE_KEY],undefined);
    assert.equal(out.reloads.length,1);
    for(const k of Object.keys(out.prior).filter(k=>k!==RUSH&&k!==RUSH_BASELINE_KEY))assert.equal(out.after[k],out.prior[k]);
});

test('Rush calls a comparison saved only after a verified local write or reload',()=>{
    const values=defaults();delete values[RUSH_BASELINE_KEY];
    const first={arrived:147,rail:148,car:322,walk:30,done:true,passed:false};
    const next={arrived:440,rail:440,car:30,walk:30,done:true,passed:true};
    const options={values,scores:[first,next]};
    const saved=play('?challenge=rush','rush-compare',options);
    assert.deepEqual(saved.phases.slice(-2),['First run saved for comparison','Compared with saved first run']);
    assert.equal(JSON.parse(saved.after[RUSH_BASELINE_KEY]).arrived,147);
    assert.deepEqual(effects(saved),[['set',RUSH_BASELINE_KEY]]);

    const quota=play('?challenge=rush','rush-compare',{...options,fault:{op:'set',key:RUSH_BASELINE_KEY}});
    assert.deepEqual(quota.phases.slice(-2),['First run kept in this tab','Compared with first run in this tab']);
    assert.equal(quota.after[RUSH_BASELINE_KEY],undefined);

    const peer=JSON.stringify(next);
    const later=play('?challenge=rush','rush-compare',{...options,baselineAttach:peer});
    assert.deepEqual(later.phases.slice(-2),['First run kept in this tab','Compared with first run in this tab']);
    assert.equal(later.after[RUSH_BASELINE_KEY],peer);
    assert.deepEqual(effects(later),[]);

    const reread=play('?challenge=rush','rush-compare',{values:{...values,[RUSH_BASELINE_KEY]:peer},scores:[first]});
    assert.equal(reread.phases.at(-1),'Compared with saved first run');
    assert.equal(reread.after[RUSH_BASELINE_KEY],peer);
    assert.deepEqual(effects(reread),[]);
});

test('closing a genuinely unworked NYC or Bangkok Career opening does not reserve a blank slot',()=>{
    for(const [search,key,other,budget] of [
        ['?city=new-york&map=simple',NYC,NYC_C,5_000_000_000],
        ['?city=new-york&rules=career&map=simple',NYC_C,NYC,3_000_000_000],
        ['?city=bangkok&rules=career&map=simple',BKK_C,BKK,3_000_000_000],
    ]){
        const distinct=record(other),out=play(search,'pagehide',{values:{[other]:distinct}});
        assert.equal(out.key,key);
        assert.equal(out.state.simTime,25200);assert.equal(out.state.budget,budget);
        assert.deepEqual(out.installed,[]);
        assert.deepEqual(effects(out),[]);assert.deepEqual(out.after,out.prior);
        assert.equal(out.after[other],distinct);assert.equal(out.after[key],undefined);
        assert.doesNotMatch(out.status,/saved on this device/);
    }
});

test('Career pagehide preserves advanced empty time, same-clock debit and cleared history in both cities',()=>{
    for(const [city,key] of [['new-york',NYC_C],['bangkok',BKK_C]]){
        for(const spec of [
            {liveProgress:{simTime:25320,budget:3_000_000_000}},
            {liveProgress:{simTime:25200,budget:2_975_000_000}},
            {liveProgress:{simTime:25200,budget:3_000_000_000,careerClock:{at:25200,fleet:[],track:[],stations:8}}},
            {exitRevision:2},
        ]){
            const out=play('?city='+city+'&rules=career&map=simple','pagehide',{values:{},...spec});
            const expected=spec.liveProgress??{simTime:25200,budget:3_000_000_000};
            assert.deepEqual(effects(out),[['set',key]]);
            assert.deepEqual(JSON.parse(out.after[key]).progress,expected);
        }
    }
});

test('covered explicit empty saves, deliberate empty records and failed manual attempts retain guards',()=>{
    for(const [launch,key,budget] of [
        ['?city=new-york&map=simple',NYC,5_000_000_000],
        ['?city=bangkok&rules=career&map=simple',BKK_C,3_000_000_000],
    ]){
        const progress={simTime:25200,budget};
        const empty=JSON.stringify({version:2,savedAt:0,layout:{lines:[],stations:[]},progress});
        const restored=play(launch,'pagehide',{values:{[key]:empty}});
        assert.deepEqual(effects(restored),[['set',key]]);assert.deepEqual(JSON.parse(restored.after[key]).progress,progress);
        const deliberate=play(launch,'manual',{values:{},pagehide:true});
        assert.deepEqual(effects(deliberate),[['set',key],['set',key]]);
        const manualQuota=play(launch,'pagehide',{values:{},setBeforeHide:true,fault:{op:'set',key}});
        assert.deepEqual(effects(manualQuota),[['set',key],['set',key]]);
        assert.deepEqual(JSON.parse(manualQuota.after[key]).progress,progress);
        const peer=record(key,9,1000);
        const edited=play(launch,'pagehide',{values:{},attach:peer,exitRevision:1});
        assert.deepEqual(effects(edited),[]);assert.equal(edited.after[key],peer);
    }
});


test('recovered Bangkok Sandbox pagehide retries committed work before the first tick, including a subsequently cleared site',()=>{
    const sibling=record(NYC),station=JSON.parse(record(BKK)).layout.stations[0];
    for(const [layout,budget,revision] of [
        [{lines:[],stations:[station]},4_975_000_000,1],
        [{lines:[],stations:[]},4_975_000_000,2],
    ]){
        const progress={simTime:0,budget};
        const out=play('?city=bangkok&map=simple','pagehide',{values:{[NYC]:sibling},exitLayout:layout,
            liveProgress:progress,exitRevision:revision,setBeforeHide:true,fault:{op:'set',key:BKK}});
        assert.deepEqual(effects(out),[['set',BKK],['set',BKK]],'failed edit checkpoint, then exactly one guarded exit retry');
        const restored=JSON.parse(out.after[BKK]);
        assert.deepEqual(restored.progress,progress);
        assert.deepEqual(restored.layout.stations.map(s=>s.geometry),layout.stations.map(s=>s.geometry));
        assert.equal(out.after[NYC],sibling);
        assert.deepEqual(out.worker,[],'pagehide does not post simulation or construction commands');
    }
});

test('Bangkok Sandbox opening exit leaves pristine, preview-only, peer-owned, unreadable, or suppressed state untouched',()=>{
    const peer=record(BKK),other=record(NYC);
    const paid={exitRevision:1,liveProgress:{simTime:0,budget:4_975_000_000}};
    for(const spec of [
        {},{unfinished:true},{exitRevision:1},
        {...paid,attach:peer},
        {...paid,startupOnly:true,fault:{op:'get',key:BKK}},
        {...paid,exitSuppressed:true},
    ]){
        const out=play('?city=bangkok&map=simple','pagehide',{values:{[NYC]:other},...spec});
        assert.deepEqual(effects(out),[]);
        assert.equal(out.after[BKK],spec.attach);
        assert.equal(out.after[NYC],other);
        assert.deepEqual(out.worker,[]);
    }
});


test('a completed ordinary reset locks old input and exposes a labelled nonmodal Reload outside both inert surfaces',()=>{
    for(const [route,key] of [['?city=bangkok&rules=career',BKK_C],['?city=new-york',NYC]]){
        for(const closeTerminal of ['escape','external','close']){
            const out=play(route,'reset',{choice:'confirm',running:true,denyReload:true,closeTerminal,retryReload:closeTerminal==='close',keyboard:true,pagehide:true});
            assert.equal(out.reset.open,false);
            assert.equal(out.terminal.hidden,false);
            assert.equal(out.terminal.title,'Game progress was erased.');
            assert.equal(out.terminal.reloadLabel,'Reload Metro Atlas');
            assert.ok(out.terminal.noticeOutside&&out.terminal.dialogOutside&&out.terminal.uiInert&&out.terminal.mapInert);
            assert.equal(out.terminal.focus,closeTerminal!=='external');
            if(closeTerminal==='external')assert.equal(out.focused,'external');
            assert.equal(out.registeredMapInputs,2,'both actual native map registrations');
            assert.deepEqual(out.inputWrites,[],'do not admit old canvas or gameplay, or intercept Enter/Escape/Tab');
            assert.equal(out.reloads.length,closeTerminal==='close'?2:1);
            assert.equal(out.phases.filter(p=>p==='paused').length,1);
            assert.deepEqual(JSON.parse(out.after[key]).layout,{lines:[],stations:[]});
            assert.equal(effects(out).filter(([op,k])=>op==='set'&&k===key).length,1);
        }
    }
});

test('Cancel and a denied reset transaction never create terminal recovery',()=>{
    for(const options of [{choice:'cancel'},{choice:'confirm',fault:{op:'set',key:RUSH}}]){
        const out=play('?city=bangkok&rules=career','reset',{...options,running:true,closeTerminal:'close'});
        assert.equal(out.suppress,false);
        assert.equal(out.terminal,null);
        assert.equal(out.reloads.length,0);
        assert.ok(!out.phases.includes('paused'));
        assert.deepEqual(out.after,out.prior);
    }
});
