/** Bounds and anchors are in CSS pixels, regardless of the canvas backing-store ratio. */
export type LabelBounds={left:number;top:number;right:number;bottom:number};
export type LabelPoint={x:number;y:number};
export type StationDotFootprint=LabelPoint&{radius:number};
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
export function mapLabels(candidates:readonly MapLabel[],viewport:LabelBounds,occupied:readonly LabelBounds[]=[],prior:ReadonlyMap<string,number>=new Map(),dots:readonly StationDotFootprint[]=[]):PlacedLabel[]{
    const boxes=[...occupied],placed:PlacedLabel[]=[];
    const sorted=[...candidates].sort((a,b)=>b.priority-a.priority||(a.key<b.key?-1:a.key>b.key?1:0));
    for(const item of sorted){
        const {center:p,height,width}=item;
        const bottom=item.bottomLimit??viewport.bottom;
        if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||width<=0||height<=0||
            p.x<viewport.left||p.x>viewport.right||p.y<viewport.top||p.y>bottom)continue;
        const offsets=item.kind==='station-label'||item.kind==='journey-label'?stopOffsets:areaOffsets;
        const last=prior.get(item.key)??0;
        const order=[...(offsets[last]?[last]:[]),...offsets.map((_,i)=>i).filter(i=>i!==last)];
        for(const i of order){
            const o=offsets[i], x=p.x+o.x*(width/2+9), y=p.y+o.y*(height/2+9);
            const bounds={left:x-width/2,top:y-height/2,right:x+width/2,bottom:y+height/2};
            if(bounds.left<viewport.left||bounds.top<viewport.top||bounds.right>viewport.right||bounds.bottom>bottom)continue;
            // Built names can try another side, but may not cover a painted stop dot.
            if(item.station&&dots.some(dot=>{
                const dx=Math.max(bounds.left-dot.x,dot.x-bounds.right,0),dy=Math.max(bounds.top-dot.y,dot.y-bounds.bottom,0);
                return dx*dx+dy*dy<dot.radius*dot.radius;
            }))continue;
            if(boxes.some(b=>bounds.left<b.right+4&&bounds.right>b.left-4&&bounds.top<b.bottom+3&&bounds.bottom>b.top-3))continue;
            placed.push({...item,at:{x,y},bounds,offsetIndex:i});boxes.push(bounds);break;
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
