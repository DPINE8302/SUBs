export type CityId='bangkok'|'new-york';
export type LaunchChallenge='rush'|'arl2018';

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
    return {
        city,requestedCity,challenge,
        career:!challenge&&params.get('rules')==='career',
        // Preserve the old preference boundary: a challenge link, even a
        // malformed one, is not a "remember this city" action.
        rememberCity:requestedCity!==undefined&&!params.has('challenge')
    };
}
