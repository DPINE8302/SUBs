import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Trip time starts before any access walk and ends at the final rail station',()=>{
    const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
    const hud=app.match(/<span id="wait-time-display" title="([^"]+)"><small>([^<]+)<\/small><span class="value">([^<]+)<\/span><\/span>/);
    assert.ok(hud);
    assert.equal(hud[1],'Average time for completed rail trips, from simulated trip start to arrival at the final station. Includes any walk to the first station, but not the final walk.');
    assert.equal(hud[2],'Trip time');
    assert.equal(hud[3],'0s');
});
