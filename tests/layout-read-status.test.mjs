import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {MAX_IMPORT_BYTES,normalizeLayout} from '../scenario-storage.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {arlCorridorLayout} from '../arl-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=app.indexOf('let latestImportSelection=0;'),end=app.indexOf('\nfunction loadScenario(',start);
assert.ok(start>0&&end>start);
const source=ts.transpile(app.slice(start,end)+'\nglobalThis.choose=handleImportScenario;', {target:ts.ScriptTarget.ES2022});
const packaged=blueCorridorLayout();
const exported=JSON.stringify(packaged);
const good={text:exported,size:Buffer.byteLength(exported)};

function fixture(mode='sandbox'){
    const clicks=[],pending=[],notes=[],applied=[],reads=[];
    const ctx={MAX_IMPORT_BYTES,normalizeLayout,ARL_MODE:mode==='arl',CAREER_MODE:mode==='career',NYC_MODE:mode==='nyc',suppressSave:false,
        draftStatus:{set textContent(value){notes.push(value);}},
        document:{createElement(tag){assert.equal(tag,'input');return {click(){clicks.push(this);}};}},
        loadScenario(layout){applied.push(layout);},
        FileReader:class{
            readAsText(file){
                reads.push(file);
                pending.push((error)=>{
                    if(error){
                        this.result=null;this.error=new DOMException('Synthetic file became unreadable','NotReadableError');
                        this.onerror?.({target:this,type:'error'});
                    }else{
                        this.result=file.text;this.onload?.({target:this,type:'load'});
                    }
                });
            }
        }};
    vm.runInNewContext(source,ctx);
    const pick=file=>{
        const count=clicks.length;
        ctx.choose();
        if(clicks.length>count)clicks.at(-1).onchange({target:{files:file?[file]:[]}});
    };
    return {pick,notes,pending,applied,reads,clicks};
}

test('an actual file read failure reports through the existing status without importing, and a healthy later pick still loads',()=>{
    assert.match(app,/draftStatus\.setAttribute\('role',\s*'status'\)/);
    const f=fixture();
    f.pick(good);
    assert.deepEqual(f.notes,[]);
    f.pending[0](true);
    assert.deepEqual(f.notes,['Could not read the selected layout file. This file was not imported.']);
    assert.deepEqual(f.applied,[]);
    f.pick(good);f.pending[1](false);
    assert.equal(f.applied.length,1);
    assert.equal(JSON.stringify(f.applied[0]),JSON.stringify(normalizeLayout(JSON.parse(exported))));
});

test('an earlier error cannot overwrite newer success, malformed-file guidance, oversize guidance or a current read failure',()=>{
    for(const next of [good,{text:'{"lines":',size:9},{text:exported,size:MAX_IMPORT_BYTES+1}]){
        const f=fixture();f.pick(good);f.pick(next);
        if(f.pending.length===2)f.pending[1](false);
        const priorNotes=f.notes.slice(),priorApplied=f.applied.slice();
        f.pending[0](true);
        assert.deepEqual(f.notes,priorNotes);assert.deepEqual(f.applied,priorApplied);
    }
    const current=fixture();current.pick(good);current.pick(good);
    current.pending[1](true);
    current.pending[0](true);
    assert.equal(current.notes.length,1);assert.match(current.notes[0],/Could not read/);
});

test('canceling a picker is quiet and does not replace the last selected file, and restricted modes still cannot open it',()=>{
    const f=fixture();
    f.pick(good);f.pick(undefined);
    assert.deepEqual(f.notes,[]);assert.equal(f.pending.length,1);
    f.pending[0](true);assert.match(f.notes.at(-1),/Could not read/);
    const cancel=fixture();cancel.pick(undefined);assert.deepEqual(cancel.reads,[]);assert.deepEqual(cancel.notes,[]);
    for(const mode of ['arl','career','nyc']){
        const restricted=fixture(mode);restricted.pick(good);
        assert.deepEqual(restricted.clicks,[]);assert.deepEqual(restricted.pending,[]);assert.deepEqual(restricted.notes,[]);
    }
});


test('only the newest selected actual layout reaches apply, even when an older valid read finishes last',()=>{
    const newLayout=arlCorridorLayout();
    const newerText=JSON.stringify(newLayout);
    const newer={text:newerText,size:Buffer.byteLength(newerText)};
    assert.notEqual(newer.text,good.text);
    const f=fixture();f.pick(good);f.pick(newer);
    f.pending[1](false);f.pending[0](false);
    assert.equal(f.applied.length,1);
    assert.equal(JSON.stringify(f.applied[0]),JSON.stringify(normalizeLayout(JSON.parse(newerText))));
    assert.deepEqual(f.notes,[]);
    const staleInvalid=fixture();staleInvalid.pick({text:'{"lines":',size:9});staleInvalid.pick(newer);
    staleInvalid.pending[1](false);staleInvalid.pending[0](false);
    assert.equal(staleInvalid.applied.length,1);
    assert.deepEqual(staleInvalid.notes,[]);
});

test('the newest rejected choice suppresses older valid results, while cancel alone does not supersede a read',()=>{
    for(const latest of ['malformed','oversize','read failure']){
        const f=fixture();f.pick(good);
        f.pick(latest==='malformed'?{text:'[]',size:2}:latest==='oversize'?{text:'irrelevant',size:MAX_IMPORT_BYTES+1}:good);
        if(latest!=='oversize')f.pending[1](latest==='read failure');
        const results=f.notes.slice();
        assert.equal(results.length,1);
        f.pending[0](false);
        assert.deepEqual(f.applied,[]);assert.deepEqual(f.notes,results);
    }
    const stillCurrent=fixture();stillCurrent.pick(good);stillCurrent.pick(undefined);stillCurrent.pending[0](false);
    assert.equal(stillCurrent.applied.length,1);assert.deepEqual(stillCurrent.notes,[]);
});
