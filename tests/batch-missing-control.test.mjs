import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {parseBatchInput,prepareImport} from '../assets/batch-import.mjs';
import {buildIndex,expandLibraryQuestion,matchRecordedQuestions,parseQuestions,formatQuestions} from '../assets/batch-model.mjs';
const parse=html=>parseBatchInput(html,{name:'quiz.html',document:parseHTML('<html><body></body></html>').document});
const block=(n,body)=>`<div class="question-block"><p class="question-text">妖獸 ${n}. </p><div class="question-text">${body}</div></div>`;

test('missing input retains an invalid row, preserving source numbers and responses',()=>{
 const html='<form id="practice-quiz-form">'+block(16,'前題<input class="text-answer" type="text" value="before">')+block(17,'需要新框架時，必須執行 [1]。')+block(18,'後題<input class="text-answer" type="text" value="after">')+'</form>';
 const result=parse(html);
 assert.deepEqual(result.questions.map(q=>q.number),['16','17','18']);
 assert.deepEqual(result.questions.filter(q=>q.savedResponse).map(q=>q.savedResponse.values),[['before'],['after']]);
 assert.match(result.warnings.join(' '),/原第 17 題缺少作答欄位/);
 const prepared=prepareImport('',result.questions,'replace');
 assert.deepEqual(prepared.questions.map(q=>q.number),['16','17','18']);
 assert.equal(prepared.questions[2].savedResponse.values[0],'after');
 assert.doesNotMatch(result.text,/before|after/);
});

test('grouped challenge keeps original ordinal after a missing control',()=>{
 const result=parse('<form id="challenge-quiz-form"><div class="question-block group-block"><div class="group-stem">共用條件</div><div class="sub-question-block"><div class="question-text">無欄位 [1]</div></div><div class="sub-question-block"><div class="question-text">可作答<input type="text" class="text-answer"></div></div></div></form>');
 assert.deepEqual(result.questions.map(q=>q.number),['1','2']);assert.equal(result.questions[0].sourceError,'missing-answer-control');assert.match(result.questions[1].stem,/共用條件/);
 assert.match(result.warnings[0],/原第 1 題/);
});

test('legacy blanks remain importable; entirely broken questions retain error rows and mixed controls still give a clear error',()=>{
 assert.equal(parse('<form id="practice-quiz-form">'+block(1,'原有填空 ____________')+'</form>').questions.length,1);
 assert.equal(parse('<form id="practice-quiz-form">'+block(1,'無欄位 [1]')+'</form>').questions[0].sourceError,'missing-answer-control');
 assert.throws(()=>parse('<form id="practice-quiz-form">'+block(1,'混合欄位<label><input type="checkbox">選項一</label><label><input type="radio">選項二</label>')+'</form>'),/作答欄位無法辨識/);
});


test('missing-control markers survive text, draft round trips, and never inherit a bank answer',()=>{
 const parsed=parse('<form id="practice-quiz-form">'+block(17,'需要新框架 [1]')+'</form>');
 const prepared=prepareImport('',parsed.questions,'replace');
 const restored=parseQuestions(formatQuestions(parseQuestions(prepared.text)));
 assert.equal(restored[0].sourceError,'missing-answer-control');
 assert.equal(restored[0].stem,'需要新框架 [1]');
 const rows=matchRecordedQuestions(restored,buildIndex([]),{course:'os'});
 assert.equal(rows[0].status,'invalid');assert.equal(rows[0].answer,'');assert.deepEqual(rows[0].references,[]);
});


test('missing controls permit only complete, unambiguous bank matches and retain the source warning',()=>{
 const prompt='需要新框架 [1]。(請用小寫英文回答)';
 const parsed=parse('<form id="practice-quiz-form">'+block(22,prompt)+'</form>');
 const entry=(id,answer,stem=prompt)=>expandLibraryQuestion('os','L10',{id,stem,answer,type:'填空題',options:[]});
 const lookup=entries=>matchRecordedQuestions(parsed.questions,buildIndex(entries),{course:'os'})[0];
 const result=lookup(entry('one','page replacement'));
 assert.equal(result.status,'matched');assert.equal(result.answer,'page replacement');assert(result.sourceWarning);
 assert.match(result.reason,/原頁面缺少作答欄位/);assert.equal(result.question.sourceError,'missing-answer-control');
 assert.equal(lookup([...entry('one','page replacement'),...entry('two','other')]).status,'invalid');
 assert.equal(lookup(entry('different','page replacement',prompt+' 條件不同')).status,'invalid');
});
