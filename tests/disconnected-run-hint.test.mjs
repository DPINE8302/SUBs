import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {connectedTrackCount} from '../first-service.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const begin=source.indexOf('function setPlaying('),end=source.indexOf('// --- ANALYTICS',begin);
assert.ok(begin>=0&&end>begin);
const app=ts.transpile(source.slice(begin,end)+'\nsetPlaying(true);',{target:ts.ScriptTarget.ES2022});
const defaultStarter=source.match(/demoButton\.textContent\s*=\s*'([^']+)'/)?.[1];
assert.equal(defaultStarter,'Play demo route');
const nycStarter=source.match(/if\(NYC_MODE\)\{demoButton.textContent='([^']+)'/)?.[1];
assert.equal(nycStarter,'Build and run the L corridor');

function run({city='bangkok',disabled=false,hidden=false,visibility='visible',stations=0,built=false,scroll=0,challenge=''}={}){
    const network=built?nycCorridorLayout():{stations:Array.from({length:stations},(_,id)=>({geometry:{coordinates:[0,id]}})),lines:[]};
    const panels=[],worker=[],scrolls=[];
    const constructionPanel={scrollTop:scroll,scrollTo(x,y){assert.equal(x,0);this.scrollTop=y;scrolls.push(y);}};
    const modeHint={textContent:'Existing note'};
    const context={RUSH_MODE:challenge==='rush',rushResetErased:false,ARL_MODE:challenge==='arl',NYC_MODE:city==='new-york',CAREER_MODE:false,
        rushState:{done:false},arlState:{done:false},constructionPanel,
        lines:{features:network.lines},stations:{features:network.stations},connectedTrackCount,
        modeHint,demoButton:{hidden,disabled,textContent:city==='new-york'?nycStarter:defaultStarter},
        visibleLayerControl:n=>!n.hidden,getComputedStyle:()=>({visibility}),setLeftPanelMode:m=>panels.push(m),
        simulationWorker:{postMessage:m=>worker.push(m)},isPlaying:false,matchMedia:()=>({matches:false}),
        panelOpen:true,leftPanelMode:'construction',showPanel:()=>{},renderFirstService:()=>{},renderRush:()=>{},renderArl:()=>{},
        playBtn:{style:{}},pauseBtn:{style:{}},
    };
    vm.runInNewContext(app,context);
    return {hint:modeHint.textContent,panels,worker:worker.map(m=>m.type),playing:context.isPlaying,scroll:constructionPanel.scrollTop,scrolls};
}
test('blank offline NYC Run tells the player about existing Stop → Track → Run controls, not a disabled starter',()=>{
    const out=run({city:'new-york',disabled:true});
    assert.match(out.hint,/Use Stop .* Track\. Press Run/);
    assert.doesNotMatch(out.hint,/Play demo route|Build and run the L corridor/);
    assert.deepEqual(out.panels,['construction']);assert.deepEqual(out.worker,[]);
});
test('partial layouts and an off-screen-by-visibility shortcut cannot produce unavailable instructions',()=>{
    const partial=run({stations:2});
    assert.equal(partial.hint,'Use Track to connect two stations, then press Run.');
    const one=run({stations:1,hidden:true});
    assert.match(one.hint,/Use Stop .* Track/);assert.doesNotMatch(one.hint,/demo route/);
    const hidden=run({city:'new-york',visibility:'hidden'});
    assert.doesNotMatch(hidden.hint,/Build and run the L corridor/);
});
test('available blank-city shortcut uses exact NYC label and ordinary connected Run stays untouched',()=>{
    const stock=run({city:'new-york'});
    assert.match(stock.hint,/Or choose Build and run the L corridor\./);
    assert.doesNotMatch(stock.hint,/Play demo route/);
    assert.deepEqual(stock.worker,[]);
    assert.match(run().hint,/Or choose Play demo route\./);
    const live=run({city:'new-york',built:true});
    assert.equal(live.hint,'Existing note');assert.deepEqual(live.panels,[]);assert.equal(live.playing,true);assert.deepEqual(live.worker,['START']);
});

test('only explicitly rejected Run reveals scrolled Build guidance; challenge and connected runs keep position',()=>{
    const rejected=run({city:'new-york',disabled:true,scroll:282});
    assert.deepEqual(rejected.scrolls,[0]);assert.deepEqual(rejected.worker,[]);
    assert.deepEqual(run({scroll:0}).scrolls,[]);
    for(const challenge of ['rush','arl']){
        const challengeRun=run({challenge,scroll:282});
        assert.deepEqual(challengeRun.scrolls,[]);assert.equal(challengeRun.scroll,282);
    }
    const connected=run({city:'new-york',built:true,scroll:282});
    assert.deepEqual(connected.scrolls,[]);assert.deepEqual(connected.worker,['START']);
});
