type Point=readonly number[];
export type WalkPath={meters:number;coords:number[][]};
export type WalkJourney={state:'routed'|'uncovered'|'disconnected';meters:number;coords:number[][]};
export type WalkData=[{bounds:[number,number,number,number];longitudeMeters?:number},number[],number[]];
export function decodeWalkBytes(bytes:Uint8Array):WalkData{
    if(bytes[0]!==87||bytes[1]!==71||bytes[2]!==70||bytes[3]!==49)
        return JSON.parse(new TextDecoder().decode(bytes)) as WalkData;
    if(bytes.length<16)throw Error('Invalid walk pack header');
    const h=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const metadataSize=h.getUint32(4,true),coordinateCount=h.getUint32(8,true),edgeCount=h.getUint32(12,true);
    if(!metadataSize||metadataSize>50000||coordinateCount%2||edgeCount%3||
        coordinateCount>3000000||edgeCount>4500000||16+metadataSize+coordinateCount+edgeCount>bytes.length)
        throw Error('Invalid walk pack lengths');
    const meta=JSON.parse(new TextDecoder().decode(bytes.subarray(16,16+metadataSize))) as WalkData[0];
    let offset=16+metadataSize;
    function unpack(count:number,stride:number){
        const previous=new Array<number>(stride).fill(0),out=new Array<number>(count);
        for(let i=0;i<count;i++){
            let u=0,shift=0,b=0;
            do{
                if(offset>=bytes.length||shift>=32)throw Error('Invalid walk delta');
                b=bytes[offset++];u=(u|((b&127)<<shift))>>>0;shift+=7;
            }while(b&128);
            const key=i%stride;previous[key]+=(u>>>1)^-(u&1);
            out[i]=previous[key];
        }
        return out;
    }
    const coordinates=unpack(coordinateCount,2),edges=unpack(edgeCount,3);
    if(offset!==bytes.length)throw Error('Trailing walk pack data');
    return [meta,coordinates,edges];
}
const SNAP_METERS=75, GRID=.001;
export function localMeters(a:Point,b:Point,longitudeMeters=108_000){
    return Math.hypot((a[0]-b[0])*longitudeMeters,(a[1]-b[1])*110_600);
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
    private longitudeMeters:number;
    constructor([meta,coords,edges]:WalkData){
        this.bounds=meta.bounds;this.longitudeMeters=meta.longitudeMeters??108000;
        this.points=Array.from({length:coords.length/2},(_,i)=>[coords[2*i]/1e5,coords[2*i+1]/1e5]);
        this.edges=this.points.map(()=>[]);this.reverse=this.points.map(()=>[]);
        this.points.forEach(([x,y],i)=>{
            const key=Math.floor(x/GRID)+','+Math.floor(y/GRID);
            const bin=this.bins.get(key)??[];bin.push(i);this.bins.set(key,bin);
        });
        for(let i=0;i<edges.length;i+=3){
            const [a,b,mask]=[edges[i],edges[i+1],edges[i+2]];
            const d=localMeters(this.points[a],this.points[b],this.longitudeMeters);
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
                const m=localMeters(p,this.points[k],this.longitudeMeters);if(m<meters){id=k;meters=m;}
            }
        return id<0?null:{id,meters};
    }
    plan(start:Point,ends:readonly Point[],reverse=false,maxMeters=3500,includeCoords=true):WalkJourney[]{
        const first=this.snap(start);
        const last=ends.map(p=>this.snap(p));
        const result:WalkJourney[]=ends.map((p,i)=>({state:first&&last[i]?'disconnected':'uncovered',meters:localMeters(start,p,this.longitudeMeters),coords:[]}));
        if(!first)return result;
        const targets=new Set(last.flatMap(t=>t?[t.id]:[]));
        if(!targets.size)return result;
        const graph=reverse?this.reverse:this.edges;
        const best=new Float64Array(this.points.length).fill(Infinity);
        const previous=new Int32Array(this.points.length).fill(-1);best[first.id]=0;
        const queue=new Queue();queue.push([first.id,0]);
        for(let item=queue.pop();item;item=queue.pop()){
            const [a,d]=item;if(d!==best[a])continue;
            if(d>maxMeters)break;
            targets.delete(a);if(!targets.size)break;
            for(const [next,w] of graph[a]){
                const candidate=d+w;
                if(candidate>=best[next])continue;
                best[next]=candidate;previous[next]=a;queue.push([next,candidate]);
            }
        }
        return result.map((r,i)=>{
            const target=last[i];if(!target||!Number.isFinite(best[target.id])||best[target.id]>maxMeters)return r;
            const path:number[][]=[];
            if(includeCoords)for(let n=target.id;n>=0;n=previous[n])path.push(this.points[n]);
            if(!reverse)path.reverse();
            return {state:'routed',meters:first.meters+best[target.id]+target.meters,coords:path};
        });
    }
}
