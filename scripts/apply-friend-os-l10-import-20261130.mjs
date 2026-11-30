import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..'),folder=resolve(root,'artifacts/os-l10-import-20261130');
const origin='https://course-library-submissions.orange06.workers.dev';
if(!process.argv.includes('--write'))throw Error('Use --write only for the authorized OS L10 import.');
await mkdir(folder,{recursive:true});
const plan=JSON.parse(await readFile(resolve(root,'artifacts/friend-os-l10-import-plan.json'),'utf8'));
const submit=JSON.parse(await readFile(resolve(root,'artifacts/friend-os-l10-submit.json'),'utf8'));
assert.equal(plan.newCount,122);assert.equal(plan.existing,24);assert.deepEqual(plan.skipped,[64,99,143]);
async function api(path,body){
 const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Origin:origin,'Cache-Control':'no-cache'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});
 const data=await response.json();if(!response.ok)throw Error(`${response.status} ${path}: ${data.error||JSON.stringify(data)}`);return data;
}
const protectedFields=q=>({type:q.type,stem:q.stem??q.q,options:q.options??q.opts??[],answer:q.answer??q.a,images:q.images??[]});
const prepared=[];
for(const record of plan.records.filter(r=>r.existingId)){
 const response=await api('/api/community/questions/'+record.existingId),item=response.item;
 if(response.editPolicy!=='direct')throw Error('Existing question requires administrator approval: '+record.existingId);
 const old=JSON.parse(await readFile(resolve(root,'artifacts/os-live-before-l10-import-20261130.json'),'utf8')).questions.find(r=>(r.question.id??r.question.bookmarkId)===record.existingId)?.question;
 assert(old,'Missing original record');assert.deepEqual(protectedFields(item.question),protectedFields(old));
 const explanation=item.question.explanation??item.question.ex??'';
 if(explanation&&explanation!==record.question.explanation)throw Error('Existing explanation changed; review before overwriting '+record.existingId);
 prepared.push({record,item});
}
console.log(`Preflight passed: ${prepared.length} existing questions; ${plan.newCount} new questions.`);
// Keep the first pre-write backup when resuming the same idempotent import.
try{await writeFile(resolve(folder,'existing-before.json'),JSON.stringify(prepared,null,2)+'\n',{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
const receipt=await api('/api/submissions',submit);
await writeFile(resolve(folder,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
if(receipt.pendingReviewCount)throw Error('Import unexpectedly created pending flags; inspect receipt before continuing.');
console.log('New question receipt: '+JSON.stringify({id:receipt.id,added:receipt.addedCount,skipped:receipt.skippedCount,pending:receipt.pendingReviewCount}));
const updates=[];
for(const {record,item} of prepared){
 if(item.question.category===record.question.category&&(item.question.explanation??'')===record.question.explanation){updates.push({id:item.id,status:'already-current'});continue;}
 const question={...item.question,category:record.question.category,explanation:record.question.explanation};
 assert.deepEqual(protectedFields(question),protectedFields(item.question));
 const result=await api('/api/community/questions/'+item.id,{action:'update',revision:item.revision,confirmSimilar:true,note:'補齊作業系統 L10 主題與解題解析；保留原題、選項與答案。',payload:{course:'os',unit:'L10',unitTitle:item.unitTitle,title:'作業系統 L10 解析與分類整理',questions:[question]}});
 const verified=await api('/api/community/questions/'+item.id);
 assert.deepEqual(protectedFields(verified.item.question),protectedFields(item.question));
 assert.equal(verified.item.question.explanation,record.question.explanation);assert.equal(verified.item.question.category,record.question.category);
 updates.push({id:item.id,revision:verified.item.revision,status:'verified'});
 await writeFile(resolve(folder,'existing-updates.json'),JSON.stringify(updates,null,2)+'\n');
 console.log(`Existing explanations verified: ${updates.length}/${prepared.length}`);
}
const after=await api('/api/questions?course=os');
await writeFile(resolve(folder,'public-after.json'),JSON.stringify(after,null,2)+'\n');
const rows=after.questions.filter(r=>r.unit==='L10');
for(const record of plan.records){
 const matches=rows.filter(r=>{const q=r.question;return record.existingId?(q.id??q.bookmarkId)===record.existingId:(q.stem??q.q)===record.question.stem&&q.type===record.question.type;});
 assert(matches.some(({question:q})=>(q.explanation??q.ex)===record.question.explanation),'Missing reviewed explanation for source '+record.sourceNumber);
}
console.log(JSON.stringify({publishedL10:rows.length,reviewedSources:plan.valid,existingUpdated:updates.length,missingExplanations:rows.filter(r=>!(r.question.explanation??r.question.ex??'').trim()).length,pending:rows.filter(r=>r.question.submissionReview?.status==='pending').length}));
