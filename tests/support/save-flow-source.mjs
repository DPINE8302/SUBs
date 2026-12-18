import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import ts from 'typescript';

function pick(file,names){
    const tree=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.ES2022,true);
    return tree.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)).map(n=>n.getText(tree));
}
export function captureUi(root=new URL('../..',import.meta.url).pathname){
    const file=join(root,'index.tsx');
    const text=readFileSync(file,'utf8');
    const tree=ts.createSourceFile(file,text,ts.ScriptTarget.ES2022,true);
    const modeNames=new Set(['RUSH_MODE','ARL_MODE','NYC_MODE']);
    const modes=tree.statements.filter(n=>ts.isVariableStatement(n)&&
        n.declarationList.declarations.length===1&&modeNames.has(n.declarationList.declarations[0].name.getText(tree))).map(n=>n.getText(tree));
    if(modes.length!==modeNames.size)throw new Error('Could not locate the actual UI city and mode declarations.');
    const functions=pick(file,['storeLayout','runManualSave','addProgressReset','offerEditionMigration','cityHasUnfinishedTrack','fitCityCorridor','fitJourney','hasVisibleJourneyAlternative','canFitSchematicJourney','initializeRushBaseline','resetRushChallenge','recordRushResult','rushBaselineLabel','main']);
    const manual=functions.some(fn=>fn.startsWith('function runManualSave('));
    const rushSetupOnly=functions.some(fn=>fn.includes('RUSH_MODE?rushOpeningProgress'));
    const keyboardStart=text.lastIndexOf("    document.addEventListener('keydown', event => {");
    const keyboardEnd=text.indexOf('\n}\n\nfunction setupMapLayers',keyboardStart);
    const pointer=text.split('\n').filter(line=>line.includes(".on('click',event=>{if(!ordinaryResetComplete)onMapClick(event);});"))
        .map(line=>line.replaceAll(";map.on('mousemove',onMapMouseMove);",';').replaceAll(";instance.on('mousemove',onMapMouseMove);",';'));
    const input=keyboardStart>=0&&keyboardEnd>keyboardStart&&pointer.length===2
        ? text.slice(keyboardStart,keyboardEnd)+'\n'+pointer.join('\n') :'';
    const cold=join(root,'rush-hour.ts'),helper=join(root,'save-shortcut.ts');
    const extras=rushSetupOnly?pick(cold,['rushOpeningProgress']).map(fn=>fn.replace(/^export /,'')):[];
    return Object.freeze({
        manual,rushSetupOnly,journeyFit:functions.some(fn=>fn.startsWith('function fitJourney(')),
        js:ts.transpile(modes.concat(functions,extras).join('\n'),{target:ts.ScriptTarget.ES2022}),
        input:ts.transpile(input,{target:ts.ScriptTarget.ES2022}),
        helper:manual&&existsSync(helper)?ts.transpile(readFileSync(helper,'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}):null
    });
}
