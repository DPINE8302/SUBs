import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {parseLaunchSelection} from '../launch-selection.ts';
import {CAREER_RULES} from '../career-finance.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {RUSH_BUDGET} from '../rush-hour.ts';
import {arlCorridorLayout,ARL_BASE_BUDGET} from '../arl-corridor.ts';

const wp=new URL('../simulation.worker.ts',import.meta.url),src=readFileSync(wp,'utf8'),imports=new Map();
for(const {fileName} of ts.preProcessFile(src).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',wp);
    imports.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const js=ts.transpile(src.replaceAll('import.meta.url',JSON.stringify(wp.href)),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
});
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function commands(fn){
    const block=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===fn)?.body;
    assert.ok(block);
    return ts.transpile(block.statements.map(s=>s.getText()).filter(s=>s.includes('simulationWorker.postMessage(')).join('\n'),{target:ts.ScriptTarget.ES2022});
}
const boot=commands('initSimulationWorker'),prepareRush=commands('prepareRush'),prepareArl=commands('prepareArl');
const EMPTY={stations:[],lines:[]},OPENING=CAREER_RULES.openingTime,CASH=CAREER_RULES.openingDollars;
const usd=value=>Math.round(value*100)/100;
const byMode={
    nyc:['nyc-ground-alternatives.json.gz','nyc-corridor-job-pairs-2024.json.gz'],
    bkk:['bangkok-real-places.json.gz','bangkok-walk.json.gz'],
};

async function runtime(search,{network=EMPTY,progress,packaged=false}={}){
    const mode=parseLaunchSelection(search),nyc=mode.city==='new-york';
    let state=627,callback,ready;
    const demand=new Promise(resolve=>{ready=resolve;});
    const latest=new Map(),math=Object.create(Math),pack=byMode[nyc?'nyc':'bkk'];
    math.random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
    const self={
        postMessage(m){
            latest.set(m.type,structuredClone(m.payload));
            if(m.type==='NYC_DATA_STATE'||m.type==='PLACEMAP_DATA'||
               (m.type==='PLACEMAP_UNAVAILABLE'&&!nyc))ready(m);
        },
        setInterval(f){callback=f;return 1;},
        clearInterval(){callback=undefined;},
    };
    if(packaged)self.fetch=async url=>{
        assert.equal(url.protocol,'file:','only local packaged fixtures');
        assert.ok(pack.includes(url.pathname.split('/').at(-1)),url.pathname);
        return new Response(readFileSync(url));
    };
    vm.runInNewContext(js,{exports:{},require:key=>imports.get(key),self,URL,Math:math,Response,Blob,TextDecoder,DecompressionStream});
    const packets=[];
    const postMessage=m=>{packets.push(m.type);self.onmessage({data:m});};
    const send=(type,payload)=>postMessage({type,payload});
    const simulationWorker={postMessage};
    vm.runInNewContext(boot,{
        NYC_MODE:nyc,CAREER_MODE:mode.career,ACTIVE_CITY:mode.city,
        simulationProgress:{simTime:nyc||mode.career?OPENING:0,budget:mode.career?CASH:5e9},simulationWorker,
    });
    const startup=packets.slice();
    if(progress)send('RESTORE_PROGRESS',progress); // After boot, main() restores the save before loading its network.
    if(mode.challenge){
        vm.runInNewContext(mode.challenge==='rush'?prepareRush:prepareArl,{simulationWorker,simulationProgress:{simTime:OPENING,
            budget:mode.challenge==='rush'?RUSH_BUDGET:ARL_BASE_BUDGET}});
    }
    send('UPDATE_NETWORK',{...network,revision:1,persist:true});
    if(packaged){
        send('GET_DEMAND_GRID');
        const result=await Promise.race([demand,new Promise((_,reject)=>setTimeout(()=>reject(Error('Packaged city data timed out')),10000).unref())]);
        if(nyc)assert.deepEqual({...result.payload},{state:'ready',jobs:124492,extended:false});
        else assert.equal(result.payload.footprints.length,6177);
    }
    return {startup,send,checkpoint:()=>latest.get('CHECKPOINT').progress,
        run(n){for(let i=0;i<n;i++)callback();return latest.get('TICK');}};
}
const NYC='?city=new-york',CAREER='&rules=career',BKK='?city=bangkok';
const debt=-2674120.75;
const netOf=t=>usd(t.fareReceipts-t.operatingSpend);
function checkCareer(t,opening){
    assert.ok(t.careerClock);
    assert.equal(t.fareCents,300);
    assert.equal(t.servicePayments,0);
    assert.equal(t.funding,undefined);
    assert.equal(t.fareReceipts,t.totalRidership*1095);
    assert.equal(usd(t.budget-opening),netOf(t));
}

test('real NYC Career launch sets its economy before the city clock advances; NYC Sandbox retains its rules',async()=>{
    const empty=await runtime(NYC+CAREER);
    assert.deepEqual(empty.startup,['SET_CAREER','SET_CITY']);
    assert.equal(empty.checkpoint().budget,CASH);
    assert.equal(empty.checkpoint().simTime,OPENING);
    empty.send('START');checkCareer(empty.run(1),CASH);
    const network=nycCorridorLayout();
    const opted=await runtime(NYC+CAREER,{network,packaged:true});
    opted.send('START');
    const active=opted.run(300);
    assert.equal(active.simTime,28800);
    assert.equal(active.totalRidership,338);
    assert.equal(usd(active.operatingSpend),137367);
    assert.equal(active.budget,3000232743);
    checkCareer(active,CASH);
    assert.equal(active.nycDemand.mappedAlternatives,true);

    const free=await runtime(NYC,{network,packaged:true});
    assert.deepEqual(free.startup,['SET_CITY','RESTORE_PROGRESS']);
    assert.equal(free.checkpoint().budget,5e9);
    free.send('START');
    const sandbox=free.run(300);
    assert.equal(sandbox.totalRidership,403);
    assert.equal(sandbox.fareCents,120);
    assert.equal(usd(sandbox.fareReceipts),483.60);
    assert.equal(usd(sandbox.servicePayments),967.20);
    assert.equal(sandbox.funding.arrivals,403);
    assert.equal(usd(sandbox.budget),5025000457.32);
    assert.equal(sandbox.careerClock,undefined);
});

test('NYC Career restores legacy bank unchanged and resumes its native unposted accrual without grants',async()=>{
    const network=nycCorridorLayout();
    const legacy={simTime:25992,budget:debt,fareCents:120,funding:{arrivals:200,transfers:0}};
    const old=await runtime(NYC+CAREER,{network,progress:legacy,packaged:true});
    assert.equal(old.checkpoint().budget,debt,'no retroactive adjustment to old NYC Career balances');
    assert.equal(old.checkpoint().simTime,25992);
    assert.deepEqual(old.checkpoint().careerClock,{at:25992,fleet:[],track:[],stations:0});
    assert.equal(old.checkpoint().funding,undefined);
    old.send('START');
    assert.equal(old.run(1).budget,debt,'no charges or rider credit before the next actual posting');
    const newer=old.run(233);
    assert.equal(newer.simTime,28800);
    assert.equal(newer.totalRidership,220);
    assert.equal(usd(newer.operatingSpend),107146.26);
    assert.equal(newer.budget,-2540367.01);
    checkCareer(newer,debt);
    const pastGrant=await runtime(NYC+CAREER,{progress:{simTime:28800,budget:5025000457.32,funding:{arrivals:403,transfers:0}}});
    assert.equal(pastGrant.checkpoint().budget,5025000457.32,'do not claw back past legacy grants or reprice old results');
    assert.equal(pastGrant.checkpoint().simTime,28800);

    const native=await runtime(NYC+CAREER,{network,progress:{simTime:OPENING,budget:debt},packaged:true});
    native.send('START');native.run(66);native.send('PAUSE');
    const save=JSON.parse(JSON.stringify(native.checkpoint()));
    assert.equal(save.simTime,25992);
    assert.ok(save.budget<0);
    assert.ok(save.careerClock.fleet.length>0);
    const reloaded=await runtime(NYC+CAREER,{network,progress:save,packaged:true});
    assert.equal(reloaded.checkpoint().budget,save.budget);
    assert.equal(reloaded.checkpoint().simTime,save.simTime);
    assert.deepEqual(reloaded.checkpoint().careerClock,save.careerClock);
    reloaded.send('START');
    assert.equal(reloaded.run(1).budget,save.budget);
    const quarter=reloaded.run(8);
    assert.equal(quarter.simTime,26100);
    assert.equal(usd(quarter.lineAccounts[1].crew),34218.75,'whole quarter includes accrued trains from before the save');
    checkCareer(quarter,save.budget);
    assert.equal(quarter.budget,-2704082.50);
});

test('Bangkok Career and Sandbox, Rush Hour and Airport Rail Link retain their separate startup contracts',async()=>{
    const career=await runtime(BKK+CAREER,{packaged:true});
    assert.deepEqual(career.startup,['SET_CAREER','SET_CITY']);
    assert.equal(career.checkpoint().budget,3e9);
    assert.equal(career.checkpoint().simTime,OPENING);
    career.send('START');checkCareer(career.run(1),CASH);
    const free=await runtime(BKK,{packaged:true});
    assert.deepEqual(free.startup,['SET_CITY']);
    free.send('START');
    const baseline=free.run(1);
    assert.equal(baseline.simTime,12);
    assert.equal(baseline.budget,5e9);
    assert.equal(baseline.fareCents,120);
    assert.equal(baseline.careerClock,undefined);

    const rush=await runtime(BKK+'&rules=career&challenge=rush',{network:rushStarterLayout()});
    assert.deepEqual(rush.startup,['SET_CITY'],'challenge is selected before applying any Career settings');
    rush.send('START');
    const challenge=rush.run(175);
    assert.equal(challenge.simTime,27300);
    assert.equal(challenge.rush.done,true);
    assert.equal(challenge.rush.rail+challenge.rush.car+challenge.rush.walk,500);
    assert.equal(challenge.careerClock,undefined);
    const rail=await runtime(BKK+'&rules=career&challenge=arl2018',{network:arlCorridorLayout(4,360)});
    assert.deepEqual(rail.startup,['SET_CITY']);
    rail.send('START');
    const history=rail.run(300);
    assert.equal(history.simTime,28800);
    assert.equal(history.arl.released,5647);
    assert.equal(history.careerClock,undefined);
});

const citySource=readFileSync(new URL('../atlas-console.ts',import.meta.url),'utf8');
const pickerStart=citySource.indexOf(" const city=document.createElement('button');");
const pickerEnd=citySource.indexOf(' const dock=parent.querySelector',pickerStart);
assert.ok(pickerStart>=0&&pickerEnd>pickerStart);
const actualCityPicker=ts.transpile(citySource.slice(pickerStart,pickerEnd)+'\nglobalThis.picker={city,dialog};',{target:ts.ScriptTarget.ES2022});
function currentCityPicker(url){
    let address=url,focused;const writes=[],page=new URL(url);
    const mode=parseLaunchSelection(page.search);
    class Element{
        constructor(tag){this.tag=tag;this.attrs={};this.children=[];}
        append(node){this.children.push(node);}
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        querySelector(q){
            if(q==='button')return this.closeControl??=new Element('button');
            if(q==='#ac-city-unfinished')return this.draftNote??=new Element('p');
            return this.rows??=new Element('div');
        }
        focus(){focused=this;}
        showModal(){this.open=true;this.querySelector('button').focus();}
        close(){this.open=false;this.onclose?.();}
    }
    const ctx={title:new Element('title'),icon:()=>'',c:{hasUnfinishedTrack:()=>false},ACTIVE_CITY:mode.city,CITY:{name:mode.city==='bangkok'?'Bangkok':'New York'},
        document:{body:new Element('body'),createElement:tag=>new Element(tag)},
        location:{get href(){return address;},set href(v){address=v;writes.push(['url',v]);},reload(){writes.push(['reload']);}},
        localStorage:{getItem(){return null;},setItem(k,v){writes.push(['store',k,v]);},removeItem(k){writes.push(['remove',k]);}},
        history:{replaceState(...args){writes.push(['replace',...args]);},pushState(...args){writes.push(['push',...args]);}}};
    vm.runInNewContext(actualCityPicker,ctx);
    const {city,dialog}=ctx.picker;city.onclick();
    return {city,dialog,mode,writes,get focused(){return focused;},get url(){return address;},
        current:dialog.rows.children.find(e=>e.attrs['aria-current']==='location'),
        other:dialog.rows.children.find(e=>e.attrs['aria-current']!=='location')};
}

test('the current city button closes the dialog without rebooting live Career, Rush or ARL or losing mapped demand',async()=>{
    const cases=[
      {search:NYC+CAREER+'&map=simple&view=retained',network:nycCorridorLayout(),progress:{simTime:29100,budget:2950000000},packaged:true,key:'nyc'},
      {search:BKK+CAREER+'&bkk-mode=career&map=simple',network:EMPTY,packaged:true,key:'bangkok'},
      {search:'?challenge=rush&map=simple',network:rushStarterLayout(),key:'rush'},
      {search:'?challenge=arl2018&map=simple',network:arlCorridorLayout(4,360),key:'arl'},
    ];
    for(const {search,network,progress,packaged,key} of cases){
        const original='https://example.invalid/SUBs/'+search;
        const game=await runtime(search,{network,progress,packaged});game.send('START');
        const control=await runtime(search,{network,progress,packaged});control.send('START');
        const regular=control.run(2),live=game.run(1),ui=currentCityPicker(original);
        assert.equal(ui.dialog.open,true);assert.equal(ui.focused,ui.dialog.querySelector('button'));
        assert.equal(ui.current.tag,'button');assert.equal(ui.current.type,'button');assert.equal(ui.current.href,undefined);
        assert.match(ui.current.innerHTML,/>Current<\/b>/);
        assert.equal(ui.current.attrs['aria-label'],'Stay in '+(key==='nyc'?'New York':'Bangkok'));
        assert.equal(ui.other.tag,'a');assert.equal(ui.other.href,key==='nyc'?'?city=bangkok':'?city=new-york');
        assert.equal(ui.other.onclick,undefined,'other city still uses its original native link');
        ui.current.focus();ui.current.onclick();
        assert.equal(ui.dialog.open,false);assert.equal(ui.focused,ui.city);
        assert.equal(ui.url,original);assert.deepEqual(ui.writes,[],'no save, preferred city, history or URL mutation');
        assert.deepEqual(parseLaunchSelection(new URL(ui.url).search),ui.mode);
        const still=game.run(1);
        assert.ok(still.simTime>live.simTime,'same worker continues its existing live clock');
        for(const k of ['simTime','budget','fareCents','careerClock','rush','arl','nycDemand']){
            assert.deepEqual(still[k],regular[k],key+' keeps its ordinary live '+k+' after the dialog closes');
        }
        if(key==='nyc'||key==='bangkok'){
            assert.equal(still.fareCents,300);assert.ok(still.careerClock);
            if(key==='nyc')assert.equal(still.nycDemand.mappedAlternatives,true);
        }else{
            assert.equal(still.careerClock,undefined);
            if(key==='rush')assert.ok(still.rush&&!still.rush.done);
            else assert.ok(still.arl&&!still.arl.done);
        }
    }
});

test('Construction shows the active city as a non-navigation label and only links to the other city',()=>{
    const start=app.indexOf('function renderCityLaunch('),end=app.indexOf('function canStartBlueCorridor(',start);
    assert.ok(start>=0&&start<end);
    const source=ts.transpile(app.slice(start,end)+'\nrenderCityLaunch();',{target:ts.ScriptTarget.ES2022});
    for(const [active,other,names] of [['new-york','bangkok',['New York','Bangkok']],['bangkok','new-york',['Bangkok','New York']]]){
        const launch=parseLaunchSelection(`?city=${active}&rules=career&map=simple`);
        let ui='';
        class Element{append(){}}
        const noop=()=>{};
        vm.runInNewContext(source,{ACTIVE_CITY:launch.city,CITY:{name:names[0]},NYC_MODE:active==='new-york',
            document:{createElement:()=>new Element()},constructionPanel:{append:n=>ui=n.innerHTML},
            formatCurrency:String,NYC_CORRIDOR_COST:0,NYC_SIX_COST:0,addNewYorkSix:noop,addNewYorkQ:noop,sixButton:null,qButton:null,demoButton:null});
        const options=ui.match(/<div class="metro-city-links">([\s\S]*?)<\/div>/)?.[1];
        assert.ok(options);
        assert.ok(options.includes(`<span aria-current="location">${names[0]}</span>`));
        assert.deepEqual([...options.matchAll(/<a href="([^\"]+)">([^<]+)<\/a>/g)].map(m=>m.slice(1)),[[`?city=${other}`,names[1]]]);
        assert.equal(parseLaunchSelection(`?city=${other}`).city,other);
        assert.equal(launch.career,true);
    }
});
