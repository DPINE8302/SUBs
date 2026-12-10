import {createBuildingSurvey} from './building-survey';
let index:ReturnType<typeof createBuildingSurvey>|undefined;
self.onmessage=e=>{
    const m=e.data;
    try{
        if(m.type==='init'){index=createBuildingSurvey(m.footprints,m.bbox,{coverageBoxes:m.coverageBoxes});self.postMessage({type:'ready'});}
        if(m.type==='survey'){
            const result=index?.survey(m.points);
            self.postMessage({type:'result',revision:m.revision,result:result??'unavailable'});
        }
    }catch{self.postMessage({type:'error'});}
};
