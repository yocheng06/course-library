import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const review=JSON.parse(await readFile(new URL('../content/algorithms-l11-review-20261202.json',import.meta.url),'utf8'));
const live=JSON.parse(await readFile(new URL('../assets/course-snapshots/algorithms.json',import.meta.url),'utf8')).data;
test('L11 keeps all source versions and supplies content-specific explanations in reading mode',async()=>{
 const h=await loadCourse('algorithms',{live}),entries=h.config.examEntries(['L11']);
 assert.equal(entries.length,60);
 assert.deepEqual(orderingIssues(entries,h.window.courseTopicOrder,'algorithms'),[]);
 for(const e of entries){const r=review.questions.find(r=>r.id===e.id);if(!r){assert.equal(e.id,'community-b778ae20-3587-44bf-a76d-0c8614d32018-1');assert(h.window.courseQuestionTools.explanationText(e.q).includes('頻率最低'));continue;}assert.equal(e.q.q??e.q.stem,r.stem);assert.equal(e.q.a??e.q.answer,r.answer);assert.equal(JSON.stringify(e.q.opts??e.q.options),JSON.stringify(r.options));const text=h.window.courseQuestionTools.explanationText(e.q);assert(text.includes(r.explanation));for(const option of r.options)assert(text.includes(option));assert(!/老師|選項\s*[A-D]|[A-D]、[A-D]/.test(text));assert.equal(e.topicLabel,r.category);}
});
test('same Huffman inputs stay together while changed frequencies and extra conditions stay separate',async()=>{
 const h=await loadCourse('algorithms',{live}),tools=h.window.courseTopicOrder;
 const questions=review.questions.filter(r=>/出現頻率 \(hundred\)/.test(r.stem));
 const keys=questions.map(q=>tools.premiseKey(q));assert.equal(new Set(keys).size,2);
 const a=questions[0];assert.notEqual(tools.premiseKey(a),tools.premiseKey({...a,stem:a.stem+' 左右分支互換'}));
 const activities=review.questions.filter(r=>/開始時間/.test(r.stem));assert.equal(new Set(activities.map(q=>tools.premiseKey(q))).size,2);
});

