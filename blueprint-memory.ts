export type TrackDraft={
    points:number[][];
    undo:number[][][];
    redo:number[][][];
    moveHandle:number;
};
const copyPoints=(points:number[][])=>points.map(point=>point.slice());

/** One reversible, tab-session-only unbuilt track. No storage, budget or layout APIs. */
export class BlueprintMemory{
    #held:TrackDraft|undefined;
    suspend(d:TrackDraft){
        if(!d.points.length&&!d.undo.length&&!d.redo.length)return false;
        this.#held={points:copyPoints(d.points),undo:d.undo.map(copyPoints),redo:d.redo.map(copyPoints),
            moveHandle:d.moveHandle>=0&&d.moveHandle<d.points.length?d.moveHandle:-1};
        return true;
    }
    // Identity only: a paid request may consume its own parked draft, never an equal newer one.
    get owner():object|undefined{return this.#held;}
    get summary(){
        const d=this.#held;
        return d?{points:d.points.length,canUndo:!!d.undo.length,canRedo:!!d.redo.length}:null;
    }
    resume(){
        const d=this.#held;this.#held=undefined;return d;
    }
    discard(){this.#held=undefined;}
}
