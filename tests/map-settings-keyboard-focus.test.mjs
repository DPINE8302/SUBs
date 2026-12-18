import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {pickLayerFocus,visibleLayerControl} from '../layers-focus.ts';
import {BlueprintMemory} from '../blueprint-memory.ts';
import {editTrackDraft} from '../track-blueprint.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const part=(a,b,from=0)=>{
    const i=app.indexOf(a,from),j=app.indexOf(b,i+a.length);
    assert.ok(i>=0&&j>i,a);return app.slice(i,j);
};
const layersAt=app.indexOf("event.key!=='Escape'||!rightPanel.classList.contains('open')");
const layersStart=app.lastIndexOf("document.addEventListener('keydown', event => {",layersAt);
const mainStart=app.indexOf("document.addEventListener('keydown', event => {",app.indexOf('renderJourneyPlannerPanel(); // Initial render'));
assert.ok(layersStart>=0&&mainStart>layersStart);
const settingsCode=ts.transpile([
    pickLayerFocus.toString(),visibleLayerControl.toString(),
    part("async function handleSaveApiConfig(", 'function showAboutPanel('),
    part("function createApiConfigPanel()", 'function createAboutPanel('),
    part("    const settingsBtn = document.createElement('button');",'    mapModeButton=document.createElement'),
    part('    let layerOpener:HTMLButtonElement|undefined;', '    layersTrigger.onclick='),
    app.slice(layersStart,app.indexOf('});',layersAt)+3),
    part("document.addEventListener('keydown', event => {",'\n}\n\nfunction setupMapLayers',mainStart),
    'createApiConfigPanel();globalThis.settingsBtn=settingsBtn;globalThis.toggleLayersForTest=toggleLayer;',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function scene(city,width,{parked=false}={}){
    let focus,afterHide=null,focusHook=null,foreignDialog=false;
    const saved=new Map([['mapStyleUrl','https://fixture.invalid/original'],['mapAccessToken','old-token']]);
    const writes=[],reloads=[],layerCalls=[],worker=[],keydowns=[];
    const layout=city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const first=editTrackDraft([],{kind:'append',point:layout.stations[0].geometry.coordinates});
    const both=editTrackDraft(first,{kind:'append',point:layout.stations[1].geometry.coordinates});
    const draft={points:first,undo:[[]],redo:[both],moveHandle:-1};
    const memory=new BlueprintMemory();
    if(parked)assert.equal(memory.suspend(draft),true);
    const before=JSON.stringify(draft),summary=JSON.stringify(memory.summary);

    class Node {
        constructor(tag){
            this.tag=tag;this.attrs={};this.children=[];this.hidden=false;this.inert=false;this.disabled=false;this.tabIndex=0;
            const classes=new Set();
            this.classList={contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)};
            this.style=new Proxy({}, {set:(obj,k,v)=>{
                obj[k]=v;
                if(k==='display'&&v==='none'&&this.contains(focus)){
                    focus=body;afterHide?.();
                }
                return true;
            }});
        }
        appendChild(n){n.parent=this;this.children.push(n);return n;}
        append(...nodes){nodes.forEach(n=>this.appendChild(n));}
        remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
        get isConnected(){return this===body||!!this.parent?.isConnected;}
        contains(n){return n===this||this.children.some(c=>c.contains(n));}
        byId(id){if(this.id===id)return this;for(const child of this.children){const found=child.byId(id);if(found)return found;}return null;}
        setAttribute(k,v){this.attrs[k]=v;}
        getAttribute(k){return this.attrs[k]??null;}
        closest(selector){
            if(selector==='[hidden],[inert]')return this.hidden||this.inert?this:this.parent?.closest(selector)??null;
            return null;
        }
        matches(selector){return selector===':disabled'&&this.disabled;}
        getClientRects(){return this.isConnected&&this.style.display!=='none'&&this.parent?.style.display!=='none'&&
            !this.closest('[hidden],[inert]')?[{width:width-16,height:44}]:[];}
        focus(opts){
            if(!this.getClientRects().length||this.disabled||this.style.visibility==='hidden')return;
            focus=this;this.focusInfo=opts;focusHook?.(this);
        }
        set innerHTML(text){
            this.markup=text;
            for(const [,tag,attrs] of text.matchAll(/<(input|button|p) ([^>]+)>/g)){
                const id=attrs.match(/\bid="([^"]+)"/)?.[1];if(!id)continue;
                const child=make(tag);child.id=id;child.value='';child.hidden=/\bhidden\b/.test(attrs);child.textContent='';
                const role=attrs.match(/\brole="([^"]+)"/)?.[1];if(role)child.setAttribute('role',role);
                this.appendChild(child);
            }
        }
        querySelector(selector){return selector.startsWith('#')?this.byId(selector.slice(1)):null;}
        querySelectorAll(selector){return selector==='input,button'?this.children.filter(n=>n.tag==='input'||n.tag==='button'):[];}
    }
    class Button extends Node{constructor(){super('button');}}
    const make=tag=>tag==='button'?new Button():new Node(tag);
    const body=make('body'),ui=make('main'),layers=make('section'),header=make('div'),foreign=make('button');
    const layersTrigger=make('button'),compactLayers=make('button'),closeLayers=make('button');
    layersTrigger.id='layers-trigger';compactLayers.id='ap-layers';closeLayers.id='fixture-close-layers';
    const originalSet=layersTrigger.setAttribute.bind(layersTrigger);
    layersTrigger.setAttribute=(k,v)=>{
        originalSet(k,v);
        if(k==='aria-expanded'&&v==='false')layerCalls.push('dismiss');
    };
    body.append(ui,foreign);ui.append(layersTrigger,compactLayers,layers);layers.append(header,closeLayers);
    layers.inert=true;
    const document={body,get activeElement(){return focus??body;},createElement:make,getElementById:id=>body.byId(id),
        addEventListener(type,fn){if(type==='keydown')keydowns.push(fn);},
        querySelector(selector){
            if(!selector.includes('dialog[open]')&&!selector.includes('modal-backdrop'))return null;
            return foreignDialog?foreign:ctx.apiConfigModal?.style.display==='flex'?ctx.apiConfigModal:null;
        }};
    const ctx={document,HTMLButtonElement:Button,Element:Node,apiConfigModal:undefined,headerButtons:header,uiContainer:ui,rightPanel:layers,layersTrigger,closeLayers,
        closeMapLayers:null,matchMedia:()=>({matches:width<=700}),showPanel:()=>{},
        leftPanelContainer:ui,panelOpen:!parked,
        ordinaryResetComplete:false,suppressSave:false,mode:parked?'none':'draw-track',map:{getSource:()=>({})},
        drawingLinePoints:draft.points,draftUndo:draft.undo,draftRedo:draft.redo,blueprintMemory:memory,
        getComputedStyle:node=>({visibility:node.style.visibility??'visible'}),
        localStorage:{getItem:k=>saved.get(k)??null,setItem(k,v){writes.push([k,v]);saved.set(k,v);}},
        manualSaveKey:()=>false,
        dismissInspector:()=>worker.push('inspector'),draftOptionsOpen:()=>!parked,setMode:()=>worker.push('tool'),setPlaying:()=>worker.push('play'),
        reloadMap:(...args)=>reloads.push(args)};
    vm.runInNewContext(settingsCode,ctx);
    const layersOpener=width<=700?compactLayers:layersTrigger;
    layersOpener.focus();ctx.toggleLayersForTest(layersOpener);
    assert.ok(layers.classList.contains('open'));assert.strictEqual(focus,closeLayers);
    const modal=ctx.apiConfigModal,opener=ctx.settingsBtn,url=body.byId('style-url-input'),token=body.byId('access-token-input'),
        cancel=body.byId('cancel-api-config'),save=body.byId('save-api-config');
    assert.ok([url,token,cancel,save].every(Boolean));
    assert.equal(opener.id,'map-source-settings');assert.equal(opener.textContent,'Settings');
    const click=(n,props={})=>n.onclick({currentTarget:n,target:n,isTrusted:true,detail:0,...props});
    const key=(k,props={})=>{
        let stopped=false;
        const target=focus;
        const event={key:k,isTrusted:true,currentTarget:modal,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},
            stopPropagation(){stopped=true;},...props};
        if(modal.contains(target)&&modal.style.display==='flex')modal.onkeydown(event);
        if(!stopped)for(const handler of keydowns){handler(event);if(stopped)break;}
        return event.defaultPrevented;
    };
    return {ctx,modal,opener,url,token,cancel,save,foreign,body,click,key,writes,reloads,layerCalls,worker,layersOpener,layersTrigger,layers,
        get focus(){return focus;},get layersOpen(){return layers.classList.contains('open');},
        replaceOpener(){
            opener.remove();const successor=make('button');successor.id=opener.id;header.append(successor);return successor;
        },
        afterHide(fn){afterHide=fn;},onFocus(fn){focusHook=fn;},foreignDialog(value){foreignDialog=value;},
        assertDraft(){assert.equal(JSON.stringify(draft),before);assert.equal(JSON.stringify(memory.summary),summary);}};
}

for(const city of ['bangkok','new-york'])test(city+' actual compact Settings keyboard open, Tab boundaries, Escape and Cancel preserve pending Track history',()=>{
    for(const [width,parked] of [[390,true],[768,false]]){
        const f=scene(city,width,{parked});
        f.opener.focus();f.click(f.opener);
        assert.equal(f.modal.style.display,'flex');
        assert.strictEqual(f.focus,f.url);assert.deepEqual({...f.url.focusInfo},{preventScroll:true});
        assert.equal(f.modal.getAttribute('role'),'dialog');
        assert.match(f.modal.markup,/<h3 id="map-source-settings-title">Map source settings<\/h3>/);
        assert.equal(f.modal.getAttribute('aria-labelledby'),'map-source-settings-title');
        assert.equal(f.key('Tab',{shiftKey:true}),true);assert.strictEqual(f.focus,f.save);
        assert.equal(f.key('Tab'),true);assert.strictEqual(f.focus,f.url);
        f.token.focus();assert.equal(f.key('Tab'),false);assert.strictEqual(f.focus,f.token);
        f.cancel.focus();assert.equal(f.key('Tab',{shiftKey:true}),false);assert.strictEqual(f.focus,f.cancel);
        f.url.focus();f.url.value='https://fixture.invalid/unsubmitted';
        assert.equal(f.key('Escape',{isComposing:true}),false);assert.equal(f.modal.style.display,'flex');
        assert.equal(f.key('Escape'),true);assert.strictEqual(f.focus,f.opener);assert.equal(f.modal.style.display,'none');
        assert.deepEqual(f.layerCalls,[]);assert.ok(f.layersOpen);
        assert.deepEqual([f.writes,f.reloads,f.worker],[[],[],[]]);f.assertDraft();
        f.click(f.opener);
        assert.equal(f.url.value,'https://fixture.invalid/original');
        f.cancel.focus();f.click(f.cancel);assert.strictEqual(f.focus,f.opener);
        assert.equal(f.modal.style.display,'none');f.assertDraft();
        assert.equal(f.key('Escape'),true);assert.deepEqual(f.layerCalls,['dismiss']);
    }
});

test('only a current visible trusted keyboard Settings opener owns return; pointer and Save keep existing effects',async()=>{
    for(const variant of ['pointer','untrusted','foreign','hidden','wrong opener','blocked by dialog','late foreign on focus','late foreign on close','retired']){
        const f=scene('bangkok',390,{parked:true});
        f.opener.focus();
        if(variant==='foreign')f.foreign.focus();
        if(variant==='hidden')f.opener.hidden=true;
        if(variant==='blocked by dialog')f.foreignDialog(true);
        if(variant==='late foreign on focus')f.onFocus(n=>{if(n===f.url)f.foreign.focus();});
        f.click(f.opener,{detail:variant==='pointer'?1:0,isTrusted:variant!=='untrusted',currentTarget:variant==='wrong opener'?f.foreign:f.opener});
        assert.equal(f.modal.style.display,'flex');
        const eligible=variant==='late foreign on close'||variant==='retired';
        assert.equal(f.focus===f.url,eligible,variant);
        if(variant==='late foreign on close')f.afterHide(()=>f.foreign.focus());
        if(variant==='retired')f.replaceOpener();
        f.cancel.focus();f.click(f.cancel);
        assert.equal(f.modal.style.display,'none');
        assert.strictEqual(f.focus,variant==='late foreign on close'?f.foreign:f.body,variant);
        assert.deepEqual([f.writes,f.reloads,f.worker],[[],[],[]],variant);f.assertDraft();
    }

    const f=scene('new-york',390,{parked:true});
    f.opener.focus();f.click(f.opener);f.url.value=' https://fixture.invalid/saved ';f.token.value=' new-token ';
    f.save.focus();await f.click(f.save);
    assert.equal(f.modal.style.display,'none');assert.strictEqual(f.focus,f.opener);
    assert.deepEqual(f.writes,[['mapStyleUrl','https://fixture.invalid/saved'],['mapAccessToken','new-token']]);
    assert.deepEqual(f.reloads,[[undefined,false,'settings',true]]);
    assert.deepEqual(f.worker,[]);f.assertDraft();
    f.click(f.opener,{detail:1});assert.strictEqual(f.focus,f.opener);
    f.modal.onclick({target:f.modal});assert.equal(f.modal.style.display,'none');
    assert.equal(f.writes.length,2);assert.equal(f.reloads.length,1);f.assertDraft();
});

for(const city of ['bangkok','new-york'])test(city+' actual Settings write refusal shows an honest local error and preserves input/focus for retry',async()=>{
    for(const [width,parked,failedKey] of [[390,true,'mapStyleUrl'],[768,false,'mapAccessToken']]){
        const f=scene(city,width,{parked});
        f.opener.focus();f.click(f.opener);
        const status=f.modal.querySelector('#map-settings-save-status');
        assert.ok(status&&status.hidden);assert.equal(status.getAttribute('role'),'alert');
        const prefs=f.ctx.localStorage,oldWrite=prefs.setItem,attempts=[];
        let deny=true;
        prefs.setItem=(key,value)=>{attempts.push(key);if(deny&&key===failedKey)throw new DOMException('fixture denied','QuotaExceededError');oldWrite(key,value);};
        f.url.value=' https://fixture.invalid/next ';f.token.value=' fixture-new-token ';
        f.save.focus();await f.click(f.save);
        assert.strictEqual(f.focus,f.save);assert.equal(f.modal.style.display,'flex');
        assert.equal(f.url.value,' https://fixture.invalid/next ');assert.equal(f.token.value,' fixture-new-token ');
        assert.equal(status.hidden,false);
        assert.equal(status.textContent,'Couldn’t save all map settings. The current map was not reloaded.');
        assert.doesNotMatch(status.textContent,/fixture|QuotaExceededError/);
        assert.deepEqual(f.reloads,[]);
        assert.equal(prefs.getItem('mapAccessToken'),'old-token');
        assert.equal(prefs.getItem('mapStyleUrl'),failedKey==='mapStyleUrl'?'https://fixture.invalid/original':'https://fixture.invalid/next');
        assert.deepEqual(attempts,failedKey==='mapStyleUrl'?['mapStyleUrl']:['mapStyleUrl','mapAccessToken']);
        assert.equal(f.writes.length,failedKey==='mapStyleUrl'?0:1);
        assert.deepEqual(f.worker,[]);f.assertDraft();

        deny=false;attempts.length=0;
        await f.click(f.save);
        assert.deepEqual(attempts,['mapStyleUrl','mapAccessToken']);
        assert.deepEqual(f.reloads,[[undefined,false,'settings',true]]);
        assert.equal(f.modal.style.display,'none');assert.strictEqual(f.focus,f.opener);
        assert.equal(status.hidden,true);assert.equal(status.textContent,'');
        assert.equal(prefs.getItem('mapStyleUrl'),'https://fixture.invalid/next');
        assert.equal(prefs.getItem('mapAccessToken'),'fixture-new-token');
        assert.deepEqual(f.worker,[]);f.assertDraft();

        // Cancel after another failure clears only the modal's notice, never writing or rolling back anything.
        f.click(f.opener);deny=true;
        f.url.value=' https://fixture.invalid/another ';f.token.value=' fixture-another-token ';
        f.save.focus();await f.click(f.save);assert.equal(status.hidden,false);
        const writesBefore=JSON.stringify(f.writes);
        f.cancel.focus();f.click(f.cancel);
        assert.equal(JSON.stringify(f.writes),writesBefore);
        assert.equal(status.hidden,true);assert.equal(status.textContent,'');
        assert.equal(f.reloads.length,1);
        f.click(f.opener);assert.equal(f.modal.style.display,'flex');assert.equal(status.hidden,true);
        f.assertDraft();
    }
});


for(const city of ['bangkok','new-york'])test(city+' held Escape cannot close Map layers after dismissing one dialog; a fresh Escape can',()=>{
    for(const [width,parked] of [[390,true],[768,false]]){
        for(const origin of ['keyboard','pointer-input','pointer-behind','native-dialog boundary']){
            const label=city+' '+width+' '+origin,f=scene(city,width,{parked});
            if(origin==='native-dialog boundary'){
                // Let a real open <dialog> own the first Escape. Its browser default close is modeled, not asserted.
                f.foreign.focus();f.foreignDialog(true);
                assert.equal(f.key('Escape',{repeat:false}),false,label);
                assert.ok(f.layersOpen,label);f.foreignDialog(false);
            }else{
                f.opener.focus();f.click(f.opener,{detail:origin==='keyboard'?0:1});
                if(origin==='pointer-behind'){
                    assert.strictEqual(f.focus,f.opener,label);
                    assert.equal(f.key('Escape',{repeat:false}),false,label);
                    assert.equal(f.modal.style.display,'flex',label);
                }
                f.token.focus();
                assert.equal(f.key('Escape',{repeat:false}),true,label);
                assert.strictEqual(f.focus,origin==='keyboard'?f.opener:f.body,label);
            }
            assert.equal(f.modal.style.display,'none',label);assert.ok(f.layersOpen,label);
            assert.equal(f.layersTrigger.getAttribute('aria-expanded'),'true',label);
            const active=f.focus;
            for(let i=0;i<4;i++){
                assert.equal(f.key('Escape',{repeat:true}),true,label);
                assert.equal(f.layers.inert,false,label);assert.ok(f.layersOpen,label);
                assert.strictEqual(f.focus,active,label);
            }
            assert.deepEqual(f.layerCalls,[],label);
            assert.equal(f.key('Escape',{repeat:false}),true,label);
            assert.equal(f.layers.inert,true,label);assert.equal(f.layersOpen,false,label);
            assert.equal(f.layersTrigger.getAttribute('aria-expanded'),'false',label);
            assert.strictEqual(f.focus,f.layersOpener,label);
            assert.deepEqual({...f.focus.focusInfo},{preventScroll:true},label);
            assert.deepEqual(f.layerCalls,['dismiss'],label);
            // Main app already ignores repeated shortcuts after Layers is gone.
            assert.equal(f.key('Escape',{repeat:true}),false,label);
            assert.deepEqual([f.writes,f.reloads,f.worker],[[],[],[]],label);f.assertDraft();
        }
    }
});
