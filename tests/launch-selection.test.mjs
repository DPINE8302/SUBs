import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {BANGKOK_MODE_LINK,parseLaunchSelection} from '../launch-selection.ts';

const URLS=[
    ['?city=bangkok&rules=career&challenge=typo','new-york','bangkok',undefined,true,false],
    ['?city=new-york&rules=career&challenge=','bangkok','new-york',undefined,true,false],
    ['?city=new-york&rules=career&challenge=RUSH','bangkok','new-york',undefined,true,false],
    ['?city=new-york&rules=career&challenge=rush','new-york','bangkok','rush',false,false],
    ['?city=new-york&rules=career&challenge=arl2018','new-york','bangkok','arl2018',false,false],
    ['?city=new-york&rules=career','bangkok','new-york',undefined,true,true],
    ['?city=bangkok&rules=career','new-york','bangkok',undefined,true,true],
    ['?city=new-york&rules=misspelled','bangkok','new-york',undefined,false,true],
    ['?city=misspelled&rules=career','new-york','new-york',undefined,true,false],
    ['?city=misspelled&rules=career&challenge=arl2018','new-york','bangkok','arl2018',false,false],
    ['?challenge=typo','new-york','new-york',undefined,false,false],
];
test('pure launch selector honors only allowed values, first-parameter handling unchanged',()=>{
    for(const [search,fallback,city,challenge,career,rememberCity] of URLS){
        const actual=parseLaunchSelection(search,fallback);
        assert.deepEqual({city:actual.city,challenge:actual.challenge,career:actual.career,rememberCity:actual.rememberCity},
            {city,challenge,career,rememberCity},search);
    }
    assert.equal(parseLaunchSelection('?challenge=arl2018&challenge=rush').challenge,'arl2018','first valid occurrence keeps URLSearchParams behavior');
    assert.equal(parseLaunchSelection('?rules=career&challenge=typo&challenge=rush').career,true,'the primary challenge token is invalid, not an instruction to choose later different mode');
});

const entry=new URL('../scenario-storage.ts',import.meta.url).href;
const resolver=new URL('../launch-selection.ts',import.meta.url).href;
function launch(search,previous='new-york'){
    const snippet=`
      const p=JSON.parse(process.argv[1]),events=[];
      // The pure parser must not read browser state at all, let alone mutate it.
      globalThis.window=new Proxy({}, {get(){throw Error('Pure selector touched browser state');}});
      globalThis.location=new Proxy({}, {get(){throw Error('Pure selector touched location');}});
      const pure=await import(p.resolver);
      pure.parseLaunchSelection(p.search,p.previous);
      const db={getItem(k){events.push(['get',k]);return k==='metro-atlas.last-city'?p.previous:null;},
        setItem(k,v){events.push(['set',k,v]);},
        removeItem(k){events.push(['remove',k]);}};
      globalThis.location={search:p.search};
      globalThis.window={location,localStorage:db};
      const s=await import(p.entry);
      console.log(JSON.stringify({key:s.DRAFT_KEY,city:s.CAREER_CITY,career:s.CAREER_MODE,challenge:s.ACTIVE_CHALLENGE,events}));
    `;
    return JSON.parse(execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',snippet,
        JSON.stringify({entry,resolver,search,previous})],{encoding:'utf8',timeout:5000}));
}
const writes=events=>events.filter(([op])=>op!=='get');

test('unknown and blank challenge links choose explicit Career key without writes during launch',()=>{
    for(const malformed of ['garbled','','%20','ARL2018']){
        const ny=launch('?city=new-york&rules=career&challenge='+malformed);
        assert.equal(ny.key,'metro-atlas.new-york.career.v1');assert.equal(ny.city,'new-york');
        assert.equal(ny.career,true);assert.equal(ny.challenge,undefined);assert.deepEqual(writes(ny.events),[]);
    }
    const b=launch('?city=bangkok&rules=career&challenge=typo');
    assert.equal(b.key,'metro-atlas.bangkok.career.v1');assert.deepEqual(writes(b.events),[]);
});

test('known Bangkok challenges still win over New York Career and leave remembered city alone',()=>{
    for(const [challenge,key] of [['rush','bangkok-transit.rush.v1'],['arl2018','bangkok-transit.arl2018.v1']]){
        const attempt=launch('?city=new-york&rules=career&challenge='+challenge);
        assert.equal(attempt.challenge,challenge);assert.equal(attempt.career,false);
        assert.equal(attempt.city,'bangkok');assert.equal(attempt.key,key);assert.deepEqual(writes(attempt.events),[]);
    }
});

test('explicit ordinary city link remembers only city preference, not any draft',()=>{
    const out=launch('?city=bangkok&rules=career');
    assert.equal(out.key,'metro-atlas.bangkok.career.v1');
    assert.deepEqual(writes(out.events),[['set','metro-atlas.last-city','bangkok']]);
    const old=launch('?city=typo');
    assert.equal(old.key,'metro-atlas.new-york.sandbox.v1');assert.deepEqual(writes(old.events),[]);
});


test('both exact Bangkok mode destinations open their own save without writing another tab’s preference',()=>{
    for(const [suffix,key,career] of [
        ['&rules=career&'+BANGKOK_MODE_LINK+'=career','metro-atlas.bangkok.career.v1',true],
        ['&'+BANGKOK_MODE_LINK+'=sandbox','subway-builder.layout.v1',false],
    ]){
        const out=launch('?city=bangkok&map=simple'+suffix,'new-york');
        assert.equal(out.key,key);assert.equal(out.city,'bangkok');
        assert.equal(out.career,career);assert.deepEqual(writes(out.events),[]);
    }
});

test('ordinary city choices and invalid or foreign mode markers retain normal remember behavior',()=>{
    const pairs=[
        ['bangkok','&'+BANGKOK_MODE_LINK+'=unexpected'],
        ['bangkok','&'+BANGKOK_MODE_LINK+'=career'],
        ['bangkok','&rules=career&'+BANGKOK_MODE_LINK+'=sandbox'],
        ['bangkok','&rules=career&'+BANGKOK_MODE_LINK+'=career&'+BANGKOK_MODE_LINK+'=sandbox'],
        ['bangkok','&city=new-york&'+BANGKOK_MODE_LINK+'=sandbox'],
        ['bangkok','&rules=career&rules=malformed&'+BANGKOK_MODE_LINK+'=career'],
        ['bangkok','&reset=all&'+BANGKOK_MODE_LINK+'=sandbox'],
        ['new-york','&rules=career&'+BANGKOK_MODE_LINK+'=career'],
    ];
    for(const [city,suffix] of pairs){
        const out=launch('?city='+city+suffix);
        assert.equal(out.city,city);
        assert.deepEqual(writes(out.events),[['set','metro-atlas.last-city',city]],suffix);
    }
});
