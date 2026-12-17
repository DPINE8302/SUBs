import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMapView,schematicScaleForZoom,streetZoomForScale} from '../map-handoff.ts';
test('Bangkok and NYC renderer scale handoffs round-trip at overview, route and platform zoom',()=>{
 for(const lat of [13.7371,40.7347])for(const zoom of [9,11,13.75,15,17.25]){
    const scale=schematicScaleForZoom(zoom,lat);
    assert.ok(Math.abs(streetZoomForScale(scale,lat)-zoom)<1e-11);
    // Reference ground scale at centre: 512px world tile × 2^z / cos(latitude) / 360 degrees.
    const mercator=512*2**zoom/(360*Math.cos(lat*Math.PI/180));
    assert.ok(Math.abs(scale/mercator-1)<1e-12);
 }
});
test('camera capture preserves centre, bearing, pitch and scale and rejects missing/unready state',()=>{
 const sample={getCenter:()=>({lng:100.5176,lat:13.7391}),getPitch:()=>45,getBearing:()=>-22,getZoom:()=>14.32};
 assert.deepEqual(captureMapView(sample),{center:[100.5176,13.7391],zoom:14.32,pitch:45,bearing:-22});
 assert.equal(captureMapView(undefined),null);assert.equal(captureMapView({...sample,getZoom:()=>NaN}),null);
 assert.equal(captureMapView({...sample,getPitch:()=>null}),null);
 assert.equal(captureMapView({...sample,getCenter:()=>{throw Error('disposed canvas')}}),null);
 assert.deepEqual(captureMapView({...sample,getCenter:()=>({lng:181,lat:13.73}),getBearing:()=>361}),
    {center:[-179,13.73],zoom:14.32,pitch:45,bearing:1});
});
