import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const source=await readFile(new URL('../assets/lcs-walkthrough.js',import.meta.url),'utf8');
const live=JSON.parse(await readFile(new URL('../assets/course-snapshots/algorithms.json',import.meta.url),'utf8')).data;
const questions=live.questions.filter(r=>r.unit==='L10'&&/已知S1/.test(r.question.q)).map(r=>r.question);
function component(){const {document,window}=parseHTML('<html><body></body></html>');vm.runInNewContext(source,{document,window});return {document,window,api:window.courseLCS};}
function brute(x,y){const sequences=new Set(['']);for(const ch of x)for(const s of [...sequences])sequences.add(s+ch);return [...sequences].filter(s=>{let n=0;for(const ch of y)if(s[n]===ch)n++;return n===s.length;}).sort((a,b)=>b.length-a.length)[0].length;}
test('reviewed L10 LCS versions match independent subsequence enumeration and recorded fills',()=>{
 const {api}=component();assert.equal(questions.length,5);
 for(const q of questions){const before=JSON.stringify(q),input=api.parse(q);assert(input,q.bookmarkId);const d=api.trace(input);assert.equal(d.result.length,brute(input.x,input.y));
  if(input.points.length)assert.equal(input.points.flatMap(([i,j])=>[d.grid[i][j],d.dirs[i][j]]).join('/'),q.a);else if(input.x==='ABAZDC'){assert.equal(d.result,'BAZD');assert.equal(q.a,'ABZD');assert.match(api.explanation(q,q.ex,String),/目前收錄答案為 ABZD/);}else assert.equal(d.result,q.a);
  assert.equal(JSON.stringify(q),before);
 }
 const d=api.trace({x:'ABCBDAB',y:'BDCABA'});assert.equal(d.result,'BCBA');assert.equal(d.dirs[7][6],'U');assert.equal(d.dirs[3][4],'L');assert.equal(d.grid[7][6],4);
 assert.equal(api.parse({...questions[0],q:questions[0].q+' 平手改為向左'}),null);assert.equal(api.parse({...questions[0],images:['condition.png']}),null);
});
test('fill and backtrack controls undo exactly and separate instances remain independent',()=>{
 const {document,window,api}=component();document.body.innerHTML=api.markup(questions[0])+api.markup(questions[0]);const [a,b]=document.querySelectorAll('[data-lcs-input]');
 const click=action=>a.querySelector(`[data-lcs-action="${action}"]`).dispatchEvent(new window.Event('click',{bubbles:true}));
 click('next');const first=a.querySelector('[data-lcs-body]').innerHTML;assert.equal(a.dataset.lcsStep,'1');assert.equal(b.dataset.lcsStep,'0');click('next');click('previous');assert.equal(a.querySelector('[data-lcs-body]').innerHTML,first);
 click('table');assert.equal(a.dataset.lcsStep,'42');assert.match(a.textContent,/填表 42／42/);assert(!a.textContent.includes('正向答案'));
 click('backtrack');assert.equal(a.dataset.lcsStep,'43');assert.match(a.textContent,/回溯 1／8/);click('next');assert.match(a.textContent,/收集 A/);
 click('finish');assert.match(a.textContent,/正向答案：BCBA · 長度 4/);assert.match(a.textContent,/A → B → C → B/);assert.equal(a.querySelectorAll('.lcs-path').length,8);assert(a.querySelector('[data-lcs-action="next"]').disabled);
 click('restart');assert.equal(a.dataset.lcsStep,'0');assert(a.querySelector('[data-lcs-action="previous"]').disabled);assert.equal(a.querySelectorAll('.lcs-path').length,0);
});
test('reading renderer preserves all explanations, data and L10 ordering',async()=>{
 const {window,config}=await loadCourse('algorithms',{live});
 for(const q of questions){const text=window.courseQuestionTools.explanationText(q),html=window.courseQuestionTools.explanationMarkup(q),{document}=parseHTML(html);assert(document.querySelector('[data-lcs-input]'));const details=document.querySelector('.lcs-full-calculation');assert(details&&!details.hasAttribute('open'));assert(details.textContent.includes('回溯')||details.textContent.includes('箭頭'));assert(text.length>0);}
 assert.deepEqual(orderingIssues(config.examEntries(['L10']),window.courseTopicOrder,'algorithms'),[]);
});
