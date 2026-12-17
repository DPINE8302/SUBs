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
