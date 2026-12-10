// Route actual road connections, not geometry crossings. Leveled roads connect
// only at a shared OSM node. Costs are a model, not observed traffic.
type Point=readonly number[];
type Coord=[number,number];
export type DrivePack=[{format:number;bounds:[number,number,number,number];longitudeMeters?:number},number[],number[],number[]];
export type DriveRoute={state:'routed';seconds:number;meters:number;coords:Coord[];snapMeters:[number,number]}
    | {state:'uncovered'|'disconnected';seconds:null;meters:null;coords:[];snapMeters:null};
const CELL=.001;
const metric=(a:Point,b:Point,longitudeMeters=108_000)=>Math.hypot((a[0]-b[0])*longitudeMeters,(a[1]-b[1])*110_600);
type Edge={from:number;to:number;way:number;meters:number;seconds:number};
type Restriction={only:Set<number>;no:Set<number>;noUTurn:Set<number>};
class Heap {
    private items:[number,number][]=[];
    add(id:number,f:number){
        const a=this.items;let i=a.length;a.push([id,f]);
        while(i>0){const p=(i-1)>>1;if(a[p][1]<=f)break;a[i]=a[p];i=p;}
        a[i]=[id,f];
    }
    pop(){
        const a=this.items;if(!a.length)return;
        const top=a[0],last=a.pop()!;
        if(a.length){
            let i=0;
            for(let c=1;c<a.length;c=2*i+1){
                if(c+1<a.length&&a[c+1][1]<a[c][1])c++;
                if(a[c][1]>=last[1])break;
                a[i]=a[c];i=c;
            }
            a[i]=last;
        }
        return top;
    }
}
export class DriveGraph {
    private bounds:DrivePack[0]['bounds'];
    private longitudeMeters:number;
    private vertices:Coord[];
    private bins=new Map<string,number[]>();
    private links:Edge[]=[];
    private out:number[][];
    private degrees:Uint16Array;
    private restricted=new Map<number,Map<number,Restriction>>();
    constructor([meta,coords,segments,turns]:DrivePack){
        if(meta.format!==1||meta.bounds.length!==4||!meta.bounds.every(Number.isFinite)||
            coords.length%2||segments.length%5||turns.length%4)throw new Error('Invalid road pack structure');
        this.bounds=meta.bounds;this.longitudeMeters=meta.longitudeMeters??108000;
        this.vertices=Array.from({length:coords.length/2},(_,i)=>{
            const x=coords[2*i],y=coords[2*i+1];
            if(!Number.isInteger(x)||!Number.isInteger(y))throw new Error('Invalid road node');
            return [x/1e5,y/1e5];
        });
        this.out=this.vertices.map(()=>[]);
        this.degrees=new Uint16Array(this.vertices.length);
        const add=(from:number,to:number,way:number,speed:number,meters:number)=>{
            if(!speed)return;
            this.out[from].push(this.links.length);this.degrees[from]++;this.degrees[to]++;
            this.links.push({from,to,way,meters,seconds:meters*3.6/speed});
        };
        for(let i=0;i<segments.length;i+=5){
            const [u,v,w,forward,reverse]=segments.slice(i,i+5);
            if(!this.vertices[u]||!this.vertices[v]||!Number.isInteger(w)||w<0||
                !(forward===0||forward>=5&&forward<=130)||!(reverse===0||reverse>=5&&reverse<=130))
                throw new Error('Invalid road edge');
            const d=Math.max(.01,metric(this.vertices[u],this.vertices[v],this.longitudeMeters));
            add(u,v,w,forward,d);add(v,u,w,reverse,d);
        }
        this.vertices.forEach(([lon,lat],i)=>{
            if(!this.degrees[i])return;
            const k=this.key(Math.floor(lon/CELL),Math.floor(lat/CELL));
            const bin=this.bins.get(k)??[];bin.push(i);this.bins.set(k,bin);
        });
        for(let i=0;i<turns.length;i+=4){
            const [node,from,to,rule]=turns.slice(i,i+4);
            if(!this.vertices[node]||!Number.isInteger(from)||!Number.isInteger(to)||![0,1,2].includes(rule))
                throw new Error('Invalid road turn');
            const entries=this.restricted.get(node)??new Map<number,Restriction>();
            this.restricted.set(node,entries);
            const turn=entries.get(from)??{no:new Set<number>(),only:new Set<number>(),noUTurn:new Set<number>()};
            entries.set(from,turn);
            (rule===1?turn.only:rule===2?turn.noUTurn:turn.no).add(to);
        }
    }
    private key(x:number,y:number){return x+','+y;}
    private findNode(p:Point){
        const [west,south,east,north]=this.bounds;
        if(!(p[0]>=west&&p[0]<=east&&p[1]>=south&&p[1]<=north))return null;
        let d=150,best=-1;const x=Math.floor(p[0]/CELL),y=Math.floor(p[1]/CELL);
        for(let u=x-2;u<=x+2;u++)for(let v=y-2;v<=y+2;v++)for(const i of this.bins.get(this.key(u,v))??[]){
            const dist=metric(p,this.vertices[i],this.longitudeMeters);if(dist<d){d=dist;best=i;}
        }
        return best<0?null:{id:best,d};
    }
    // One edge-state Dijkstra for many destinations. This is used by the
    // offline commute pack so the live Worker never runs a graph per rider.
    summarize(origin:Point,destinations:readonly Point[]):({seconds:number;meters:number}|null)[]{
        const from=this.findNode(origin),to=destinations.map(p=>this.findNode(p));
        const results=new Array<{seconds:number;meters:number}|null>(destinations.length).fill(null);
        if(!from)return results;
        const pending=new Map<number,number[]>();
        to.forEach((t,i)=>{
            if(!t)return;
            if(t.id===from.id){results[i]={seconds:0,meters:0};return;}
            const at=pending.get(t.id)??[];at.push(i);pending.set(t.id,at);
        });
        const cost=new Float64Array(this.links.length).fill(Infinity),meters=new Float64Array(this.links.length);
        const queue=new Heap();
        const relax=(id:number,seconds:number,distance:number)=>{
            if(seconds>=cost[id])return;
            cost[id]=seconds;meters[id]=distance;queue.add(id,seconds);
        };
        for(const i of this.out[from.id])relax(i,this.links[i].seconds,this.links[i].meters);
        for(let entry=queue.pop();entry&&pending.size;entry=queue.pop()){
            const [id,seconds]=entry;if(seconds!==cost[id])continue;
            const e=this.links[id];
            if(pending.has(e.to)){
                for(const i of pending.get(e.to)!)results[i]={seconds,meters:meters[id]};
                pending.delete(e.to);
            }
            const r=this.restricted.get(e.to)?.get(e.way);
            for(const k of this.out[e.to]){
                const n=this.links[k];
                if(r&&(r.no.has(n.way)||(r.only.size>0&&!r.only.has(n.way))||(n.to===e.from&&r.noUTurn.has(n.way))))continue;
                relax(k,seconds+n.seconds,meters[id]+n.meters);
            }
        }
        return results;
    }
    plan(origin:Point,destination:Point):DriveRoute{
        const a=this.findNode(origin),b=this.findNode(destination);
        const failed=(state:'uncovered'|'disconnected'):DriveRoute=>({state,seconds:null,meters:null,coords:[],snapMeters:null});
        if(!a||!b)return failed('uncovered');
        if(a.id===b.id)return {state:'routed',seconds:0,meters:0,coords:[this.vertices[a.id]],snapMeters:[a.d,b.d]};
        // A* over incoming edges: a path arriving at the same junction from a
        // different road must not inherit the original road's turn restriction.
        const best=new Float64Array(this.links.length).fill(Infinity);
        const previous=new Int32Array(this.links.length).fill(-1);
        const queue=new Heap();
        const heuristic=(node:number)=>metric(this.vertices[node],this.vertices[b.id],this.longitudeMeters)*3.6/130;
        const assign=(edge:number,time:number,parent:number)=>{
            if(time>=best[edge])return;
            best[edge]=time;previous[edge]=parent;queue.add(edge,time+heuristic(this.links[edge].to));
        };
        for(const e of this.out[a.id])assign(e,this.links[e].seconds,-1);
        for(let item=queue.pop();item;item=queue.pop()){
            const [id,f]=item,edge=this.links[id];
            if(f>best[id]+heuristic(edge.to)+1e-9)continue;
            if(edge.to===b.id){
                const coords:Coord[]=[this.vertices[b.id]];let meters=0;
                for(let i=id;i>=0;i=previous[i]){
                    const x=this.links[i];meters+=x.meters;coords.push(this.vertices[x.from]);
                }
                coords.reverse();
                return {state:'routed',seconds:best[id],meters,coords,snapMeters:[a.d,b.d]};
            }
            const restriction=this.restricted.get(edge.to)?.get(edge.way);
            for(const k of this.out[edge.to]){
                const next=this.links[k];
                if(restriction&&(restriction.no.has(next.way)||
                    restriction.only.size&&!restriction.only.has(next.way)||
                    next.to===edge.from&&restriction.noUTurn.has(next.way)))continue;
                assign(k,best[id]+next.seconds,id);
            }
        }
        return failed('disconnected');
    }
}
