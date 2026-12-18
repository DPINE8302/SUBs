/** Bounds and anchors are in CSS pixels, regardless of the canvas backing-store ratio. */
export type LabelBounds={left:number;top:number;right:number;bottom:number};
export type LabelPoint={x:number;y:number};
export type StationDotFootprint=LabelPoint&{radius:number};
export type StationDeckFootprint={station:readonly number[];top:readonly LabelPoint[]};
export type MapLabel={
    key:string;text:string;
    kind:'station-label'|'district-label'|'river-label'|'journey-label';
    center:LabelPoint; width:number; height:number;
    priority:number;station?:readonly [number,number];stationFeature?:object;bottomLimit?:number;
};
export type PlacedLabel=MapLabel&{at:LabelPoint;bounds:LabelBounds;offsetIndex:number};

/** A dock below a cropped landscape map does not occupy the map's bottom band. */
export function fittedTerminalBottom(canvas:LabelBounds,inspector:LabelBounds|undefined,dock:LabelBounds|undefined,normal:number):number{
    if(!inspector||!dock||inspector.right<=inspector.left||inspector.bottom<=inspector.top||
       dock.right<=dock.left||dock.bottom<=dock.top||canvas.left<=inspector.left||inspector.right>canvas.left+1||
       dock.right<=canvas.left||dock.left>=canvas.right||dock.top<canvas.bottom-1)return normal;
    return Math.max(normal,canvas.bottom-canvas.top-9);
}
const areaOffsets=[{x:0,y:0}];
// A stop may caption either side of its symbol, but must never look attached to its neighbour.
const stopOffsets=[{x:0,y:-1},{x:0,y:1},{x:1,y:0},{x:-1,y:0}];
// First eliminate disjoint bounding boxes; tilted decks use their exact projected sides.
const DECK_EDGE_PAD=1.5;
const deckBounds=(top:readonly LabelPoint[])=>({
    left:Math.min(...top.map(p=>p.x)),right:Math.max(...top.map(p=>p.x)),
    top:Math.min(...top.map(p=>p.y)),bottom:Math.max(...top.map(p=>p.y)),
});
function intersectsDeck(bounds:LabelBounds,deck:StationDeckFootprint&{bounds:LabelBounds}):boolean{
    // Include rounding of the CSS placard center and the painter's narrow top rim.
    const l=bounds.left-DECK_EDGE_PAD,r=bounds.right+DECK_EDGE_PAD,t=bounds.top-DECK_EDGE_PAD,b=bounds.bottom+DECK_EDGE_PAD;
    const aabb=deck.bounds;
    if(l>=aabb.right||r<=aabb.left||t>=aabb.bottom||b<=aabb.top)return false;
    const {top}=deck;
    for(let i=0;i<top.length;i++){
        const a=top[i],c=top[(i+1)%top.length],x=a.y-c.y,y=c.x-a.x;
        if(x===0&&y===0)continue;
        let lo=Infinity,hi=-Infinity;
        for(const p of top){const v=x*p.x+y*p.y;lo=Math.min(lo,v);hi=Math.max(hi,v);}
        const u=x*(x>=0?l:r)+y*(y>=0?t:b),v=x*(x>=0?r:l)+y*(y>=0?b:t);
        if(u>=hi||v<=lo)return false;
    }
    return true;
}
function deckObstruction(decks:readonly StationDeckFootprint[],viewport:LabelBounds){
    const shapes=decks.map(deck=>({...deck,bounds:deckBounds(deck.top)}));
    const blocks=(index:number,bounds:LabelBounds,station:readonly number[])=>{
        const deck=shapes[index];
        return (deck.station[0]!==station[0]||deck.station[1]!==station[1])&&intersectsDeck(bounds,deck);
    };
    if(shapes.length<24)return (bounds:LabelBounds,station:readonly number[])=>shapes.some((_,i)=>blocks(i,bounds,station));
    // Keep dense maps from repeatedly scanning all painted decks for every caption.
    // Buckets only narrow the search; the same polygon test decides any collision.
    const left=viewport.left-DECK_EDGE_PAD,top=viewport.top-DECK_EDGE_PAD;
    const width=viewport.right-viewport.left+DECK_EDGE_PAD*2,height=viewport.bottom-viewport.top+DECK_EDGE_PAD*2;
    const cols=Math.min(32,Math.max(1,Math.ceil(width/48))),rows=Math.min(32,Math.max(1,Math.ceil(height/48)));
    const col=(x:number)=>Math.max(0,Math.min(cols-1,Math.floor((x-left)*cols/width)));
    const row=(y:number)=>Math.max(0,Math.min(rows-1,Math.floor((y-top)*rows/height)));
    const buckets:(number[]|undefined)[]=new Array(cols*rows),spanning:number[]=[];
    for(const [i,{bounds:b}] of shapes.entries()){
        const x0=col(b.left),x1=col(b.right),y0=row(b.top),y1=row(b.bottom);
        if((x1-x0+1)*(y1-y0+1)>16){spanning.push(i);continue;}
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)(buckets[y*cols+x]??=[]).push(i);
    }
    let stamp=0;
    const seen=new Uint32Array(shapes.length);
    return (b:LabelBounds,station:readonly number[])=>{
        if(spanning.some(i=>blocks(i,b,station)))return true;
        stamp++;
        const x0=col(b.left-DECK_EDGE_PAD),x1=col(b.right+DECK_EDGE_PAD);
        const y0=row(b.top-DECK_EDGE_PAD),y1=row(b.bottom+DECK_EDGE_PAD);
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
            const bin=buckets[y*cols+x];
            if(!bin)continue;
            for(const i of bin){
                if(seen[i]===stamp)continue;
                seen[i]=stamp;
                if(blocks(i,b,station))return true;
            }
        }
        return false;
    };
}
export function mapLabels(candidates:readonly MapLabel[],viewport:LabelBounds,occupied:readonly LabelBounds[]=[],
                          prior:ReadonlyMap<string,number>=new Map(),dots:readonly StationDotFootprint[]=[],
                          decks:readonly StationDeckFootprint[]=[]):PlacedLabel[]{
    const boxes=[...occupied],placed:PlacedLabel[]=[];
    const blockedByDeck=decks.length?deckObstruction(decks,viewport):null;
    // Preserve normal candidates for every label, even after crowded optional retries stop.
    let rescueBudget=256;
    const sorted=[...candidates].sort((a,b)=>b.priority-a.priority||(a.key<b.key?-1:a.key>b.key?1:0));
    for(const item of sorted){
        const {center:p,height,width}=item;
        const bottom=item.bottomLimit??viewport.bottom;
        if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||width<=0||height<=0||
            p.x<viewport.left||p.x>viewport.right||p.y<viewport.top||p.y>bottom)continue;
        const offsets=item.kind==='station-label'||item.kind==='journey-label'?stopOffsets:areaOffsets;
        const last=prior.get(item.key)??0;
        const order=[...(offsets[last]?[last]:[]),...offsets.map((_,i)=>i).filter(i=>i!==last)];
        let deckBlocked=false;
        const station=item.station;
        const place=(i:number,shift=0,gap=0)=>{
            const o=offsets[i],x=p.x+o.x*(width/2+9)+shift,y=p.y+o.y*(height/2+9+gap);
            const bounds={left:x-width/2,top:y-height/2,right:x+width/2,bottom:y+height/2};
            if(bounds.left<viewport.left||bounds.top<viewport.top||bounds.right>viewport.right||bounds.bottom>bottom)return false;
            // Built names can try another side, but may not cover a painted stop dot.
            if(item.station&&dots.some(dot=>{
                const dx=Math.max(bounds.left-dot.x,dot.x-bounds.right,0),dy=Math.max(bounds.top-dot.y,dot.y-bounds.bottom,0);
                return dx*dx+dy*dy<dot.radius*dot.radius;
            }))return false;
            if(boxes.some(b=>bounds.left<b.right+4&&bounds.right>b.left-4&&bounds.top<b.bottom+3&&bounds.bottom>b.top-3))return false;
            // Keep own and exactly co-located platform names individually available.
            if(station&&blockedByDeck?.(bounds,station)){
                deckBlocked=true;return false;
            }
            placed.push({...item,at:{x,y},bounds,offsetIndex:i});boxes.push(bounds);return true;
        };
        if(order.some(i=>place(i))||!deckBlocked)continue;
        // Only retry a caption that was otherwise legal. The anchor stays within
        // the width of the text, and the usual vertical gap grows by at most 24px.
        const vertical=order.filter(i=>i<2);
        rescue: for(const gap of [0,8,16,24])for(const shift of [0,16,-16,24,-24,32,-32]){
            if((!gap&&!shift)||Math.abs(shift)>width/2-8)continue;
            for(const i of vertical){
                if(rescueBudget===0)break rescue;
                rescueBudget--;
                if(place(i,shift,gap))break rescue;
            }
        }
    }
    return placed;
}

export type StationCaptionIdentity={feature:object;id:number|string;name:string;lng:number;lat:number};
export type StationLabelTarget={bounds:LabelBounds;anchor:LabelPoint;station:readonly [number,number];caption?:StationCaptionIdentity};
/** Caption hits use a real built stop only when inspecting or setting a trip endpoint. */
export function stationLabelTarget(p:LabelPoint,targets:readonly StationLabelTarget[],tool:string|undefined):StationLabelTarget|undefined {
    if(tool!=='none'&&tool!=='set-origin'&&tool!=='set-destination')return;
    return targets.find(({bounds:b})=>p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom);
}
