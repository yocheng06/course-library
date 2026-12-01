import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {DOMParser,parseHTML} from 'linkedom';
import {COURSE_UNITS,normalizeUnit,normalizeBatch} from '../assets/contribution-model.js';
const source=await readFile(new URL('../assets/contributions-submit.js',import.meta.url),'utf8');
const context={COURSE_UNITS,normalizeUnit,URL,btoa,DOMParser,importScopeChosen:false,globalThis:{courseChoiceAnswers:globalThis.courseChoiceAnswers}};
vm.runInNewContext(source.slice(source.indexOf('function normalizedImagePath('),source.indexOf('async function parseImport('))+'\nthis.p={parseCoursePracticeHtml,parseCoursePracticeResultsHtml,parseCoursePracticeHtmlPair};',context);
const stem='當一個程序需要新框架但沒有空閒框架時，必須執行 [1]。(請用小寫英文回答字母間留一個空白)';
const question=s=>`<html><head><title>測試</title></head><body><form id="practice-quiz-form" action="https://example.test/course/OS26B/practice.php?realm_id=10"><div class="question-block"><p class="question-text">妖獸 22.</p><div class="question-text">${s}</div></div></form></body></html>`;
const result=(s,a)=>`<div class="question-result"><p>題目：${s}</p><p>你的答案：未作答</p><p>正確答案：${a}</p></div>`;
const pair=(q,r)=>context.p.parseCoursePracticeHtmlPair([q,r],['question.html','result.html']);

test('unique result restores a missing-control fill question in either file order',async()=>{
 for(const reversed of [false,true]){
  const files=[question(stem),result(stem,'page replacement')];if(reversed)files.reverse();
  const batch=await context.p.parseCoursePracticeHtmlPair(files,['first.html','second.html']);
  assert.equal(batch.questions.length,1);assert.equal(batch.questions[0].stem,stem);
  assert.equal(batch.questions[0].type,'填空題');assert.equal(batch.questions[0].answer,'page replacement');
  assert.equal(batch.__recoveredPracticeQuestions[0].number,1);assert.equal(batch.__skippedPracticeQuestions.length,0);
  assert.match(batch.source,/原檔缺少作答欄位/);assert.equal(normalizeBatch(batch).questions[0].answer,'page replacement');
 }
});

test('no result, conflicting records, mismatched stem or ambiguous fill slots remain explicit errors',async()=>{
 await assert.rejects(context.p.parseCoursePracticeHtml(parseHTML(question(stem)).document,question(stem),'q.html'),/作答欄位無法辨識/);
 for(const r of [result(stem,''),result(stem,'page replacement')+result(stem,'other'),result(stem+' 不同條件','page replacement')])
  await assert.rejects(pair(question(stem),r),/作答欄位無法辨識/);
 const two=stem.replace('[1]','[1] 和 [2]');await assert.rejects(pair(question(two),result(two,'first/second')),/作答欄位無法辨識/);
 const noSlot=stem.replace('[1]','');await assert.rejects(pair(question(noSlot),result(noSlot,'page replacement')),/作答欄位無法辨識/);
});
