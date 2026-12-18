import type {DispatchAction,StarterResult,firstDispatchStep} from './first-service';
export type FirstDispatchEvent={step:ReturnType<typeof firstDispatchStep>;progress:number;connected:boolean;stationCount?:number};
export type FirstManualLine={
    read:()=>{name:string;stops:number;fleet:number;interval:number}|null;
    mapReady:()=>boolean;
    inspect:()=>void;
};
export type FirstDispatchOptions={
    parent:HTMLElement;
    place:{badge:string;origin:string;destination:string};
    primary:HTMLButtonElement;
    cost:string;
    preview:(show:boolean)=>void;
    buildStarter:()=>StarterResult;
    loading:()=>string;
    act:(action:DispatchAction)=>void;
};
