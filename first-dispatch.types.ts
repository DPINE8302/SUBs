import type {DispatchAction,StarterResult,firstDispatchStep} from './first-service';
export type FirstDispatchEvent={step:ReturnType<typeof firstDispatchStep>;progress:number;connected:boolean};
export type FirstDispatchOptions={
    parent:HTMLElement;
    place:{code:string;title:string;prompt:string;badge:string;origin:string;destination:string};
    primary:HTMLButtonElement;
    cost:string;
    preview:(show:boolean)=>void;
    buildStarter:()=>StarterResult;
    loading:()=>string;
    act:(action:DispatchAction)=>void;
};
