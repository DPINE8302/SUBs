// An original geographic print of the active network. No external map tiles,
// player metadata, hidden save data or executable SVG content are embedded.
export type NetworkArt={lines:{id?:number|string;geometry:{coordinates:number[][]};properties:{color?:string;sharedWith?:number}}[];
 stations:{id?:number|string;geometry:{coordinates:number[]};properties:{name?:string}}[];clock:number;mode:string;city?:'bangkok'|'new-york'};
export type PrintOptions={dark:boolean;labels:boolean};
const W=1600, MAP_TOP=174, MAP_BOTTOM=882, LEFT=98, RIGHT=1502;
const esc=(s:unknown)=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const ok=(p:number[])=>p?.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85.1;
const mY=(lat:number)=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))*180/Math.PI;
type Box={x:number;y:number;w:number;h:number};
const hits=(a:Box,b:Box)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const fmt=(n:number)=>Number(n.toFixed(2));
export function networkPrint(data:NetworkArt,opt:PrintOptions){
 const stops=data.stations.filter(s=>ok(s.geometry.coordinates));
 const routes=data.lines.map(l=>({...l,points:l.geometry.coordinates.filter(ok)})).filter(l=>l.points.length>1);
 if(!stops.length&&!routes.length)throw Error('Place a station or build some track before exporting a map.');
 const anchor=stops[0]?.geometry.coordinates[0]??routes[0].points[0][0];
 const projectX=(lng:number)=>((lng-anchor+540)%360)-180;
 let lo=Infinity,hi=-Infinity,bt=Infinity,tp=-Infinity;
 function add(p:number[]){const x=projectX(p[0]),y=mY(p[1]);lo=Math.min(lo,x);hi=Math.max(hi,x);bt=Math.min(bt,y);tp=Math.max(tp,y);}
 for(const l of routes)for(const p of l.points)add(p);
 for(const s of stops)add(s.geometry.coordinates);
 const scale=Math.min((RIGHT-LEFT-120)/Math.max(.002,hi-lo),(MAP_BOTTOM-MAP_TOP-62)/Math.max(.001,tp-bt));
 const point=(p:number[])=>({x:fmt((LEFT+RIGHT)/2+(projectX(p[0])-(lo+hi)/2)*scale),y:fmt((MAP_BOTTOM+MAP_TOP)/2-(mY(p[1])-(bt+tp)/2)*scale)});
 const paper=opt.dark?'#152925':'#faf9f2',ink=opt.dark?'#e4f2df':'#183b32',muted=opt.dark?'#adc5b8':'#446458',rule=opt.dark?'#44645a':'#b9cbbd',accent=opt.dark?'#a3e4bf':'#206344';
 const dots=stops.map((s,i)=>({...point(s.geometry.coordinates),name:s.properties.name||'Station '+s.id,num:i+1}));
 const rows=Math.ceil(dots.length/4),H=1034+rows*32+100;
 const nyc=data.city==='new-york';
 const city=nyc?'New York':'Bangkok';
 const source=nyc?'MTA New York City Transit · scheduled alignment / station data':'© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright';
 const svg:string[]=[`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="print-title print-desc">`,
 `<title id="print-title">Metro Atlas · ${city} — Network map</title>`,`<desc id="print-desc">${routes.length} routes, ${dots.length} stations. Diagram of the active game layout; north is up. Station index below. Mapped alignments: ${source}.</desc>`,
 `<rect width="${W}" height="${H}" fill="${paper}"/><g font-family="Arial, Helvetica, DejaVu Sans, sans-serif" fill="${ink}">`];
 function txt(x:number,y:number,size:number,content:unknown,attr=''){svg.push(`<text x="${fmt(x)}" y="${fmt(y)}" font-size="${size}" ${attr}>${esc(content)}</text>`);}
 function line(x1:number,y1:number,x2:number,y2:number,color:string){svg.push(`<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" fill="none"/>`);}
 txt(68,50,17,'METRO ATLAS   /   '+city.toUpperCase(),`font-weight="700" letter-spacing="2.8" fill="${accent}"`);
 txt(68,109,52,'Network map',`font-weight="700" letter-spacing="-1.8"`);
 const clock=Math.max(0,Math.floor(data.clock||0)),h=Math.floor(clock/3600)%24,m=Math.floor(clock/60)%60;
 txt(1533,63,20,`${routes.length} ${routes.length===1?'route':'routes'}   ·   ${dots.length} ${dots.length===1?'station':'stations'}`,'text-anchor="end" font-weight="700"');
 txt(1533,100,17,`${data.mode}   /   Game time ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`,`text-anchor="end" fill="${muted}"`);
 line(68,133,1533,133,rule);
 // The graticule belongs to the print (not fake streets or buildings).
 for(let x=100;x<=1510;x+=60)for(let y=183;y<=878;y+=60)svg.push(`<circle cx="${x}" cy="${y}" r="1.35" fill="${rule}" opacity=".55"/>`);
 txt(1510,176,14,'N',`text-anchor="middle" fill="${muted}" font-weight="700"`);
 svg.push(`<path d="m1510 183 -6 18 6-4 6 4z" fill="${muted}"/>`);
 const paths=routes.map(l=>l.points.map((c,i)=>{const p=point(c);return (i?'L':'M')+p.x+' '+p.y;}).join(''));
 for(let i=0;i<routes.length;i++){
   const l=routes[i],shared=Number.isInteger(l.properties.sharedWith),style=typeof l.properties.color==='string'&&/^#[a-f0-9]{6}$/i.test(l.properties.color)?l.properties.color:accent;
   svg.push(`<g data-route="${esc(l.id)}"><title>${shared?'Express service':'Line'} ${esc(l.id)}</title>`);
   if(!shared)svg.push(`<path d="${paths[i]}" fill="none" stroke="${paper}" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>`);
   svg.push(`<path d="${paths[i]}" fill="none" stroke="${style}" stroke-width="${shared?4:9}" stroke-linecap="round" stroke-linejoin="round"${shared?' stroke-dasharray="11 10"':''}/></g>`);
 }
 for(const s of dots){svg.push(`<g data-station="${s.num}"><title>${esc(s.name)}</title><circle cx="${s.x}" cy="${s.y}" r="7" fill="${paper}" stroke="${ink}" stroke-width="3"/></g>`);}
 // Keep names out of each other's way; crowded names always remain in the index.
 const occupied:Box[]=dots.map(s=>({x:s.x-8,y:s.y-8,w:16,h:16}));
 if(opt.labels)for(const s of dots){
   const n=Array.from(s.name).length,w=Math.min(500,Math.max(48,n*9.1+15)),h=24;
   const places=[[s.x+12,s.y-32],[s.x+12,s.y+10],[s.x-w-12,s.y-32],[s.x-w-12,s.y+10],[s.x-w/2,s.y-37],[s.x-w/2,s.y+12]];
   for(const [x,y]of places){const b={x,y,w,h};if(x<54||x+w>1548||y<145||y+h>907||occupied.some(a=>hits(a,b)))continue;
      occupied.push(b);txt(x+6,y+18,16,s.name,`font-weight="650" paint-order="stroke" stroke="${paper}" stroke-width="4" stroke-linejoin="round"`);break;}
 }
 // Latitude-correct local Mercator distance scale; not an operator track survey.
 const latitude=(2*Math.atan(Math.exp((bt+tp)*Math.PI/360))-Math.PI/2);
 const pixelsPerMeter=scale/(111319.4908*Math.cos(latitude));
 const target=145/pixelsPerMeter, magnitude=Math.pow(10,Math.floor(Math.log10(target)));
 const length=(target/magnitude>=5?5:target/magnitude>=2?2:1)*magnitude;
 const end=fmt(1533-length*pixelsPerMeter);
 svg.push(`<path d="M${end} 894v7h${fmt(1533-end)}v-7" stroke="${muted}" stroke-width="2" fill="none"/>`);
 txt(1533,885,14,length>=1000?(length/1000)+' km':Math.round(length)+' m',`text-anchor="end" fill="${muted}"`);
 line(68,922,1533,922,rule);
 txt(68,964,17,'STATION INDEX',`font-weight="700" letter-spacing="2.6" fill="${accent}"`);
 if(!dots.length)txt(68,1010,18,'No stations placed',`fill="${muted}"`);
 dots.forEach((s,i)=>{const x=68+(i%4)*371,y=1011+Math.floor(i/4)*32;
   txt(x,y,14,String(s.num).padStart(2,'0'),`fill="${muted}"`);
   const fit=Array.from(s.name).length>34?' textLength="317" lengthAdjust="spacingAndGlyphs"':'';
   txt(x+35,y,17,s.name,`font-weight="600"${fit}`);});
 line(68,H-86,1533,H-86,rule);txt(68,H-54,17,'Geographic diagram of the active game layout. No street basemap. Not for navigation.',`fill="${muted}"`);
 txt(68,H-26,15,'Mapped alignments: '+source,`fill="${muted}"`);
 svg.push('</g></svg>');return {svg:svg.join(''),width:W,height:H};
}
