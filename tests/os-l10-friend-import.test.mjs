import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseFriendHTML} from '../scripts/prepare-friend-os-l10-import-20261130.mjs';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
import {buildIndex,expandLibraryQuestion,matchQuestion} from '../assets/batch-model.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const review=JSON.parse(await read('content/imports/os-l10-friend-reviewed-20261130.json'));
const snapshot=JSON.parse(await read('assets/course-snapshots/os.json'));

test('friend HTML is parsed as data, preserving all choices while separating correct and attempted answers',()=>{
 const html='<script>throw Error("must not execute")</script><div id="results"><article class="qcard"><div class="meta"><span class="pill">作業系統 · 10結丹後期</span><span class="pill">填空</span></div><p class="qtext">\u2060\u200d只有部分程式，[__1__] 利用率提高。</p><section class="variant"><ul class="opt-list"><li class="opt correct"><span class="txt">CPU</span></li><li class="opt wrong"><span class="txt">asdf</span></li></ul><button data-report="2144"></button></section></article></div>';
 const rows=parseFriendHTML(html);assert.equal(rows.length,1);assert.equal(rows[0].stem,'只有部分程式，[__1__] 利用率提高。');assert.equal(rows[0].choices[0].correct,true);assert.equal(rows[0].choices[1].correct,false);
});

test('reviewed import honors all skip and answer-preservation decisions and supplies explanations for each option',()=>{
 assert.equal(review.totalSource,149);assert.equal(review.valid,146);assert.equal(review.existing,24);assert.equal(review.newCount,122);assert.deepEqual(review.skipped,[64,99,143]);
 for(const r of review.records){const q=r.question;assert(!review.skipped.includes(r.sourceNumber));assert(q.explanation.length>100);assert.match(q.explanation,/核心觀念：/);assert.match(q.explanation,/解題步驟：/);assert.doesNotMatch(q.explanation,/老師答案|依老師|[\u200B-\u200D\u2060]/);
  if(q.type==='填空題'){assert.deepEqual(q.options,[]);assert.doesNotMatch(q.answer,/asdf|dwad|dawd/);}else for(const option of q.options)assert(q.explanation.includes('「'+option+'」：'),r.sourceNumber+' '+option);
 }
 for(const n of [35,141]){const q=review.records.find(r=>r.sourceNumber===n).question;assert.equal(q.answer,'tlb');assert.match(q.explanation,/保留小寫/);assert.match(q.explanation,/要求大寫/);}
 for(const n of [33,94])assert.match(review.records.find(r=>r.sourceNumber===n).question.explanation,/鏈結串列.*實作/);
 for(const n of [101,123])assert.match(review.records.find(r=>r.sourceNumber===n).question.explanation,/不能.*保證|不能宣稱/);
 for(const n of [62,125])assert.match(review.records.find(r=>r.sourceNumber===n).question.explanation,/其實也是.*頁面置換/);
});

test('all 146 source variants can find their answers in batch lookup, including old blank markers and shuffled choices',()=>{
 const rows=snapshot.data.questions.filter(r=>r.unit==='L10');assert.equal(rows.length,150);
 const index=buildIndex(rows.flatMap(row=>expandLibraryQuestion('os','L10',row.question)));
 for(const {sourceNumber,question:q} of review.records){
  const result=matchQuestion({stem:q.stem,type:q.type,options:q.options.map((text,i)=>({label:String.fromCharCode(65+i),text})),issues:[]},index,{course:'os',unit:'L10'});
  assert.equal(result.status,'matched',sourceNumber+': '+result.reason);
  if(q.options.length)assert.equal(result.choiceKey,q.answer.replace(/[^A-H]/g,''),String(sourceNumber));else assert.equal(result.answer,q.answer,String(sourceNumber));
 }
});

test('OS L10 snapshot and runtime have complete explanations, 19 grouped topics and single/multiple/fill order',async()=>{
 const h=await loadCourse('os'),entries=h.config.examEntries(['L10']);assert.equal(entries.length,150);assert.deepEqual(orderingIssues(entries,h.window.courseTopicOrder,'os'),[]);
 assert.equal(new Set(entries.map(e=>e.topicLabel)).size,19);
 assert(entries.every(e=>h.window.courseQuestionTools.explanationText(e.q).trim()));
 assert(entries.every(e=>e.q.submissionReview?.status!=='pending'));
 assert.deepEqual(JSON.parse(h.document.getElementById('course-community-snapshot').textContent),snapshot);
 const batch=JSON.parse(await read('assets/batch-library.json'));assert.equal(batch.publicSnapshots.os.data.questions.filter(r=>r.unit==='L10').length,150);
});
