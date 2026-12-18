import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const fixture=fileURLToPath(new URL('./support/starter-save-receipt.mjs',import.meta.url));

for(const city of ['bangkok','new-york'])test(city+' starter reports only observed persistence failures without taking keyboard focus',()=>{
    const proof=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',fixture,root,'?city='+city+'&map=simple']));
    assert.equal(proof.city,city);
    assert.equal(proof.result.length,10);
});

for(const city of ['bangkok','new-york'])for(const career of [false,true]){
    test(city+' '+(career?'Career':'Sandbox')+' distinguishes a tab without an adopted writer from a retryable save',()=>{
        const query='?city='+city+'&map=simple'+(career?'&rules=career':'')+'&fixture=recovered';
        const proof=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',fixture,root,query]));
        assert.equal(proof.city,city);
        assert.deepEqual(proof.result.map(row=>row.mode),city==='bangkok'&&career
            ?['startup-recovered','startup-recovered-existing']:['startup-recovered']);
        assert.ok(proof.result.every(row=>row.writeAttempts===0));
    });
}

for(const variant of ['local','express'])test('Bangkok paid '+variant+' demo exposes one truthful save receipt after Run',()=>{
    const query='?city=bangkok&map=simple&fixture=demo&variant='+variant;
    const proof=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',fixture,root,query]));
    assert.deepEqual(proof.result.map(row=>row.mode),['healthy','persistent','transient','focused','raced','guardless','older-basic','older-detail','older-two','manual-draft','manual-later-peer'].map(label=>'demo-'+label));
});


for(const [city,variant] of [['bangkok','local'],['bangkok','express'],['new-york','local']]){
    test(city+' '+variant+' starter Run parks authored Track without changing the paid save',()=>{
        const query='?city='+city+'&map=simple&fixture=blueprint&variant='+variant;
        const proof=JSON.parse(execFileSync(process.execPath,['--experimental-strip-types',fixture,root,query]));
        assert.deepEqual(proof.result.map(row=>row.mode),['active','parked','refused','cancel',...(city==='bangkok'?['blue']:[])]);
    });
}
