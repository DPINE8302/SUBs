import type {BuildingSurveyResult} from './building-survey.ts';
export type SurveyValue = BuildingSurveyResult | 'pending' | 'unavailable';
type Post = (message:object)=>void;
/** One query in flight, coalescing fast edits to the newest placed alignment. Never apply stale prices. */
export function surveyClient(changed:()=>void) {
    let state:'loading'|'ready'|'unavailable'='loading', send:Post|undefined;
    let revision=0, pending:number|undefined, points:number[][]=[], geometry='', result:SurveyValue='pending';
    const request=()=>{
        if(state!=='ready'||pending!==undefined||points.length<2||result!=='pending')return;
        pending=revision;send?.({type:'survey',revision,points});
    };
    return {
        set(pts:number[][]){
            const key=JSON.stringify(pts);if(key===geometry)return;
            geometry=key;points=pts.map(p=>p.slice());revision++;result=state==='unavailable'?'unavailable':'pending';request();
        },
        bind(post:Post){send=post;state='loading';},
        ready(){state='ready';result='pending';request();changed();},
        receive(id:number,v:SurveyValue){
            if(pending!==id||state!=='ready')return;
            pending=undefined;if(id===revision){result=v;changed();}request();
        },
        fail(){state='unavailable';pending=undefined;result='unavailable';changed();},
        get:()=>result,
        // A separate purchase must not adopt the prior worker's last result during rebind.
        getForNewCheckout:()=>state==='loading'?'pending' as const:result,
    };
}
