import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {test} from 'node:test';import assert from 'node:assert/strict';
const j=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-parkland.json.gz',import.meta.url))));
function inside(q,ring){let hit=false;for(let i=0,k=ring.length-1;i<ring.length;k=i++){const a=ring[i],b=ring[k];
 if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
function park(x,y){const [ox,oy]=j.meta.originE5;const p=[x*1e5-ox,y*1e5-oy];return j.polygons.some(poly=>inside(p,poly[0])&&!poly.slice(1).some(r=>inside(p,r)));}
test('official NYC Parks cartography lands on Union Square, Washington Square and Bryant Park, not mid-river',()=>{
 assert.match(j.meta.dataset,/enfh-gkve/);assert.match(j.meta.rawSha256,/^[a-f0-9]{64}$/);assert.ok(j.meta.records>100);
 assert.ok(park(-73.9906,40.7359));assert.ok(park(-73.9973,40.7309));assert.ok(park(-73.98339,40.75360));assert.equal(park(-73.9699,40.7215),false);
});
