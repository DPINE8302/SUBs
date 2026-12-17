import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=app.indexOf('    // Scenario Management section'),end=app.indexOf("    window.addEventListener('storage'",start);
assert.ok(start>=0&&end>start);
const ast=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const handle=ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='handleImportScenario')?.getText();
assert.ok(handle);
const js=ts.transpile(handle+'\n'+app.slice(start,end),{target:ts.ScriptTarget.ES2022});
function mounted({arl=false,nyc=false,career=false}={}){
    const buttons=new Map(),inputs=[],noop=()=>{};
    const get=id=>{if(!buttons.has(id))buttons.set(id,{disabled:false});return buttons.get(id);};
    const scenario={markup:'',appendChild:noop,set innerHTML(html){
        this.markup=html;
        const importAttrs=html.match(/<button id="import-btn"([^>]*)>/)[1];
        get('import-btn').disabled=/\bdisabled\b/.test(importAttrs);
        get('import-btn').ariaDescribedBy=importAttrs.match(/aria-describedby="([^"]+)"/)?.[1];
    }};
    const context={
        ARL_MODE:arl,NYC_MODE:nyc,CAREER_MODE:career,suppressSave:false,runManualSave:noop,handleExportScenario:noop,draftStatus:null,
        constructionPanel:{appendChild:noop},
        document:{
            createElement(tag){
                if(tag==='div')return scenario;
                if(tag==='p')return {setAttribute:noop};
                if(tag==='input')return {click(){inputs.push(this);}};
                throw Error('unexpected element '+tag);
            },
            getElementById:get,
            querySelector:s=>get(s.slice(1)),
        },
    };
    vm.runInNewContext(js,context);
    return {scenario,importer:get('import-btn'),save:get('save-now-btn'),exporter:get('export-btn'),inputs};
}
test('historical replay exposes its existing fixed-route import restriction instead of an inert button',()=>{
    const arl=mounted({arl:true});
    arl.importer.onclick(); // Calling the bound handler directly also remains a no-op.
    assert.deepEqual(arl.inputs,[]);
    assert.equal(arl.importer.disabled,true);
    assert.equal(arl.importer.ariaDescribedBy,'historical-import-reason');
    assert.match(arl.scenario.markup,/id="historical-import-reason"[^>]*>Historical replay uses a fixed route; layouts cannot be imported here\./);
    assert.equal(typeof arl.save.onclick,'function');
    assert.equal(typeof arl.exporter.onclick,'function');
});
test('no historical copy or restriction leaks into normal Scenario controls',()=>{
    const sandbox=mounted();
    assert.equal(sandbox.importer.disabled,false);
    sandbox.importer.onclick();
    assert.equal(sandbox.inputs.length,1);
    assert.equal(sandbox.inputs[0].accept,'.json');
    assert.doesNotMatch(sandbox.scenario.markup,/historical-import-reason/);
    const nyc=mounted({nyc:true});
    assert.equal(nyc.importer.disabled,true);
    assert.equal(nyc.importer.title,'Cross-city imports are not supported yet.');
    assert.doesNotMatch(nyc.scenario.markup,/historical-import-reason/);
    const career=mounted({career:true});
    career.importer.onclick();
    assert.deepEqual(career.inputs,[]);
    assert.doesNotMatch(career.scenario.markup,/historical-import-reason/);
});
