import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
import {loadLookupBundle} from '../assets/batch-library-cache.mjs';
const changes=JSON.parse(fs.readFileSync(new URL('../content/usability-20261203.json',import.meta.url))).changes;
for(const course of ['os','algorithms'])test(course+' usability corrections match source versions and preserve question content',async()=>{
 const h=await loadCourse(course),entries=h.config.examEntries(true),tools=h.window.courseQuestionTools;
 for(const c of changes.filter(c=>c.course===course)){const e=entries.find(e=>e.id===c.id);assert(e,c.id);assert.equal(e.q.stem??e.q.q,c.stem);assert.deepEqual(Array.from(e.q.options??e.q.opts),c.options);assert.equal(e.q.answer??e.q.a,c.answer);assert.equal(tools.explanationText(e.q),c.explanation);if(c.category)assert.equal(h.window.courseTopicOrder.topic(e.q,course,e.unitId).label,c.category);}
 assert.equal(orderingIssues(entries,h.window.courseTopicOrder,course).length,0);
 if(course==='algorithms'){for(const [stem,label]of [['分治法的三個動作為何？','分治法'],['Which sort is sorted in place?','原地排序與輔助空間'],['RAM 模型有哪些資源？','演算法分析 / RAM']])assert.equal(h.window.courseTopicOrder.topic({stem,category:'HTML 匯入'},course,'L2').label,label);}
});
const validate=data=>{assert(Array.isArray(data.entries));};
const store=data=>({open:async()=>({match:async()=>({json:async()=>structuredClone(data)}),put:async()=>{},delete:async()=>{}})});
test('cached lookup bundle becomes usable before a slow network and receives the refreshed bundle',async()=>{
 let resolve,refreshed;const old={entries:['old']},fresh={entries:['fresh']};
 const result=await loadLookupBundle({url:'bank',fetch:()=>new Promise(r=>resolve=r),cacheStorage:store(old),validate,onRefresh:data=>refreshed=data});assert.deepEqual(result,old);assert.equal(refreshed,undefined);
 resolve({ok:true,json:async()=>fresh});await new Promise(r=>setImmediate(r));assert.deepEqual(refreshed,fresh);
});
test('offline lookup retains a valid cache and rejects corrupt cached data',async()=>{
 const valid={entries:['usable']};assert.deepEqual(await loadLookupBundle({url:'bank',fetch:async()=>{throw Error('offline');},cacheStorage:store(valid),validate,onRefresh:()=>assert.fail()}),valid);
 await assert.rejects(loadLookupBundle({url:'bank',fetch:async()=>{throw Error('offline');},cacheStorage:store({wrong:true}),validate,onRefresh:()=>assert.fail()}),/offline/);
});
test('invalid network data cannot replace a valid lookup cache',async()=>{
 let refreshed=false;const original={entries:['usable']};assert.deepEqual(await loadLookupBundle({url:'bank',fetch:async()=>({ok:true,json:async()=>({wrong:true})}),cacheStorage:store(original),validate,onRefresh:()=>refreshed=true}),original);await new Promise(r=>setImmediate(r));assert.equal(refreshed,false);
});
