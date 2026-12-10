import {CityCamera} from './city-camera';
type XY={x:number;y:number};type Ring=number[][];type Rings=Ring[];
export type CityBuildingFeatures={features:{geometry:{type:string;coordinates:any};properties?:Record<string,any>|null}[]};
type Building={rings:Rings;box:number[];anchor:number[];height:number|null};
type Mesh={b:Building;p:XY};
const boxOver=(a:number[],b:readonly number[])=>a[0]<=b[2]&&a[1]<=b[3]&&a[2]>=b[0]&&a[3]>=b[1];
const trace=(ctx:CanvasRenderingContext2D,ring:XY[])=>{if(ring.length<3)return;ctx.moveTo(ring[0].x,ring[0].y);for(let i=1;i<ring.length;i++)ctx.lineTo(ring[i].x,ring[i].y);ctx.closePath();};
export class CityVolumes{
    private items:Building[]=[];private bins=new Map<string,number[]>(); count=0;
    load(data:CityBuildingFeatures){
        this.items=[];this.bins.clear();let count=0;
        for(const f of data.features){
            const geom=f.geometry;if(!geom)continue;
            const polys=geom.type==='Polygon'?[geom.coordinates]:geom.type==='MultiPolygon'?geom.coordinates:[];
            const z=f.properties?.heightM;
            const height=typeof z==='number'&&Number.isFinite(z)&&z>0?z:null;
            for(const rings of polys as Rings[]){
                if(!rings[0]||rings[0].length<3)continue;let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
                for(const p of rings[0]){w=Math.min(w,p[0]);s=Math.min(s,p[1]);e=Math.max(e,p[0]);n=Math.max(n,p[1]);}
                if(![w,s,e,n].every(Number.isFinite)||e-w>1||n-s>1)continue;
                const id=this.items.length;this.items.push({rings,box:[w,s,e,n],anchor:[(w+e)/2,(s+n)/2],height});
                for(let a=Math.floor(w*100);a<=Math.floor(e*100);a++)for(let b=Math.floor(s*100);b<=Math.floor(n*100);b++){
                    const key=a+','+b,v=this.bins.get(key);if(v)v.push(id);else this.bins.set(key,[id]);
                }
                count++;
            }
        }
        this.count=count;
    }
    paint(ctx:CanvasRenderingContext2D,cam:CityCamera,night:boolean,depthMode=false){
        const box=cam.bounds();const extent=.007; // include towers beyond the near boundary
        const search=[box[0]-extent,box[1]-extent,box[2]+extent,box[3]+extent];
        const ids=new Set<number>();const far=cam.s<9000&&cam.sp>0;
        if((search[2]-search[0])*(search[3]-search[1])>.14){for(let i=0;i<this.items.length;i++)ids.add(i);}
        else for(let a=Math.floor(search[0]*100);a<=Math.floor(search[2]*100);a++)
            for(let b=Math.floor(search[1]*100);b<=Math.floor(search[3]*100);b++)for(const id of this.bins.get(a+','+b)??[])ids.add(id);
        const draw:Mesh[]=[];
        for(const id of ids){
            const b=this.items[id];if(!boxOver(b.box,search))continue;const p=cam.project(b.anchor);
            const margin=50+(b.height||0)*cam.s/111320*cam.sp;
            if(p.x< -margin||p.y< -margin||p.x>2*cam.cx+margin||p.y>2*cam.cy+margin)continue;
            draw.push({b,p});
        }
        const urban=night?{flat:'#28292d',unknown:'#25292c',roof:'#373b41',edge:'#45494f',shade:['#20232a','#272b30','#2d3036','#30343a'],shadow:'rgba(5,8,14,.23)'}:
            {flat:'#e3e1dd',unknown:'#e5e4e1',roof:'#f9f8f5',edge:'#d8d6d2',shade:['#b1afad','#c2c0bd','#ceccc9','#d9d7d3'],shadow:'rgba(90,85,78,.115)'};
        draw.sort((a,b)=>a.p.y-b.p.y);
        const project=(r:Ring,height=0)=>r.map(q=>cam.project(q,height));
        if(cam.sp>0&&cam.s>15700){
            ctx.fillStyle=urban.shadow;ctx.beginPath();
            for(const {b} of draw){
                if(!b.height)continue;
                // Short southwest ambient shadows, not baked fake building silhouettes.
                const reach=b.height/111320*.31; const r=b.rings[0].map(p=>cam.project([p[0]-reach/cam.lonRatio,p[1]-reach*.46]));
                trace(ctx,r);
            }ctx.fill();
        }
        let volumes=0;
        for(const {b} of draw){
            const z=cam.sp>0&&b.height&&(!far||b.height>18)?b.height:0;
            const roof:XY[][]=[];const wall:{base:XY;next:XY;top:XY;end:XY;light:number;dist:number}[]=[];
            for(let r=0;r<b.rings.length;r++){
                const ring=b.rings[r];if(ring.length<3)continue;
                const base=project(ring),tops=z?project(ring,z):base;roof.push(tops);if(!z)continue;
                // orientation-independent outward face normal; courtyard faces are reversed.
                let area=0;for(let i=0;i<base.length;i++){const j=(i+1)%base.length;area+=base[i].x*base[j].y-base[j].x*base[i].y;}
                for(let i=0;i<base.length;i++){
                    const j=(i+1)%base.length,a=base[i],e=base[j],t=tops[i],u=tops[j];
                    const dx=e.x-a.x,dy=e.y-a.y,len=Math.hypot(dx,dy);if(len<.4)continue;
                    const sign=(area>=0?1:-1)*(r===0?1:-1);
                    const nx=sign*dy/len,ny=-sign*dx/len;
                    if(nx*(a.x-t.x)+ny*(a.y-t.y)<-.02)continue;
                    // Side light from northwest; neighbouring wall planes differ in value.
                    const light=Math.min(3,Math.max(0,Math.round(1.35-1.65*nx-.65*ny)));
                    wall.push({base:a,next:e,top:t,end:u,light,dist:(a.y+e.y)*.5});
                }
            }
            if(z)volumes++;
            for(const v of wall.sort((a,b)=>a.dist-b.dist)){
                ctx.fillStyle=urban.shade[v.light];ctx.beginPath();trace(ctx,[v.base,v.next,v.end,v.top]);ctx.fill();
            }
            ctx.beginPath();for(const r of roof)trace(ctx,r);
            ctx.fillStyle=!b.height?urban.unknown:depthMode?(night?'#47434b':'#e8ddd2'):z?urban.roof:urban.flat;ctx.fill('evenodd');
            if(cam.s>62000){ctx.lineWidth=.45;ctx.strokeStyle=urban.edge;ctx.stroke();}
        }
        return {visible:draw.length,extruded:volumes};
    }
}
