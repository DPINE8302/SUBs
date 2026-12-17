import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const intro=read('first-dispatch.ts').replace(/^import .*$/gm,'').replace('export function installFirstDispatch','function installFirstDispatch');
const main=read('index.tsx');
const layerVisibility=read('layers-focus.ts').replace(/export (?=(function|const) )/g,'');
const file=ts.createSourceFile('index.tsx',main,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const get=name=>file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)?.getText(file);
assert.ok(get('setMode')&&get('dispatchAction'));
const markup=intro.match(/intro\.innerHTML=`([^]*?)`;/)?.[1]??'';
for(const key of ['data-dismiss','data-commission','data-manual','data-briefing','data-dispatch','data-dispatch-title','data-next','data-inspect'])assert.ok(markup.includes(key));
function simulate(path,{focusInside=true,detail=0,refused=false,hiddenStop=false,disabledStop=false,unpressedStop=false,movedFocus=false}={}){
    const focusLog=[],focusOptions=[],work=[];
    const observer=[];
    let active=null;
    let body;
    class Node {
        constructor(name){this.name=name;this.attrs={};this.children=new Map();this.dataset={};this.style={};this.textContent='';this.classList={toggle(){},contains(){return false;}};this.disabled=false;}
        set hidden(flag){this._hidden=flag;if(flag&&this.contains(active))active=body;}
        get hidden(){return this._hidden??false;}
        contains(node){return node===this||[...this.children.values()].some(c=>c.contains(node));}
        get visible(){return !this.hidden&&(!this.parent||this.parent.visible);}
        get isConnected(){return true;}
        focus(options){if(this.visible&&!this.disabled){active=this;focusLog.push(this.name);focusOptions.push(options??null);}}
        getClientRects(){return this.visible?[{}]:[];}
        closest(){return this.visible?null:this;}
        getAttribute(key){return this.attrs[key]??null;}
        setAttribute(k,v){this.attrs[k]=v;}
        append(node,key){node.parent=this;this.children.set(key??node.name,node);}
        querySelector(key){return this.children.get(key)??[...this.children.values()].map(n=>n.querySelector(key)).find(Boolean)??null;}
        set innerHTML(_html){
            const briefing=new Node('briefing'), progress=new Node('live progress');
            this.append(briefing,'[data-briefing]');this.append(progress,'[data-dispatch]');
            for(const [key,name] of [['[data-commission]','Start this line'],['[data-manual]','Build my own'],['#first-briefing-status','Briefing status']])briefing.append(new Node(name),key);
            for(const [key,name] of [['[data-dispatch-title]','Dispatch title'],['[data-dispatch-detail]','Dispatch detail'],['progress','Progress'],['[data-next]','Current next step'],['[data-inspect]','Inspect service']])progress.append(new Node(name),key);
            this.append(new Node('Dismiss'),'[data-dismiss]');
        }
    }
    body=new Node('BODY');
    const root=new Node('game page');
    const primary=new Node('primary');
    const build=new Node('Build');
    const stop=new Node('Stop dock button');stop.hidden=hiddenStop;stop.disabled=disabledStop;
    const canvas=new Node('keyboard map canvas');
    const external=new Node('Map layers');
    const options=new Node('Track options');
    root.append(build,'#ac-build');root.append(stop,'button[data-dock-tool="place-station"]');root.append(canvas);root.append(external);
    root.dataset={tool:'none',panel:'map',network:'no',mapReady:'true'};
    const context={document:{createElement:()=>new Node('first-dispatch'),get activeElement(){return active;},body,getElementById:()=>options},
        MutationObserver:class{constructor(cb){observer.push(cb);}observe(){}},root,primary,map:{getSource:()=>!refused,getCanvas:()=>canvas},
        HTMLButtonElement:Node,getComputedStyle:target=>({visibility:target.visible?'visible':'hidden'}),
        mode:'none',panelOpen:false,leftPanelMode:'construction',ARL_MODE:false,blueprintMemory:{summary:null},costDisplay:null,
        buildTrackBtn:new Node('Build tracks'),buildStationBtn:new Node('Place station'),deleteBtn:new Node('Remove'),
        setLeftPanelMode(mode){context.leftPanelMode=mode;context.panelOpen=true;root.dataset.panel='open';},
        showPanel(open){context.panelOpen=open;root.dataset.panel=open?'open':'map';},
        matchMedia:()=>({matches:true}),clearStationHover(){},drawingLinePoints:[],draftUndo:[],draftRedo:[],moveDraftHandle:-1,
        updateDataSource(name){work.push(['overlay',name]);},updateDraftOptionsToggle(){},
        updateDrawingUIState(){root.dataset.tool=context.mode;stop.setAttribute('aria-pressed',String(context.mode==='place-station'&&!unpressedStop));if(movedFocus)external.focus();},
        practiceMarkers:[],preview(){},launch(){return {built:true};},focusLog,work};
    const code=layerVisibility+'\n'+intro+'\n'+get('practicePinsAreDecorative')+'\n'+get('setMode')+'\n'+get('dispatchAction')+
        "\nconst service=installFirstDispatch({parent:root,place:{code:'NYC',title:'Across the East River',prompt:'Prompt',badge:'L',origin:'8 Av',destination:'Bedford Av'},primary,preview,buildStarter:launch,act:dispatchAction,cost:'$191M',loading:()=>''});service.update({step:{action:'stop',status:'Place stations',detail:'Use Stop',button:'Place station'},progress:0,connected:false});";
    vm.runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022}),context);
    const origin=root.querySelector(path);
    if(focusInside)origin.focus();else external.focus();
    origin.onclick({currentTarget:origin,detail});
    for(const notify of observer)notify();
    return {path,focus:active.name,focusLog,focusOptions,mode:context.mode,panel:root.dataset.panel,
        stopPressed:stop.attrs['aria-pressed'],starterHidden:root.querySelector('first-dispatch')?.hidden??null,work};
}
test('owned keyboard Build my own hands focus to visible pressed Stop only after entering placement',()=>{
    const run=simulate('[data-manual]');
    assert.equal(run.mode,'place-station');assert.equal(run.panel,'map');assert.equal(run.starterHidden,true);
    assert.equal(run.stopPressed,'true');assert.equal(run.focus,'Stop dock button');
    assert.equal(run.focusOptions.at(-1)?.preventScroll,true);
});
test('pointer, refused, hidden, disabled, or unpressed Stop never cause the manual handoff',()=>{
    for(const flags of [{detail:1},{refused:true},{hiddenStop:true},{disabledStop:true},{unpressedStop:true}]){
        assert.equal(simulate('[data-manual]',flags).focus,'BODY');
    }
    assert.equal(simulate('[data-manual]',{refused:true}).mode,'none');
    assert.equal(simulate('[data-manual]',{focusInside:false}).focus,'Map layers');
    assert.equal(simulate('[data-manual]',{movedFocus:true}).focus,'Map layers');
});
test('explicit briefing dismissal and successful starter still keep their own original focus paths',()=>{
    assert.equal(simulate('[data-dismiss]').focus,'Build');
    assert.equal(simulate('[data-commission]').focus,'Dispatch title');
});
