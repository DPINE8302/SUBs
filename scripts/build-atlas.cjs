const fs=require('node:fs');
const {VectorTile}=require('@mapbox/vector-tile');
const Pbf=require('pbf');
const out={water:[],park:[],road:[],minor:[]};
const round=(n)=>Math.round(n*1e5)/1e5;
const limits=[100.425,13.667,100.591,13.838];
const near=(pts)=>{let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const [x,y] of pts){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y);}return c>=limits[0]&&d>=limits[1]&&a<=limits[2]&&b<=limits[3]};
const sigs=new Set();
const add=(kind,pts)=>{
 if(pts.length<2||!near(pts))return;
 const p=pts.map(c=>[Math.round((c[0]-100.45)*1e5),Math.round((c[1]-13.7)*1e5)]);
 const key=kind+JSON.stringify(p);if(sigs.has(key))return;sigs.add(key);out[kind].push(p);
};
for(const f of fs.readdirSync(process.argv[2]).filter(s=>s.endsWith('.pbf'))){
 const [x,y]=f.slice(0,-4).split('-').map(Number),t=new VectorTile(new Pbf(fs.readFileSync(require('node:path').join(process.argv[2],f))));
 for(const name of ['water','park','landcover','transportation']){
  const l=t.layers[name];if(!l)continue;
  for(let i=0;i<l.length;i++){
   const feat=l.feature(i), p=feat.properties, g=feat.toGeoJSON(x,y,13).geometry;
   const cls=p.class;
   if(name==='landcover'&&!['grass','wood'].includes(cls))continue;
   if(name==='transportation'){
    if(!['motorway','trunk','primary','secondary','tertiary','minor'].includes(cls)||p.subclass==='service')continue;
    const kind=cls==='minor'?'minor':'road';
    if(kind==='minor'&&i%3===1)continue;
    if(g.type==='LineString')add(kind,g.coordinates);
    if(g.type==='MultiLineString')for(const c of g.coordinates)add(kind,c);
   }else{
    const kind=name==='water'?'water':'park';
    if(g.type==='Polygon')for(const c of g.coordinates)add(kind,c);
    if(g.type==='MultiPolygon')for(const poly of g.coordinates)for(const c of poly)add(kind,c);
   }
  }
 }
}
console.log(Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v.length])));
fs.writeFileSync(process.argv[3],JSON.stringify(out));
