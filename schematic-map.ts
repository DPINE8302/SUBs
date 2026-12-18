import {CityCamera,DEG_M,clearGroundRect,fitGroundPoints,fitGroundBox,type GroundRect,type LonLat} from './city-camera';
import {fittedTerminalBottom,mapLabels, stationLabelTarget, type MapLabel, type LabelBounds, type StationDotFootprint, type StationDeckFootprint, type StationLabelTarget} from './schematic-label-layout';
import './schematic-access.css';
import {schematicScaleForZoom,streetZoomForScale,type MapView,type FittedTerminal} from './map-handoff';
import {reprojectBackdrop} from './city-motion';
import {visibleAtlasRoads} from './atlas-road-culling';
import {CityVolumes,type CityBuildingFeatures} from './city-volumes';
import {paintCorridor,paintPlatform,platformFootprint,STATION_DOT_CORE_RADIUS,trackPath,corridorMetrics,corridorHitRadius,speedPath,speedParent,paintSpeedPaths,type SharedCorridorSamples} from './city-track-render';
import {darkAtlas,atlasInk} from './atlas-palette';
import {CITY,ACTIVE_CITY} from './city-profile';
import {trackElevationColor} from './track-elevation';
import {DRAFT_SPEED_DOT_OUTLINE} from './track-speed-style';
// Lightweight fallback. The same game features, hit targets and coordinates
// drive either renderer. This map needs no WebGL or remote tiles.
type XY = {x:number;y:number};
type Geo = [number,number];
const MAP_LABEL_TOP=62;
type Feature = { id?:number|string; geometry:{type:string;coordinates:any}; properties?:Record<string,any> };
type QueryHit=Feature&{source:string;distance:number};
type Data = Feature | {features:Feature[]};
type Layer = {id:string;source:string;layout?:{visibility?:string}};
type InspectionHoverPath={coords:unknown;offset:number;parent:ReturnType<typeof speedParent>|undefined;
    points:XY[];bounds:GroundRect};
type InspectionHoverPaths={layer:Layer;data:Data;epoch:object;view:readonly number[];
    paths:WeakMap<Feature,InspectionHoverPath>;vertices:number;count:number};
type Atlas=Record<'water'|'park'|'road'|'minor',number[][][]>&{meta?:{originE5?:[number,number]}};
type ParkSurvey={meta:{originE5:[number,number]};polygons:number[][][][]};
const NYC_PARK_SURVEY=new URL('./assets/cities/NYC/nyc-parkland.json.gz',import.meta.url);
let parkLoad:Promise<ParkSurvey|null>|undefined;
type CorridorContext=Record<'arterials'|'canals',number[][][]>;
const ARL_CONTEXT_URL=new URL('./assets/bangkok-arl-context.json.gz',import.meta.url);
let corridorLoad:Promise<CorridorContext|null>|undefined;
const ATLAS_URL=ACTIVE_CITY==='new-york'?new URL('./assets/cities/NYC/nyc-overview.json.gz',import.meta.url):new URL('./assets/bangkok-atlas.json.gz',import.meta.url);
let atlasLoad:Promise<Atlas|null>|undefined;
function loadGzipJson<T>(url:URL):Promise<T|null>{
    return fetch(url).then(async r=>{
        if(!r.ok)return null;
        const bytes=new Uint8Array(await r.arrayBuffer());
        // Some servers set Content-Encoding and Fetch has already inflated the response.
        if(bytes[0]!==0x1f||bytes[1]!==0x8b)return JSON.parse(new TextDecoder().decode(bytes)) as T;
        if(typeof DecompressionStream==='undefined')return null;
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).json() as T;
    }).catch(()=>null);
}
function localAtlas(){return atlasLoad??=loadGzipJson<Atlas>(ATLAS_URL);}
const HOME:Geo=[...CITY.center];
const NYC_LABELS:[string,Geo][]=[['LOWER MANHATTAN',[-74.002,40.719]],['UNION SQUARE',[-73.9906,40.7385]],['WILLIAMSBURG',[-73.949,40.7168]],['DOWNTOWN BROOKLYN',[-73.982,40.6985]]];
const RIVER:Geo[]=[[100.482,13.858],[100.488,13.829],[100.500,13.809],[100.516,13.796],[100.510,13.782],[100.493,13.771],[100.489,13.754],[100.499,13.741],[100.515,13.729],[100.520,13.709],[100.511,13.687],[100.528,13.669],[100.550,13.677],[100.574,13.690],[100.586,13.677]];
const LABELS:[string,Geo][]=[['NONTHABURI',[100.520,13.832]],['BANGKOK NOI',[100.460,13.775]],['OLD TOWN',[100.507,13.766]],['SIAM',[100.536,13.752]],['THON BURI',[100.460,13.722]],['SATHON',[100.538,13.714]],['CHATUCHAK',[100.553,13.810]]];
const routeTints=new Map<string,string>();
function lightRoute(color:string){
    const hit=routeTints.get(color);if(hit)return hit;
    const r=parseInt(color.slice(1,3),16),g=parseInt(color.slice(3,5),16),b=parseInt(color.slice(5,7),16);
    const l=.2126*r+.7152*g+.0722*b,mix=Math.max(0,(164-l)/(255-l||1));
    const rgb=[r,g,b].map(n=>Math.round(n+(255-n)*mix));const out='rgb('+rgb.join(',')+')';
    if(routeTints.size>128)routeTints.clear();routeTints.set(color,out);return out;
}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
function segment(point:XY,a:XY,b:XY) {
    const dx=b.x-a.x,dy=b.y-a.y;
    const t=clamp(((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
    return Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);
}
export class SchematicMap {
    readonly lightweight=true;
    canvas:HTMLCanvasElement;
    private ctx:CanvasRenderingContext2D;
    private zoom:HTMLDivElement;
    private labelLayer:HTMLDivElement;
    private credit:HTMLAnchorElement;
    private atlas:Atlas|null=null;
    private corridor:CorridorContext|null=null;
    private parks:ParkSurvey|null=null;
    private atlasLayer=document.createElement('canvas');
    private atlasKey='';
    private buildingLayer=document.createElement('canvas');
    private buildingKey='';
    private buildingData:Data|undefined;
    private camera=new CityCamera();
    private pitch=0;
    private bearing=0;
    private cityVolumes=new CityVolumes();
    private volumeLayer=document.createElement('canvas');
    private volumeKey='';
    private cityVolumeVisibility=true;
    private headingIndex=new Map<string,number>();
    private speedParents=new Map<string,ReturnType<typeof speedParent>>();
    private readonly scaleMin=1700;
    private readonly scaleMax=370000;
    private removed=false;
    private labels=new Map<string,HTMLSpanElement>();
    private labelOffsets=new Map<string,number>();
    private labelWidths=new Map<string,number>();
    private stationLabelTargets:StationLabelTarget[]=[];
    private routeFitTerminals:{lineId:number|string;points:readonly LonLat[];camera:readonly number[];
        restoredTerminals?:readonly FittedTerminal[];
    }|null=null;
    private pickingPointer='';
    private hoverClientX=NaN;
    private hoverClientY=NaN;
    private tapFrame?:Pick<DOMRectReadOnly,'left'|'top'|'width'|'height'>;
    private paintedTapViewport?:readonly [number,number];
    private paintedTapView?:string;
    private paintedTapProjection?:readonly number[];
    private keyboardChangedSincePaint=false;
    private physicalChangedSincePaint=false;
    private normalRailRevision=0;
    private inspectionPathsEpoch={};
    private inspectionHoverPaths?:InspectionHoverPaths;
    private paintedExpressFrame?:{revision:number;view:string;features:readonly Feature[]};
    private frame=0;
    private moveTimer=0;
    private lastView='';
    private motionTimer=0;
    private motionUntil=0;
    private atlasCamera=new CityCamera();
    private volumeCamera=new CityCamera();
    private moving(){
        this.motionUntil=performance.now()+115;window.clearTimeout(this.motionTimer);
        this.motionTimer=window.setTimeout(()=>{this.motionUntil=0;this.draw();},121);
    }
    private observer:ResizeObserver;
    private panelObserver?:MutationObserver;
    private layers:Layer[]=[];
    private sources=new Map<string,{data:Data;setData:(d:Data)=>void}>();
    private states=new Map<string,Record<string,any>>();
    private listeners=new Map<string,Set<(event:any)=>void>>();
    private markers=new Map<HTMLElement,Geo>();
    private center:Geo=[...HOME];
    private scale:number=CITY.scale;
    private gesture=new Map<number,XY>();
    private moved=false;
    private orbit=false;
    private orbitFeedbackMoved?:boolean;
    private cancel=false;
    private paletteChanged=()=>{this.atlasKey='';this.buildingKey='';this.volumeKey='';this.draw();};
    constructor(private host: HTMLElement) {
        window.addEventListener('metro-atlas:palette',this.paletteChanged);
        this.canvas=document.createElement('canvas');
        this.canvas.className='schematic-canvas';
        this.canvas.tabIndex=0;
        this.canvas.setAttribute('aria-label',CITY.name+' map. Drag to pan, pinch to zoom, twist two fingers to rotate. Shift-drag to orbit. Arrow keys pan; plus and minus zoom; Home resets the map to north up.');
        const ctx=this.canvas.getContext('2d');
        if(!ctx) throw new Error('Canvas unavailable');
        this.ctx=ctx;
        host.append(this.canvas);
        this.labelLayer=document.createElement('div');
        this.labelLayer.className='schematic-labels';
        this.labelLayer.setAttribute('aria-hidden','true');
        host.append(this.labelLayer);
        this.credit=document.createElement('a');
        this.credit.className='atlas-credit';this.credit.href='https://www.openstreetmap.org/copyright';
        this.credit.target='_blank';this.credit.rel='noopener noreferrer';
        this.credit.textContent=ACTIVE_CITY==='new-york'?'NYC Open Data':'© OpenStreetMap';
        if(ACTIVE_CITY==='new-york'){
            this.credit.href='https://data.cityofnewyork.us/City-Government/NYC-Street-Centerline-CSCL-/inkn-q76z/about_data';
            this.credit.title='Map data: NYC OTI Street Centerline and Hydrography';
        }else this.credit.title='Map data: OpenStreetMap · tiles: OpenFreeMap and OpenMapTiles';
        this.credit.hidden=true;host.append(this.credit);
        void localAtlas().then(atlas=>{
            if(this.removed||!atlas)return;
            this.atlas=atlas;this.credit.hidden=false;
            host.dataset.atlasReady='true';this.draw();
        });

        if(ACTIVE_CITY==='new-york'){
            parkLoad??=loadGzipJson<ParkSurvey>(NYC_PARK_SURVEY);
            void parkLoad.then(data=>{if(this.removed||!data)return;this.parks=data;this.atlasKey='';this.host.dataset.parkPolygons=String(data.polygons.length);this.draw();});
            this.credit.title='NYC Open Data: OTI street centerlines, hydrography and building footprints; NYC Parks property cartography';
        }
        if(new URLSearchParams(location.search).get('challenge')==='arl2018'){
            corridorLoad??=loadGzipJson<CorridorContext>(ARL_CONTEXT_URL);
            void corridorLoad.then(context=>{
                if(this.removed||!context)return;
                this.corridor=context;this.atlasKey='';host.dataset.corridorReady='true';this.draw();
            });
        }

        this.zoom=document.createElement('div');
        this.zoom.className='schematic-zoom';
        for (const [symbol,label,action] of [
            ['+','Zoom in',()=>this.changeZoom(1.35)],
            ['−','Zoom out',()=>this.changeZoom(1/1.35)],
            ['⌂','Reset '+CITY.name+' map to north up',()=>this.resetView()]
        ] as const) {
            const b=document.createElement('button'); b.type='button'; b.textContent=symbol;
            b.setAttribute('aria-label',label);b.title=label;if(symbol==='⌂')b.setAttribute('aria-keyshortcuts','Home');b.onclick=action; this.zoom.append(b);
        }
        host.append(this.zoom);
        this.observer=new ResizeObserver(()=>this.draw()); this.observer.observe(host);
        const ui=host.ownerDocument.getElementById('ui-container');
        if(ui){this.panelObserver=new MutationObserver(()=>this.draw());this.panelObserver.observe(ui,{attributes:true,attributeFilter:['data-panel','data-inspector','data-tool']});}
        this.canvas.addEventListener('wheel',e=>{
            e.preventDefault();this.moving();
            const pixelsPerUnit=e.deltaMode===1?40:1; // DOM_DELTA_LINE, matching Street wheel units.
            const scale=this.scale;
            this.changeZoom(Math.exp(-e.deltaY*pixelsPerUnit*.0015),this.relative(e));
            if(this.scale!==scale)this.onWheelZoom?.();
        },{passive:false});
        this.canvas.addEventListener('pointerdown',e=>{
            if(e.button!==0&&e.button!==2) return;
            this.hoverClientX=NaN;
            const rect=this.canvas.getBoundingClientRect();
            if (!this.gesture.size){
                this.moved=false;this.orbit=e.button===2||e.shiftKey;this.cancel=this.orbit;
                this.orbitFeedbackMoved=this.orbit?false:undefined;
                const painted=this.paintedTapViewport;
                // Layout or an effective key can leave the displayed raster behind the projector.
                const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
                const current=!painted||(painted[0]===w&&painted[1]===h);
                const cameraCurrent=!this.keyboardChangedSincePaint||this.paintedTapView===undefined||
                    this.paintedTapView===[w,h,this.scale,this.pitch,this.bearing,...this.center].join(':');
                const projection=this.paintedTapProjection;
                // A physical out-and-back can leave roundoff without moving a painted pixel.
                const physicalCurrent=!this.physicalChangedSincePaint||!projection||
                    [w,h,this.scale,this.pitch,this.bearing,...this.center].every((v,i)=>{
                        const shown=projection[i];
                        return v===shown||(i>=2&&Number.isFinite(v)&&Number.isFinite(shown)&&
                            Math.abs(v-shown)<=16*Number.EPSILON*Math.max(1,Math.abs(v),Math.abs(shown)));
                    });
                this.tapFrame=current&&cameraCurrent&&physicalCurrent?{left:rect.left,top:rect.top,width:rect.width,height:rect.height}:undefined;
            }else{this.cancel=true;this.orbitFeedbackMoved=undefined;}
            // Keep captured positions in CSS client space: the dock can move the canvas mid-gesture.
            this.gesture.set(e.pointerId,{x:e.clientX,y:e.clientY}); this.canvas.setPointerCapture(e.pointerId);
        });
        this.canvas.addEventListener('pointermove',e=>{
            const rect=this.canvas.getBoundingClientRect(),client={x:e.clientX,y:e.clientY};
            const to={x:client.x-rect.left,y:client.y-rect.top}, priorClient=this.gesture.get(e.pointerId);
            if(!priorClient) {
                this.hoverClientX=e.clientX;this.hoverClientY=e.clientY;
                this.emit('mousemove',to,e.pointerType==='mouse');return;
            }
            const from={x:priorClient.x-rect.left,y:priorClient.y-rect.top};
            if(this.orbit&&this.gesture.size===1){
                this.cancel=true;this.moved=true;this.moving();
                const {bearing,pitch}=this;
                this.setSceneView({bearing:bearing+(to.x-from.x)*.31,pitch:pitch-(to.y-from.y)*.23});
                if(this.orbitFeedbackMoved===false&&(this.bearing!==bearing||this.pitch!==pitch))this.orbitFeedbackMoved=true;
                this.gesture.set(e.pointerId,client);return;
            }
            const otherClient=[...this.gesture].find(([n])=>n!==e.pointerId)?.[1];
            if(otherClient){
                const other={x:otherClient.x-rect.left,y:otherClient.y-rect.top};
                this.moving();const prior=Math.atan2(from.y-other.y,from.x-other.x),next=Math.atan2(to.y-other.y,to.x-other.x);
                // A move can arrive before ResizeObserver updates the projection.
                if(this.camera.cx*2!==this.canvas.clientWidth||this.camera.cy*2!==this.canvas.clientHeight)this.syncCamera();
                const anchor=this.unproject(other),{scale,bearing}=this;
                this.scale=clamp(this.scale*Math.hypot(to.x-other.x,to.y-other.y)/Math.max(1,Math.hypot(from.x-other.x,from.y-other.y)),this.scaleMin,this.scaleMax);
                this.bearing=((this.bearing-(next-prior)*180/Math.PI+540)%360)-180;this.syncCamera();
                const after=this.unproject(other);this.center=[this.center[0]+anchor[0]-after[0],this.center[1]+anchor[1]-after[1]];
                if(this.scale!==scale||this.bearing!==bearing)this.physicalChangedSincePaint=true;
                this.syncCamera();this.draw();this.gesture.set(e.pointerId,client); return;
            }
            if(this.moved||Math.hypot(to.x-from.x,to.y-from.y)>5){
                this.moving();this.syncCamera();const a=this.unproject(from),b=this.unproject(to);
                if(a[0]!==b[0]||a[1]!==b[1])this.physicalChangedSincePaint=true;
                this.center=[this.center[0]+a[0]-b[0],this.center[1]+a[1]-b[1]];this.syncCamera(); this.moved=true; this.gesture.set(e.pointerId,client); this.draw();
            }
        });
        const end=(e:PointerEvent)=>{
            if(!this.gesture.has(e.pointerId)) return;
            this.gesture.delete(e.pointerId);
            const began=this.tapFrame;
            if(!this.gesture.size){
                this.tapFrame=undefined;
                const recheck=this.orbitFeedbackMoved;
                this.orbitFeedbackMoved=undefined;
                if(recheck&&e.type==='pointerup'){
                    const r=this.canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
                    if(x>=0&&y>=0&&x<r.width&&y<r.height)this.onPointerOrbitRelease?.({x,y});
                }
            }
            if(e.type==='pointerup'&&!this.cancel&&!this.moved){
                const rect=this.canvas.getBoundingClientRect(),painted=this.paintedTapViewport;
                // Keep the armed pick for a fresh tap on a matching painted viewport.
                if(!began||began.width<=0||began.height<=0||rect.width<=0||rect.height<=0||
                    (painted&&(painted[0]!==this.canvas.clientWidth||painted[1]!==this.canvas.clientHeight))||
                    (['left','top','width','height'] as const).some(k=>
                        !Number.isFinite(began[k])||!Number.isFinite(rect[k])||Math.abs(began[k]-rect[k])>.5))return;
                this.pickingPointer=e.pointerType;
                try{this.emit('click',{x:e.clientX-rect.left,y:e.clientY-rect.top});}finally{this.pickingPointer='';}
            }
        };
        this.canvas.addEventListener('pointerleave',()=>{this.hoverClientX=NaN;});
        this.canvas.addEventListener('contextmenu',e=>e.preventDefault());
        this.canvas.addEventListener('keydown',e=>{
            if(e.altKey||e.metaKey||e.ctrlKey)return;
            if(e.key==='+'||e.key==='='||e.key==='-'){
                e.preventDefault();const scale=this.scale;
                if(e.key==='-')this.zoomOut();else this.zoomIn();
                if(this.scale!==scale){
                    this.invalidateCapturedTap();this.keyboardChangedSincePaint=true;
                    this.onKeyboardOrbitOrZoom?.();
                }
                return;
            }
            if(e.key==='Home'){
                e.preventDefault();
                const [lng,lat]=this.center,{scale,bearing,pitch}=this;
                if(this.onOwnedKeyboardHome){
                    if(e.isTrusted&&e.target===this.canvas&&this.canvas.ownerDocument.activeElement===this.canvas)
                        this.onOwnedKeyboardHome();
                }else this.resetView();
                if(this.center[0]!==lng||this.center[1]!==lat||this.scale!==scale||this.bearing!==bearing||this.pitch!==pitch){
                    this.invalidateCapturedTap();this.keyboardChangedSincePaint=true;
                    this.onKeyboardOrbitOrZoom?.();
                }
                return;
            }
            const delta=({ArrowLeft:[-60,0],ArrowRight:[60,0],ArrowUp:[0,-60],ArrowDown:[0,60]} as Record<string,number[]>)[e.key];
            if(delta){
                e.preventDefault();
                // Keyboard pan/orbit keeps the same quick live backdrop and exact idle redraw as dragging.
                this.moving();
                if(e.shiftKey){
                    const {bearing,pitch}=this;
                    this.setSceneView({bearing:bearing+delta[0]/4,pitch:pitch-delta[1]/4});
                    if(this.bearing!==bearing||this.pitch!==pitch){
                        this.invalidateCapturedTap();this.keyboardChangedSincePaint=true;
                        this.onKeyboardOrbitOrZoom?.();
                    }
                    return;
                }
                const [lng,lat]=this.center;
                const g=this.unproject({x:this.canvas.clientWidth/2+delta[0],y:this.canvas.clientHeight/2+delta[1]});
                this.setSceneView({center:g});
                if(this.center[0]!==lng||this.center[1]!==lat){
                    this.invalidateCapturedTap();this.keyboardChangedSincePaint=true;
                    this.onKeyboardPan?.();
                }
            }
        });
        this.canvas.addEventListener('pointerup',end);
        this.canvas.addEventListener('pointercancel',end);
        this.canvas.addEventListener('lostpointercapture',end);
        this.syncCamera();this.draw();
    }
    onOwnedKeyboardHome?:()=>void;
    onKeyboardPan?:()=>void;
    onKeyboardOrbitOrZoom?:()=>void;
    onWheelZoom?:()=>void;
    onPointerOrbitRelease?:(point:XY)=>void;
    stationaryPointerForKeyboard(){
        if(this.gesture.size||!Number.isFinite(this.hoverClientX)||!Number.isFinite(this.hoverClientY))return;
        const rect=this.canvas.getBoundingClientRect(),x=this.hoverClientX-rect.left,y=this.hoverClientY-rect.top;
        if(x>=0&&y>=0&&x<rect.width&&y<rect.height)return {x,y};
    }
    getCanvas(){return this.canvas;}
    getStyle(){return {glyphs:'schematic'};}
    on(event:string,callback:(event:any)=>void){
        let set=this.listeners.get(event);
        if(!set){set=new Set();this.listeners.set(event,set);}
        set.add(callback);
    }
    off(event:string,callback:(event:any)=>void){this.listeners.get(event)?.delete(callback);}
    invalidateCapturedTap(){
        // A changed tool or keyboard camera no longer owns the old click intent.
        // Its captured pointers still own pan/orbit/pinch.
        this.tapFrame=undefined;
    }
    invalidateCameraButtonTap(){
        this.invalidateCapturedTap();
        // Visible camera buttons use the same exact painted-pose gate as keys.
        this.keyboardChangedSincePaint=true;
    }
    private relative(e:MouseEvent){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    private emit(event:string,input:XY,mouseInspection=false){
        const tool=this.host.ownerDocument.getElementById('ui-container')?.dataset.tool;
        // A built stop's caption can inspect it or name a plan endpoint, never edit it.
        // Use the source coordinate unchanged so the planner can resolve the exact station name.
        const target=stationLabelTarget(input,this.stationLabelTargets,tool);
        const point=target?.anchor??input,c=target?.station??this.unproject(point);
        const stationCaption=event==='click'&&tool==='none'?target?.caption:undefined;
        for(const cb of this.listeners.get(event)??[])
            cb({point,lngLat:{lng:c[0],lat:c[1]},...(stationCaption?{stationCaption,captionOwner:this}:{}),
                ...(event==='mousemove'&&mouseInspection&&tool==='none'?{inspectionHoverOwner:this}:{})});
    }
    private resetView(){this.setSceneView({center:HOME,zoomScale:CITY.scale,bearing:0,pitch:0});}
    private syncCamera(){
        const fitted=this.routeFitTerminals?.camera;
        if(fitted&&(this.center[0]!==fitted[0]||this.center[1]!==fitted[1]||this.scale!==fitted[2]||this.pitch!==fitted[3]||this.bearing!==fitted[4]))
            this.routeFitTerminals=null;
        this.camera.update(this.center,this.scale,CITY.longitudeScale,this.pitch,this.bearing,this.canvas.clientWidth,this.canvas.clientHeight);
    }
    project(c:readonly number[]):XY{return this.camera.project(c);}
    unproject(p:XY):Geo{return this.camera.inverse(p);}
    getBounds(){this.syncCamera();const [w,s,e,n]=this.camera.bounds();return {getWest:()=>w,getSouth:()=>s,getEast:()=>e,getNorth:()=>n,toArray:()=>[[w,s],[e,n]]};}
    getPitch(){return this.pitch;}
    getBearing(){return this.bearing;}
    getCenter(){return {lng:this.center[0],lat:this.center[1]};}
    getZoom(){return streetZoomForScale(this.scale,this.center[1]);}
    jumpTo(view:MapView){
        return this.setSceneView({center:view.center,zoomScale:schematicScaleForZoom(view.zoom,view.center[1]),pitch:view.pitch,bearing:view.bearing});
    }
    zoomIn(){this.changeZoom(1.35);}
    zoomOut(){this.changeZoom(1/1.35);}
    setPitch(degrees:number){return this.setSceneView({pitch:degrees});}
    setBearing(degrees:number){return this.setSceneView({bearing:degrees});}
    resize(){this.syncCamera();this.draw();return this;}
    setSceneView(v:{center?:readonly number[];zoomScale?:number;pitch?:number;bearing?:number}){
        if(v.center?.length===2&&v.center.every(Number.isFinite))this.center=[v.center[0],v.center[1]];
        if(Number.isFinite(v.zoomScale))this.scale=clamp(v.zoomScale!,this.scaleMin,this.scaleMax);
        if(Number.isFinite(v.pitch))this.pitch=clamp(v.pitch!,0,59);
        if(Number.isFinite(v.bearing))this.bearing=((v.bearing!+180)%360+360)%360-180;
        this.syncCamera();this.draw();return this;
    }
    setCityBuildings(data:CityBuildingFeatures){
        this.cityVolumes.load(data);this.volumeKey='';this.host.dataset.mappedFootprints=String(this.cityVolumes.count);this.draw();
    }
    setCityBuildingsVisible(visible:boolean){this.cityVolumeVisibility=visible;if(!visible){this.host.dataset.visibleFootprints='0';this.host.dataset.extrudedBuildings='0';}this.volumeKey='';this.draw();}
    private rebuildHeadings(){
        this.normalRailRevision++;
        this.inspectionPathsEpoch={};this.inspectionHoverPaths=undefined;
        this.routeFitTerminals=null;
        this.headingIndex.clear();this.speedParents.clear();const data=this.getSource('lines')?.data;
        for(const feature of !data?[]:'features' in data?data.features:[data]){
            if(feature.geometry.type!=='LineString')continue;const path=feature.geometry.coordinates as number[][];
            if(feature.id!==undefined)this.speedParents.set(String(feature.id),speedParent(path,feature.properties?.trackCount??2,!!feature.properties?.sharedWith));
            for(let i=0;i<path.length;i++){
                const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
                this.headingIndex.set(path[i].map(n=>n.toFixed(5)).join(','), Math.atan2((b[0]-a[0])*CITY.longitudeScale,b[1]-a[1]));
            }
        }
    }
    private drawCityVolumes(target:CanvasRenderingContext2D,w:number,h:number,dpr:number,night:boolean){
        if(!this.cityVolumeVisibility||!this.cityVolumes.count)return;
        const depth=this.getLayer('lines-depth')?.layout?.visibility==='visible';
        const key=[w,h,dpr,this.scale,...this.center,this.pitch,this.bearing,+night,+depth].join(':');
        if(key!==this.volumeKey&&this.volumeKey&&performance.now()<this.motionUntil&&reprojectBackdrop(target,this.volumeLayer,this.volumeCamera,this.camera,w,h))return;
        if(key!==this.volumeKey){
            Object.assign(this.volumeCamera,this.camera);
            this.volumeKey=key;this.volumeLayer.width=Math.round(w*dpr);this.volumeLayer.height=Math.round(h*dpr);
            const ctx=this.volumeLayer.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);
            const stats=this.cityVolumes.paint(ctx,this.camera,night,depth);
            this.host.dataset.visibleFootprints=String(stats.visible);this.host.dataset.extrudedBuildings=String(stats.extruded);
        }
        target.drawImage(this.volumeLayer,0,0,w,h);
    }
    private changeZoom(factor:number,p={x:this.canvas.clientWidth/2,y:this.canvas.clientHeight/2}){
        this.syncCamera();const a=this.unproject(p);this.scale=clamp(this.scale*factor,this.scaleMin,this.scaleMax);this.syncCamera();
        const b=this.unproject(p);this.center=[this.center[0]+a[0]-b[0],this.center[1]+a[1]-b[1]];this.syncCamera();this.draw();
    }
    focusJourney():boolean{
        const points:Geo[]=[];let hasPath=false;
        const valid=(g:unknown):g is Geo=>Array.isArray(g)&&g.length>=2&&g.slice(0,2).every(Number.isFinite)&&Math.abs(g[0])<=180&&Math.abs(g[1])<=90;
        for(const id of ['journey-route','journey-walk','journey-full-walk','journey-road','journey-points']){
            const layer=this.getLayer(id);if(!layer||layer.layout?.visibility==='none')continue;
            for(const feature of this.features(layer)){
                const coords=feature.geometry.coordinates;
                if(feature.geometry.type==='LineString'&&Array.isArray(coords)&&coords.length>=2&&coords.every(valid)){
                    hasPath||=coords.some(p=>p[0]!==coords[0][0]||p[1]!==coords[0][1]);
                    for(const p of coords)points.push(p);
                }else if(feature.geometry.type==='Point'&&valid(coords))points.push(coords);
            }
        }
        if(!hasPath)return false;
        const map=this.canvas.getBoundingClientRect(),w=map.width,h=map.height;
        const ui=this.host.ownerDocument.getElementById('ui-container');
        const obstacles=this.consoleObstacles(ui);
        const dock=ui?.querySelector('.transit-dock')?.getBoundingClientRect();
        // A compact side-by-side canvas can already end above its dock.
        const separateDock=map.left>0&&dock&&dock.width>0&&dock.height>0&&dock.top>=map.bottom&&dock.left<map.right&&dock.right>map.left;
        const footerInset=w<701?(separateDock?24:104):52;
        // Reserve space for the endpoint tags and path casing as well as their coordinates.
        const rect=clearGroundRect({left:19,top:56,right:w-19,bottom:h-footerInset},obstacles);
        if(!rect)return false;
        const space={left:rect.left+19,top:rect.top+18,right:rect.right-19,bottom:rect.bottom-18};
        this.syncCamera();
        const result=fitGroundPoints(this.camera,points,space,this.scaleMin,125000);
        if(!result)return false;
        this.setSceneView(result);return true;
    }
    private consoleObstacles(ui:HTMLElement|null):LabelBounds[]{
        const canvas=this.canvas.getBoundingClientRect(),out:LabelBounds[]=[];
        if(ui)for(const selector of ['[aria-label="Map camera"]','.ac-start:not([hidden])',...(ui.dataset.panel==='open'?['#map-inspector']:[])]){
            const r=ui.querySelector(selector)?.getBoundingClientRect();
            if(r?.width&&r.height)out.push({left:r.left-canvas.left,top:r.top-canvas.top,right:r.right-canvas.left,bottom:r.bottom-canvas.top});
        }
        return out;
    }
    hasPaddedFitViewport(padding:Partial<GroundRect>){return this.paddedFitRect(padding)!==null;}
    private paddedFitRect(value?:number|Partial<GroundRect>):GroundRect|null{
        const inset=(edge:keyof GroundRect)=>{const n=typeof value==='number'?value:value?.[edge];return n!==undefined&&Number.isFinite(n)?Math.max(0,n):0;};
        const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
        const rect={left:inset('left'),top:inset('top'),right:w-inset('right'),bottom:h-inset('bottom')};
        return w&&h&&rect.right-rect.left>=16&&rect.bottom-rect.top>=16?rect:null;
    }
    private fitScaleLimit(maxZoom:number|undefined,latitude:number){
        return maxZoom!==undefined&&Number.isFinite(maxZoom)?
            clamp(schematicScaleForZoom(maxZoom,latitude),this.scaleMin,this.scaleMax):125000;
    }
    private compactServiceCameraBlocker():GroundRect|null{
        const doc=this.host?.ownerDocument,win=doc?.defaultView;
        if(!win?.matchMedia('(max-width:700px)').matches)return null;
        const controls=doc.getElementById('ui-container')?.querySelector<HTMLElement>('[aria-label="Map camera"]');
        if(!controls||win.getComputedStyle(controls).visibility!=='visible')return null;
        const c=controls.getBoundingClientRect(),m=this.canvas.getBoundingClientRect();
        if(![c.left,c.top,c.right,c.bottom,m.left,m.top,m.right,m.bottom].every(Number.isFinite)||
            c.width<=0||c.height<=0||c.right<=m.left||c.left>=m.right||c.bottom<=m.top||c.top>=m.bottom)return null;
        return {left:c.left-m.left,top:c.top-m.top,right:c.right-m.left,bottom:c.bottom-m.top};
    }
    private serviceFitTouchesCamera(view:NonNullable<ReturnType<typeof fitGroundPoints>>,points:readonly LonLat[],
            lineId:number|string|null,box:GroundRect,pitch=this.pitch,bearing=this.bearing):boolean{
        const camera=new CityCamera();
        camera.update(view.center,view.zoomScale,CITY.longitudeScale,pitch,bearing,this.canvas.clientWidth,this.canvas.clientHeight);
        const distance=(p:XY)=>Math.hypot(Math.max(box.left-p.x,0,p.x-box.right),Math.max(box.top-p.y,0,p.y-box.bottom));
        const corners=[{x:box.left,y:box.top},{x:box.right,y:box.top},{x:box.left,y:box.bottom},{x:box.right,y:box.bottom}];
        const overlapsStroke=(path:XY[],radius:number)=>path.some((b,i)=>{
            if(distance(b)<=radius)return true;
            if(!i)return false;
            const a=path[i-1];
            if(Math.max(a.x,b.x)+radius<box.left||Math.min(a.x,b.x)-radius>box.right||
               Math.max(a.y,b.y)+radius<box.top||Math.min(a.y,b.y)-radius>box.bottom)return false;
            // A segment can cross a control while both vertices are clear.
            const crossesSide=(from:number,to:number,alongFrom:number,alongTo:number,side:number,min:number,max:number)=>{
                if(from===to)return false;
                const t=(side-from)/(to-from),along=alongFrom+t*(alongTo-alongFrom);
                return t>=0&&t<=1&&along>=min&&along<=max;
            };
            if([box.left,box.right].some(x=>crossesSide(a.x,b.x,a.y,b.y,x,box.top,box.bottom))||
               [box.top,box.bottom].some(y=>crossesSide(a.y,b.y,a.x,b.x,y,box.left,box.right)))return true;
            return corners.some(c=>segment(c,a,b)<=radius);
        });
        const layer=this.getLayer('stations-points');
        if(layer&&layer.layout?.visibility!=='none'){
            const anchors=new Set(points.map(p=>p[0]+','+p[1]));
            if(this.features(layer).some(f=>f.geometry.type==='Point'&&anchors.has(f.geometry.coordinates.join(','))&&
                distance(camera.project(f.geometry.coordinates))<=5.6))return true;
        }
        for(const id of ['lines-main','lines-depth','lines-glow','lines-speed']){
            const layer=this.getLayer(id);
            if(!layer||layer.layout?.visibility==='none')continue;
            for(const f of this.features(layer)){
                const speed=id==='lines-speed',parent=speed?f.properties?.lineId:f.id;
                if(f.geometry.type!=='LineString'||(lineId!==null&&parent!==lineId))continue;
                const path=f.geometry.coordinates,selected=this.states.get('lines:'+parent)?.selected;
                if(speed){
                    const source=this.speedParents.get(String(parent));
                    if(overlapsStroke(speedPath(camera,path,source),selected?4.2:source?.shared?2.2:1.5))return true;
                }else if(id==='lines-glow'){
                    if(selected&&overlapsStroke(path.map((p:LonLat)=>camera.project(p)),6))return true;
                }else{
                    const {center,halfWidth}=corridorMetrics(camera.s,f.properties?.trackCount??2,!!f.properties?.sharedWith);
                    if(overlapsStroke(trackPath(camera,path,center),halfWidth+(selected?3.2:0)))return true;
                }
            }
        }
        return false;
    }
    /** Exact rendered track, not a geographic box with four imaginary corners. */
    fitRoutePath(points:readonly LonLat[],padding:Partial<GroundRect>,maxZoom:number,latitude:number,lineId:number|string|null=null,northUp=false):boolean{
        const rect=this.paddedFitRect(padding);
        if(!rect)return false;
        this.syncCamera();
        // Solve a requested north-up view before committing it. An obstructed fit must not move the map.
        const pitch=northUp?0:this.pitch,bearing=northUp?0:this.bearing;
        const camera=northUp?new CityCamera():this.camera;
        if(northUp)camera.update(this.center,this.scale,CITY.longitudeScale,pitch,bearing,this.canvas.clientWidth,this.canvas.clientHeight);
        const max=this.fitScaleLimit(maxZoom,latitude);
        // Give terminal captions one line of room at a top corner, without losing
        // a physically possible fit on crowded screens where the margin cannot fit.
        let captionFit:ReturnType<typeof fitGroundPoints>=null;
        if(lineId!==null&&this.getLayer('stations-points')?.layout?.visibility!=='none'){
            const credit=this.credit.getBoundingClientRect(),frame=this.canvas.getBoundingClientRect();
            const nearTop=credit.width>0&&credit.height>0&&credit.top>=frame.top&&credit.top-frame.top<rect.top+24;
            const captionTop=Math.max(MAP_LABEL_TOP+11,nearTop?Math.ceil(credit.bottom-frame.top)+12:0);
            if(captionTop>rect.top)captionFit=fitGroundPoints(camera,points,{...rect,top:captionTop},this.scaleMin,max);
        }
        let result=captionFit??fitGroundPoints(camera,points,rect,this.scaleMin,max);
        if(!result)return false;
        const blocker=this.compactServiceCameraBlocker();
        if(blocker&&this.serviceFitTouchesCamera(result,points,lineId,blocker,pitch,bearing)){
            // Use the existing fit in the four clear regions. Keep the current
            // camera if none can contain the selected route at an allowed scale.
            const gutter=8;
            const candidates=[
                {...rect,right:Math.min(rect.right,blocker.left-gutter)},
                {...rect,left:Math.max(rect.left,blocker.right+gutter)},
                {...rect,bottom:Math.min(rect.bottom,blocker.top-gutter)},
                {...rect,top:Math.max(rect.top,blocker.bottom+gutter)}
            ];
            let clear:typeof result|null=null;
            for(const r of candidates){
                if(r.right-r.left<64||r.bottom-r.top<64)continue;
                const fit=fitGroundPoints(camera,points,r,this.scaleMin,max);
                if(fit&&(!clear||fit.zoomScale>clear.zoomScale)&&!this.serviceFitTouchesCamera(fit,points,lineId,blocker,pitch,bearing))clear=fit;
            }
            if(!clear)return false;
            result=clear;
        }
        this.setSceneView(northUp?{...result,pitch,bearing}:result);
        this.routeFitTerminals=lineId!==null&&points.length>1?
            {lineId,points:[points[0],points[points.length-1]],camera:this.fittedCameraStamp()}:null;
        return true;
    }
    private fittedCameraStamp(){return [...this.center,this.scale,this.pitch,this.bearing];}
    fittedTerminalPoints(lineId:number|string){
        return this.routeFitTerminals?.lineId===lineId?this.routeFitTerminals.points:null;
    }
    restoreFittedTerminalPriority(lineId:number|string,terminals:readonly FittedTerminal[]){
        this.routeFitTerminals={lineId,points:terminals.map(t=>t.point),camera:this.fittedCameraStamp(),restoredTerminals:terminals};
        this.draw();
    }
    fitBounds(bounds:{getWest:()=>number;getEast:()=>number;getNorth:()=>number;getSouth:()=>number},options:any={}){
        const rect=this.paddedFitRect(options.padding);
        if(!rect)return this;
        const west=bounds.getWest(),east=bounds.getEast(),south=bounds.getSouth(),north=bounds.getNorth();
        this.syncCamera();
        // Measure the translated view, not a centred fit followed by a perspective-distorting shift.
        const result=fitGroundBox(this.camera,[west,south,east,north],rect,this.scaleMin,this.fitScaleLimit(options.maxZoom,(north+south)*.5));
        return result?this.setSceneView(result):this;
    }
    addMarker(el:HTMLElement,coords:Geo){
        el.classList.add('schematic-marker');this.host.append(el);this.markers.set(el,coords);this.draw();
        return {remove:()=>{this.markers.delete(el);el.remove();}};
    }
    addSource(id:string,source:{data:Data}){
        const refresh=()=>{
            if(id==='lines')this.rebuildHeadings();
            else if(id==='lines-speed'){this.inspectionPathsEpoch={};this.inspectionHoverPaths=undefined;}
            this.draw();
        };
        const s={data:source.data,setData:(d:Data)=>{s.data=d;refresh();}};
        this.sources.set(id,s);refresh();
    }
    getSource(id:string){return this.sources.get(id);}
    addLayer(l:Layer){this.layers.push(l);this.draw();}
    getLayer(id:string){return this.layers.find(l=>l.id===id);}
    setLayoutProperty(id:string,_key:string,value:string){
        const l=this.getLayer(id); if(l){
            if((id==='lines-main'||id==='lines-glow')&&(l.layout?.visibility==='none')!==(value==='none'))this.normalRailRevision++;
            if((id==='lines-main'||id==='lines-depth'||id==='lines-speed'||id==='stations-points')&&
                (l.layout?.visibility==='none')!==(value==='none')){
                this.inspectionPathsEpoch={};this.inspectionHoverPaths=undefined;
            }
            l.layout={...l.layout,visibility:value};if(id==='mapped-buildings'&&this.cityVolumeVisibility!==(value!=='none'))this.setCityBuildingsVisible(value!=='none');this.draw();
        }
    }
    setFeatureState(target:{source:string;id:number|string},data:Record<string,any>){
        if(target.source==='lines'&&data.selected===false&&this.routeFitTerminals?.lineId===target.id)this.routeFitTerminals=null;
        const key=target.source+':'+target.id,previous=this.states.get(key);
        if(target.source==='lines'&&'selected' in data&&!!previous?.selected!==!!data.selected)this.normalRailRevision++;
        this.states.set(key,{...previous,...data});this.draw();
    }
    getFeatureState(target:{source:string;id:number|string}){return {...this.states.get(target.source+':'+target.id)};}
    private state(l:Layer,f:Feature){return this.states.get(l.source+':'+f.id)??{};}
    private features(l:Layer){
        const d=this.sources.get(l.source)?.data;return d?'features' in d?d.features:[d]:[];
    }
    private displayedStationHeading(f:Feature){
        const heading=this.headingIndex.get(f.geometry.coordinates.map((n:number)=>n.toFixed(5)).join(','));
        const bearing=f.properties?.bearing;
        return heading??(Number.isFinite(bearing)?Number(bearing)*Math.PI/180:undefined);
    }
    // Remove may prefer the visible platform surface, not its larger touch halo.
    renderedStationCoreAt(point:XY,unique=false){
        const layer=this.getLayer('stations-points');
        if(!layer||layer.layout?.visibility==='none')return;
        let closest=Infinity,id:number|undefined;
        for(const f of this.features(layer)){
            const stationId=f.properties?.id;
            if(f.geometry.type!=='Point'||typeof stationId!=='number')continue;
            const coord=f.geometry.coordinates,ground=this.project(coord);
            // Match the scene painter's viewport cull before testing an otherwise visible deck.
            if(ground.x<-40||ground.y<-40||ground.x>this.canvas.clientWidth+40||ground.y>this.canvas.clientHeight+40)continue;
            const heading=this.displayedStationHeading(f);
            const deck=heading===undefined?null:platformFootprint(this.camera,coord,heading,!!this.state(layer,f).selected,f.properties?.platformLengthM);
            const center=this.camera.project(coord,deck&&this.camera.sp?4:0);
            const distance=Math.hypot(point.x-center.x,point.y-center.y);
            if(!unique&&distance>closest)continue;
            let inside=distance<=STATION_DOT_CORE_RADIUS;
            if(deck){
                // Use only the actual top face, not extruded side faces or its stroke.
                inside=false;
                for(let i=0,j=deck.top.length-1;i<deck.top.length;j=i++){
                    const a=deck.top[i],b=deck.top[j];
                    if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
                }
            }
            if(inside){
                if(unique&&id!==undefined)return;
                id=stationId;closest=distance;
            }
        }
        return id;
    }
    /** A solid, painted Normal Express ribbon is not the physical track under its broad touch target. */
    expressRibbonRemovalIntent(hits:readonly QueryHit[],canonical:readonly Feature[]):number|false|undefined{
        const paint=this.paintedExpressFrame;
        // Normal Express ink outlives a layer toggle until the new frame paints.
        if(paint&&(paint.revision!==this.normalRailRevision||paint.features!==canonical||
            paint.view!==[this.canvas.clientWidth,this.canvas.clientHeight,this.scale,this.pitch,this.bearing,...this.center].join(':')))return false;
        const main=this.getLayer('lines-main');
        if(!main||main.source!=='lines'||main.layout?.visibility==='none')return;
        if(['lines-depth','lines-speed'].some(id=>{const l=this.getLayer(id);return l&&l.layout?.visibility!=='none';}))return;
        const rails=hits.filter(hit=>hit.source==='lines');
        const exact=rails.filter(hit=>hit.properties?.sharedWith&&hit.distance<=
            corridorMetrics(this.scale,hit.properties.trackCount??2,true).size/2);
        if(!exact.length)return;
        if(exact.length>1)return false;
        const express=exact[0],parentId=express.properties?.sharedWith;
        const source=this.getSource('lines')?.data;
        const owner=canonical.find(route=>route.id===express.id&&route.properties?.id===express.id);
        const parent=canonical.find(route=>route.id===parentId&&route.properties?.id===parentId&&!route.properties.sharedWith);
        if(!paint||!source||!('features' in source)||source.features!==canonical||!owner||!parent||
            typeof express.id!=='number'||owner.properties!==express.properties||owner.geometry!==express.geometry||
            owner.geometry!==parent.geometry)return false;
        // Never choose another route from an exact Express hit, even if it is only in the loose cluster.
        const other=rails.filter(hit=>hit!==express);
        if(other.some(hit=>hit.id!==parentId||hit.geometry!==parent.geometry||hit.properties!==parent.properties))return false;
        // A stroke that actually meets its own physical parent keeps existing shared-track semantics.
        const glow=this.getLayer('lines-glow');
        if(other.some(hit=>{
            const selected=this.state(main,hit).selected;
            const {halfWidth}=corridorMetrics(this.scale,hit.properties?.trackCount??2,false);
            return hit.distance<=Math.max(halfWidth+(selected?3.2:0),selected&&glow&&glow.layout?.visibility!=='none'?6:0);
        }))return;
        return express.id;
    }
    queryInspectionHover(point:XY,opts:{layers:string[]}){
        const speed=this.getLayer('lines-speed'),depth=this.getLayer('lines-depth'),main=this.getLayer('lines-main');
        const showSpeed=!!speed&&speed.layout?.visibility!=='none',showDepth=!!depth&&depth.layout?.visibility!=='none';
        const layer=showSpeed!==showDepth?(showSpeed?speed:depth):undefined,c=this.camera;
        // Only the active diagnostic on a current CSS viewport can lend a path.
        const data=layer&&this.getSource(layer.source)?.data;
        if(this.removed||!layer||!data||layer.source!==(showSpeed?'lines-speed':'lines')||this.pickingPointer==='touch'||
            !opts.layers.includes(layer.id)||(main&&main.layout?.visibility!=='none')||
            this.canvas.clientWidth!==c.cx*2||this.canvas.clientHeight!==c.cy*2||
            c.x!==this.center[0]||c.y!==this.center[1]||c.s!==this.scale)return this.queryRenderedFeatures(point,opts);
        const view=[c.x,c.y,c.s,c.cs,c.sn,c.cp,c.sp,c.f,c.cx,c.cy,c.lonRatio,this.pitch,this.bearing];
        if(!view.every(Number.isFinite))return this.queryRenderedFeatures(point,opts);
        let memo=this.inspectionHoverPaths;
        if(!memo||memo.epoch!==this.inspectionPathsEpoch||memo.layer!==layer||memo.data!==data||
            !view.every((n,i)=>Object.is(n,memo!.view[i]))){
            memo={epoch:this.inspectionPathsEpoch,layer,data,view,paths:new WeakMap(),vertices:0,count:0};
            this.inspectionHoverPaths=memo;
        }
        return this.queryRenderedFeatures(point,opts,memo);
    }
    queryRenderedFeatures(point:XY,opts:{layers:string[]},inspection?:InspectionHoverPaths){
        const hits:QueryHit[]=[];
        for(const id of opts.layers){
            const l=this.getLayer(id);if(!l||l.layout?.visibility==='none')continue;
            for(const f of this.features(l)){
                const coords=f.geometry.coordinates;
                let distance=Infinity;
                let tolerance=id==='demand-bubbles'?18:this.pickingPointer==='touch'?22:14;
                if(f.geometry.type==='Point'){
                    const p=this.project(coords);distance=Math.hypot(point.x-p.x,point.y-p.y);
                    const angle=this.headingIndex.get(coords.map((n:number)=>n.toFixed(5)).join(','));
                    if(id==='stations-points'&&this.scale>=18000&&angle!==undefined){
                        const len=Math.min(280,Math.max(30,Number(f.properties?.platformLengthM)||102))/2/DEG_M;
                        const dx=Math.sin(angle)*len/CITY.longitudeScale,dy=Math.cos(angle)*len;
                        distance=Math.min(distance,segment(point,this.project([coords[0]-dx,coords[1]-dy]),this.project([coords[0]+dx,coords[1]+dy])));
                    }
                }else if(f.geometry.type==='LineString'){
                    // Picking follows the same corridor centre and half-width as its visible rails.
                    const thin=id==='lines-speed';
                    const corridor=corridorMetrics(this.scale,f.properties?.trackCount??2,!!f.properties?.sharedWith);
                    const parent=thin?this.speedParents.get(String(f.properties?.lineId)):undefined;
                    const memo=inspection?.layer===l?inspection:undefined;
                    let sample=memo?.paths.get(f);
                    if(sample&&(sample.coords!==coords||sample.parent!==parent||sample.offset!==corridor.center))sample=undefined;
                    const path=sample?.points??(thin?speedPath(this.camera,coords,parent):trackPath(this.camera,coords,corridor.center));
                    if(!sample&&memo&&path.length>=2&&memo.count<2048&&memo.vertices+path.length<=24000){
                        let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
                        for(const p of path){
                            left=Math.min(left,p.x);top=Math.min(top,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
                        }
                        if([left,top,right,bottom].every(Number.isFinite)){
                            sample={coords,offset:corridor.center,parent,points:path,bounds:{left,top,right,bottom}};
                            memo.paths.set(f,sample);memo.vertices+=path.length;memo.count++;
                        }
                    }
                    if(!thin)tolerance=Math.max(tolerance,corridorHitRadius(corridor,this.pickingPointer==='touch'));
                    // A straight projected segment cannot approach from beyond
                    // its whole-path bounds. Leave a pixel for rounding, then
                    // use the original distance and stable sort on real candidates.
                    if(sample){
                        const {left,top,right,bottom}=sample.bounds,pad=tolerance+1;
                        if(point.x<left-pad||point.x>right+pad||point.y<top-pad||point.y>bottom+pad)continue;
                    }
                    for(let j=1;j<path.length;j++)distance=Math.min(distance,segment(point,path[j-1],path[j]));
                }
                if(distance<=tolerance)hits.push({...f,source:l.source,distance});
            }
        }
        return hits.sort((a,b)=>a.distance-b.distance);
    }
    private draw(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});}
    private paintAtlas(target:CanvasRenderingContext2D,w:number,h:number,dpr:number){
        if(!this.atlas)return;
        const key=[w,h,dpr,this.scale,...this.center,this.pitch,this.bearing].join(':');
        if(key!==this.atlasKey&&this.atlasKey&&performance.now()<this.motionUntil&&reprojectBackdrop(target,this.atlasLayer,this.atlasCamera,this.camera,w,h))return;
        if(key!==this.atlasKey){
            Object.assign(this.atlasCamera,this.camera);
            this.atlasKey=key;
            this.atlasLayer.width=Math.round(w*dpr);this.atlasLayer.height=Math.round(h*dpr);
            const ctx=this.atlasLayer.getContext('2d');
            if(!ctx)return;
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.lineJoin='round';ctx.lineCap='round';
            const apply=(paths:readonly number[][][],paint:string,width=0)=>{
                ctx.beginPath();
                for(const path of paths){
                    path.forEach(([dx,dy],i)=>{
                        const [ox,oy]=this.atlas!.meta?.originE5??[10045000,1370000];
                        const p=this.project([(ox+dx)/1e5,(oy+dy)/1e5]);
                        if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);
                    });
                    if(!width)ctx.closePath();
                }
                if(width){ctx.strokeStyle=paint;ctx.lineWidth=width;ctx.stroke();}
                else{ctx.fillStyle=paint;ctx.fill();}
            };
            const night=darkAtlas();
            apply(this.atlas.park,night?'#203936':'#c8dfc9');
            if(this.parks){
                const [ox,oy]=this.parks.meta.originE5;
                ctx.fillStyle=night?'#254442':'#bcddca';
                for(const polygon of this.parks.polygons){
                    ctx.beginPath();for(const ring of polygon){
                        ring.forEach(([dx,dy],i)=>{const p=this.project([(ox+dx)/1e5,(oy+dy)/1e5]);
                            if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});ctx.closePath();
                    }ctx.fill('evenodd');
                }
            }
            if(ACTIVE_CITY==='new-york')apply(this.atlas.water,night?'#132d49':'#a8cfe7');
            if(this.corridor){
                apply(this.corridor.canals,night?atlasInk.canal:'#b0cfd4',1.05);
                apply(this.corridor.arterials,night?'#363b40':'#dfddda',1.85);
                apply(this.corridor.arterials,night?'#4b4d52':'#fffefa',.91);
            }
            const origin=this.atlas.meta?.originE5??[10045000,1370000];
            if(this.scale>3300)apply(visibleAtlasRoads(this.atlas.minor,this.camera,origin,w,h,dpr),night?'#343740':'#fcfbf9',.76);
            const roads=visibleAtlasRoads(this.atlas.road,this.camera,origin,w,h,dpr);
            apply(roads,night?'#363b40':'#dfddda',1.85);apply(roads,night?'#4b4d52':'#fffefa',.91);
            if(ACTIVE_CITY==='bangkok')apply(this.atlas.water,night?'#132d49':'#a8cfe7');
        }
        target.drawImage(this.atlasLayer,0,0,w,h);
    }
    private paintBuildings(target:CanvasRenderingContext2D,w:number,h:number,dpr:number,layer:Layer){
        const data=this.sources.get(layer.source)?.data;
        if(!data)return;
        const key=[w,h,dpr,this.scale,...this.center,this.pitch,this.bearing].join(':');
        if(key!==this.buildingKey||data!==this.buildingData){
            this.buildingKey=key;this.buildingData=data;
            this.buildingLayer.width=Math.round(w*dpr);this.buildingLayer.height=Math.round(h*dpr);
            const ctx=this.buildingLayer.getContext('2d');if(!ctx)return;
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=darkAtlas()?atlasInk.buildings:'#b29e89a3';ctx.beginPath();
            for(const f of this.features(layer)){
                if(f.geometry.type!=='Polygon')continue;
                const ring=f.geometry.coordinates[0] as Geo[];
                if(ring.length<4)continue;
                const a=this.project(ring[0]);
                if(a.x< -70||a.y< -70||a.x>w+70||a.y>h+70)continue;
                ctx.moveTo(a.x,a.y);
                for(let i=1;i<ring.length;i++){const p=this.project(ring[i]);ctx.lineTo(p.x,p.y);}
                ctx.closePath();
            }
            ctx.fill();
        }
        target.drawImage(this.buildingLayer,0,0,w,h);
    }
    private paint(){
        const ctx=this.ctx,w=this.canvas.clientWidth,h=this.canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
        if(w<=0||h<=0)return;this.syncCamera();
        const projection=[w,h,this.scale,this.pitch,this.bearing,...this.center];
        const view=projection.join(':');
        if(view!==this.lastView){
            this.lastView=view;window.clearTimeout(this.moveTimer);
            this.moveTimer=window.setTimeout(()=>{if(!this.removed)for(const fn of this.listeners.get('moveend')??[])fn({target:this});},95);
        }
        if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);}
        ctx.setTransform(dpr,0,0,dpr,0,0);ctx.globalAlpha=1;
        const night=darkAtlas();
        ctx.fillStyle=night?'#24262c':ACTIVE_CITY==='new-york'?'#f1f0ed':'#f6f0e3';ctx.fillRect(0,0,w,h);
        if(!this.atlas){const grid=Math.max(34,this.scale*.01);
        const origin=this.project(HOME);ctx.beginPath();ctx.strokeStyle=night?atlasInk.grid:'#ebe3d5';ctx.lineWidth=1;
        for(let x=((origin.x%grid)+grid)%grid;x<w;x+=grid){ctx.moveTo(x,0);ctx.lineTo(x,h);}
        for(let y=((origin.y%grid)+grid)%grid;y<h;y+=grid){ctx.moveTo(0,y);ctx.lineTo(w,y);}
        ctx.stroke();}ctx.lineCap='round';ctx.lineJoin='round';ctx.textAlign='center';
        const line=(coords:Geo[],stroke:string,width:number,dashes:number[]=[],offset=0)=>{
            ctx.beginPath();coords.forEach((c,i)=>{const p=this.project(c);i?ctx.lineTo(p.x,p.y+offset):ctx.moveTo(p.x,p.y+offset);});
            ctx.setLineDash(dashes);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();ctx.setLineDash([]);
        };
        if(!this.atlas&&ACTIVE_CITY==='bangkok')line(RIVER,'#9bbeca',clamp(this.scale*.0031,9,50));
        // Abstract corridors give orientation without pretending to be a street map.
        const spines:Geo[][]=[
          [[100.431,13.783],[100.461,13.775],[100.486,13.764],[100.512,13.759],[100.547,13.755],[100.59,13.752]],
          [[100.441,13.735],[100.477,13.736],[100.50,13.7365],[100.531,13.733],[100.578,13.733]],
          [[100.531,13.85],[100.527,13.813],[100.527,13.772],[100.536,13.738],[100.55,13.694]],
          [[100.469,13.827],[100.47,13.784],[100.476,13.749],[100.479,13.715],[100.47,13.686]],
        ];
        if(this.atlas)this.paintAtlas(ctx,w,h,dpr);else if(ACTIVE_CITY==='bangkok')for(const spine of spines){line(spine,'#ded1bd',2.1);line(spine,'#fff9ee',.85);}
        this.drawCityVolumes(ctx,w,h,dpr,night);
        const journeyData=this.getSource('journey-points')?.data;
        const journeySelected=!!(journeyData&&('features' in journeyData?journeyData.features.length:1))||this.host.ownerDocument.querySelector('#ui-container[data-inspector="demand-details"][data-panel="open"]');
        const annotationRects:number[][]=[],stationDots:StationDotFootprint[]=[],stationDecks:StationDeckFootprint[]=[];
        const armedLayer=this.getLayer('blueprint-armed-handle');
        const armedPoint=armedLayer&&armedLayer.layout?.visibility!=='none'?this.features(armedLayer)[0]:undefined;
        const armedAt=armedPoint?.geometry.type==='Point'?this.project(armedPoint.geometry.coordinates):null;
        const ordinaryRects:number[][]=armedAt?[]:annotationRects,protectedSpeedRects:number[][]=[];
        const chipOverlap=(a:number[],b:number[])=>a[0]<=b[2]+3&&a[2]>=b[0]-3&&a[1]<=b[3]+2&&a[3]>=b[1]-2;
        const chip=(x:number,y:number,label:string,background:string,ink:string,speedMark?:Feature)=>{
            ctx.save();ctx.font='600 10px system-ui,sans-serif';
            const halfWidth=(ctx.measureText(label).width+10)/2,halfHeight=8.5;
            const bounds=(cx:number,cy:number,hw=halfWidth)=>[cx-hw,cy-halfHeight,cx+hw,cy+halfHeight];
            const fits=(b:number[],rects:number[][])=>b[0]>=1&&b[2]<=w-1&&b[1]>=1&&b[3]<=h-1&&!rects.some(r=>chipOverlap(b,r));
            let b=bounds(x,y);
            if(!fits(b,ordinaryRects)){ctx.restore();return;}
            ordinaryRects.push(b);
            if(armedAt&&speedMark&&Math.hypot(Math.max(b[0]-armedAt.x,0,armedAt.x-b[2]),Math.max(b[1]-armedAt.y,0,armedAt.y-b[3]))<10){
                // Shift only a colliding chip; don't take a neighbor's normal label position.
                const speedLayer=this.getLayer('blueprint-speed-dots'),siblings=speedLayer?this.features(speedLayer):[];
                const reserved=siblings.flatMap(other=>{
                    if(other===speedMark||other.geometry.type!=='Point'||!Number.isFinite(Number(other.properties?.speed)))return [];
                    const p=this.project(other.geometry.coordinates);
                    if(Math.abs(p.x-armedAt.x)>105||Math.abs(p.y-armedAt.y)>80)return [];
                    const text=String(other.properties?.label??(Number(other.properties?.speed)+' km/h'));
                    return [bounds(p.x,p.y-13,(ctx.measureText(text).width+10)/2)];
                });
                const gap=11; // 8px marker radius including rim, plus 3px of air.
                const slots=[[x,armedAt.y-gap-halfHeight],[x,armedAt.y+gap+halfHeight],
                    [armedAt.x-gap-halfWidth,y],[armedAt.x+gap+halfWidth,y]];
                slots.sort((a,b)=>Math.hypot(a[0]-x,a[1]-y)-Math.hypot(b[0]-x,b[1]-y));
                const slot=slots.find(([cx,cy])=>fits(bounds(cx,cy),annotationRects)&&!reserved.some(r=>chipOverlap(bounds(cx,cy),r)));
                if(slot){[x,y]=slot;b=bounds(x,y);}
                else protectedSpeedRects.push(b); // Crowded edge: don't paint a marker over readable text.
            }
            if(armedAt)annotationRects.push(b);
            ctx.beginPath();ctx.roundRect(b[0],b[1],halfWidth*2,halfHeight*2,3.5);ctx.fillStyle=background;ctx.fill();ctx.fillStyle=ink;
            ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,x,y+.3);ctx.restore();
        };
        const hasGroundStroke=(id:string)=>{
            const layer=this.getLayer(id);
            return !!layer&&layer.layout?.visibility!=='none'&&this.features(layer).some(f=>{
                if(f.geometry.type!=='LineString'||f.properties?.cohort)return false;
                const path=f.geometry.coordinates;
                return path.length>1&&path.some(p=>p[0]!==path[0][0]||p[1]!==path[0][1]);
            });
        };
        const groundComparison=hasGroundStroke('journey-full-walk')&&hasGroundStroke('journey-road');
        let paintedExpress=false,normalRailFeatures:readonly Feature[]|undefined;
        for(const l of this.layers){
            if(l.layout?.visibility==='none')continue;
            if(l.id==='mapped-buildings'){if(!this.cityVolumes.count)this.paintBuildings(ctx,w,h,dpr,l);continue;}
            if(l.id==='lines-speed'){
                const ribbons=this.features(l).flatMap(f=>{
                    if(f.geometry.type!=='LineString')return [];
                    const props=f.properties??{},id=String(props.lineId),parent=this.speedParents.get(id);
                    const color=/^#[a-f0-9]{6}$/i.test(props.color)?props.color:'#8d9299';
                    return [{points:speedPath(this.camera,f.geometry.coordinates,parent),color,shared:!!parent?.shared,selected:!!this.states.get('lines:'+id)?.selected}];
                });
                paintSpeedPaths(ctx,ribbons,night);continue;
            }
            let features=this.features(l);
            if(l.id==='lines-main')normalRailFeatures=features;
            let frameSamples:SharedCorridorSamples|undefined;
            if(l.id==='lines-main'||l.id==='lines-depth'){
                const focus=features.filter(f=>{
                    if(f.geometry.type==='LineString'&&f.properties?.sharedWith){
                        const parent=this.speedParents.get(String(f.properties.sharedWith));
                        // Only a canonical shared alignment can reuse its literal projected geometry in this paint.
                        if(parent&&!parent.shared&&parent.coords===f.geometry.coordinates)
                            (frameSamples??=new Map()).set(parent.coords,null);
                    }
                    return this.state(l,f).selected;
                });
                if(focus.length)features=features.filter(f=>!this.state(l,f).selected).concat(focus);
                if(l.id==='lines-depth'&&!night){
                    // Back every unselected band before any original casing or highlight.
                    // Reuse those exact projected points in the ordinary paint below.
                    for(const f of features){
                        if(f.geometry.type!=='LineString'||this.state(l,f).selected)continue;
                        const prop=f.properties??{},path=f.geometry.coordinates;
                        const samples=frameSamples??=new Map();
                        if(!samples.has(path))samples.set(path,null);
                        paintCorridor(ctx,this.camera,path,trackElevationColor(prop.elevation),prop.trackCount??2,
                            !!prop.sharedWith,false,false,samples,true);
                    }
                }
            }
            for(const f of features){
                const prop=f.properties??{}, state=this.state(l,f);
                if(l.id==='blueprint-conflict-fill'){
                    if(f.geometry.type!=='Polygon')continue;
                    ctx.beginPath();let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
                    for(const ring of f.geometry.coordinates as number[][][]){
                        ring.forEach((q,i)=>{const p=this.project(q);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);
                            minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);});ctx.closePath();
                    }
                    const blocked=prop.blocked===true,centerX=(minX+maxX)/2,centerY=(minY+maxY)/2;
                    ctx.fillStyle=blocked?'rgba(255,90,79,.56)':'rgba(255,193,54,.65)';ctx.fill('evenodd');
                    ctx.strokeStyle=blocked?'#fa4439':night?'#ffa659':'#c6593a';ctx.lineWidth=1.6;ctx.stroke();
                    if(Math.max(maxX-minX,maxY-minY)>27){
                        const fee=typeof prop.cost==='number'?prop.cost:NaN;
                        const text=blocked?'Blocked':Number.isFinite(fee)&&fee>0?
                            '$'+(fee>=1e6?+(fee/1e6).toFixed(2)+'M':fee>=1e3?+(fee/1e3).toFixed(1)+'k':Math.round(fee)):'';
                        if(text)chip(centerX,centerY,text,night?'#341e18ee':'#fff3ddee',night?'#ffca83':'#842b16');
                    }
                    continue;
                }
                if(l.id==='blueprint-speed-dots'||l.id==='blueprint-speed-label'){
                    if(l.id.endsWith('label')||f.geometry.type!=='Point')continue;
                    const p=this.project(f.geometry.coordinates),speed=Number(prop.speed);
                    if(!Number.isFinite(speed))continue;
                    const modeled=this.getLayer('lines-speed')?.layout?.visibility==='visible'&&/^#[a-f0-9]{6}$/i.test(prop.modeledColor);
                    const color=modeled?prop.modeledColor:speed>=80?'#2ab859':speed>=50?'#a4c848':speed>=30?'#eab736':'#dc5847';
                    ctx.beginPath();ctx.arc(p.x,p.y,4.1,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.lineWidth=1;
                    ctx.strokeStyle=modeled?DRAFT_SPEED_DOT_OUTLINE:night?'#17191c':'#fff';ctx.stroke();
                    chip(p.x,p.y-13,String(prop.label??(speed+' km/h')),night?'#13221beb':'#fffef1ee',night?'#e6f3db':'#1d382a',f);continue;
                }
                if(l.id==='blueprint-armed-handle'){
                    if(f.geometry.type!=='Point')continue;
                    const p=this.project(f.geometry.coordinates);
                    if(protectedSpeedRects.length){
                        ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);
                        for(const [left,top,right,bottom] of protectedSpeedRects)ctx.rect(left,top,right-left,bottom-top);
                        ctx.clip('evenodd');
                    }
                    ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);
                    ctx.fillStyle='#19332e';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#ffe581';ctx.stroke();
                    if(protectedSpeedRects.length)ctx.restore();
                    continue;
                }
                if(l.id==='starter-preview-rail'){
                    if(f.geometry.type==='LineString')line(f.geometry.coordinates,night?'#a2d9b1':'#34725e',2.8,[6,6]);continue;
                }
                if(l.id==='starter-preview-stops'){
                    if(f.geometry.type==='Point'){const p=this.project(f.geometry.coordinates);ctx.beginPath();ctx.arc(p.x,p.y,4.1,0,Math.PI*2);ctx.fillStyle=night?'#1c322d':'#f6fbec';ctx.fill();ctx.strokeStyle=night?'#b4eac2':'#34725e';ctx.lineWidth=2;ctx.stroke();}
                    continue;
                }
                if(f.geometry.type==='LineString'){
                    const sourceColor=/^#[a-f0-9]{6}$/i.test(prop.color)?prop.color:'#60b7ec';
                    const color=night?lightRoute(sourceColor):sourceColor;
                    if(l.id==='lines-glow'){if(state.selected){ctx.globalAlpha=.16;line(f.geometry.coordinates,color,12);ctx.globalAlpha=1;}}
                    else if(l.id==='lines-main'){
                        if(prop.sharedWith&&f.geometry.coordinates.length>=2)paintedExpress=true;
                        paintCorridor(ctx,this.camera,f.geometry.coordinates,color,prop.trackCount??2,!!prop.sharedWith,!!state.selected,night,frameSamples);
                    }
                    else if(l.id==='lines-depth'){
                        paintCorridor(ctx,this.camera,f.geometry.coordinates,trackElevationColor(prop.elevation),prop.trackCount??2,!!prop.sharedWith,!!state.selected,night,frameSamples);
                    }
                    else if(l.id==='nyc-interchange')line(f.geometry.coordinates,night?'#f5e4aa':'#594a37',3,[3,3]);
                    else if(l.id==='journey-route'){line(f.geometry.coordinates,'#fffcf2',9);line(f.geometry.coordinates,color,6);}
                    else if(l.id==='journey-full-walk'){
                        // A narrow cased walk keeps both sides of the underlying car trace visible on shared paths.
                        line(f.geometry.coordinates,night?'#182620':'#fff7e4',groundComparison?5:7);
                        line(f.geometry.coordinates,night?'#b3e3a8':'#3f744a',groundComparison?3:4,[3,4]);
                    }
                    else if(l.id==='journey-road'){
                        const wide=groundComparison&&!prop.cohort;
                        line(f.geometry.coordinates,night?'#33292b':'#fff3ed',wide?10.6:6);
                        line(f.geometry.coordinates,prop.cohort?(night?'#e96655':'#b94036'):(night?'#edb677':'#935522'),prop.cohort?3:wide?8.6:4,prop.cohort?[]:[7,5]);
                    }
                    else if(l.id==='journey-walk'){line(f.geometry.coordinates,'#fffcf2',6);line(f.geometry.coordinates,'#213543',3,[4,4]);}
                    else if(l.id==='drawing-layer-main'){if(prop.editOnly!==true)line(f.geometry.coordinates,night?'#70e7c9':'#00766b',4);}
                    else if(l.id==='drawing-layer-edit-guide'){if(prop.editOnly===true)line(f.geometry.coordinates,night?'#efb998':'#9a4d39',2,[5,4]);}
                    else if(l.id==='drawing-guide-layer')line(f.geometry.coordinates,'#5396a0',2,[3,5]);
                    else line(f.geometry.coordinates,'#6ad0ff',3,[4,4]);
                    continue;
                }
                if(f.geometry.type!=='Point')continue;
                // These layers share the station source, but inactive overlays have no path to paint.
                if((l.id==='station-queues'&&!state.queueSize)||(l.id==='station-selected'&&!state.selected)||
                    (l.id==='stations-halo'&&!state.hover))continue;
                const p=this.project(f.geometry.coordinates);
                if(p.x<-40||p.y<-40||p.x>w+40||p.y>h+40)continue;
                if(l.id==='station-ridership-labels'){
                    const riders=Number(prop.riders??0);if(!Number.isFinite(riders)||riders<=0)continue;
                    const size=clamp(10+Math.log1p(riders)*1.6,11,31);ctx.beginPath();ctx.arc(p.x,p.y,size,0,Math.PI*2);
                    ctx.fillStyle='rgba(173,56,52,.82)';ctx.fill();ctx.lineWidth=1.25;ctx.strokeStyle=night?'#100f11':'#49292a';ctx.stroke();
                    ctx.save();ctx.fillStyle='#fff';ctx.font='600 11px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(prop.ridership??riders),p.x,p.y);ctx.restore();continue;
                }
                if(l.id==='stations-points'){
                    const angle=this.displayedStationHeading(f);
                    if(angle!==undefined&&paintPlatform(ctx,this.camera,f.geometry.coordinates,angle,night,!!state.selected,prop.platformLengthM,
                        this.scale>=18000?top=>stationDecks.push({station:f.geometry.coordinates,top}):undefined))continue;
                }
                let radius=STATION_DOT_CORE_RADIUS,fill='#fffdf5',outline='#1a3441';
                if(l.id==='station-queues'){radius=clamp(7+state.queueSize*.12,8,21);fill='#dfab5470';outline='';}
                if(l.id==='stations-halo'){radius=10;fill='#7dd6bd99';}
                if(l.id==='station-selected'){radius=11;fill='#7dd6bd99';outline='#277861';}
                if(l.id==='trains-layer'){
                    ctx.save();ctx.translate(p.x,p.y);const angle=(Number(prop.bearing)||0)*Math.PI/180;const g=f.geometry.coordinates;
                    const fwd=this.camera.project([g[0]+.00001*Math.cos(angle),g[1]-.00001*Math.sin(angle)]);ctx.rotate(Math.atan2(fwd.y-p.y,fwd.x-p.x));
                    ctx.fillStyle='#fffdf6';ctx.strokeStyle='#203d48';ctx.lineWidth=1.35;
                    ctx.beginPath();ctx.roundRect(-8,-3.8,16,7.6,2.4);ctx.fill();ctx.stroke();
                    ctx.fillStyle=prop.loadFactor>.75?'#ba4b34':'#315c6a';
                    for(let i=-4.5;i<=4.5;i+=4.5)ctx.fillRect(i-1.2,-1.55,2.5,3.1);
                    ctx.restore();continue;
                }
                if(l.id==='demand-bubbles'){
                    const demand=Number(prop.demand);if(!Number.isFinite(demand)||demand<=0)continue;
                    // NYC data are primary jobs per tract (roughly 30–5,000), not ±100 diagram weights.
                    const size=ACTIVE_CITY==='new-york'?clamp(1.5+.17*Math.sqrt(demand),2.4,15):clamp(1.5+.46*Math.sqrt(demand),2.4,12);
                    radius=journeySelected?Math.max(1.8,size*.52):size;fill=journeySelected?(night?'#c6a77938':'#90744936'):(night?'#daa87978':'#ad6c415e');
                    outline='';
                }
                if(l.id==='journey-points'){
                    if(prop.cohort){
                        ctx.save();ctx.translate(p.x,p.y);ctx.beginPath();ctx.arc(0,0,9,0,Math.PI*2);
                        ctx.fillStyle=night?'#384049':'#303b42';ctx.fill();ctx.strokeStyle='#eceeea';ctx.lineWidth=1.1;ctx.stroke();
                        ctx.strokeStyle='#fff';ctx.lineWidth=1.55;ctx.lineJoin='round';ctx.beginPath();
                        if(prop.cohort==='Home'){
                            ctx.moveTo(-4.6,0);ctx.lineTo(0,-4.2);ctx.lineTo(4.6,0);ctx.moveTo(-3.5,-.5);ctx.lineTo(-3.5,3.8);ctx.lineTo(3.5,3.8);ctx.lineTo(3.5,-.5);
                        }else{
                            ctx.roundRect(-4.4,-2,8.8,5.6,1);ctx.moveTo(-1.8,-2);ctx.lineTo(-1.8,-3.7);ctx.lineTo(1.8,-3.7);ctx.lineTo(1.8,-2);
                        }
                        ctx.stroke();ctx.restore();continue;
                    }
                    radius=7;fill=prop.type==='origin'?'#46d89c':'#ee677b';
                }
                ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
                if(outline){ctx.lineWidth=2;ctx.strokeStyle=outline;ctx.stroke();}
                if(l.id==='stations-points'&&this.scale<18000){
                    // A deck already continued above. Keep just the visible dot and its existing 2px rim.
                    const edge=radius+1;
                    if(p.x+edge>0&&p.x-edge<w&&p.y+edge>0&&p.y-edge<h)
                        stationDots.push({...p,radius:edge});
                }
            }
        }
        for(const [el,geo] of this.markers){const p=this.project(geo);el.style.left=p.x+'px';el.style.top=p.y+'px';}
        this.paintLabels(ctx,w,h,night,annotationRects,stationDots,stationDecks);
        const expressFrame=this.paintedExpressFrame;
        if(!paintedExpress||!normalRailFeatures)this.paintedExpressFrame=undefined;
        else if(!expressFrame||expressFrame.revision!==this.normalRailRevision||expressFrame.view!==view||expressFrame.features!==normalRailFeatures)
            this.paintedExpressFrame={revision:this.normalRailRevision,view,features:normalRailFeatures};
        const painted=this.paintedTapViewport;
        if(!painted||painted[0]!==w||painted[1]!==h)this.paintedTapViewport=[w,h];
        this.paintedTapView=view;this.paintedTapProjection=projection;
        this.keyboardChangedSincePaint=false;this.physicalChangedSincePaint=false;
    }
    private paintLabels(ctx:CanvasRenderingContext2D,w:number,h:number,night:boolean,annotationRects:number[][],stationDots:readonly StationDotFootprint[]=[],
                        stationDecks:readonly StationDeckFootprint[]=[]){
        const viewport={left:9,top:MAP_LABEL_TOP,right:w-9,bottom:h-Math.min(120,Math.floor(h*.21))};
        const canvasBox=this.canvas.getBoundingClientRect();
        const ui=this.host.ownerDocument.getElementById('ui-container');
        const landscapeBottom=ui?.dataset.panel==='open'&&(this.routeFitTerminals||ui.dataset.inspector==='station-details')?
            fittedTerminalBottom(canvasBox,ui.querySelector('#map-inspector')?.getBoundingClientRect(),
                ui.querySelector('.transit-dock')?.getBoundingClientRect(),viewport.bottom):viewport.bottom;
        const candidates:MapLabel[]=[];
        const collect=(key:string,text:string,location:number[],kind:MapLabel['kind'],priority:number,station?:Geo,bottomLimit?:number,stationFeature?:Feature)=>{
            if(!text||!Number.isFinite(location[0])||!Number.isFinite(location[1]))return;
            const center=this.project(location);
            if(center.x<viewport.left||center.x>viewport.right||center.y<viewport.top||center.y>(bottomLimit??viewport.bottom))return;
            const font=(priority>=80||kind==='district-label'?'750':kind==='station-label'?'650':'600')+' 11px system-ui,sans-serif';
            const keyWidth=font+'\n'+text;
            let measured=this.labelWidths.get(keyWidth);
            if(measured===undefined){
                if(this.labelWidths.size>=2048)this.labelWidths.clear();
                ctx.font=font;measured=ctx.measureText(text).width+14;this.labelWidths.set(keyWidth,measured);
            }
            const width=Math.ceil(Math.min(200,w*.49,measured));
            candidates.push({key,text,kind,priority,center,station,bottomLimit,stationFeature,width,height:kind==='station-label'||kind==='journey-label'?20:18});
        };
        for(const [name,c] of ACTIVE_CITY==='new-york'?NYC_LABELS:LABELS)
            collect('district:'+name,name,c,'district-label',25);
        if(ACTIVE_CITY==='new-york')collect('river','East River',[-73.9702,40.7293],'river-label',28);
        else collect('river','Chao Phraya',[100.484,13.806],'river-label',28);
        const journey=this.getLayer('journey-points');
        if(journey&&journey.layout?.visibility!=='none')for(const f of this.features(journey)){
            if(f.geometry.type!=='Point'||f.properties?.cohort)continue;
            const kind=f.properties?.type;
            if(kind==='origin'||kind==='destination')collect('journey:'+kind,kind==='origin'?'A · Start':'B · Finish',f.geometry.coordinates,'journey-label',110);
        }
        const layer=this.getLayer('stations-points');
        if(layer&&layer.layout?.visibility!=='none')for(const f of this.features(layer)){
            if(f.geometry.type!=='Point')continue;
            const state=this.state(layer,f),coords=f.geometry.coordinates;
            // Protect only actual named stations at the ends of the fitted service.
            const fit=this.routeFitTerminals;
            const terminal=fit?.restoredTerminals?fit.restoredTerminals.some(t=>t.id===f.id&&t.point[0]===coords[0]&&t.point[1]===coords[1]):
                fit?.points.some(p=>p[0]===coords[0]&&p[1]===coords[1]);
            collect('station:'+String(f.id),String(f.properties?.name??''),coords,'station-label',state.selected?90:state.hover?80:terminal?70:50,coords,terminal||state.selected?landscapeBottom:undefined,f);
        }
        // The first-run plan uses the already bundled starter geometry and names.
        // Proposed stops are display-only: they are not part of station picking.
        const preview=this.getLayer('starter-preview-stops');
        if(preview&&preview.layout?.visibility!=='none')for(const f of this.features(preview)){
            if(f.geometry.type!=='Point')continue;
            collect('proposal:'+String(f.id),String(f.properties?.name??''),f.geometry.coordinates,'station-label',37);
        }
        const zoom=this.zoom.getBoundingClientRect();
        const relativeRect=(r:DOMRect):LabelBounds=>({left:r.left-canvasBox.left,top:r.top-canvasBox.top,right:r.right-canvasBox.left,bottom:r.bottom-canvasBox.top});
        const obstacles:LabelBounds[]=annotationRects.map(([left,top,right,bottom])=>({left,top,right,bottom}));
        if(zoom.width&&zoom.height)obstacles.push(relativeRect(zoom));
        const fittedCredit=!!this.routeFitTerminals||landscapeBottom>viewport.bottom;
        const compactCredit=candidates.length>0&&(this.host.ownerDocument.defaultView?.innerWidth??w)<=700;
        if(!this.credit.hidden&&(fittedCredit||compactCredit)){
            // Keep this read with the existing geometry reads, before writing any labels.
            const credit=this.credit.getBoundingClientRect();
            if(credit.width>6&&credit.height>4){
                const r=relativeRect(credit);
                if(fittedCredit||(r.left<viewport.right&&r.right>viewport.left&&r.top<viewport.bottom&&r.bottom>viewport.top)){
                    // Preserve the fitted margin. Ordinary captions only avoid the credit's real box.
                    const gap=fittedCredit?1:0;
                    obstacles.push({left:r.left+4-gap,right:r.right-4+gap,top:r.top+3-gap,bottom:r.bottom-3+gap});
                }
            }
        }
        // Protect only the visible rectangles of the console, leaving the canvas interactive below them.
        obstacles.push(...this.consoleObstacles(ui));
        for(const el of this.markers.keys()){
            const r=el.getBoundingClientRect();if(r.width&&r.height)obstacles.push(relativeRect(r));
        }
        const placed=mapLabels(candidates,viewport,obstacles,this.labelOffsets,stationDots,stationDecks);
        this.stationLabelTargets=placed.flatMap(p=>{
            if(!p.station)return [];
            const feature=p.stationFeature as Feature|undefined;
            // Snapshot the rendered caption, including its name and position if the feature later mutates in place.
            const caption=feature?.id===undefined?undefined:{feature,id:feature.id,name:p.text,lng:p.station[0],lat:p.station[1]};
            return [{bounds:p.bounds,anchor:p.center,station:p.station,caption}];
        });
        const present=new Set<string>();
        this.labelLayer.toggleAttribute('data-night',night);
        for(const {key,text,kind,priority,at,width,height,offsetIndex} of placed){
            let el=this.labels.get(key);
            if(!el){el=document.createElement('span');this.labels.set(key,el);this.labelLayer.append(el);}
            const className=kind+' atlas-map-label'+(key.startsWith('proposal:')?' proposed-map-stop':'');if(el.className!==className)el.className=className;
            if(el.textContent!==text){el.textContent=text;el.title=text;}
            const positions={width:Math.round(width)+'px',height:Math.round(height)+'px',left:Math.round(at.x)+'px',top:Math.round(at.y)+'px'};
            for(const [prop,val] of Object.entries(positions))if(el.style.getPropertyValue(prop)!==val)el.style.setProperty(prop,val);
            if(priority===90)el.dataset.priority='selected';else if(el.dataset.priority)delete el.dataset.priority;
            present.add(key);this.labelOffsets.set(key,offsetIndex);
        }
        for(const [key,el] of this.labels)if(!present.has(key)){
            el.remove();this.labels.delete(key);this.labelOffsets.delete(key);
        }
    }
    remove(){
        this.removed=true;window.clearTimeout(this.moveTimer);window.clearTimeout(this.motionTimer);window.removeEventListener('metro-atlas:palette',this.paletteChanged);this.observer.disconnect();this.panelObserver?.disconnect();if(this.frame)cancelAnimationFrame(this.frame);delete this.host.dataset.atlasReady;delete this.host.dataset.corridorReady;
        this.canvas.remove();this.zoom.remove();this.labelLayer.remove();this.credit.remove();for(const el of this.markers.keys())el.remove();
    }
}
