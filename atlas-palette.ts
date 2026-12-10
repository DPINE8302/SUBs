/** Read one theme choice per draw pass, never per road/feature vertex. */
export const darkAtlas=()=>document.documentElement.dataset.mapPaper==='night';
export const atlasInk={
 land:'#151c24',grid:'#18212a',park:'#273e3a',water:'#18394a',canal:'#244759',majorCasing:'#38454e',major:'#4d5862',minor:'#2d3741',buildings:'#435058b8',
 route:'#aec5e4',station:'#f2f6f4',stationRing:'#1c2732'
} as const;
