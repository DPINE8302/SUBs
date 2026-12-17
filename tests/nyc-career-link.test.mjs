import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parseLaunchSelection} from '../launch-selection.ts';
import {CITY_SANDBOX_NYC} from '../city-profile.ts';
import {careerSaveKey,CAREER_RULES} from '../career-finance.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const a=app.indexOf('function renderRushEntry('),b=app.indexOf("    uiContainer.dataset.experience='rush';",a);
assert.ok(a>=0&&b>a);
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const formatters=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&['formatBoardingClock','formatCurrency','formatNumber']
 .includes(s.name?.text)).map(s=>s.getText()).join('\n');
const render=ts.transpile(formatters+'\n'+app.slice(a,b)+'}\nrenderRushEntry();',{target:ts.ScriptTarget.ES2022});
function entry(url,saved){
 const u=new URL(url),selection=parseLaunchSelection(u.search);
 const links=[],notes=[];
 const context={URL,location:{href:u.href},NYC_MODE:selection.city==='new-york',CAREER_MODE:selection.career,
  CAREER_RULES,simulationProgress:saved,RUSH_MODE:false,ARL_MODE:false,document:{createElement:tag=>({tag})},
  constructionPanel:{appendChild:node=>links.push(node),prepend:node=>notes.push(node)}};
 vm.runInNewContext(render,context);
 return {links,notes};
}
const links=url=>entry(url).links;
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


test('NYC Career names the finance rules at entry without promising to reset the current save',()=>{
 const nyc='https://example.invalid/SUBs/?city=new-york&map=simple';
 const fresh=entry(nyc+'&rules=career');
 const resumed=entry(nyc+'&rules=career',{simTime:25992,budget:-2674120.75});
 assert.equal(fresh.notes.length,1);
 assert.equal(fresh.notes[0].tag,'p');
 assert.equal(fresh.notes[0].className,'mode-hint');
 assert.equal(fresh.notes[0].textContent,
  'Career · New games start at 07:00 with $3.00B. Saves keep their balance and clock. Each completed trip earns $1,095 ($3 fare × 365). No subsidies or grants.');
 assert.deepEqual(resumed.notes,fresh.notes);
 assert.deepEqual(resumed.links,fresh.links);
 assert.equal(entry(nyc).notes.length,0,'Sandbox does not inherit Career pricing claims');
 const bkk=entry('https://example.invalid/SUBs/?city=bangkok&rules=career');
 assert.equal(bkk.notes.length,1);
 assert.match(bkk.notes[0].textContent,/Start on the practice route or build your own/);
});
