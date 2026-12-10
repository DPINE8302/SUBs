import {darkAtlas,atlasInk} from './atlas-palette';
import {CITY,ACTIVE_CITY} from './city-profile';
// Lightweight fallback. The same game features, hit targets and coordinates
// drive either renderer. This map needs no WebGL or remote tiles.
type XY = {x:number;y:number};
type Geo = [number,number];
type Feature = { id?:number|string; geometry:{type:string;coordinates:any}; properties?:Record<string,any> };
type Data = Feature | {features:Feature[]};
type Layer = {id:string;source:string;layout?:{visibility?:string}};
type Atlas=Record<'water'|'park'|'road'|'minor',number[][][]>&{meta?:{originE5?:[number,number]}};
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
    private atlasLayer=document.createElement('canvas');
    private atlasKey='';
    private buildingLayer=document.createElement('canvas');
    private buildingKey='';
    private buildingData:Data|undefined;
    private removed=false;
    private labels=new Map<string,HTMLSpanElement>();
    private frame=0;
    private observer:ResizeObserver;
    private layers:Layer[]=[];
    private sources=new Map<string,{data:Data;setData:(d:Data)=>void}>();
    private states=new Map<string,Record<string,any>>();
    private listeners=new Map<string,Set<(event:any)=>void>>();
    private markers=new Map<HTMLElement,Geo>();
    private center:Geo=[...HOME];
    private scale:number=CITY.scale;
    private gesture=new Map<number,XY>();
    private moved=false;
    private cancel=false;
    private paletteChanged=()=>{this.atlasKey='';this.buildingKey='';this.draw();};
    constructor(private host: HTMLElement) {
        window.addEventListener('metro-atlas:palette',this.paletteChanged);
        this.canvas=document.createElement('canvas');
        this.canvas.className='schematic-canvas';
        this.canvas.setAttribute('aria-label',CITY.name+' city map. Drag to pan; pinch or use zoom buttons.');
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
            ['⌂','Center on '+CITY.name,()=>{this.center=[...HOME];this.scale=CITY.scale;this.draw();}]
        ] as const) {
            const b=document.createElement('button'); b.type='button'; b.textContent=symbol;
            b.setAttribute('aria-label',label); b.onclick=action; this.zoom.append(b);
        }
        host.append(this.zoom);
        this.observer=new ResizeObserver(()=>this.draw()); this.observer.observe(host);
        this.canvas.addEventListener('wheel',e=>{e.preventDefault();this.changeZoom(Math.exp(-e.deltaY*.0015),this.relative(e));},{passive:false});
        this.canvas.addEventListener('pointerdown',e=>{
            if(e.button!==0) return;
            if (!this.gesture.size){this.moved=false;this.cancel=false;}
            if (this.gesture.size) this.cancel=true;
            this.gesture.set(e.pointerId,this.relative(e)); this.canvas.setPointerCapture(e.pointerId);
        });
        this.canvas.addEventListener('pointermove',e=>{
            const to=this.relative(e), from=this.gesture.get(e.pointerId);
            if(!from) {this.emit('mousemove',to);return;}
            const other=[...this.gesture].find(([n])=>n!==e.pointerId)?.[1];
            if(other){
                this.changeZoom(Math.hypot(to.x-other.x,to.y-other.y)/Math.max(1,Math.hypot(from.x-other.x,from.y-other.y)),other);
                this.gesture.set(e.pointerId,to); return;
            }
            if(this.moved||Math.hypot(to.x-from.x,to.y-from.y)>5){
                const next=this.unproject({x:this.canvas.clientWidth/2-(to.x-from.x),y:this.canvas.clientHeight/2-(to.y-from.y)});
                this.center=next; this.moved=true; this.gesture.set(e.pointerId,to); this.draw();
            }
        });
        const end=(e:PointerEvent)=>{
            if(!this.gesture.has(e.pointerId)) return;
            this.gesture.delete(e.pointerId);
            if(e.type==='pointerup'&&!this.cancel&&!this.moved) this.emit('click',this.relative(e));
        };
        this.canvas.addEventListener('pointerup',end);
        this.canvas.addEventListener('pointercancel',end);
        this.draw();
    }
    getCanvas(){return this.canvas;}
    getStyle(){return {glyphs:'schematic'};}
    on(event:string,callback:(event:any)=>void){
        let set=this.listeners.get(event);
        if(!set){set=new Set();this.listeners.set(event,set);}
        set.add(callback);
    }
    private relative(e:MouseEvent){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    private emit(event:string,point:XY){
        const c=this.unproject(point);
        for(const cb of this.listeners.get(event)??[])cb({point,lngLat:{lng:c[0],lat:c[1]}});
    }
    project(c:number[]):XY{return {x:this.canvas.clientWidth/2+(c[0]-this.center[0])*this.scale*CITY.longitudeScale,y:this.canvas.clientHeight/2-(c[1]-this.center[1])*this.scale};}
    private unproject(p:XY):Geo{return [this.center[0]+(p.x-this.canvas.clientWidth/2)/(this.scale*CITY.longitudeScale),this.center[1]-(p.y-this.canvas.clientHeight/2)/this.scale];}
    private changeZoom(factor:number,p={x:this.canvas.clientWidth/2,y:this.canvas.clientHeight/2}){
        const a=this.unproject(p);this.scale=clamp(this.scale*factor,1700,95000);
        const b=this.unproject(p);this.center=[this.center[0]+a[0]-b[0],this.center[1]+a[1]-b[1]];this.draw();
    }
    fitBounds(bounds:{getWest:()=>number;getEast:()=>number;getNorth:()=>number;getSouth:()=>number},options:any={}){
        const {top=0,right=0,left=0,bottom=0}=options.padding??{};
        const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
        this.scale=clamp(Math.min((w-left-right)/(Math.max(.001,bounds.getEast()-bounds.getWest())*CITY.longitudeScale),
            (h-top-bottom)/Math.max(.001,bounds.getNorth()-bounds.getSouth()),31500),1700,95000);
        this.center=[(bounds.getWest()+bounds.getEast())/2-(left-right)/2/(this.scale*CITY.longitudeScale),
            (bounds.getSouth()+bounds.getNorth())/2+(top-bottom)/2/this.scale];
        this.draw();
    }
    addMarker(el:HTMLElement,coords:Geo){
        el.classList.add('schematic-marker');this.host.append(el);this.markers.set(el,coords);this.draw();
        return {remove:()=>{this.markers.delete(el);el.remove();}};
    }
    addSource(id:string,source:{data:Data}){
        const s={data:source.data,setData:(d:Data)=>{s.data=d;this.draw();}};
        this.sources.set(id,s);this.draw();
    }
    getSource(id:string){return this.sources.get(id);}
    addLayer(l:Layer){this.layers.push(l);this.draw();}
    getLayer(id:string){return this.layers.find(l=>l.id===id);}
    setLayoutProperty(id:string,_key:string,value:string){
        const l=this.getLayer(id); if(l){l.layout={...l.layout,visibility:value};this.draw();}
    }
    setFeatureState(target:{source:string;id:number|string},data:Record<string,any>){
        const key=target.source+':'+target.id;this.states.set(key,{...this.states.get(key),...data});this.draw();
    }
    private state(l:Layer,f:Feature){return this.states.get(l.source+':'+f.id)??{};}
    private features(l:Layer){
        const d=this.sources.get(l.source)?.data;return d?'features' in d?d.features:[d]:[];
    }
    queryRenderedFeatures(point:XY,opts:{layers:string[]}){
        const hits:Array<Feature & {source:string;distance:number}>=[];
        for(const id of opts.layers){
            const l=this.getLayer(id);if(!l||l.layout?.visibility==='none')continue;
            for(const f of this.features(l)){
                const coords=f.geometry.coordinates;
                const distance=f.geometry.type==='Point'?(()=>{const p=this.project(coords);return Math.hypot(point.x-p.x,point.y-p.y);})():
                    Math.min(...coords.slice(1).map((c:Geo,i:number)=>segment(point,this.project(coords[i]),this.project(c))));
                if(distance<=(id==='demand-bubbles'?18:14))hits.push({...f,source:l.source,distance});
            }
        }
        return hits.sort((a,b)=>a.distance-b.distance);
    }
    private draw(){if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});}
    private paintAtlas(target:CanvasRenderingContext2D,w:number,h:number,dpr:number){
        if(!this.atlas)return;
        const key=[w,h,dpr,this.scale,...this.center].join(':');
        if(key!==this.atlasKey){
            this.atlasKey=key;
            this.atlasLayer.width=Math.round(w*dpr);this.atlasLayer.height=Math.round(h*dpr);
            const ctx=this.atlasLayer.getContext('2d');
            if(!ctx)return;
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.lineJoin='round';ctx.lineCap='round';
            const apply=(paths:number[][][],paint:string,width=0)=>{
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
            apply(this.atlas.park,night?atlasInk.park:'#dbe5c5');
            if(ACTIVE_CITY==='new-york')apply(this.atlas.water,night?atlasInk.water:'#a0c6d1');
            if(this.corridor){
                apply(this.corridor.canals,night?atlasInk.canal:'#b0cfd4',1.05);
                apply(this.corridor.arterials,night?atlasInk.majorCasing:'#dfd1b8',1.85);
                apply(this.corridor.arterials,night?atlasInk.major:'#fff9ea',.91);
            }
            if(this.scale>3300)apply(this.atlas.minor,night?atlasInk.minor:'#e4d9c3',.76);
            apply(this.atlas.road,night?atlasInk.majorCasing:'#dfd1b8',1.85);apply(this.atlas.road,night?atlasInk.major:'#fff9ea',.91);
            if(ACTIVE_CITY==='bangkok')apply(this.atlas.water,night?atlasInk.water:'#a0c6d1');
        }
        target.drawImage(this.atlasLayer,0,0,w,h);
    }
    private paintBuildings(target:CanvasRenderingContext2D,w:number,h:number,dpr:number,layer:Layer){
        const data=this.sources.get(layer.source)?.data;
        if(!data)return;
        const key=[w,h,dpr,this.scale,...this.center].join(':');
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
        if(w<=0||h<=0)return;
        if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);}
        ctx.setTransform(dpr,0,0,dpr,0,0);ctx.globalAlpha=1;
        const night=darkAtlas();
        ctx.fillStyle=night?atlasInk.land:'#f6f0e3';ctx.fillRect(0,0,w,h);
        const grid=Math.max(34,this.scale*.01);
        const origin=this.project(HOME);ctx.beginPath();ctx.strokeStyle=night?atlasInk.grid:'#ebe3d5';ctx.lineWidth=1;
        for(let x=((origin.x%grid)+grid)%grid;x<w;x+=grid){ctx.moveTo(x,0);ctx.lineTo(x,h);}
        for(let y=((origin.y%grid)+grid)%grid;y<h;y+=grid){ctx.moveTo(0,y);ctx.lineTo(w,y);}
        ctx.stroke();ctx.lineCap='round';ctx.lineJoin='round';ctx.textAlign='center';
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
        const present=new Set<string>();
        const showLabel=(key:string,name:string,geo:number[],kind:string,offset=0)=>{
            const p=this.project(geo);
            if(p.x<9||p.x>w-9||p.y+offset<62||p.y+offset>h-120)return;
            let el=this.labels.get(key);
            if(!el){el=document.createElement('span');this.labels.set(key,el);this.labelLayer.append(el);}
            el.className=kind;
            if(el.textContent!==name)el.textContent=name;
            el.style.left=p.x+'px';el.style.top=(p.y+offset)+'px';
            present.add(key);
        };
        for(const [name,c] of ACTIVE_CITY==='new-york'?NYC_LABELS:LABELS)showLabel('district:'+name,name,c,'district-label');
        if(ACTIVE_CITY==='new-york')showLabel('river','East River',[-73.9702,40.7293],'river-label');
        else showLabel('river','Chao Phraya',[100.484,13.806],'river-label');
        for(const l of this.layers){
            if(l.layout?.visibility==='none')continue;
            if(l.id==='mapped-buildings'){this.paintBuildings(ctx,w,h,dpr,l);continue;}
            for(const f of this.features(l)){
                const prop=f.properties??{}, state=this.state(l,f);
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
                    if(l.id==='lines-glow'){ctx.globalAlpha=.21;line(f.geometry.coordinates,color,state.selected?13:9);ctx.globalAlpha=1;}
                    else if(l.id==='lines-main')line(f.geometry.coordinates,color,state.selected?6:4,prop.sharedWith?[5,3]:[],prop.sharedWith?5:0);
                    else if(l.id==='lines-depth')line(f.geometry.coordinates,prop.cost>150e6?'#cc7ee8':'#8fbbf6',4);
                    else if(l.id==='nyc-interchange')line(f.geometry.coordinates,night?'#f5e4aa':'#594a37',3,[3,3]);
                    else if(l.id==='journey-route'){line(f.geometry.coordinates,'#fffcf2',9);line(f.geometry.coordinates,color,6);}
                    else if(l.id==='journey-full-walk'){line(f.geometry.coordinates,night?'#182620':'#fff7e4',7);line(f.geometry.coordinates,night?'#b3e3a8':'#3f744a',4,[3,4]);}
                    else if(l.id==='journey-road'){line(f.geometry.coordinates,night?'#322b23':'#fff7e4',7);line(f.geometry.coordinates,night?'#edb677':'#935522',4,[7,5]);}
                    else if(l.id==='journey-walk'){line(f.geometry.coordinates,'#fffcf2',6);line(f.geometry.coordinates,'#213543',3,[4,4]);}
                    else if(l.id==='drawing-layer-main')line(f.geometry.coordinates,night?'#70e7c9':'#00766b',4);
                    else if(l.id==='drawing-guide-layer')line(f.geometry.coordinates,'#5396a0',2,[3,5]);
                    else line(f.geometry.coordinates,'#6ad0ff',3,[4,4]);
                    continue;
                }
                const p=this.project(f.geometry.coordinates);
                if(p.x<-40||p.y<-40||p.x>w+40||p.y>h+40)continue;
                if(l.id==='station-ridership-labels'){ctx.fillStyle='#e8f7ff';ctx.font='600 11px system-ui,sans-serif';ctx.fillText(String(prop.ridership??''),p.x,p.y+20);continue;}
                let radius=4.6,fill='#fffdf5',outline='#1a3441';
                if(l.id==='station-queues'){if(!state.queueSize)continue;radius=clamp(7+state.queueSize*.12,8,21);fill='#dfab5470';outline='';}
                if(l.id==='stations-halo'){if(!state.hover)continue;radius=10;fill='#7dd6bd99';}
                if(l.id==='station-selected'){if(!state.selected)continue;radius=11;fill='#7dd6bd99';outline='#277861';}
                if(l.id==='trains-layer'){
                    ctx.save();ctx.translate(p.x,p.y);ctx.rotate((Number(prop.bearing)||0)*Math.PI/180);
                    ctx.fillStyle='#fffdf6';ctx.strokeStyle='#203d48';ctx.lineWidth=1.35;
                    ctx.beginPath();ctx.roundRect(-8,-3.8,16,7.6,2.4);ctx.fill();ctx.stroke();
                    ctx.fillStyle=prop.loadFactor>.75?'#ba4b34':'#315c6a';
                    for(let i=-4.5;i<=4.5;i+=4.5)ctx.fillRect(i-1.2,-1.55,2.5,3.1);
                    ctx.restore();continue;
                }
                if(l.id==='demand-bubbles'){radius=clamp(prop.demand*.12,4,22);fill='#da9e6d55';outline='';}
                if(l.id==='journey-points'){radius=7;fill=prop.type==='origin'?'#46d89c':'#ee677b';}
                ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
                if(outline){ctx.lineWidth=2;ctx.strokeStyle=outline;ctx.stroke();}
            }
        }
        const stationLayer=this.getLayer('stations-points');
        if(stationLayer&&stationLayer.layout?.visibility!=='none'){
            const features=this.features(stationLayer);
            const placed:XY[]=[];
            if(features.length<=40&&!this.markers.size)for(const f of features){
                const name=String(f.properties?.name??'').slice(0,25);
                const p=this.project(f.geometry.coordinates);
                if(!name||placed.some(q=>Math.abs(q.x-p.x)<64&&Math.abs(q.y-p.y)<16))continue;
                const bounds=this.unproject({x:clamp(p.x,45,w-45),y:p.y});
                showLabel('station:'+f.id,name,bounds,'station-label',-18);placed.push(p);
            }
        }
        for(const [key,el] of this.labels)if(!present.has(key)){el.remove();this.labels.delete(key);}
        for(const [el,geo] of this.markers){const p=this.project(geo);el.style.left=p.x+'px';el.style.top=p.y+'px';}
    }
    remove(){
        this.removed=true;window.removeEventListener('metro-atlas:palette',this.paletteChanged);this.observer.disconnect();if(this.frame)cancelAnimationFrame(this.frame);delete this.host.dataset.atlasReady;delete this.host.dataset.corridorReady;
        this.canvas.remove();this.zoom.remove();this.labelLayer.remove();this.credit.remove();for(const el of this.markers.keys())el.remove();
    }
}
