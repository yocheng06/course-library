import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const source=await readFile(new URL('../assets/knapsack-walkthrough.js',import.meta.url),'utf8');
const live=JSON.parse(await readFile(new URL('../assets/course-snapshots/algorithms.json',import.meta.url),'utf8')).data;
const question=live.questions.find(r=>r.unit==='L10'&&/以下水果編號/.test(r.question.q)).question;
function component(){const {document,window}=parseHTML('<html><body></body></html>');vm.runInNewContext(source,{document,window});return {document,window,api:window.courseKnapsack};}
test('every capacity and item prefix matches exhaustive legal subsets; result retains source answer',()=>{
 const {api}=component(),before=JSON.stringify(question),input=api.parse(question);assert(input);const d=api.trace(input);
 for(let i=0;i<=input.items.length;i++)for(let w=0;w<=input.capacity;w++){
  let best=0;for(let mask=0;mask<2**i;mask++){let weight=0,value=0;for(let k=0;k<i;k++)if(mask&(1<<k)){weight+=input.items[k].weight;value+=input.items[k].value;}if(weight<=w)best=Math.max(best,value);}assert.equal(d.grid[i][w],best,`${i},${w}`);
 }
 assert.equal(d.maximum,9050);assert.equal(d.ids.join(''),'123');assert.equal(d.maximum+'/'+d.ids.join(''),question.a);assert.equal(d.path[0].chosen,false);assert.equal(d.path[0].item.name,'甜瓜');assert.equal(JSON.stringify(question),before);
 assert.equal(api.parse({...question,q:question.q.replace('8公斤','9公斤')}),null);assert.equal(api.parse({...question,q:question.q+' 可以拿多次'}),null);assert.equal(api.parse({...question,images:['condition.png']}),null);
});
test('controls reveal both choices, undo, finish, backtrack and independent copies',()=>{
 const {api,document,window}=component();document.body.innerHTML=api.markup(question)+api.markup(question);const [a,b]=document.querySelectorAll('[data-knapsack-step]');const click=action=>a.querySelector(`[data-knapsack-action="${action}"]`).dispatchEvent(new window.Event('click',{bubbles:true}));
 click('next');assert.match(a.textContent,/放不下/);const first=a.querySelector('[data-knapsack-body]').innerHTML;click('next');click('previous');assert.equal(a.querySelector('[data-knapsack-body]').innerHTML,first);assert.equal(b.dataset.knapsackStep,'0');
 click('table');assert.equal(a.dataset.knapsackStep,'45');assert.match(a.textContent,/取 9050 元/);assert(!a.textContent.includes('兩格依序填'));
 click('backtrack');assert.match(a.textContent,/回溯甜瓜/);assert.match(a.textContent,/不拿/);click('next');assert.match(a.textContent,/回溯草莓/);assert.match(a.textContent,/8−1＝7/);
 click('finish');assert.match(a.textContent,/1 蘋果、2 橘子、3 草莓/);assert.match(a.textContent,/重量 8／8 公斤/);assert.match(a.textContent,/9050\/123/);assert(a.querySelector('[data-knapsack-action="next"]').disabled);
 click('restart');assert.equal(a.dataset.knapsackStep,'0');assert(a.querySelector('[data-knapsack-action="previous"]').disabled);
});
test('reader shows graph and collapsed original calculation without altering question data or sorting',async()=>{
 const {window,config}=await loadCourse('algorithms',{live}),before=JSON.stringify(question),text=window.courseQuestionTools.explanationText(question),html=window.courseQuestionTools.explanationMarkup(question),{document}=parseHTML(html);
 assert(document.querySelector('[data-knapsack-step]'));assert(!document.querySelector('.lcs-full-calculation').hasAttribute('open'));assert(document.querySelector('.lcs-full-calculation').textContent.includes('甜瓜加橘子'));assert.equal(JSON.stringify(question),before);assert.equal(window.courseQuestionTools.explanationText(question),text);assert.deepEqual(orderingIssues(config.examEntries(['L10']),window.courseTopicOrder,'algorithms'),[]);
});
