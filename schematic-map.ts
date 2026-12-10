// Lightweight fallback. The same game features, hit targets and coordinates
// drive either renderer. This map needs no WebGL or remote tiles.
type XY = {x:number;y:number};
type Geo = [number,number];
type Feature = { id?:number|string; geometry:{type:string;coordinates:any}; properties?:Record<string,any> };
type Data = Feature | {features:Feature[]};
type Layer = {id:string;source:string;layout?:{visibility?:string}};
const HOME:Geo=[100.5018,13.7563];
const RIVER:Geo[]=[[100.482,13.858],[100.488,13.829],[100.500,13.809],[100.516,13.796],[100.510,13.782],[100.493,13.771],[100.489,13.754],[100.499,13.741],[100.515,13.729],[100.520,13.709],[100.511,13.687],[100.528,13.669],[100.550,13.677],[100.574,13.690],[100.586,13.677]];
const LABELS:[string,Geo][]=[['NONTHABURI',[100.520,13.832]],['BANGKOK NOI',[100.460,13.775]],['OLD TOWN',[100.507,13.766]],['SIAM',[100.536,13.752]],['THON BURI',[100.460,13.722]],['SATHON',[100.538,13.714]],['CHATUCHAK',[100.553,13.810]]];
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
    private labels=new Map<string,HTMLSpanElement>();
    private frame=0;
    private observer:ResizeObserver;
    private layers:Layer[]=[];
    private sources=new Map<string,{data:Data;setData:(d:Data)=>void}>();
    private states=new Map<string,Record<string,any>>();
    private listeners=new Map<string,Set<(event:any)=>void>>();
    private markers=new Map<HTMLElement,Geo>();
    private center:Geo=[...HOME];
    private scale=6300;
    private gesture=new Map<number,XY>();
    private moved=false;
    private cancel=false;
    constructor(private host: HTMLElement) {
        this.canvas=document.createElement('canvas');
        this.canvas.className='schematic-canvas';
        this.canvas.setAttribute('aria-label','Bangkok schematic map. Drag to pan; pinch or use zoom buttons.');
        const ctx=this.canvas.getContext('2d');
        if(!ctx) throw new Error('Canvas unavailable');
        this.ctx=ctx;
        host.append(this.canvas);
        this.labelLayer=document.createElement('div');
        this.labelLayer.className='schematic-labels';
        this.labelLayer.setAttribute('aria-hidden','true');
        host.append(this.labelLayer);
        this.zoom=document.createElement('div');
        this.zoom.className='schematic-zoom';
        for (const [symbol,label,action] of [
            ['+','Zoom in',()=>this.changeZoom(1.35)],
            ['−','Zoom out',()=>this.changeZoom(1/1.35)],
            ['⌂','Center on Bangkok',()=>{this.center=[...HOME];this.scale=6300;this.draw();}]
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
    project(c:number[]):XY{return {x:this.canvas.clientWidth/2+(c[0]-this.center[0])*this.scale,y:this.canvas.clientHeight/2-(c[1]-this.center[1])*this.scale};}
    private unproject(p:XY):Geo{return [this.center[0]+(p.x-this.canvas.clientWidth/2)/this.scale,this.center[1]-(p.y-this.canvas.clientHeight/2)/this.scale];}
    private changeZoom(factor:number,p={x:this.canvas.clientWidth/2,y:this.canvas.clientHeight/2}){
        const a=this.unproject(p);this.scale=clamp(this.scale*factor,1700,95000);
        const b=this.unproject(p);this.center=[this.center[0]+a[0]-b[0],this.center[1]+a[1]-b[1]];this.draw();
    }
    fitBounds(bounds:{getWest:()=>number;getEast:()=>number;getNorth:()=>number;getSouth:()=>number},options:any={}){
        const {top=0,right=0,left=0,bottom=0}=options.padding??{};
        const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
        this.scale=clamp(Math.min((w-left-right)/Math.max(.001,bounds.getEast()-bounds.getWest()),
            (h-top-bottom)/Math.max(.001,bounds.getNorth()-bounds.getSouth()),31500),1700,95000);
        this.center=[(bounds.getWest()+bounds.getEast())/2-(left-right)/2/this.scale,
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
    private paint(){
        const ctx=this.ctx,w=this.canvas.clientWidth,h=this.canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
        if(w<=0||h<=0)return;
        if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);}
        ctx.setTransform(dpr,0,0,dpr,0,0);ctx.globalAlpha=1;
        ctx.fillStyle='#142b32';ctx.fillRect(0,0,w,h);
        const grid=Math.max(34,this.scale*.01);
        const origin=this.project([100.5,13.75]);ctx.beginPath();ctx.strokeStyle='#203b41';ctx.lineWidth=1;
        for(let x=((origin.x%grid)+grid)%grid;x<w;x+=grid){ctx.moveTo(x,0);ctx.lineTo(x,h);}
        for(let y=((origin.y%grid)+grid)%grid;y<h;y+=grid){ctx.moveTo(0,y);ctx.lineTo(w,y);}
        ctx.stroke();ctx.lineCap='round';ctx.lineJoin='round';ctx.textAlign='center';
        const line=(coords:Geo[],stroke:string,width:number,dashes:number[]=[],offset=0)=>{
            ctx.beginPath();coords.forEach((c,i)=>{const p=this.project(c);i?ctx.lineTo(p.x,p.y+offset):ctx.moveTo(p.x,p.y+offset);});
            ctx.setLineDash(dashes);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();ctx.setLineDash([]);
        };
        line(RIVER,'#255868',clamp(this.scale*.0031,9,50));
        // Abstract corridors give orientation without pretending to be a street map.
        const spines:Geo[][]=[
          [[100.431,13.783],[100.461,13.775],[100.486,13.764],[100.512,13.759],[100.547,13.755],[100.59,13.752]],
          [[100.441,13.735],[100.477,13.736],[100.50,13.7365],[100.531,13.733],[100.578,13.733]],
          [[100.531,13.85],[100.527,13.813],[100.527,13.772],[100.536,13.738],[100.55,13.694]],
          [[100.469,13.827],[100.47,13.784],[100.476,13.749],[100.479,13.715],[100.47,13.686]],
        ];
        for(const spine of spines){line(spine,'#254850',2.1);line(spine,'#395e61',.75);}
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
        for(const [name,c] of LABELS)showLabel('district:'+name,name,c,'district-label');
        showLabel('river','Chao Phraya',[100.484,13.806],'river-label');
        for(const l of this.layers){
            if(l.layout?.visibility==='none')continue;
            for(const f of this.features(l)){
                const prop=f.properties??{}, state=this.state(l,f);
                if(f.geometry.type==='LineString'){
                    const color=/^#[a-f0-9]{6}$/i.test(prop.color)?prop.color:'#60b7ec';
                    if(l.id==='lines-glow'){ctx.globalAlpha=.21;line(f.geometry.coordinates,color,state.selected?13:9);ctx.globalAlpha=1;}
                    else if(l.id==='lines-main')line(f.geometry.coordinates,color,state.selected?6:4,prop.sharedWith?[5,3]:[],prop.sharedWith?5:0);
                    else if(l.id==='lines-depth')line(f.geometry.coordinates,prop.cost>150e6?'#cc7ee8':'#8fbbf6',4);
                    else line(f.geometry.coordinates,l.id==='journey-route'?'#eef9fa':'#6ad0ff',3,[4,4]);
                    continue;
                }
                const p=this.project(f.geometry.coordinates);
                if(p.x<-40||p.y<-40||p.x>w+40||p.y>h+40)continue;
                if(l.id==='station-ridership-labels'){ctx.fillStyle='#e8f7ff';ctx.font='600 11px system-ui,sans-serif';ctx.fillText(String(prop.ridership??''),p.x,p.y+20);continue;}
                let radius=5,fill='#122b35',outline='#ffffff';
                if(l.id==='station-queues'){if(!state.queueSize)continue;radius=clamp(7+state.queueSize*.12,8,21);fill='#dfab5470';outline='';}
                if(l.id==='stations-halo'){if(!state.hover)continue;radius=10;fill='#c6f4ff99';}
                if(l.id==='trains-layer'){radius=6;fill=prop.loadFactor>.75?'#ee6a6f':prop.loadFactor>.25?'#ffce65':'#7ddb9d';}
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
        this.observer.disconnect();if(this.frame)cancelAnimationFrame(this.frame);
        this.canvas.remove();this.zoom.remove();this.labelLayer.remove();for(const el of this.markers.keys())el.remove();
    }
}
