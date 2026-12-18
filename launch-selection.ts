export type CityId='bangkok'|'new-york';
export type LaunchChallenge='rush'|'arl2018';
export const BANGKOK_MODE_LINK='bkk-mode';

/** Parse file/URL options only. Unknown tokens must not choose a save namespace. */
export function parseLaunchSelection(search:string,fallback:CityId='bangkok'){
    const params=new URLSearchParams(search);
    const rawChallenge=params.get('challenge');
    const challenge:LaunchChallenge|undefined=
        rawChallenge==='rush'||rawChallenge==='arl2018'?rawChallenge:undefined;
    const rawCity=params.get('city');
    const requestedCity:CityId|undefined=
        rawCity==='bangkok'||rawCity==='new-york'?rawCity:undefined;
    const city:CityId=challenge?'bangkok':requestedCity??fallback;
    const rules=params.getAll('rules'),destination=params.getAll(BANGKOK_MODE_LINK);
    const bangkokModeLink=requestedCity==='bangkok'&&params.getAll('city').length===1&&
        !params.has('challenge')&&!params.has('reset')&&destination.length===1&&
        (destination[0]==='career'&&rules.length===1&&rules[0]==='career'||
         destination[0]==='sandbox'&&rules.length===0);
    return {
        city,requestedCity,challenge,
        career:!challenge&&rules[0]==='career',
        // A challenge or a Bangkok mode-only link isn't an explicit change of preferred city.
        rememberCity:requestedCity!==undefined&&!params.has('challenge')&&!bangkokModeLink
    };
}
