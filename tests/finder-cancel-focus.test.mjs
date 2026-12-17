import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {planReply} from '../journey-freshness.ts';
const network=nycCorridorLayout();

// Parse the existing Journey button markup and model modal restoration to its recorded opener.
function replay({purpose='destination',reply=true,station=false,cancel='input',external=false,journeyClosed=false,hiddenReplacement=false}={}){
    const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
    const source=read('index.tsx');
    const file=ts.createSourceFile('index.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    const fn=n=>file.statements.find(x=>ts.isFunctionDeclaration(x)&&x.name?.text===n)?.getText(file);
    const finder=read('station-finder.ts').replace(/export (?=(type|function) )/g,'');
    const start=source.indexOf("} else if (type === 'JOURNEY_PLAN_RESULT') {");
    const end=source.indexOf("} else if(type==='FULL_WALK_RESULT'){",start);
    const plan=source.indexOf("        stationDetailsPanel.querySelector<HTMLButtonElement>('.sf-plan')!.onclick");
    const planEnd=source.indexOf('        stationDetailsPanel.querySelectorAll<HTMLButtonElement>',plan);
    const create=source.indexOf('finder=createStationFinder({host:masthead,');
    const createEnd=source.indexOf('    // Left Panel Container',create);
    assert.ok(start>0&&end>start&&plan>0&&planEnd>plan&&create>0&&createEnd>create);
    let active=null,modal=null,serial=0;
    const logs=[],worker=[];
    class E{
        constructor(tag,id='',cls=''){Object.assign(this,{tag,id,cls,attrs:{},dataset:{},children:[],number:++serial,style:{},value:'',textContent:'',hidden:false,open:false,disabled:false,localListeners:{}});}
        get isConnected(){return this===body||!!this.parent?.isConnected;}
        getClientRects(){return this.isConnected&&!this.hidden&&!this.parent?.hidden?[{}]:[];}
        get visibility(){return this.isConnected&&!this.hidden&&this.parent?.visibility!=='hidden'?'visible':'hidden';}
        contains(n){return n===this||this.children.some(c=>c.contains(n));}
        get label(){return this.attrs['aria-label']??this.id??this.tag;}
        focus(){
            if(this.visibility==='visible'&&!this.disabled&&(!modal||modal.isConnected&&modal.contains(this))){
                active=this;logs.push(['focus',this.label||this.tag,this.number]);
            }
        }
        querySelectorAll(sel){
            const match=e=>{
                if(sel.startsWith('#'))return e.id===sel.slice(1);
                if(sel.startsWith('.'))return e.cls.split(' ').includes(sel.slice(1));
                if(sel==='[role=listbox]')return e.attrs.role==='listbox';
                if(sel==='[data-pick-station]')return !!e.dataset.pickStation;
                if(sel.startsWith('[data-pick-station='))return e.dataset.pickStation===sel.match(/"([^"]+)"/)?.[1];
                if(sel.startsWith('['))return false;
                return e.tag===sel.toLowerCase();
            };
            return this.children.flatMap(e=>[...(match(e)?[e]:[]),...e.querySelectorAll(sel)]);
        }
        querySelector(sel){return this.querySelectorAll(sel)[0]??null;}
        append(...nodes){for(const e of nodes){this.children.push(e);e.parent=this;}}
        insertBefore(node){this.append(node);}
        replaceChildren(...nodes){this.children.forEach(n=>{if(n.contains(active))active=body;n.parent=null;});this.children=[];this.append(...nodes);}
        set innerHTML(html){
            this.html=html;this.replaceChildren();
            if(this.tag==='dialog'){
                const h=new E('h2','station-finder-title'), close=new E('button','','sf-close'),
                    input=new E('input','station-finder-input'), list=new E('div','station-finder-list'),status=new E('p','','sf-status');
                close.setAttribute('aria-label','Close station finder');list.setAttribute('role','listbox');this.append(h,close,input,list,status);
            }else if(this.id==='journey-planner-panel'){
                for(const m of html.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)){
                    const attrs=m[1], id=attrs.match(/\bid="([^"]+)"/)?.[1]??'', pick=attrs.match(/data-pick-station="([^"]+)"/)?.[1];
                    if(!id&&!pick)continue;
                    const el=new E('button',id);
                    const label=attrs.match(/aria-label="([^"]+)"/)?.[1];if(label)el.setAttribute('aria-label',label);
                    if(pick)el.dataset.pickStation=pick;
                    el.textContent=m[2];this.append(el);
                }
            }
        }
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        closest(sel){if(sel==='[hidden],[inert]'&&this.visibility==='hidden')return this;return null;}
        addEventListener(name,fn){this.localListeners[name]=fn;}
        scrollIntoView(){}
        showModal(){this.open=true;this.previous=active;modal=this;}
        close(){
            if(!this.open)return;
            this.open=false;modal=null;
            const prior=this.previous;this.previous=null;
            active=body;prior?.focus();if(external)other.focus();
        }
    }
    const body=new E('body','document-body');
    const masthead=new E('header'),journey=new E('div','journey-planner-panel'),stationPanel=new E('div','station-details'),
        stationPlan=new E('button','','sf-plan');
    const other=new E('button','external-visible-control');
    stationPlan.setAttribute('aria-label','Plan a trip from here');stationPanel.append(stationPlan);body.append(masthead,journey,stationPanel,other);
    if(station)journey.hidden=true;else stationPanel.hidden=true;
    const doc={body,createElement:tag=>new E(tag),querySelector:s=>body.querySelector(s),getElementById:id=>body.querySelector('#'+id),
        addEventListener(){},get activeElement(){return active;}};
    const ctx={document:doc,ordinaryResetComplete:false,navigator:{platform:'Linux'},HTMLButtonElement:E,HTMLElement:E,getComputedStyle:e=>({visibility:e.visibility}),
        visibleLayerControl:e=>e.isConnected&&!!e.getClientRects().length&&!e.disabled&&!e.closest('[hidden],[inert]'),
        masthead,journeyPlannerPanel:journey,hasVisibleJourneyAlternative:()=>false,focusedJourneyComparison:()=>undefined,stationDetailsPanel:stationPanel,finder:null,map:{getSource:()=>({})},mode:'none',
        stations:{features:network.stations},journeyOrigin:station?null:network.stations[0].geometry,
        journeyDestination:station?null:network.stations.at(-1).geometry,journeyResult:null,CITY:{name:'New York'},ACTIVE_CITY:'new-york',NYC_MODE:true,RUSH_MODE:false,ARL_MODE:false,
        journeyRequest:14,dispatchRevision:2,groundPair:station?undefined:JSON.stringify(['new-york',
            network.stations[0].geometry.coordinates,network.stations.at(-1).geometry.coordinates]),tripChecking:!station,tripNeedsRefresh:false,tripAutoRetry:true,tripRefreshFocus:false,
        panelOpen:true,leftPanelMode:station?'station-details':'journey-planner',
        demoCoordinates:[],planReply,escapeHtml:String,driveResult:undefined,fullWalk:undefined,drivePending:false,fullWalkPending:false,
        setMode(){},mapJourneyPoints(){},clearDrive(){},hideTripMap(){},resumeTripView(){},requestDrive(){},requestFullWalk(){},
        setLeftPanelMode(m){ctx.leftPanelMode=m;journey.hidden=m!=='journey-planner';stationPanel.hidden=m!=='station-details';if(active?.visibility==='hidden')active=body;},
        planJourney(){ctx.groundPair=ctx.groundComparisonPair();worker.push('PLAN_JOURNEY');},
    };
    const code=finder+'\n'+fn('groundComparisonPair')+'\n'+fn('clearJourney')+'\n'+fn('renderJourneyPlannerPanel')+'\n'+fn('renderJourneyRailReply')+
        '\nfunction deliver(type,payload){if(false){}'+source.slice(start+1,end)+'}}'+
        '\n'+source.slice(create,createEnd)+'\nconst station=stations.features[0];'+source.slice(plan,planEnd)+
        '\nrenderJourneyPlannerPanel();';
    vm.createContext(ctx);
    vm.runInContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022}),ctx);
    const initial=station?stationPlan:purpose==='inspect'?ctx.finder.trigger:journey.querySelector('[data-pick-station="'+purpose+'"]');
    initial.focus();assert.equal(active,initial);initial.onclick();
    const dialog=body.querySelector('dialog'),input=dialog.querySelector('input'),status=dialog.querySelector('.sf-status');
    assert.equal(active,input);
    input.value='not a station on the corridor';input.oninput();
    assert.match(status.textContent,/No station matches/);
    input.value='14 St';input.oninput();
    assert.match(status.textContent,/ station/);
    const beforePins=JSON.stringify([ctx.journeyOrigin,ctx.journeyDestination]);
    const prior=dialog.previous;
    if(reply){
        vm.runInContext('deliver("JOURNEY_PLAN_RESULT",{request:journeyRequest,dispatchRevision:dispatchRevision'+(reply==='stale'?'-1':'')+',plannedAt:25200,reason:"No connected transit path."});',ctx);
        if(reply==='stale')assert.doesNotMatch(journey.html,/No connected transit path/);else assert.match(journey.html,/No connected transit path/);
        assert.equal(active,input);
    }
    if(journeyClosed)ctx.setLeftPanelMode('station-details');
    if(hiddenReplacement)journey.querySelector('[data-pick-station="'+purpose+'"]').hidden=true;
    const key=k=>({key:k,isComposing:false,preventDefault(){},stopPropagation(){}});
    if(cancel==='close')dialog.querySelector('.sf-close').onclick();
    else if(cancel==='native'&&dialog.oncancel)dialog.oncancel(key('Escape'));
    else if(cancel==='native')dialog.close();
    else input.onkeydown(key(cancel==='select'?'Enter':'Escape'));
    const expect=journey.querySelector('[data-pick-station="'+purpose+'"]')??null;
    return {pinsUnchanged:beforePins===JSON.stringify([ctx.journeyOrigin,ctx.journeyDestination]),worker,open:dialog.open,
        prior:prior?.label,priorConnected:prior?.isConnected,original:initial.label,focus:active?.label,focusConnected:active?.isConnected,
        currentButton:expect?.label,currentButtonFocused:active===expect,focusLog:logs};
}

test('filtered journey finder cancel returns to the live equivalent after accepted async redraw',()=>{
    for(const purpose of ['origin','destination']){
        for(const cancel of ['input','close','native']){
            const out=replay({purpose,cancel});
            assert.equal(out.priorConnected,false);
            assert.equal(out.currentButtonFocused,true);
            assert.equal(out.focus,'Search '+purpose+' stations');
            assert.equal(out.open,false);assert.equal(out.pinsUnchanged,true);assert.deepEqual(out.worker,[]);
        }
    }
});

test('station-to-Journey cancel retains the chosen origin and offers the current destination Find',()=>{
    const out=replay({station:true,reply:false});
    assert.equal(out.prior,'document-body');
    assert.equal(out.currentButtonFocused,true);
    assert.equal(out.pinsUnchanged,true);assert.deepEqual(out.worker,[]);
});

test('cancellation skips valid native, external, hidden and out-of-context controls; selection still plans',()=>{
    assert.equal(replay({reply:false}).focus,'Search destination stations');
    assert.equal(replay({reply:'stale'}).priorConnected,true);
    assert.equal(replay({reply:'stale'}).focus,'Search destination stations');
    assert.equal(replay({purpose:'inspect',reply:false}).focus,'Find station');
    assert.equal(replay({external:true}).focus,'external-visible-control');
    assert.equal(replay({journeyClosed:true}).focus,'document-body');
    assert.equal(replay({hiddenReplacement:true}).focus,'document-body');
    const chosen=replay({cancel:'select'});
    assert.equal(chosen.focus,'Search origin stations');assert.equal(chosen.pinsUnchanged,false);
    assert.deepEqual(chosen.worker,['PLAN_JOURNEY']);
});
