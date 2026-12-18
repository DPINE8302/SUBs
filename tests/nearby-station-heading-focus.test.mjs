import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint} from '../nyc-interchanges.ts';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
import {servedStops} from '../shared-service.ts';
import {NYC_Q_HEADER,buildQProposal} from '../nyc-q-corridor.ts';
import {normalizeLayout,saveDraft,loadDraft} from '../scenario-storage.ts';
import {stationQueueHeadline,stationLive} from '../atlas-inspector-views.ts';
import {stationServiceContext} from '../station-service-context.ts';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=read('index.tsx'),layers=read('layers-focus.ts');
const slice=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    slice(app,'const unionL=','const usesUnion='),
    slice(app,'function nycLayoutInterchanges(){','function refreshSix(){'),
    slice(app,'function turfDistance(','function updateDataSource('),
    slice(app,'function escapeHtml(', 'function changeFleet('),
    slice(app,'function serviceName(', 'function createExpress('),
    slice(app,'let inspectorTelemetry:', 'function draftOptionsOpen('),
    slice(app,'function selectStationForInspection(','function stationServiceStop('),
    slice(app,'function renderStationDetails(){','function ownsCompactRemoveFocus'),
    slice(app,'function serviceStopIndex(){','function publishServiceRidership('),
    slice(app,'function restoreRendererContext(){','function initializeLayers('),
    layers.slice(layers.indexOf('function visibleLayerControl')),
    'function observe(payload,owner=simulationWorker){',
    slice(app,'            if(payload.revision!==simulationRevision)return;\n            // A watch for the previous tab', "        } else if(type==='NYC_EXTENDED_UNAVAILABLE')"),
    '}', 'globalThis.p={renderStationDetails,observe,restoreRendererContext};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture({ny=false,reverse=[],nullBlur=false,sourceInvisible=false,resultInvisible=false,resultHidden=false,
                   holdActivation=false,externalDuringPaint=false,sourceHidden=false,changeWorkspace=false,staleSelection=false,
                   savedLayout,selected=3}={}){
    const l=savedLayout??(ny?nycCorridorLayout():blueCorridorLayout());
    const six=ny&&!savedLayout?nycSixLayout(l.stations.length+1,2):{lines:[],stations:[]};
    const stations={features:[...l.stations,...six.stations]},lines={features:[...l.lines,...six.lines]};
    for(const line of lines.features)if(reverse.includes(line.id))line.geometry.coordinates.reverse();
    const watched=[],highlights=[],focus=[],scene=[],navigation=[],root={hidden:false};let active=null,writes=0,distances=0,modal=null;
    class Node{
        constructor(name,options={}){this.name=name;this.visibility=options.visibility??'visible';this.hidden=!!options.hidden;
            this.isConnected=true;this.dataset={};this.disabled=false;this.textContent=name;}
        getClientRects(){return this.isConnected?[{width:44,height:22}]:[];}
        closest(){return this.hidden||root.hidden?root:null;}
        querySelector(){return null;}
        focus(opts){focus.push([this.name,{...opts}]);active=this;}
    }
    class Button extends Node{}
    const body=new Node('BODY'),outside=new Button('Map layers');
    const document={body,querySelector:()=>modal,getElementById:()=>null,get activeElement(){return active;}};active=body;
    let heading,rows,services,plan,observed,count,caption,html='';
    const containsOld=el=>!!rows&&[heading,plan,observed,count,caption,...rows,...services].includes(el);
    const panel={scrollTop:120,contains:containsOld,querySelector(q){return {'[data-station-heading]':heading,'.sf-plan':plan,'[data-observed-station]':observed,
        '[data-station-queue]':count,'[data-station-queue-label]':caption}[q]??null;},
        querySelectorAll(q){return q==='[data-nearby-station]'?rows:q==='[data-station-service]'?services:[];},
        get innerHTML(){return html;},
        set innerHTML(value){
            html=value;const rebuilding=writes++>0;
            if(rows&&!holdActivation){
                const missing=containsOld(active);
                for(const n of [heading,plan,observed,count,caption,...rows,...services])n.isConnected=false;
                if(missing)active=nullBlur?null:body;
            }
            if(rebuilding&&externalDuringPaint)active=outside;
            if(rebuilding&&changeWorkspace)ctx.leftPanelMode='construction';
            if(rebuilding&&staleSelection)ctx.selectedStationId=1;
            const title=html.match(/<h3 tabindex="-1" data-station-heading>([^<]+)<\/h3>/)[1];
            heading=new Node(title,{visibility:rebuilding&&resultInvisible?'hidden':'visible',hidden:rebuilding&&resultHidden});
            rows=[...html.matchAll(/data-nearby-station="(\d+)"><span>([^<]+)<small>([^<]+)/g)].map(([,i,name,sub])=>{
                const btn=new Button(name,{visibility:!rebuilding&&sourceInvisible?'hidden':'visible',hidden:!rebuilding&&sourceHidden});
                btn.caption=sub;btn.dataset.nearbyStation=i;return btn;
            });
            services=[...html.matchAll(/data-station-service="(\d+)" aria-label="([^"]+)"><b>([^<]+)<\/b>([^<]+)/g)].map(([,id,name,badge,label])=>{
                const btn=new Button(name);btn.dataset.stationService=id;btn.badge=badge;btn.label=label;return btn;
            });
            plan=new Button('Plan a trip from here');observed=new Node('live');observed.ownerDocument=document;
            count=new Node('');caption=new Node('Count pending');
        }};
    class Street{
        constructor(ready){this.ready=ready;this.canvas=new Node('Map');}
        getCanvas(){return this.canvas;}
        getLayer(id){return this.ready&&id==='lines-main'?{}:null;}
        getSource(id){return this.ready&&(id==='stations'||id==='lines')?{}:null;}
        setFeatureState(id,change){highlights.push([id.id,change.selected]);}
        fitBounds(){scene.push('fit bounds');} setCenter(){scene.push('set center');} resize(){scene.push('resize');}
        jumpTo(){scene.push('jump to');}
    }
    class SchematicMap extends Street{}
    const ctx={document,HTMLButtonElement:Button,SchematicMap,getComputedStyle:n=>({visibility:n.visibility}),stationDetailsPanel:panel,
        selectedStationId:selected,selectedLineId:null,stationSignature:'',simulationRevision:8,panelOpen:true,leftPanelMode:'station-details',
        NYC_MODE:ny,CAREER_MODE:false,ARL_MODE:false,RUSH_MODE:false,stations,lines,NYC_PLATFORM,samePlatformPoint,NYC_Q_HEADER,nycInterchanges,nycInterchangeServedIds,indexTrackStops,servedStops,stationQueueHeadline,stationLive,
        walkTrackChainage:(coords,anchors,measure)=>walkTrackChainage(coords,anchors,(a,b)=>{distances++;return measure(a,b);}),
        simulationProgress:{simTime:25200},simulationWorker:{postMessage:m=>watched.push([m.type,{...m.payload}])},
        map:new SchematicMap(true),pendingMapView:null,pendingFittedService:null,ordinaryResetComplete:false,
        showPanel:v=>{ctx.panelOpen=v;},renderRouteDetailsPanel(){},
        stationServiceContext,stationService:null,uiContainer:{dataset:{}},
        setLeftPanelMode:(...args)=>navigation.push(['pane',...args]),setSelectedLine:(...args)=>navigation.push(['line',...args]),
        focusStationServiceReturn:()=>navigation.push(['return'])};
    vm.runInNewContext(code,ctx);ctx.p.renderStationDetails();
    return {ctx,panel,watched,highlights,scene,focus,outside,body,navigation,get services(){return services;},get chainageDistances(){return distances;},
        makeStreet({ready=false,fallback=false}={}){ctx.map=new (fallback?SchematicMap:Street)(ready);return ctx.map;},
        openModal(){modal=new Node('Modal');},
        get transferTitle(){return html.match(/<div><h3[^>]*>[^<]+<\/h3><small>([^<]+)/)?.[1];},get active(){return active;},get rows(){return rows;},get title(){return heading;},
        key(btn,{detail=0,trust=true,target=btn,owner=btn}={}){
            active=owner;btn.onclick({isTrusted:trust,detail,currentTarget:target});
        }};
}

for(const ny of [false,true])test((ny?'NYC actual 3-min platform transfer':'Bangkok actual 873 m Nearby row')+' hands an owned keyboard press to its new heading without a map move',()=>{
    const f=fixture({ny,nullBlur:ny});
    assert.equal(f.title.name,ny?'14 St-Union Sq':'BL30 Sam Yot');
    const name=ny?'14 St-Union Sq (6)':'BL31 Sanam Chai',to=f.rows.find(n=>n.name===name);
    assert.ok(to);assert.equal(to.caption,ny?'MTA platform link · 3 min':'873 m straight-line');
    const next=f.ctx.stations.features.find(n=>n.properties.name===name).id;
    assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}]]);
    f.key(to);
    assert.equal(to.isConnected,false);assert.equal(f.ctx.selectedStationId,next);
    assert.equal(f.title.name,name);assert.equal(f.active,f.title);assert.equal(f.panel.scrollTop,0);
    assert.deepEqual(f.focus,[[name,{preventScroll:true}]]);
    assert.deepEqual(f.highlights,[[3,false],[next,true]]);
    assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}],['WATCH_INSPECTOR',{stationId:next}]]);
    const payload=(id,rev,waiting)=>({revision:rev,at:25320,station:{id,waiting,byLine:{},recent:[],upcoming:[]}});
    f.ctx.p.observe(payload(3,8,0));assert.equal(f.panel.querySelector('[data-station-queue-label]').textContent,'Count pending');
    f.ctx.p.observe(payload(next,7,9));assert.equal(f.panel.querySelector('[data-station-queue-label]').textContent,'Count pending');
    f.ctx.p.observe(payload(next,8,2));assert.equal(f.panel.querySelector('[data-station-queue]').textContent,'2');
    assert.deepEqual(f.focus,[[name,{preventScroll:true}]],'worker refresh does not move station heading focus');
    assert.deepEqual(f.scene,[]);
});

for(const ny of [false,true])test((ny?'NYC platform link':'Bangkok Nearby row')+' selects and watches once while Street has no station source',()=>{
    for(const style of ['first style','same instance style','Canvas fallback'])for(const detail of [0,1]){
        const f=fixture({ny}),name=ny?'14 St-Union Sq (6)':'BL31 Sanam Chai',old=f.rows.find(row=>row.name===name);
        const street=f.makeStreet({ready:style==='same instance style'});
        if(street.ready){f.ctx.p.restoreRendererContext();street.ready=false;f.highlights.length=0;}
        const id=ny?11:4;
        assert.equal(street.getSource('stations'),null);
        f.key(old,{detail});
        assert.equal(f.ctx.selectedStationId,id,style);assert.equal(f.title.name,name,style);
        assert.deepEqual(f.highlights,[],style);assert.deepEqual(f.scene,[],style);
        assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}],['WATCH_INSPECTOR',{stationId:id}]],style);
        assert.equal(f.active,detail===0?f.title:f.body,style);assert.equal(f.panel.scrollTop,0,style);
        const active=f.active;
        f.key(old,{owner:active});
        assert.equal(f.active,active);assert.equal(f.watched.length,2);
        f.ctx.p.observe({revision:8,at:25920,station:{id:3,waiting:19,byLine:{},recent:[],upcoming:[]}});
        assert.equal(f.panel.querySelector('[data-station-queue-label]').textContent,'Count pending');
        f.ctx.p.observe({revision:8,at:25920,station:{id,waiting:8,byLine:{},recent:[],upcoming:[]}});
        assert.equal(f.panel.querySelector('[data-station-queue]').textContent,'8');
        if(style==='Canvas fallback'){
            street.canvas.isConnected=false;f.makeStreet({ready:true,fallback:true});
        }else street.ready=true;
        f.ctx.p.restoreRendererContext();
        assert.deepEqual(f.highlights,[[id,true]],style);assert.equal(f.watched.length,2,style);
        assert.equal(f.active,active);assert.deepEqual(f.scene,[]);assert.deepEqual(f.navigation,[]);
    }
    const f=fixture({ny}),initial=f.title.name,next=ny?'14 St-Union Sq (6)':'BL31 Sanam Chai',id=ny?11:4;
    const street=f.makeStreet(),retiring=f.rows.find(row=>row.name===next);
    f.key(retiring);
    f.key(f.rows.find(row=>row.name===initial));
    f.key(retiring,{owner:f.title}); // Same origin as the first card, different mounted owner.
    street.ready=true;f.ctx.p.restoreRendererContext();
    f.key(retiring,{owner:f.title});
    assert.equal(f.title.name,initial);assert.equal(f.active,f.title);
    assert.deepEqual(f.watched,[3,id,3].map(stationId=>['WATCH_INSPECTOR',{stationId}]));
    assert.deepEqual(f.highlights,[[3,true]]);assert.deepEqual(f.scene,[]);
});

test('a Nearby callback never acts from an older card, invalid endpoint or unowned Street gap',()=>{
    for(const ny of [false,true])for(const [name,edit,extras] of [
        ['loading Canvas',f=>f.makeStreet({fallback:true})],['no renderer',f=>{f.ctx.map=undefined;}],
        ['dead Street canvas',f=>{f.ctx.map.canvas.isConnected=false;}],['no worker',f=>{f.ctx.simulationWorker=undefined;}],
        ['Replay',f=>{f.ctx.ARL_MODE=true;}],['Rush',f=>{f.ctx.RUSH_MODE=true;}],
        ['reset',f=>{f.ctx.ordinaryResetComplete=true;}],['foreign pane',f=>{f.ctx.leftPanelMode='route-details';}],
        ['closed panel',f=>{f.ctx.panelOpen=false;}],['modal',f=>f.openModal()],['old revision',f=>{f.ctx.simulationRevision++;}],
        ['owner selected another stop',f=>{f.ctx.selectedStationId=1;}],
        ['replaced origin',f=>{const stops=f.ctx.stations.features;stops[2]={...stops[2]};}],
        ['replaced goal',(f,id)=>{const stops=f.ctx.stations.features;const at=stops.findIndex(s=>s.id===id);stops[at]={...stops[at]};}],
        ['removed goal',(f,id)=>{f.ctx.stations.features=f.ctx.stations.features.filter(s=>s.id!==id);}],
        ['retired row',(_,id,row)=>{row.isConnected=false;}],['hidden row',(_,id,row)=>{row.hidden=true;}],
        ['untrusted event',null,()=>({trust:false})],['foreign event',null,f=>({target:f.outside})],
    ]){
        const f=fixture({ny}),home=f.title,old=f.rows.find(row=>row.name===(ny?'14 St-Union Sq (6)':'BL31 Sanam Chai'));
        f.makeStreet();edit?.(f,ny?11:4,old);const before=f.ctx.selectedStationId;
        f.key(old,extras?.(f)??{});
        assert.equal(f.ctx.selectedStationId,before,name);assert.equal(f.title,home,name);
        assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}]],name);
        assert.deepEqual(f.highlights,[],name);assert.deepEqual(f.focus,[],name);assert.deepEqual(f.scene,[],name);
    }
});

test('Nearby does not commandeer pointer, untrusted, hidden, unrelated or externally moved focus',()=>{
    const cases=[
        ['pointer',{},(f,b)=>({detail:1})],['untrusted',{},(f,b)=>({trust:false})],
        ['unowned focus',{},f=>({owner:f.outside})],['different action',{},f=>({target:f.outside})],
        ['external focus during render',{externalDuringPaint:true}],['old button retained',{holdActivation:true}],
        ['source visibility hidden',{sourceInvisible:true}],['source has hidden ancestor',{sourceHidden:true}],
        ['new heading visibility hidden',{resultInvisible:true}],['new heading has hidden ancestor',{resultHidden:true}],
        ['workspace changes during render',{changeWorkspace:true}],['station superseded during render',{staleSelection:true}],
        ['closed before click',{},f=>{f.ctx.panelOpen=false;return {}; }],
    ];
    for(const [name,options,settings] of cases){
        const f=fixture(options),b=f.rows.find(x=>x.name==='BL31 Sanam Chai');
        f.key(b,settings?.(f,b)??{});
        assert.deepEqual(f.focus,[],name);assert.deepEqual(f.scene,[],name);
        if(name==='unowned focus'||name==='external focus during render')assert.equal(f.active,f.outside);
    }
});


test('mapped Union Square transfers keep their timed link when custom route names cannot be inferred',()=>{
    for(const [reverse,title] of [
        [[], 'L ↔ 6 · MTA minimum 3 min'],
        [[1], 'Mapped platform link · MTA minimum 3 min'],
        [[1,2], 'Mapped platform link · MTA minimum 3 min'],
    ]){
        const f=fixture({ny:true,reverse});
        assert.equal(f.transferTitle,title);
        assert.equal(f.rows.find(n=>n.name==='14 St-Union Sq (6)').caption,'MTA platform link · 3 min');
    }
});


test('actual Union Square platform links remain actionable when nearer unserved stops fill the Nearby row cap',()=>{
    const stock=realNYC(),platforms=[3,11,18];
    const crowd=(selected,firstId=501)=>{
        const stop=stock.stations.find(stop=>stop.id===selected),[x,y]=stop.geometry.coordinates;
        return [[.00012,0],[-.00017,0],[0,-.00019],[0,.00023]].map(([dx,dy],i)=>{
            const id=firstId+i;
            return {...stop,id,properties:{id,name:'Station '+id,cost:25_000_000},
                geometry:{type:'Point',coordinates:[x+dx,y+dy]}};
        });
    };
    for(const selected of platforms){
        const distractors=crowd(selected);
        const base=fixture({ny:true,savedLayout:restored(stock),selected});
        const links=base.rows.filter(row=>row.caption==='MTA platform link · 3 min').map(row=>row.name);
        assert.equal(links.length,2);
        const crowded={...stock,stations:[...stock.stations,...distractors]};
        const after=fixture({ny:true,savedLayout:restored(crowded),selected});
        assert.equal(after.rows.length,4);
        assert.deepEqual(after.rows.map(row=>[row.name,row.caption]),[
            ...links.map(name=>[name,'MTA platform link · 3 min']),
            ['Station 501','10 m straight-line'],['Station 502','14 m straight-line'],
        ]);
        const first=after.rows[0];
        after.key(first);
        assert.equal(after.title.name,links[0]);
        assert.equal(after.active,after.title);
        assert.deepEqual(after.scene,[]);
        const noLine=fixture({ny:true,savedLayout:restored({...crowded,lines:[]}),selected});
        assert.deepEqual(noLine.rows.map(row=>row.name),distractors.map(stop=>stop.properties.name));
        assert.ok(noLine.rows.every(row=>row.caption.endsWith(' m straight-line')));
    }
    const distractors=crowd(3,701);
    const six=stock.lines[1],anchor=six.geometry.coordinates.findIndex(point=>samePlatformPoint(point,NYC_PLATFORM['635']));
    const stub={...six,geometry:{...six.geometry,coordinates:six.geometry.coordinates.slice(anchor-2,anchor+3)}};
    const mapWithoutCallingSix=restored({lines:[stock.lines[0],stub,stock.lines[2]],stations:[...stock.stations,...distractors]});
    const remaining=fixture({ny:true,savedLayout:mapWithoutCallingSix,selected:3});
    assert.deepEqual(remaining.rows.map(row=>[row.name,row.caption]),[
        ['14 St-Union Sq (Q)','MTA platform link · 3 min'],['Station 701','10 m straight-line'],
        ['Station 702','14 m straight-line'],['Station 703','21 m straight-line'],
    ]);
    const bangkok=blueCorridorLayout(),selected=3;
    const home=fixture({savedLayout:restored(bangkok),selected});
    assert.deepEqual(home.rows.map(row=>[row.name,row.caption]),[['BL31 Sanam Chai','873 m straight-line']]);
});


function restored(layout){
    const memory=new Map();
    saveDraft({setItem:(key,value)=>memory.set(key,value)},normalizeLayout(layout),{simTime:25200,budget:5e9,fareCents:120},81);
    return loadDraft({getItem:key=>memory.get(key)??null}).layout;
}

function realNYC(){
    const l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
    const q=buildQProposal(pack,17,3).layout;
    return {lines:[...l.lines,...six.lines,...q.lines],stations:[...l.stations,...six.stations,...q.stations]};
}

test('restored NYC Station cards only walk all alignments for potential mapped transfer anchors',()=>{
    const stock=realNYC(),linkedIds=[3,11,15,18,19];
    const extra=Array.from({length:190},(_,i)=>{
        const line=stock.lines[i%stock.lines.length],id=901+i;
        const coordinates=line.geometry.coordinates.map(c=>[c[0]+.000392*(i%18+1),c[1]-.000517*(Math.floor(i/18)+1)]);
        return {...line,id,properties:{...line.properties,id},geometry:{type:'LineString',coordinates}};
    });
    for(const [lines,fullChainage,expected] of [[stock.lines,358,1790],[[...stock.lines,...extra],22933,114665]]){
        const savedLayout=restored({...stock,lines});
        let total=0;
        for(const station of savedLayout.stations){
            const f=fixture({ny:true,savedLayout,selected:station.id});
            total+=f.chainageDistances;
            assert.equal(f.title.name,station.properties.name);
            assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:station.id}]]);
            assert.deepEqual(f.scene,[]);assert.deepEqual(f.focus,[]);
            if(linkedIds.includes(station.id)){
                assert.equal(f.chainageDistances,fullChainage);
                assert.match(f.transferTitle,/MTA minimum 3 min/);
                assert.ok(f.rows.some(row=>row.caption==='MTA platform link · 3 min'));
            }else{
                assert.equal(f.chainageDistances,0);
                assert.doesNotMatch(f.transferTitle,/MTA minimum/);
                assert.ok(f.rows.every(row=>row.caption.endsWith('m straight-line')));
            }
        }
        assert.equal(total,expected);
    }
    const bangkok=fixture({savedLayout:restored(blueCorridorLayout())});
    assert.equal(bangkok.chainageDistances,0);
    assert.equal(bangkok.rows.find(row=>row.name==='BL31 Sanam Chai').caption,'873 m straight-line');
});

test('co-located and near-precision aliases retain the actual ownership and no false bridge',()=>{
    const stock=realNYC(),union=stock.stations.find(station=>station.id===3);
    const aliases=[0,.00000005,.0000002].map((shift,i)=>({...union,id:900+i,
        properties:{...union.properties,id:900+i,name:'Dormant alias '+i},
        geometry:{type:'Point',coordinates:[union.geometry.coordinates[0]+shift,union.geometry.coordinates[1]]}}));
    const savedLayout=restored({...stock,stations:[...stock.stations,...aliases]});
    for(const [id,cost] of [[900,358],[901,358],[902,0]]){
        const f=fixture({ny:true,savedLayout,selected:id});
        assert.equal(f.chainageDistances,cost);
        assert.doesNotMatch(f.transferTitle,/MTA minimum/);
        assert.match(f.panel.innerHTML,/No service yet/);
        assert.ok(f.rows.every(row=>row.caption.endsWith('m straight-line')));
    }
    const actual=fixture({ny:true,savedLayout,selected:union.id});
    assert.equal(actual.chainageDistances,358);
    assert.match(actual.transferTitle,/L ↔ 6 ↔ Q · MTA minimum 3 min/);
});

test('authored Station track chips distinguish non-dispatchable stubs from real services without hiding their edit link',()=>{
    for(const ny of [false,true]){
        const stock=ny?realNYC():blueCorridorLayout(),selected=ny?11:3;
        const parent=stock.lines.find(line=>line.id===(ny?2:1));
        const stop=stock.stations.find(stop=>stop.id===selected),geometry=parent.geometry.coordinates;
        const index=geometry.findIndex(p=>p.every((v,i)=>v===stop.geometry.coordinates[i]));
        assert.ok(index>3);
        const track=(id,coordinates,props={})=>({...parent,id,geometry:{...parent.geometry,coordinates},
            properties:{...parent.properties,id,...props}});
        const before=track(55,geometry.slice(index-2,index+1)),after=track(56,geometry.slice(index,index+3));
        const other=stock.lines.filter(line=>line!==parent);
        const blank=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:other})});
        assert.match(blank.panel.innerHTML,/No service yet/);
        const one=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:[...other,before]})});
        assert.deepEqual(one.services.map(button=>[button.dataset.stationService,button.label,button.name]),
            [['55','Track only','Line 55 · Track only, no trains']]);
        assert.equal(one.transferTitle,'Station');
        one.services[0].onclick();
        assert.deepEqual(one.navigation,[['pane','route-details',true],['line',55,true],['return']]);
        assert.equal(one.ctx.stationService.stationId,selected);
        const two=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:[...other,before,after]})});
        assert.equal(two.transferTitle,'Station');
        assert.deepEqual(two.services.map(button=>button.label),['Track only','Track only']);
        assert.deepEqual(two.rows.map(button=>[button.name,button.caption]),one.rows.map(button=>[button.name,button.caption]));
        assert.ok(two.rows.length<=4);
        const shortExpress=track(57,before.geometry.coordinates,{sharedWith:55});
        const sharedStub=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:[...other,before,shortExpress]})});
        assert.equal(sharedStub.transferTitle,'Station');
        assert.deepEqual(sharedStub.services.map(button=>[button.badge,button.label]),[['L55','Track only'],['E55','Track only']]);
        const mixed=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:[parent,before]})});
        assert.equal(mixed.transferTitle,'Station','one viable pattern plus one stub is not an interchange');
        assert.deepEqual(mixed.services.map(button=>button.label),['Local','Track only']);

        const connected=fixture({ny,selected,savedLayout:restored(stock)});
        assert.equal(connected.services[0].label,'Local');
        if(ny){
            assert.match(connected.transferTitle,/MTA minimum 3 min/);
            assert.equal(connected.rows.find(row=>row.name==='14 St-Union Sq').caption,'MTA platform link · 3 min');
        }
        const first=stock.stations.find(stop=>stop.geometry.coordinates.every((v,i)=>v===geometry[0][i]));
        const express=track(57,geometry,{sharedWith:parent.id});
        const shared=fixture({ny,selected:first.id,savedLayout:restored({stations:stock.stations,lines:[parent,express]})});
        assert.deepEqual(shared.services.map(button=>button.label),['Local','Express']);
        assert.equal(shared.transferTitle,'Interchange');
        const skipped=fixture({ny,selected,savedLayout:restored({stations:stock.stations,lines:[parent,express]})});
        assert.deepEqual(skipped.services.map(button=>button.label),['Local']);
    }
});
