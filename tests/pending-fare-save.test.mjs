import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {manualSaveMessage} from '../save-shortcut.ts';
import {fareCents} from '../fare-policy.ts';
import {normalizeProgress} from '../scenario-storage.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const tree=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const fn=n=>tree.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(tree);
const from=app.indexOf(`        const farePicker=container.querySelector<HTMLSelectElement>('[data-fare-policy]');`),fareEnd=app.indexOf('        const picker =',from);
const checkpoint=app.indexOf("        if (type === 'CHECKPOINT') {");
const checkpointEnd=app.indexOf("        } else if(type==='INSPECTOR_TELEMETRY')",checkpoint);
const decl=tree.statements.find(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(tree)==='pendingSandboxFare'));
assert.ok(from>=0&&fareEnd>from&&checkpoint>=0&&checkpointEnd>checkpoint&&decl);
const source=ts.transpile([decl.getText(tree),fn('runManualSave'),fn('formatLedger'),app.slice(from,fareEnd),
    'function receive(type,payload){'+app.slice(checkpoint,checkpointEnd)+'\n}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture({mode='sandbox',NYC_MODE=false,result='saved'}={}){
    const picker={value:'120'},posts=[],writes=[],banners=[],draftStatus={textContent:''};
    const progress={simTime:25452,budget:4_870_000_000.125};
    const ctx={container:{querySelector:()=>picker},drawingLinePoints:[],blueprintMemory:{summary:null},mode,isPlaying:false,
        progress,simulationRevision:7,simulationProgress:progress,draftStatus,NYC_MODE,
        RUSH_MODE:mode==='rush',ARL_MODE:mode==='arl',CAREER_MODE:mode==='career',
        fareCents,normalizeProgress,manualSaveMessage,simulationWorker:{postMessage:m=>posts.push(JSON.parse(JSON.stringify(m)))},invalidateTrip(){},updateProgressDisplay(){},
        storeLayout(){
            if(result==='saved'){writes.push({...ctx.simulationProgress});draftStatus.textContent='Layout, balance, and clock saved on this device.';}
            return result;
        },showBanner:(message,id,kind)=>banners.push({message,id,kind})};
    vm.runInNewContext(source,ctx);
    return {posts,writes,banners,ctx,
        choose(cents){picker.value=String(cents);picker.onchange();},
        ack(cents,revision=ctx.simulationRevision,reason='fare'){ctx.receive('CHECKPOINT',{revision,reason,progress:{...progress,fareCents:cents}});},
        save(){ctx.runManualSave();return banners.at(-1);},
    };
}

for(const NYC_MODE of [false,true])test((NYC_MODE?'New York':'Bangkok')+' explicit Save says which fare was recorded before and after the actual current observation',()=>{
    const f=fixture({NYC_MODE});f.choose(240);
    assert.deepEqual(f.posts,[{type:'SET_FARE',payload:{cents:240}}]);
    const before=f.save();
    assert.equal(before.kind,'info-banner');
    assert.match(before.message,/Saved fare: \$1\.20.*\$2\.40 fare is still pending and was not included/);
    assert.deepEqual(f.writes,[{simTime:25452,budget:4_870_000_000.125}]);
    f.ack(240,6);assert.match(f.save().message,/\$2\.40 fare is still pending/);
    f.ack(240);assert.equal(fareCents(f.writes.at(-1).fareCents),240);
    assert.equal(f.save().message,'Layout, balance, and clock saved on this device.');
});

test('success receipts stay pending through rapid repeated choices, with no contradictory same-fare wording',()=>{
    const f=fixture();for(const cents of [240,60,120])f.choose(cents);
    assert.deepEqual(f.posts.map(m=>m.payload.cents),[240,60,120]);
    assert.match(f.save().message,/Saved fare: \$1\.20\. The latest fare selection is still awaiting confirmation/);
    f.ack(240);assert.match(f.save().message,/Saved fare: \$2\.40.*selected \$1\.20 fare is still pending/);
    f.ack(60);assert.match(f.save().message,/Saved fare: \$0\.60.*selected \$1\.20 fare is still pending/);
    f.ack(120);assert.doesNotMatch(f.save().message,/pending|Saved fare/);
});

test('selection ownership stops across revision and mode boundaries; write failures never imply that a fare or layout was saved',()=>{
    const f=fixture();f.choose(240);f.ctx.simulationRevision++;
    assert.doesNotMatch(f.save().message,/pending|Saved fare/,'an old layout selection is not this revision’s pending state');
    f.choose(60);f.ack(240,7);assert.match(f.save().message,/selected \$0\.60 fare is still pending/);
    f.ack(60,8,'pause');assert.match(f.save().message,/latest fare selection is still awaiting confirmation/);
    f.ack(60,8);assert.doesNotMatch(f.save().message,/pending|Saved fare/);
    for(const mode of ['career','rush','arl']){
        const g=fixture({mode});g.choose(240);
        assert.doesNotMatch(g.save().message,/pending|Saved fare/);
    }
    for(const result of ['updated-elsewhere','unavailable','skipped']){
        const g=fixture({result});g.choose(240);
        assert.equal(g.save().kind,'error-banner');assert.equal(g.writes.length,0);
        assert.doesNotMatch(g.banners.at(-1).message,/pending|Saved fare/);
    }
});
