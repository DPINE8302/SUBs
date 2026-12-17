type RailPath={id?:number|string;geometry:{coordinates:number[][]}};
type Frame={left:number;top:number;right:number;bottom:number;width:number;height:number};
type Insets={top:number;right:number;bottom:number;left:number};
export function serviceFitGeometry(lines:readonly RailPath[],selected:number|string|null){
    const included=selected===null?lines:lines.filter(line=>line.id===selected);
    let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity,features=0;
    const points:number[][]=[];
    for(const line of included){
        if(line.geometry.coordinates.length<2)continue;
        let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
        const valid:number[][]=[];
        for(const point of line.geometry.coordinates){
            const [lng,lat]=point;
            if(!Number.isFinite(lng)||!Number.isFinite(lat)||Math.abs(lng)>180||Math.abs(lat)>90)continue;
            w=Math.min(w,lng);e=Math.max(e,lng);s=Math.min(s,lat);n=Math.max(n,lat);valid.push(point);
        }
        if(valid.length<2||w===e&&s===n)continue;
        for(const point of valid)points.push(point);
        west=Math.min(west,w);east=Math.max(east,e);south=Math.min(south,s);north=Math.max(north,n);features++;
    }
    if(!features||west===east&&south===north)return null;
    return {bounds:{west,south,east,north,features},points};
}
export function serviceBounds(lines:readonly RailPath[],selected:number|string|null){
    return serviceFitGeometry(lines,selected)?.bounds??null;
}
export function serviceFitInsets(canvas:Frame,inspector:Frame|null):Insets|null{
    const padding={top:62,right:56,bottom:48,left:28};
    if(inspector&&inspector.width>0&&inspector.height>0&&
       inspector.left<canvas.right&&inspector.right>canvas.left&&inspector.top<canvas.bottom&&inspector.bottom>canvas.top){
        if(inspector.width<=canvas.width*.58&&inspector.left<canvas.left+canvas.width*.3){
            padding.left=Math.max(padding.left,Math.ceil(inspector.right-canvas.left)+18);
        }else if(inspector.top>=canvas.top+canvas.height*.22){
            padding.bottom=Math.max(padding.bottom,Math.ceil(canvas.bottom-inspector.top)+18);
        }else return null;
    }
    return canvas.width-padding.left-padding.right>=64&&canvas.height-padding.top-padding.bottom>=64?padding:null;
}
