import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=source('index.tsx'),consoleApp=source('atlas-console.ts');
const finder=source('station-finder.ts').replace(/export (?=(?:type|function) )/g,'');
const from=consoleApp.indexOf(" const city=document.createElement('button');"),end=consoleApp.indexOf(' const dock=',from);
assert.ok(from>=0&&end>from);
const canOpen=app.match(/canOpen:(\(\)=>[^,]+),\s*cancel:/)?.[1];assert.ok(canOpen);
const appAst=ts.createSourceFile('index.tsx',app,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
const resetBindings=['addProgressReset','openRushReset'].map(name=>
    appAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name).getText(appAst)).join('\n');
const compiled=ts.transpile(finder+'\n'+resetBindings+'\n'+consoleApp.slice(from,end)+`\nglobalThis.cityDialog=dialog;createStationFinder({host,stations:()=>[],canOpen:${canOpen},select:pick});`,{target:ts.ScriptTarget.ES2022});

function fixture({styleModalOpen=false,rushMode=false,ordinaryResetComplete=false,careerTrackNote=false}={}){
    let active,unfinished=false,currentTrackNote='',showCareerTrackNote;const keys=[],modals=[],menu=[],store=[];
    class Element{
        constructor(tag){this.tag=tag;this.children=[];this.nodes=new Map;this.dataset={};this.attrs={};}
        setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];}
        append(n){this.children.push(n);}insertBefore(n){this.append(n);}replaceChildren(){this.children=[];}
        focus(){active=this;}scrollIntoView(){}
        after(node){this.next=node;}before(node){this.previous=node;}
        remove(){const i=modals.indexOf(this);if(i>=0)modals.splice(i,1);}
        querySelector(q){if(!this.nodes.has(q)){const node=new Element(q);if(q[0]==='#')node.id=q.slice(1);if(q==='#ac-city-unfinished')node.hidden=true;this.nodes.set(q,node);}return this.nodes.get(q);}
        showModal(){this.open=true;this.previous=active;this.querySelector('button').focus();}
        close(){this.open=false;active=this.previous;this.onclose?.();}
    }
    const body=new Element('body');body.append=n=>modals.push(n);
    const doc={body,get activeElement(){return active;},getElementById:id=>modals.find(d=>d.id===id)??null,createElement:tag=>new Element(tag),addEventListener:(event,fn)=>keys.push([event,fn]),
        querySelector(selector){
            if(selector==='dialog.ac-city-dialog[open]')return modals.find(d=>d.open&&d.className==='ac-city-dialog')??null;
            if(selector==='dialog.sandbox-save-dialog[open]')return modals.find(d=>d.open&&d.className==='sandbox-save-dialog')??null;
            return styleModalOpen?{}:null;
        }};
    const ctx={document:doc,URL,location:{href:'http://127.0.0.1/?map=simple'},RUSH_MODE:rushMode,ordinaryResetComplete,
        DRAFT_KEY:rushMode?'fixture-rush':'fixture-ordinary',RUSH_DRAFT_KEY:'fixture-rush',suppressSave:false,rushResetErased:false,
        rushBaselineObserved:null,draftWriteGuard:undefined,RUSH_BUDGET:72e6,formatCurrency:()=>'$72.0M',draftStatus:new Element('status'),
        title:{append:n=>menu.push(n)},navigator:{platform:'Fixture'},host:new Element('header'),icon:()=>'',
        ACTIVE_CITY:'new-york',CITY:{name:'New York'},mode:'none',map:{getSource:()=>true},c:{hasUnfinishedTrack:()=>unfinished,attachCareerTrackSaveNote:careerTrackNote?render=>{showCareerTrackNote=render;return ()=>render(currentTrackNote);}:undefined},
        localStorage:{getItem:k=>{store.push(k);return null;},setItem:()=>assert.fail('no save or preference writes')},
        pick:()=>assert.fail('Ctrl+K cannot select a station without additional input')};
    vm.runInNewContext(compiled,ctx);
    assert.equal(modals.length,2);const [city,finder]=modals;
    const openCity=()=>{menu[0].focus();menu[0].onclick();assert.equal(city.open,true);};
    const press=(flags={})=>{
        const e={key:'k',ctrlKey:true,metaKey:false,repeat:false,shiftKey:false,altKey:false,defaultPrevented:false,
            preventDefault(){this.defaultPrevented=true;},...flags};
        for(const [,cb] of keys)cb(e);
        return e;
    };
    function openReset(){
        if(rushMode)ctx.openRushReset();
        else{ctx.addProgressReset();ctx.draftStatus.next.children[0].onclick();}
        return modals.find(d=>d.open&&d.className==='sandbox-save-dialog');
    }
    return {city,finder,openCity,openReset,press,opener:menu[0],store,setUnfinished(value){unfinished=value;},setCareerTrackNote(text){currentTrackNote=text;showCareerTrackNote?.(text);},get active(){return active;}};
}

for(const flags of [{},{ctrlKey:false,metaKey:true}])test('Finder shortcut does not stack over the already open native City dialog',()=>{
    const f=fixture();f.openCity();const owner=f.active;
    assert.equal(owner,f.city.querySelector('button'));
    assert.equal(f.press(flags).defaultPrevented,false);
    assert.equal(f.active,owner);assert.equal(Boolean(f.finder.open),false);assert.equal(f.city.open,true);
    f.city.close();assert.equal(f.active,f.opener);
    assert.equal(f.press(flags).defaultPrevented,true);
    assert.equal(f.finder.open,true);assert.equal(f.active,f.finder.querySelector('input'));assert.deepEqual(f.store,[]);
    assert.equal(f.press(flags).defaultPrevented,true,'same Finder shortcut still refocuses the existing Finder');
});

test('ordinary Finder keyboard permission is unchanged and continues to respect the existing style-modal guard',()=>{
    const normal=fixture();assert.equal(normal.press({shiftKey:true}).defaultPrevented,false);assert.equal(Boolean(normal.finder.open),false);
    assert.equal(normal.press().defaultPrevented,true);assert.equal(normal.finder.open,true);
    const modal=fixture({styleModalOpen:true});assert.equal(modal.press().defaultPrevented,false);assert.equal(Boolean(modal.finder.open),false);
});


test('both existing Reset confirmations retain Cancel focus on Ctrl/Cmd+K without intercepting the shortcut',()=>{
    for(const rushMode of [false,true]){
        for(const flags of [{},{ctrlKey:false,metaKey:true}]){
            const f=fixture({rushMode}),reset=f.openReset();
            assert.ok(reset?.open);
            const cancel=reset.querySelector('[data-reset-cancel]');
            assert.equal(f.active,cancel);
            assert.equal(f.press(flags).defaultPrevented,false);
            assert.equal(f.active,cancel);assert.equal(Boolean(f.finder.open),false);assert.equal(reset.open,true);
            cancel.onclick();assert.equal(reset.open,false);
            assert.equal(f.press(flags).defaultPrevented,true);
            assert.equal(f.finder.open,true);assert.equal(f.active,f.finder.querySelector('input'));
            assert.deepEqual(f.store,[]);
        }
    }
});


test('the terminal ordinary reset owner leaves Ctrl/Cmd+K native and cannot open Finder even after the dialog is closed',()=>{
    for(const flags of [{},{ctrlKey:false,metaKey:true}]){
        const f=fixture({ordinaryResetComplete:true});
        assert.equal(f.press(flags).defaultPrevented,false);
        assert.equal(Boolean(f.finder.open),false);
        assert.deepEqual(f.store,[]);
    }
});

test('City describes current local Career Track separately from an unfinished drawing and updates without taking focus',()=>{
    const f=fixture({careerTrackNote:true});
    f.setUnfinished(true);
    f.setCareerTrackNote('Track built in this tab hasn’t been saved. Export layout copies tracks and stations, but can’t restore Career progress.');
    f.openCity();
    const note=f.city.querySelector('.ac-cities').previous,active=f.active;
    const otherCity=f.city.querySelector('.ac-cities').children.find(node=>node.tag==='a');
    assert.equal(otherCity.href,'?city=bangkok');
    assert.equal(otherCity.onclick,undefined);
    assert.equal(note.hidden,false);
    assert.equal(f.city.attrs['aria-describedby'],'ac-city-unfinished ac-city-career-track-save');
    assert.match(note.textContent,/can’t restore Career progress/);
    f.setCareerTrackNote('');
    assert.equal(note.hidden,true);assert.equal(f.city.attrs['aria-describedby'],'ac-city-unfinished');
    assert.equal(f.active,active);
    f.city.close();assert.equal(f.active,f.opener);
    f.setUnfinished(false);f.openCity();assert.equal(f.city.attrs['aria-describedby'],undefined);
    assert.equal(f.city.querySelector('.ac-cities').children.find(node=>node.tag==='a'),otherCity);
    assert.deepEqual(f.store,[]);
});
