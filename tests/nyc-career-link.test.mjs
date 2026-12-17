import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parseLaunchSelection} from '../launch-selection.ts';
import {CITY_SANDBOX_NYC} from '../city-profile.ts';
import {careerSaveKey} from '../career-finance.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const a=app.indexOf('function renderRushEntry('),b=app.indexOf("    uiContainer.dataset.experience='rush';",a);
assert.ok(a>=0&&b>a);
const render=ts.transpile(app.slice(a,b)+'}\nrenderRushEntry();',{target:ts.ScriptTarget.ES2022});
function links(url){
 const u=new URL(url),selection=parseLaunchSelection(u.search);
 const sink=[];
 const context={URL,location:{href:u.href},NYC_MODE:selection.city==='new-york',CAREER_MODE:selection.career,
  RUSH_MODE:false,ARL_MODE:false,document:{createElement:tag=>({tag})},
  constructionPanel:{appendChild:node=>sink.push(node),prepend(){}}};
 vm.runInNewContext(render,context);
 return sink;
}
const saveKey=href=>{
 const launch=parseLaunchSelection(new URL(href).search);
 assert.equal(launch.city,'new-york');
 return launch.career?careerSaveKey(launch.city):CITY_SANDBOX_NYC;
};
test('NYC same-city links go to distinct named saves while retaining the player’s map setting',()=>{
 const origin='https://example.invalid/SUBs/?city=new-york&map=simple&reset=1&challenge=typo';
 const [toCareer]=links(origin);
 assert.equal(toCareer.tag,'a');assert.match(toCareer.textContent,/separate NYC save/);
 const career=new URL(toCareer.href);
 assert.equal(career.pathname,'/SUBs/');assert.equal(career.searchParams.get('map'),'simple');
 assert.equal(career.searchParams.get('rules'),'career');assert.equal(career.searchParams.has('challenge'),false);
 assert.equal(career.searchParams.has('reset'),false);assert.equal(saveKey(career.href),'metro-atlas.new-york.career.v1');
 const [toSandbox]=links(career.href);
 assert.equal(toSandbox.tag,'a');assert.match(toSandbox.textContent,/original NYC save/);
 const sandbox=new URL(toSandbox.href);
 assert.equal(sandbox.searchParams.get('city'),'new-york');assert.equal(sandbox.searchParams.get('map'),'simple');
 assert.equal(sandbox.searchParams.has('rules'),false);assert.equal(saveKey(sandbox.href),'metro-atlas.new-york.sandbox.v1');
});
test('Bangkok already had both mode links and keeps its ARL and Rush choices unchanged',()=>{
 const sandbox='https://example.invalid/SUBs/?city=bangkok&map=simple';
 const start=links(sandbox);
 assert.equal(start.length,3);
 assert.match(start[0].href,/[?&]rules=career/);assert.match(start[0].href,/[?&]map=simple/);
 assert.equal(start[1].href,'?challenge=arl2018');assert.equal(start[2].href,'?challenge=rush&map=simple');
 const [back]=links(start[0].href);
 assert.equal(back.href,sandbox);assert.match(back.textContent,/original save/);
});
