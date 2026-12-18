import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {manualSaveKey} from '../save-shortcut.ts';
import {loadDraft,readSecondEdition,DRAFT_KEY,MIGRATION_KEY,SECOND_EDITION_KEY,INITIAL_PROGRESS} from '../scenario-storage.ts';
import {INTERVAL_OPTIONS} from '../service-fleet.ts';

const source=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true);
const fn=name=>ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)?.getText(ast);
const keyStart=source.indexOf("    document.addEventListener('keydown', event => {",source.indexOf('renderJourneyPlannerPanel(); // Initial render'));
const keyEnd=source.indexOf('\n    });',keyStart)+'\n    });'.length;
assert.ok(keyStart>=0&&keyEnd>keyStart);
const production=ts.transpile([fn('offerEditionMigration'),fn('renderRushEntry'),source.slice(keyStart,keyEnd),
 'globalThis.setupDisclosure=RUSH_MODE?renderRushEntry:offerEditionMigration;',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function desktop(rush){
    const layout=blueCorridorLayout(),records=new Map(),calls=[],no=()=>{};
    let active,keydown;
    class Element{
        constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.hidden=false;this.open=false;}
        closest(selectors){return selectors.split(',').includes(this.tag)?this:this.parent?.closest(selectors)??null;}
        querySelector(selector){
            const match=this.children.find(child=>child.tag===selector);if(match)return match;
            if(selector.startsWith('[data-rush-'))return new Element(selector==='[data-rush-interval]'?'select':'button');
            return null;
        }
        appendChild(el){this.children.push(el);el.parent=this;}
        setAttribute(){}
        set innerHTML(html){
            this.markup=html;
            const label=html.match(/<summary>([^<]+)<\/summary>/)?.[1];
            if(label){const summary=new Element('summary');summary.textContent=label;this.appendChild(summary);}
            this.appendChild(new Element('button'));this.appendChild(new Element('p'));
        }
        focus(){active=this;}
    }
    const workbench=new Element('section'),canvas=new Element('canvas'),body=new Element('body');
    const doc={body,get activeElement(){return active;},createElement:tag=>new Element(tag),querySelector:()=>null,
        addEventListener(name,handler){if(name==='keydown')keydown=handler;}};
    const wrap=features=>({type:'FeatureCollection',features});
    records.set(SECOND_EDITION_KEY,JSON.stringify({version:2,network:{lines:wrap(layout.lines),stations:wrap(layout.stations)},checkpoint:{elapsed:25200,budget:4e9}}));
    const ctx={Element,URLSearchParams,document:doc,constructionPanel:workbench,uiContainer:new Element('main'),
        draftStatus:{before:card=>workbench.appendChild(card)},rushCard:undefined,
        initializeRushBaseline:no,renderRush:no,formatCurrency:n=>'$'+n,
        localStorage:{getItem:key=>records.get(key)??null,setItem:(key,data)=>records.set(key,data)},
        location:{search:rush?'?challenge=rush&map=simple':'?city=bangkok&map=simple'},manualSaveKey,
        DRAFT_KEY,MIGRATION_KEY,SECOND_EDITION_KEY,INITIAL_PROGRESS,INTERVAL_OPTIONS,loadDraft,readSecondEdition,
        NYC_MODE:false,ARL_MODE:false,CAREER_MODE:false,RUSH_MODE:rush,ordinaryResetComplete:false,suppressSave:false,
        map:{getSource:key=>key==='lines'?{}:null,getCanvas:()=>canvas},
        mapActions:{contains:()=>false},leftPanelContainer:{contains:()=>true},draftOptionsOpen:()=>false,
        leftPanelMode:'construction',panelOpen:true,mode:'draw-track',isPlaying:false,
        drawingLinePoints:[[100.51,13.73],[100.52,13.74]],draftUndo:[[]],draftRedo:[[]],
        handleFinishLineClick(){calls.push('Finish checkout');},
        setMode(mode){ctx.mode=mode;calls.push(mode);},setLeftPanelMode:mode=>{ctx.leftPanelMode=mode;},
        setPlaying(playing){ctx.isPlaying=playing;calls.push(playing?'Run':'Pause');},
    };
    vm.runInNewContext(production,ctx);ctx.setupDisclosure();
    const card=workbench.children[0],summary=card.querySelector('summary'),child=new Element('span');
    summary.appendChild(child);
    function press(target,key,repeat=false){
        target.focus();const e={target,key,repeat,defaultPrevented:false,shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,isTrusted:true,
            preventDefault(){e.defaultPrevented=true;}};
        keydown(e);
        // Model only the native default action, not a browser/device run.
        if(!e.defaultPrevented&&!repeat&&(key==='Enter'||key===' ')&&target.closest('summary'))card.open=!card.open;
        return e.defaultPrevented;
    }
    return {ctx,calls,summary,child,canvas,card,press,records,doc};
}

for(const [rush,label] of [[false,'Continue an earlier network'],[true,'What can I change?']]){
 test(label+' remains a native disclosure even with a ready Track draft',()=>{
    const f=desktop(rush),prior=Array.from(f.records),undo=f.ctx.draftUndo,redo=f.ctx.draftRedo,points=f.ctx.drawingLinePoints;
    assert.equal(f.summary.textContent,label);
    assert.equal(f.press(f.summary,'Enter'),false);assert.equal(f.card.open,true);
    assert.equal(f.press(f.child,'Enter',true),false);assert.equal(f.card.open,true);
    assert.equal(f.press(f.child,'Enter'),false);assert.equal(f.card.open,false);
    assert.equal(f.press(f.summary,' '),false);assert.equal(f.card.open,true);
    assert.deepEqual(f.calls,[]);assert.equal(f.ctx.mode,'draw-track');
    assert.strictEqual(f.ctx.drawingLinePoints,points);assert.strictEqual(f.ctx.draftUndo,undo);assert.strictEqual(f.ctx.draftRedo,redo);
    assert.deepEqual(Array.from(f.records),prior);
    assert.equal(f.press(f.card.querySelector('button'),'Enter'),false);assert.deepEqual(f.calls,[]);
    assert.equal(f.press(f.canvas,'Enter'),true);assert.deepEqual(f.calls,['Finish checkout']);
 });
}
test('the same desktop owner retains existing Escape and S/B/R shortcut behavior',()=>{
 const f=desktop(false);
 assert.equal(f.press(f.summary,'Escape'),true);assert.equal(f.ctx.mode,'none');assert.deepEqual(f.calls,['none']);
 assert.equal(f.press(f.summary,'s'),false);assert.equal(f.ctx.mode,'place-station');
 assert.equal(f.press(f.summary,'b'),false);assert.equal(f.ctx.mode,'draw-track');
 assert.equal(f.press(f.summary,'r'),false);assert.equal(f.ctx.isPlaying,true);
 assert.deepEqual(f.calls,['none','place-station','draw-track','Run']);
});
