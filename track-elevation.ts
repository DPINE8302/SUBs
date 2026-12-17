// Display bands for modeled track elevation, not a physical elevation survey.
export const TRACK_ELEVATION_BANDS=[
    {min:-Infinity,color:'#9584dc',label:'Below −16 m'},
    {min:-16,color:'#db6978',label:'−16 to −9 m'},
    {min:-8,color:'#d5a354',label:'−8 to −1 m'},
    {min:0,color:'#68ba87',label:'At ground'},
    {min:1,color:'#68bde9',label:'Above ground'},
] as const;
export const UNKNOWN_TRACK_ELEVATION_COLOR='#8d9299';

const [deep,lower,shallow,ground,above]=TRACK_ELEVATION_BANDS;
export const TRACK_ELEVATION_STOPS=[deep.color,lower.min,lower.color,shallow.min,shallow.color,ground.min,ground.color,above.min,above.color] as const;

export function trackElevationColor(elevation:unknown):string{
    if(typeof elevation!=='number'||!Number.isFinite(elevation))return UNKNOWN_TRACK_ELEVATION_COLOR;
    for(let i=TRACK_ELEVATION_BANDS.length-1;i>=0;i--){
        const band=TRACK_ELEVATION_BANDS[i];
        if(elevation>=band.min)return band.color;
    }
    return UNKNOWN_TRACK_ELEVATION_COLOR;
}
