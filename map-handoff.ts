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
