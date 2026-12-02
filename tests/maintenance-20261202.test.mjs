import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCourse} from '../scripts/audit-topic-order-20261102.mjs';
const read=async p=>JSON.parse(await readFile(new URL('../'+p,import.meta.url),'utf8'));
const review=await read('content/maintenance-20261202.json');
for(const course of ['os','algorithms'])test(course+' reviewed questions have explanations and resolved markers no longer exclude them from practice',async()=>{
 const live=(await read('assets/course-snapshots/'+course+'.json')).data,h=await loadCourse(course,{live});
 const entries=h.config.examEntries(true),tools=h.window.courseQuestionTools;
 assert(!entries.some(e=>!tools.explanationText(e.q).trim()));
 assert(!entries.some(e=>/老師/.test(tools.explanationText(e.q))));
 for(const change of review.changes.filter(c=>c.course===course)){
  const entry=entries.find(e=>e.id===change.id);assert(entry,change.id);assert.equal(entry.q.stem??entry.q.q,change.stem);assert.equal(entry.q.answer??entry.q.a,change.answer);assert.equal(JSON.stringify(entry.q.options??entry.q.opts),JSON.stringify(change.options));assert.equal(tools.explanationText(entry.q),change.explanation);
 }
 for(const marker of review.pending.filter(c=>c.course===course)){
  const entry=entries.find(e=>e.id===marker.id);assert.equal(entry.q.submissionReview.status,'resolved');assert.equal(tools.hasProvidedAnswer(entry.q),true);assert.equal(tools.hasProvidedAnswer({...entry.q,submissionReview:marker.previousReview}),false);
 }
 if(course==='algorithms'){const q=entries.find(e=>e.id==='L2-046').q;assert.match(tools.explanationText(q),/loop invariant/);assert.doesNotMatch(tools.explanationText(q),/選項/);}
});

test('inline reading snapshots, batch snapshots and status timestamps describe the same exported data',async()=>{
 const batch=await read('assets/batch-library.json'),metadata=await read('contribution-service/content/site-status.json'),version=await read('assets/site-version.json');
 assert.equal(version.version,metadata.version);
 for(const course of ['os','algorithms']){
  const snapshot=await read('assets/course-snapshots/'+course+'.json'),html=await readFile(new URL('../'+course+'.html',import.meta.url),'utf8');
  const inline=JSON.parse(html.match(/<script id="course-community-snapshot" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(inline,snapshot);assert.equal(batch.publicSnapshots[course].generatedAt,snapshot.generatedAt);const withoutImageHashes=value=>JSON.stringify(value,(key,item)=>key==='imageHashes'?undefined:item);assert.equal(withoutImageHashes(batch.publicSnapshots[course].data),withoutImageHashes(snapshot.data));assert.equal(metadata.snapshots[course].generatedAt,snapshot.generatedAt);assert.equal(version.snapshots[course].generatedAt,snapshot.generatedAt);
 }
});
