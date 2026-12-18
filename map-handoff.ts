/** Shared camera vocabulary for the Canvas renderer and a 512px-tile Mercator renderer. */
export type MapView={center:[number,number];zoom:number;pitch:number;bearing:number};
type CameraReader={getCenter():{lng:number;lat:number};getZoom():number;getPitch():number;getBearing():number};
const MERCATOR_LIMIT=85.051129;
const TILE=512;
const latitudeFactor=(latitude:number)=>Math.cos(Math.max(-MERCATOR_LIMIT,Math.min(MERCATOR_LIMIT,latitude))*Math.PI/180);
/** Match latitude (ground) scale around screen centre, not a pixel snapshot across projections. */
export function schematicScaleForZoom(zoom:number,latitude:number):number{
    return TILE*2**zoom/(360*latitudeFactor(latitude));
}
export function streetZoomForScale(schematicScale:number,latitude:number):number{
    return Math.log2(schematicScale*360*latitudeFactor(latitude)/TILE);
}
export function captureMapView(camera:Partial<CameraReader>|null|undefined):MapView|null{
    if(!camera?.getCenter||!camera.getZoom||!camera.getPitch||!camera.getBearing)return null;
    try{
        const {lng,lat}=camera.getCenter(),zoom=camera.getZoom(),pitch=camera.getPitch(),bearing=camera.getBearing();
        if(![lng,lat,zoom,pitch,bearing].every(Number.isFinite)||Math.abs(lat)>MERCATOR_LIMIT||zoom<0||zoom>26||pitch<0||pitch>85)return null;
        const wrap=(angle:number)=>((angle+180)%360+360)%360-180;
        return {center:[Math.abs(lng)<=180?lng:wrap(lng),lat],zoom,pitch,bearing:Math.abs(bearing)<=180?bearing:wrap(bearing)};
    }catch{return null;}
}


type MapFeatureId=number|string;
type Position=readonly number[];
type FitLine={id?:MapFeatureId;geometry:{coordinates:readonly Position[]}};
type FitStation={id?:MapFeatureId;geometry:{coordinates:Position}};
export type FittedTerminal={id:MapFeatureId;point:readonly [number,number]};
export type FittedServiceHandoff={lineId:MapFeatureId;path:readonly Position[];terminals:readonly FittedTerminal[];view:MapView};
const samePoint=(a:Position,b:Position)=>a[0]===b[0]&&a[1]===b[1];
const angularGap=(a:number,b:number)=>Math.abs(((a-b+540)%360)-180);

// Filter renderer roundoff, not any meaningful camera movement.
export function sameHandoffCamera(a:MapView,b:MapView|null):boolean{
    return !!b&&angularGap(a.center[0],b.center[0])<1e-7&&Math.abs(a.center[1]-b.center[1])<1e-7&&
        Math.abs(a.zoom-b.zoom)<1e-6&&Math.abs(a.pitch-b.pitch)<1e-6&&angularGap(a.bearing,b.bearing)<1e-6;
}

export function rememberFittedService(line:FitLine,points:readonly Position[],stations:readonly FitStation[],view:MapView):FittedServiceHandoff|null{
    if(line.id===undefined||line.geometry.coordinates.length<2)return null;
    const path=line.geometry.coordinates;
    const terminals=stations.flatMap(({id,geometry})=>{
        const p=geometry.coordinates;
        return id!==undefined&&points.some(q=>samePoint(q,p))&&(samePoint(p,path[0])||samePoint(p,path[path.length-1]))?
            [{id,point:[p[0],p[1]] as const}]:[];
    });
    // Preserve neither mutable feature/coordinate references nor names from an older layout.
    return terminals.length?{lineId:line.id,path:path.map(p=>[p[0],p[1]]),terminals,view:{...view,center:[...view.center]}}:null;
}

export function currentFittedTerminals(fit:FittedServiceHandoff,line:FitLine|undefined,stations:readonly FitStation[],view:MapView|null):readonly FittedTerminal[]|null{
    if(line?.id!==fit.lineId||!sameHandoffCamera(fit.view,view))return null;
    const path=line.geometry.coordinates;
    if(path.length!==fit.path.length||path.some((p,i)=>!samePoint(p,fit.path[i])))return null;
    const stationPoints=new Map(stations.map(s=>[s.id,s.geometry.coordinates] as const));
    if(fit.terminals.some(t=>{const point=stationPoints.get(t.id);return !point||!samePoint(point,t.point);}))return null;
    return fit.terminals;
}
