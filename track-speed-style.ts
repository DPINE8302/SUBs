// Display bands for modeled speed limits; do not use rounded annotation text as input.
export const TRACK_SPEED_BANDS=[
    {min:0,color:'#ed5152',label:'Below 25 km/h'},
    {min:25,color:'#f2a34c',label:'25 to <45 km/h'},
    {min:45,color:'#dfd436',label:'45 to <65 km/h'},
    {min:65,color:'#65ca64',label:'65+ km/h'},
] as const;
export const DRAFT_EDIT_SPEED_DOT='#a7c93c';
export const DRAFT_SPEED_DOT_OUTLINE='#183120';

export function trackSpeedColor(kph:number):string{
    for(let i=TRACK_SPEED_BANDS.length-1;i>0;i--){
        const band=TRACK_SPEED_BANDS[i];
        if(kph>=band.min)return band.color;
    }
    return TRACK_SPEED_BANDS[0].color;
}

export function formatDraftSpeed(kph:number):string{
    return `≈${Math.round(kph)} km/h`;
}
