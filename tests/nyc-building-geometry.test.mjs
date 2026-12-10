import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import manifest from '../assets/cities/NYC/nyc-building-manifest.json' with {type:'json'};
import {selectNycBuildingTiles,getNycBuildingCoverage,decodeNycBuildings,loadNycBuildings} from '../nyc-building-geometry.ts';

const root=new URL('../assets/cities/NYC/',import.meta.url);
const bytes=name=>readFileSync(new URL(name,root));
const pack=name=>JSON.parse(gunzipSync(bytes('nyc-building-'+name+'.json.gz')));
test('NYC tiled official source: snapshot bytes, record counts, coordinate rings and roof coverage',()=>{
    const ids=new Map();let holes=0,placeholders=0;
    for(const t of manifest.tiles) {
        assert.match(t.query,/5zhs-2jue/);
        const b=bytes(t.file);assert.equal(createHash('sha256').update(b).digest('hex'),t.gzipSha256);
        assert.equal(b.length,t.bytes);
        const collection=decodeNycBuildings(pack(t.name));assert.equal(collection.features.length,t.count);
        assert.equal(collection.features.filter(f=>f.properties.heightM!==null).length,t.heights);
        placeholders+=t.omitted;
        for(const f of collection.features){
            const p=f.properties;
            assert.equal(p.minTunnelDepthM,null);assert.equal(p.heightSource,p.heightM===null?'unreported':'nyc-roof');
            assert.ok(p.heightM===null||p.heightM>0);
            if(ids.has(p.id)){assert.deepEqual(ids.get(p.id),p.heightM);}else ids.set(p.id,p.heightM);
            const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
            for(const poly of polygons){
                holes+=poly.length-1;
                for(const r of poly){assert.ok(r.length>=4);assert.deepEqual(r.at(-1),r[0]);assert.ok(r.every(p=>p[0]>-74.1&&p[0]<-73.9&&p[1]>40.66&&p[1]<40.77));}
            }
        }
    }
    assert.equal(ids.size,29632);assert.equal([...ids.values()].filter(h=>h!==null).length,29600);
    assert.ok(holes>0);assert.ok(placeholders>0);
});
test('returns actual position/attributes of source footprints in Financial District, Downtown Brooklyn and Midtown',()=>{
    for(const [tile,xy,raw,feet,groundFt] of [
        ['financial-district',[-74.01317,40.71301],'1114961',1408.377901,5],
        ['downtown-brooklyn',[-73.98238,40.69041],'540645',1035,40],
        ['grand-central',[-73.97855,40.75297],'1284912',1401,60]
    ]){
        const [x,y]=xy,small=[x-.0001,y-.0001,x+.0001,y+.0001];
        const f=decodeNycBuildings(pack(tile),small).features.find(f=>f.id==='nyc-oti-'+raw);
        assert.ok(f);assert.ok(Math.abs(f.properties.heightM-feet*.3048)<=.051);assert.ok(Math.abs(f.properties.groundElevationM-groundFt*.3048)<=.051);
        assert.equal(f.properties.minTunnelDepthM,null);
    }
});
test('blueprint coverage: disjoint surveyed endpoints do not imply the intervening river gap is surveyed',()=>{
    assert.equal(getNycBuildingCoverage([[-74.012,40.706],[-74.006,40.71]]),'inside');
    assert.equal(getNycBuildingCoverage([[-74.010,40.71],[-74.010,40.72]]),'inside'); // touches two adjacent windows
    assert.equal(getNycBuildingCoverage([[-73.982,40.695],[-73.950,40.7055]]),'partial');
    assert.equal(getNycBuildingCoverage([[-74.05,40.733],[-74.04,40.733]]),'outside');
    assert.equal(getNycBuildingCoverage([[0,0],[0,0]]),'unavailable');
    assert.equal(getNycBuildingCoverage([[NaN,0],[0,0]]),'unavailable');
    assert.equal(selectNycBuildingTiles([-74.012,40.707,-74.011,40.708]).map(t=>t.name).join(),'financial-district');
    assert.equal(selectNycBuildingTiles([100,13,101,14]).length,0);
    assert.throws(()=>selectNycBuildingTiles([-73,40,-74,41]));
});
test('browser-style fetch only requests intersecting packs, caches, deduplicates shared objects, and does not silently hide I/O failure',async()=>{
    const old=globalThis.fetch, calls=[];
    let fail=true;
    globalThis.fetch=async url=>{
        const name=new URL(url).pathname.split('/').at(-1);calls.push(name);
        if(fail){fail=false;return new Response(null,{status:503});}
        return new Response(bytes(name));
    };
    try {
        assert.equal((await loadNycBuildings([0,0,1,1])).features.length,0);assert.equal(calls.length,0);
        const box=[-74.012,40.707,-74.011,40.708];
        await assert.rejects(loadNycBuildings(box),/503/);
        const first=await loadNycBuildings(box);assert.ok(first.features.length>0&&first.features.length<673);
        assert.equal(calls.length,2);await loadNycBuildings(box);assert.equal(calls.length,2);
        const all=await loadNycBuildings();assert.equal(all.features.length,29632);
        assert.equal(new Set(all.features.map(f=>f.id)).size,29632);assert.equal(calls.length,8);
    } finally{globalThis.fetch=old;}
});
