import {test} from 'node:test';
import assert from 'node:assert/strict';
import {networkPrint} from '../network-art.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
const light={dark:false,labels:true};
const base=()=>({...blueCorridorLayout(),clock:7*3600+26*60,mode:'Sandbox'});
test('print contains all six official starter stops, full 90-vertex geometry, and attribution offline',()=>{
 const r=networkPrint(base(),light);
 assert.equal(r.width,1600);assert.ok(r.height>1000);
 assert.equal((r.svg.match(/data-station="/g)||[]).length,6);
 assert.equal((r.svg.match(/data-route="/g)||[]).length,1);
 const d=r.svg.match(/<g data-route="1"><title>[^<]+<\/title><path d="([^"]+)"/)[1];
 assert.equal((d.match(/M|L/g)||[]).length,90);
 for(const s of base().stations)assert.ok(r.svg.includes('<title>'+s.properties.name+'</title>'));
 assert.match(r.svg,/07:26/);assert.match(r.svg,/OpenStreetMap contributors/);assert.match(r.svg,/ODbL/);assert.doesNotMatch(r.svg,/href=|<image |<script/i);
});
test('night paper and hidden map labels preserve routes, named accessibility data and complete station index',()=>{
 const l=networkPrint(base(),light),n=networkPrint(base(),{dark:true,labels:false});
 assert.match(l.svg,/paint-order="stroke"/);assert.doesNotMatch(n.svg,/paint-order=/);
 assert.match(n.svg,/fill="#152925"/);assert.match(n.svg,/<title>BL31 Sanam Chai<\/title>/);assert.match(n.svg,/>BL31 Sanam Chai<\/text>/);
});
test('malformed untrusted text and arbitrary colors cannot create markup; valid minority layout exports',()=>{
 const b=base();b.stations[0].properties.name='</text><script>no()</script>\x03 & "new"';b.lines[0].properties.color='" onload="test';
 const art=networkPrint(b,light);
 assert.doesNotMatch(art.svg,/<script|onload=|\x03/);assert.match(art.svg,/&lt;script&gt;/);
 assert.throws(()=>networkPrint({lines:[],stations:[],mode:'Sandbox',clock:0},light),/Place a station/);
 assert.match(networkPrint({...b,lines:[]},light).svg,/0 routes/);
 assert.match(networkPrint({...b,stations:[]},light).svg,/No stations placed/);
});
test('identical and dense stations preserve every index name and stay within practical PNG bounds',()=>{
 const b=base();b.lines=[];b.stations=Array.from({length:1000},(_,i)=>({...b.stations[0],id:i+1,properties:{name:'Station '+(i+1)}}));
 const out=networkPrint(b,light);
 assert.equal((out.svg.match(/data-station="/g)||[]).length,1000);assert.match(out.svg,/>Station 1000<\/text>/);
 assert.ok(out.width*out.height<16e6);assert.doesNotMatch(out.svg,/NaN|Infinity/);
});
