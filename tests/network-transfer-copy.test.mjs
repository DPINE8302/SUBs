import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Network labels distinct completed rail trips with transfers, not transfer events',()=>{
    const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
    const row=app.match(/<span title="([^"]+)">([^<]+)<\/span><strong data-transfers-delivered>\$\{formatNumber\(transfersDelivered\)\}<\/strong>/);
    assert.ok(row);
    assert.equal(row[1],'Completed rail trips that made at least one transfer.');
    assert.equal(row[2],'Trips with transfers');
});
