import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../assets/reading-state.js',import.meta.url),'utf8');
function run(link=''){
 const saved={unit:'L11',filters:{search:'哈夫曼',typeSelect:'單選題'},anchor:'q41',offset:-20,y:100};
 let restored,scroll,written;const events={};
 const card={dataset:{id:'q41'},getBoundingClientRect:()=>({top:200,bottom:500})};
 const config={course:'algorithms',list:{querySelectorAll:()=>[card]},restoreReadingState:s=>{restored=s;return true;},getReadingState:()=>saved};
 const context={window:{courseLearning:config},URL,location:{href:'https://example.test/algorithms.html'+link},localStorage:{getItem:()=>JSON.stringify(saved),setItem:(k,v)=>{written={k,v:JSON.parse(v)}}},document:{documentElement:{dataset:{}},addEventListener:(k,v)=>{events[k]=v}},MutationObserver:class{observe(){}disconnect(){}},requestAnimationFrame:fn=>fn(),scrollY:100,scrollTo:(x,y)=>{scroll=y},addEventListener:(k,v)=>{events[k]=v},history:{scrollRestoration:'auto'},setTimeout:fn=>fn(),clearTimeout(){}};
 vm.runInNewContext(source,context);return {events,get restored(){return restored},get scroll(){return scroll},get written(){return written}};
}
test('refresh restores saved filters and stable question offset; page exit persists state per course',()=>{
 const h=run();assert.equal(h.restored.unit,'L11');assert.equal(h.restored.filters.search,'哈夫曼');assert.equal(h.scroll,320);
 h.events.pagehide();assert.equal(h.written.k,'course-library.reading-state.v1.algorithms');assert.equal(h.written.v.anchor,'q41');
});
test('explicit question links take priority over saved reading position',()=>{
 const h=run('?question=another');assert.equal(h.restored,undefined);assert.equal(h.scroll,undefined);
});
