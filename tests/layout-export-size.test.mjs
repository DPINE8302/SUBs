import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {MAX_IMPORT_BYTES,normalizeLayout} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const source=ts.createSourceFile('index.tsx',readFileSync(new URL('../index.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const names=['handleExportScenario','handleImportScenario'];
const handlers=source.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name?.text));
assert.equal(handlers.length,2);
const selection=source.statements.find(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(
    declaration=>declaration.name.getText(source)==='latestImportSelection'));
assert.ok(selection);
const js=ts.transpile([selection,...handlers].map(node=>node.getText(source)).join('\n'),{target:ts.ScriptTarget.ES2022});

test('a large UTF-8 layout round-trips through the app export and the unchanged import limit',()=>{
    const routes=89,points=500;
    const layout=normalizeLayout({
        lines:Array.from({length:routes},(_,i)=>({
            type:'Feature',id:i+1,geometry:{type:'LineString',coordinates:Array.from({length:points},(_,j)=>
                [+(100.45000317011+j*0.00009371423).toFixed(10),+(13.7210710013+i*0.00067437681+j*0.00000001309).toFixed(10)])},
            properties:{id:i+1,fleet:i%5+1,interval:360}
        })),
        stations:Array.from({length:1000-routes},(_,i)=>({
            type:'Feature',id:i+1,geometry:{type:'Point',coordinates:[100.45+i*.000031,13.74]},properties:{id:i+1,name:'ก'.repeat(80)}
        }))
    });
    let download='',file,opened,reads=0;
    const ctx={
        lines:{features:layout.lines},stations:{features:layout.stations},ACTIVE_CITY:'bangkok',
        ARL_MODE:false,CAREER_MODE:false,NYC_MODE:false,suppressSave:false,draftStatus:{textContent:''},MAX_IMPORT_BYTES,normalizeLayout,
        loadScenario:value=>{opened=value;},
        FileReader:class{readAsText(value){reads++;this.onload({target:{result:value.text}});}},
        document:{body:{appendChild(){}},getElementById:()=>null,createElement(tag){
            return tag==='a'?
                {setAttribute(k,v){if(k==='href')download=v;},click(){},remove(){}}:
                {click(){this.onchange({target:{files:[file]}});}};
        }},
    };
    vm.createContext(ctx);vm.runInContext(js,ctx);ctx.handleExportScenario();
    const compact=decodeURIComponent(download.slice(download.indexOf(',')+1));
    assert.ok(Buffer.byteLength(compact,'utf8')>compact.length);
    assert.ok(Buffer.byteLength(compact,'utf8')<MAX_IMPORT_BYTES);
    const pretty=JSON.stringify(layout,null,2);
    assert.ok(Buffer.byteLength(pretty,'utf8')>MAX_IMPORT_BYTES);
    file={text:pretty,size:Buffer.byteLength(pretty,'utf8')};
    ctx.handleImportScenario();
    assert.equal(reads,0);
    assert.equal(opened,undefined);
    file={text:compact,size:Buffer.byteLength(compact,'utf8')};
    ctx.handleImportScenario();
    assert.equal(reads,1);
    assert.deepEqual(JSON.parse(JSON.stringify(opened)),layout);
    assert.equal(opened.stations[0].properties.name,'ก'.repeat(80));
});

test('oversized export warns by UTF-8 bytes without changing filename, body or save status',()=>{
    const notice={textContent:''},draftStatus={textContent:'Another tab changed this save.'};
    const downloads=[];
    const ctx={ACTIVE_CITY:'bangkok',lines:{features:[]},stations:{features:[]},draftStatus,TextEncoder,MAX_IMPORT_BYTES,
        document:{body:{appendChild(){}},getElementById:id=>id==='layout-export-notice'?notice:null,
            createElement(){const attrs={};return {
                setAttribute:(key,value)=>{attrs[key]=value;},click:()=>downloads.push({...attrs}),remove(){}
            };}},
    };
    vm.createContext(ctx);vm.runInContext(js,ctx);
    // Exercise exact byte boundaries without percent-encoding length or JSON character count.
    const make=n=>{
        const station={properties:{name:'ก'.repeat(80)}};
        const current=Buffer.byteLength(JSON.stringify({lines:[],stations:[station]}),'utf8');
        station.properties.name+='a'.repeat(n-current);
        return [station];
    };
    for(const bytes of [MAX_IMPORT_BYTES+1,MAX_IMPORT_BYTES,MAX_IMPORT_BYTES+5,350]){
        ctx.stations.features=make(bytes);ctx.handleExportScenario();
        assert.equal(downloads.at(-1).download,'Metro-Atlas-bangkok-scenario.json');
        const saved=decodeURIComponent(downloads.at(-1).href.split(',')[1]);
        assert.equal(Buffer.byteLength(saved,'utf8'),bytes);
        assert.deepEqual(JSON.parse(saved),{lines:[],stations:ctx.stations.features});
        if(bytes>MAX_IMPORT_BYTES)assert.match(notice.textContent,/over.*2 MiB.*keep the download/);
        else assert.equal(notice.textContent,'Layout download requested. This copy includes tracks and stations, not balance or clock.');
        assert.equal(draftStatus.textContent,'Another tab changed this save.');
    }
    assert.equal(downloads.length,4);
});

test('an ordinary export requests the original geometry file without implying a download, save or reload finished',()=>{
    for(const [city,layout] of [['bangkok',blueCorridorLayout()],['new-york',nycCorridorLayout()]]){
        const status={textContent:''},draftStatus={textContent:'Save stopped: this mode’s save changed in another tab.'};
        const active={focus(){assert.fail('export must not move focus');}},attrs={},actions=[];
        const doc={activeElement:active,body:{appendChild(){actions.push('attach');}},getElementById:id=>id==='layout-export-notice'?status:null,
            createElement(tag){assert.equal(tag,'a');return {setAttribute:(key,value)=>{attrs[key]=value;},
                click:()=>actions.push('request'),remove:()=>actions.push('remove')};}};
        const location={href:`http://127.0.0.1/?city=${city}&map=simple`},href=location.href;
        const ctx={ACTIVE_CITY:city,lines:{features:layout.lines},stations:{features:layout.stations},draftStatus,TextEncoder,MAX_IMPORT_BYTES,
            document:doc,location,localStorage:{getItem(){assert.fail('export must not inspect saves');},setItem(){assert.fail('export must not write to saves');}}};
        vm.createContext(ctx);vm.runInContext(js,ctx);ctx.handleExportScenario();
        assert.deepEqual(actions,['attach','request','remove']);
        assert.equal(attrs.download,`Metro-Atlas-${city}-scenario.json`);
        assert.equal(attrs.href,'data:text/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(layout)));
        assert.equal(doc.activeElement,active);assert.equal(location.href,href);
        assert.equal(status.textContent,'Layout download requested. This copy includes tracks and stations, not balance or clock.');
        assert.equal(draftStatus.textContent,'Save stopped: this mode’s save changed in another tab.');
    }
});
