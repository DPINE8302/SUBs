import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const raw=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',raw,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const pick=n=>ast.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===n).getText(ast);
const js=ts.transpile(['runManualSave','showBanner','formatLedger'].map(pick).join('\n'),{target:ts.ScriptTarget.ES2022});

function setup(outcome='saved'){
    let active;const timers=[];
    class Element{
        constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.handlers=new Map();this.classList={add(){}};}
        get isConnected(){return this===body||!!this.parent?.isConnected;}
        contains(n){return this===n||this.children.includes(n);}
        append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;}}
        querySelector(tag){return this.children.find(n=>n.tag===tag)??null;}
        setAttribute(k,v){this.attrs[k]=v;}
        addEventListener(name,fn){this.handlers.set(name,fn);}
        removeEventListener(name,fn){if(this.handlers.get(name)===fn)this.handlers.delete(name);}
        remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}}
    }
    const body=new Element('body'),parent=new Element('main'),outside=new Element('button');body.append(parent,outside);active=outside;
    const ctx={uiContainer:parent,document:{body,get activeElement(){return active;},querySelector:()=>({}),createElement:t=>new Element(t),getElementById:id=>parent.children.find(n=>n.id===id)},
        setTimeout:(fn,ms)=>timers.push({fn,ms}),draftStatus:{textContent:'Layout, balance, and clock saved on this device.'},
        storeLayout:()=>outcome,manualSaveMessage:(kind,n,message)=>message??kind,simulationRevision:3,pendingSandboxFare:undefined,simulationWorker:{},CAREER_MODE:false,RUSH_MODE:false,ARL_MODE:false,
        mode:'none',drawingLinePoints:[],blueprintMemory:{summary:null}};
    vm.runInNewContext(js,ctx);
    const save=()=>{ctx.runManualSave();const notice=parent.children.find(n=>n.id==='metro-manual-save');return {notice,dismiss:notice.querySelector('button')};};
    return {save,parent,timers,outside,notice:(...a)=>ctx.showBanner(...a),set active(v){active=v;},get active(){return active;}};
}

test('a current focused manual Dismiss survives expiry unchanged and the receipt is removed only when focus leaves',()=>{
    const f=setup(),{notice,dismiss}=f.save();
    f.active=dismiss;assert.equal(f.timers[0].ms,6000);assert.equal(notice.attrs.role,'status');
    f.timers[0].fn();
    assert.equal(notice.isConnected,true);assert.equal(f.active,dismiss);
    dismiss.handlers.get('blur')();assert.equal(notice.isConnected,true,'a false or early blur event cannot remove active focus');
    f.active=f.outside;dismiss.handlers.get('blur')();
    assert.equal(notice.isConnected,false);assert.equal(f.active,f.outside);assert.equal(dismiss.handlers.has('blur'),false);
});

test('manual success/error still expire unfocused on their original timers; explicit Dismiss needs no blur',()=>{
    for(const [outcome,ms] of [['saved',6000],['unavailable',12000]]){
        const f=setup(outcome),{notice}=f.save();assert.equal(f.timers[0].ms,ms);
        f.timers[0].fn();assert.equal(notice.isConnected,false);assert.equal(f.active,f.outside);
    }
    const focused=setup('unavailable'),{notice,dismiss}=focused.save();focused.active=dismiss;
    focused.timers[0].fn();assert.equal(notice.isConnected,true);dismiss.onclick();assert.equal(notice.isConnected,false);
});

test('an old timer or expired blur can neither remove nor focus a replacement Save receipt',()=>{
    const f=setup(),old=f.save();f.active=old.dismiss;f.timers[0].fn();
    const newer=f.save();f.active=newer.dismiss;
    const oldBlur=old.dismiss.handlers.get('blur');oldBlur();
    assert.equal(old.notice.isConnected,false);assert.equal(newer.notice.isConnected,true);assert.equal(f.active,newer.dismiss);
    const latest=f.save();f.timers[1].fn();assert.equal(latest.notice.isConnected,true,'already replaced timer cannot act on the new receipt');
});

test('nonmanual notices retain their existing timeout even when their dismiss control is focused',()=>{
    const f=setup();f.notice('Existing unrelated notice','different-notice','info-banner',5000);
    const notice=f.parent.children.at(-1);f.active=notice.querySelector('button');f.timers[0].fn();
    assert.equal(notice.isConnected,false);
});
