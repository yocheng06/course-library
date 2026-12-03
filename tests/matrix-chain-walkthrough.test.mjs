import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {matrixChain} from '../scripts/lib/dynamic-programming-worked.mjs';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const source=await read('assets/matrix-chain-walkthrough.js');
const live=JSON.parse(await read('assets/course-snapshots/algorithms.json')).data;
const questions=live.questions.filter(r=>r.unit==='L10'&&/is a .*Matrix/.test(r.question.q)).map(r=>r.question);
const plain=v=>JSON.parse(JSON.stringify(v));
function component(){const {document,window}=parseHTML('<html><body></body></html>');vm.runInNewContext(source,{document,window});return {document,window,api:window.courseMatrixChain};}
function enumerate(p,i=0,j=p.length-2){if(i===j)return [0];return Array.from({length:j-i},(_,x)=>i+x).flatMap(k=>enumerate(p,i,k).flatMap(a=>enumerate(p,k+1,j).map(b=>a+b+p[i]*p[k+1]*p[j+1])));}

test('all eight current matrix templates compute every subchain against exhaustive parenthesizations',()=>{
 const {api}=component();assert.equal(questions.length,8);const datasets=new Set();
 for(const q of questions){const before=JSON.stringify(q),input=api.parse(q);assert(input,q.bookmarkId);datasets.add(JSON.stringify(input.p));const d=api.trace(input),ref=matrixChain(input.p);
  assert.deepEqual(plain(d.cost),ref.cost);assert.deepEqual(plain(d.cuts),ref.cuts);assert.deepEqual(plain(d.expressions),ref.expressions);
  for(let i=0;i<d.n;i++)for(let j=i;j<d.n;j++)assert.equal(d.cost[i][j],Math.min(...enumerate(input.p,i,j)));
  for(const s of d.states.filter(s=>s.kind==='cut')){assert.equal(s.cost,s.left+s.right+s.merge);assert.equal(s.merge,input.p[s.i]*input.p[s.k+1]*input.p[s.j+1]);assert.equal(s.grid[s.i][s.j],s.best);}
  assert.equal(JSON.stringify(q),before);
 }
 assert.equal(datasets.size,3);const d=api.trace(api.parse(questions[0]));assert.equal(d.minimum,78);assert.equal(d.expressions.length,3);assert.equal(d.states.length,22);
});

test('unknown constraints, inconsistent dimensions and image-dependent questions retain their existing explanation',()=>{
 const {api}=component(),q=questions[0];
 for(const changed of [q.q+'不允許切在 B 後面',q.q.replace('3x2','4x2'),q.q.replace('3x3','0x3'),q.q.replace('B is','Z is'),q.q.replace('3x3','100000x3')])assert.equal(api.parse({...q,q:changed}),null);
 assert.equal(api.parse({...q,images:['extra-condition.png']}),null);assert.equal(api.parse({q:'矩陣鏈乘法的最佳子結構是什麼？'}),null);
 assert.equal(api.explanation({q:'其他題目'},'原解析',String),null);
});

test('controls update exactly one cut, undo restores exact state and separate question copies stay independent',()=>{
 const {document,window,api}=component();document.body.innerHTML=api.markup(questions[0])+api.markup(questions[0]);const [a,b]=document.querySelectorAll('[data-matrix-input]');
 const click=(root,action)=>root.querySelector(`[data-matrix-action="${action}"]`).dispatchEvent(new window.Event('click',{bubbles:true}));
 const first=a.querySelector('[data-matrix-body]').innerHTML;assert.match(a.textContent,/0 \+ 0 \+ 3×3×2 = 18 次/);
 click(a,'next');assert.equal(a.dataset.matrixStep,'2');assert.equal(b.dataset.matrixStep,'1');assert.match(a.textContent,/0 \+ 0 \+ 3×2×2 = 12 次/);
 click(a,'previous');assert.equal(a.querySelector('[data-matrix-body]').innerHTML,first);
 click(a,'restart');assert.equal(a.dataset.matrixStep,'0');assert(a.querySelector('[data-matrix-action="previous"]').disabled);assert.equal(a.querySelectorAll('.matrix-products').length,0);
 click(a,'finish');assert.equal(a.dataset.matrixStep,'21');assert(a.querySelector('[data-matrix-action="next"]').disabled);assert.match(a.textContent,/78 次 · 3 種最佳括號化/);assert.match(a.textContent,/\(A\(BC\)\)\(DE\)/);
 assert.equal(a.querySelectorAll('.matrix-best').length,2);click(a,'previous');assert.match(a.textContent,/48 \+ 0 \+ 3×3×4 = 84 次/);assert.match(a.textContent,/沿用目前最少 78/);assert.equal(a.querySelectorAll('.matrix-optima').length,0);
 click(b,'restart');for(let i=0;i<6;i++)click(b,'next');assert.match(b.textContent,/保留並列切點/);
});

test('shared renderer retains question-specific caveats, choice reasoning and fill mappings outside the collapsed calculation',async()=>{
 const {window}=await loadCourse('algorithms',{live});
 for(const q of questions){const before=JSON.stringify(q),original=window.courseQuestionTools.explanationText(q),html=window.courseQuestionTools.explanationMarkup(q),{document}=parseHTML(html);
  assert(document.querySelector('[data-matrix-input]'),q.bookmarkId);const details=document.querySelector('.matrix-full-calculation');assert(details);assert(!details.hasAttribute('open'));
  const summary=document.querySelector('.matrix-answer-summary');assert(summary);assert(!summary.closest('details'));assert(!summary.textContent.includes('AB 的分割比較：'));assert(details.textContent.includes('AB 的分割比較：'));
  for(const option of q.opts)assert(summary.textContent.includes(option),option);
  for(const term of ['條件與答案差異','圖表對應','括號重建','先算 AB'])if(original.includes(term))assert(summary.textContent.includes(term),term);
  assert.equal(JSON.stringify(q),before);assert.equal(window.courseQuestionTools.explanationText(q),original);
 }
 const constrained=questions.find(q=>q.q.includes('一定要先做'));assert.match(window.courseMatrixChain.markup(constrained),/本題另有限制/);
 const html=await read('algorithms.html');assert(html.includes('matrix-chain-walkthrough.css'));assert(html.indexOf('matrix-chain-walkthrough.js')<html.indexOf('algorithms-learning.js'));
});

test('L10 ordering, IDs, original questions, choices and recorded answers remain unchanged',async()=>{
 const h=await loadCourse('algorithms',{live}),entries=h.config.examEntries(['L10']);assert.equal(entries.length,60);assert.deepEqual(orderingIssues(entries,h.window.courseTopicOrder,'algorithms'),[]);
 for(const row of live.questions.filter(r=>r.unit==='L10')){const e=entries.find(e=>e.id===row.question.bookmarkId);assert(e);assert.equal(e.q.q,row.question.q);assert.deepEqual(plain(e.q.opts),row.question.opts);assert.equal(e.q.a,row.question.a);}
});
