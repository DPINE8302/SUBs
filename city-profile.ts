import {parseLaunchSelection,type CityId} from './launch-selection.ts';
export type {CityId} from './launch-selection.ts';
export const CITY_PROFILES={
    bangkok:{id:'bangkok',name:'Bangkok',center:[100.5018,13.7563],longitudeScale:1,scale:6300},
    'new-york':{id:'new-york',name:'New York',center:[-73.9858,40.7300],longitudeScale:.78,scale:12200}
} as const;
export const CITY_SANDBOX_NYC='metro-atlas.new-york.sandbox.v1';
export function selectedCity(search:string,fallback:CityId='bangkok'):CityId {
    return parseLaunchSelection(search,fallback).city;
}
function browserCity():CityId{
    if(typeof window==='undefined')return 'bangkok';
    let preferred:CityId='new-york';
    try{
        const prior=window.localStorage.getItem('metro-atlas.last-city');
        if(prior==='bangkok'||prior==='new-york')preferred=prior;
        else{
            const legacy=JSON.parse(window.localStorage.getItem('subway-builder.layout.v1')??'null');
            if(legacy?.layout?.lines?.length||legacy?.layout?.stations?.length||legacy?.progress?.simTime>0)preferred='bangkok';
        }
        const launch=parseLaunchSelection(window.location.search,preferred);
        if(launch.rememberCity)window.localStorage.setItem('metro-atlas.last-city',launch.city);
        return launch.city;
    }catch{return selectedCity(window.location.search,preferred);}
}
export const ACTIVE_CITY=browserCity();
export const CITY=CITY_PROFILES[ACTIVE_CITY];
