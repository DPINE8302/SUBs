type Point=readonly number[];
export type WalkPath={meters:number;coords:number[][]};
export type WalkJourney={state:'routed'|'uncovered'|'disconnected';meters:number;coords:number[][]};
export type WalkData=[{bounds:[number,number,number,number]},number[],number[]];
const SNAP_METERS=75, GRID=.001;
export function localMeters(a:Point,b:Point){
    return Math.hypot((a[0]-b[0])*108_000,(a[1]-b[1])*110_600);
}
class Queue {
    private entries:[number,number][]=[];
    push(item:[number,number]){
        const a=this.entries;let i=a.length;a.push(item);
        while(i>0){const p=(i-1)>>1;if(a[p][1]<=item[1])break;a[i]=a[p];i=p;}
        a[i]=item;
    }
    pop(){
        const a=this.entries;if(!a.length)return;
        const item=a[0],last=a.pop()!;
        if(a.length){let i=0;for(;;){let c=2*i+1;if(c>=a.length)break;if(c+1<a.length&&a[c+1][1]<a[c][1])c++;
            if(a[c][1]>=last[1])break;a[i]=a[c];i=c;}a[i]=last;}
        return item;
    }
}
export class WalkGraph {
    private points:number[][];
    private edges:[number,number][][];
    private reverse:[number,number][][];
    private bins=new Map<string,number[]>();
    private bounds:WalkData[0]['bounds'];
    constructor([meta,coords,edges]:WalkData){
        this.bounds=meta.bounds;
        this.points=Array.from({length:coords.length/2},(_,i)=>[coords[2*i]/1e5,coords[2*i+1]/1e5]);
        this.edges=this.points.map(()=>[]);this.reverse=this.points.map(()=>[]);
        this.points.forEach(([x,y],i)=>{
            const key=Math.floor(x/GRID)+','+Math.floor(y/GRID);
            const bin=this.bins.get(key)??[];bin.push(i);this.bins.set(key,bin);
        });
        for(let i=0;i<edges.length;i+=3){
            const [a,b,mask]=[edges[i],edges[i+1],edges[i+2]];
            const d=localMeters(this.points[a],this.points[b]);
            if(mask&1){this.edges[a].push([b,d]);this.reverse[b].push([a,d]);}
            if(mask&2){this.edges[b].push([a,d]);this.reverse[a].push([b,d]);}
        }
    }
    covered(p:Point){
        const [x,y]=p,[l,b,r,t]=this.bounds;
        return x>=l&&x<=r&&y>=b&&y<=t;
    }
    private snap(p:Point){
        if(!this.covered(p))return null;
        const gx=Math.floor(p[0]/GRID),gy=Math.floor(p[1]/GRID);
        let id=-1,meters=SNAP_METERS;
        for(let i=gx-1;i<=gx+1;i++)for(let j=gy-1;j<=gy+1;j++)
            for(const k of this.bins.get(i+','+j)??[]){
                const m=localMeters(p,this.points[k]);if(m<meters){id=k;meters=m;}
            }
        return id<0?null:{id,meters};
    }
    plan(start:Point,ends:readonly Point[],reverse=false):WalkJourney[]{
        const first=this.snap(start);
        const last=ends.map(p=>this.snap(p));
        const result:WalkJourney[]=ends.map((p,i)=>({state:first&&last[i]?'disconnected':'uncovered',meters:localMeters(start,p),coords:[]}));
        if(!first)return result;
        const targets=new Set(last.flatMap(t=>t?[t.id]:[]));
        if(!targets.size)return result;
        const graph=reverse?this.reverse:this.edges;
        const best=new Float64Array(this.points.length).fill(Infinity);
        const previous=new Int32Array(this.points.length).fill(-1);best[first.id]=0;
        const queue=new Queue();queue.push([first.id,0]);
        for(let item=queue.pop();item;item=queue.pop()){
            const [a,d]=item;if(d!==best[a])continue;
            if(d>3500)break;
            targets.delete(a);if(!targets.size)break;
            for(const [next,w] of graph[a]){
                const candidate=d+w;
                if(candidate>=best[next])continue;
                best[next]=candidate;previous[next]=a;queue.push([next,candidate]);
            }
        }
        return result.map((r,i)=>{
            const target=last[i];if(!target||!Number.isFinite(best[target.id])||best[target.id]>3500)return r;
            const path:number[][]=[];
            for(let n=target.id;n>=0;n=previous[n])path.push(this.points[n]);
            if(!reverse)path.reverse();
            return {state:'routed',meters:first.meters+best[target.id]+target.meters,coords:path};
        });
    }
}
