import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8'),source=await read('assets/greedy-walkthrough.js');
const live=JSON.parse(await read('assets/course-snapshots/algorithms.json')).data;
const questions=live.questions.filter(r=>r.unit==='L11'&&/逐步|背包/.test(r.question.category)).map(r=>r.question);
function component(){const {document,window}=parseHTML('<html><body></body></html>');vm.runInNewContext(source,{document,window});return {document,window,api:window.courseGreedy};}
const plain=v=>JSON.parse(JSON.stringify(v));
function optimalMerge(f,memo=new Map()){
 f=f.slice().sort((a,b)=>a-b);if(f.length<2)return 0;const key=f.join(',');if(memo.has(key))return memo.get(key);let best=Infinity;
 for(let i=0;i<f.length;i++)for(let j=i+1;j<f.length;j++){const sum=f[i]+f[j];best=Math.min(best,sum+optimalMerge([...f.filter((_,k)=>k!==i&&k!==j),sum],memo));}memo.set(key,best);return best;
}
function subsets(items){return Array.from({length:2**items.length},(_,mask)=>items.filter((_,i)=>mask>>i&1));}

test('four retained Huffman versions retain leading zeros, produce prefix-free optimal codes and merge the true two minima each step',()=>{
 const {api}=component(),rows=questions.filter(q=>api.parse(q)?.kind==='huffman');assert.equal(rows.length,4);
 for(const q of rows){const before=JSON.stringify(q),input=api.parse(q),d=api.trace(input);assert.equal(d.states.length,6);
  for(let i=1;i<d.states.length;i++){const s=d.states[i],old=d.states[i-1].forest;assert.equal(s.left.frequency,old[0].frequency);assert.equal(s.right.frequency,old[1].frequency);assert.equal(s.parent.frequency,s.left.frequency+s.right.frequency);assert.equal(s.forest.length,6-i);}
  const codes=Object.values(d.codes);assert.equal(codes.length,6);for(const a of codes)for(const b of codes)if(a!==b)assert(!b.startsWith(a));
  const cost=Object.entries(d.codes).reduce((sum,[c,code])=>sum+input.frequencies[c.charCodeAt(0)-97]*code.length,0);assert.equal(cost,optimalMerge(input.frequencies));
  assert.equal(cost,d.states.slice(1).reduce((sum,s)=>sum+s.parent.frequency,0));assert.equal(JSON.stringify(q),before);
 }
 const d=api.trace(api.parse(rows[0]));assert.equal(d.encoded[0],'0111100');assert.equal(d.encoded[1],'101011001011');
});

test('activity decisions match exhaustive maximum-cardinality schedules, including touching endpoints and complement questions',()=>{
 const {api}=component(),rows=questions.filter(q=>api.parse(q)?.kind==='activity');assert.equal(rows.length,3);
 for(const q of rows){const input=api.parse(q),d=api.trace(input),legal=subsets(input.items).filter(subset=>subset.slice().sort((a,b)=>a.start-b.start).every((item,i,a)=>!i||item.start>=a[i-1].finish));assert.equal(d.states.at(-1).selected.length,Math.max(...legal.map(a=>a.length)));
  for(const s of d.states.slice(1))assert.equal(s.accept,s.previous===null||s.item.start>=s.previous);
 }
 const first=api.trace(api.parse(rows[0]));assert.equal(first.selected,'a1a3a5a8a11');assert.equal(first.states[3].accept,true);assert.equal(first.states[3].previous,4);assert.equal(first.states[3].item.start,4);
 assert(questions.some(q=>api.parse(q)?.excluded));
});

test('0/1 knapsack DP rows match exhaustive subsets at every capacity and expose the greedy counterexample',()=>{
 const {api}=component(),rows=questions.filter(q=>api.parse(q)?.kind==='knapsack');assert.equal(rows.length,2);
 for(const q of rows){const input=api.parse(q),d=api.trace(input);
  for(let i=0;i<=input.items.length;i++)for(let w=0;w<=input.capacity;w++){const allowed=subsets(input.items.slice(0,i)).filter(a=>a.reduce((s,x)=>s+x.weight,0)<=w);assert.equal(d.table[i][w],Math.max(...allowed.map(a=>a.reduce((s,x)=>s+x.value,0))));}
  assert(d.best.value>d.greedy.value);assert(d.greedy.weight<=input.capacity);
 }
 const d=api.trace(api.parse(rows[0]));assert.equal(d.greedy.value,160);assert.equal(d.best.value,220);assert.equal(d.best.selected,'BC');
});

test('step controls reveal one operation, undo and restart exactly restore state, and multiple copies remain independent',()=>{
 const {api,document,window}=component();for(const kind of ['huffman','activity','knapsack']){
  const q=questions.find(q=>api.parse(q)?.kind===kind);document.body.innerHTML=api.markup(q)+api.markup(q);const [a,b]=document.querySelectorAll('[data-greedy-input]');
  const click=(r,action)=>r.querySelector(`[data-greedy-action="${action}"]`).dispatchEvent(new window.Event('click',{bubbles:true}));const initial=a.querySelector('[data-greedy-body]').innerHTML;
  click(a,'next');assert.equal(a.dataset.greedyStep,'1');assert.equal(b.dataset.greedyStep,'0');if(kind==='huffman'){assert.equal(a.querySelectorAll('.greedy-tree').length,5);assert.match(a.textContent,/5 \+ 10 = 15/);}if(kind==='activity')assert.match(a.textContent,/a1.*選入/);
  click(a,'previous');assert.equal(a.querySelector('[data-greedy-body]').innerHTML,initial);click(a,'finish');assert(a.querySelector('[data-greedy-action="next"]').disabled);assert.equal(b.dataset.greedyStep,'0');
  if(kind==='huffman')assert.match(a.textContent,/0111100/);if(kind==='activity')assert.match(a.textContent,/a1a3a5a8a11/);if(kind==='knapsack'){assert.match(a.textContent,/160\/AB\/220\/BC/);assert.equal(a.querySelectorAll('table').length,2);}
  click(a,'restart');assert.equal(a.querySelector('[data-greedy-body]').innerHTML,initial);
 }
});

test('extra conditions and malformed tables never receive a fabricated walkthrough',()=>{
 const {api}=component();assert.equal(questions.length,9);
 for(const q of questions){assert(api.parse(q),q.bookmarkId);assert.equal(api.parse({...q,q:q.q+' 另有額外限制'}),null);assert.equal(api.parse({...q,images:['condition.png']}),null);}
 const h=questions[0];assert.equal(api.parse({...h,q:h.q.replace('35','0')}),null);
 const a=questions.find(q=>api.parse(q)?.kind==='activity');assert.equal(api.parse({...a,q:a.q.replace('2  1  4','200  1  4')}),null);
 const k=questions.find(q=>api.parse(q)?.kind==='knapsack');assert.equal(api.parse({...k,q:k.q.replace('50','50000')}),null);
 assert.equal(api.explanation({q:'霍夫曼樹的用途？'},'文字',String),null);
});

test('L11 integration keeps answers, IDs, ordering and all source discrepancies visible; long calculations are collapsed',async()=>{
 const h=await loadCourse('algorithms',{live}),entries=h.config.examEntries(['L11']);assert.equal(entries.length,60);assert.deepEqual(orderingIssues(entries,h.window.courseTopicOrder,'algorithms'),[]);
 for(const row of live.questions.filter(r=>r.unit==='L11')){const e=entries.find(e=>e.id===row.question.bookmarkId);assert(e);assert.equal(e.q.q,row.question.q);assert.equal(e.q.a,row.question.a);assert.deepEqual(plain(e.q.opts),row.question.opts);}
 for(const q of questions){const before=JSON.stringify(q),original=h.window.courseQuestionTools.explanationText(q),html=h.window.courseQuestionTools.explanationMarkup(q),{document}=parseHTML(html);assert(document.querySelector('[data-greedy-input]'));const full=document.querySelector('.greedy-full-calculation'),summary=document.querySelector('.greedy-answer-summary');assert(full);assert(!full.hasAttribute('open'));assert(!summary.closest('details'));
  for(const caveat of ['答案差異','現有答案保留','題幹說有 3 個物品'])if(original.includes(caveat))assert(summary.textContent.includes(caveat));
  assert(!/逐項計算|貪婪步驟|最佳組合核對|各字元編碼/.test(summary.textContent));assert.equal(JSON.stringify(q),before);assert.equal(h.window.courseQuestionTools.explanationText(q),original);
 }
 const html=await read('algorithms.html');assert(html.includes('greedy-walkthrough.css'));assert(html.indexOf('greedy-walkthrough.js')<html.indexOf('algorithms-learning.js'));
});
