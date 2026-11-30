import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {parseBatchInput,prepareImport} from '../assets/batch-import.mjs';
const parse=html=>parseBatchInput(html,{name:'quiz.html',document:parseHTML('<html><body></body></html>').document});
const block=(n,body)=>`<div class="question-block"><p class="question-text">妖獸 ${n}. </p><div class="question-text">${body}</div></div>`;

test('missing input skips only the broken question, preserving source numbers and responses',()=>{
 const html='<form id="practice-quiz-form">'+block(16,'前題<input class="text-answer" type="text" value="before">')+block(17,'需要新框架時，必須執行 [1]。')+block(18,'後題<input class="text-answer" type="text" value="after">')+'</form>';
 const result=parse(html);
 assert.deepEqual(result.questions.map(q=>q.number),['16','18']);
 assert.deepEqual(result.questions.map(q=>q.savedResponse.values),[['before'],['after']]);
 assert.match(result.warnings.join(' '),/已跳過原第 17 題/);
 const prepared=prepareImport('',result.questions,'replace');
 assert.deepEqual(prepared.questions.map(q=>q.number),['16','18']);
 assert.equal(prepared.questions[1].savedResponse.values[0],'after');
 assert.doesNotMatch(result.text,/需要新框架|before|after/);
});

test('grouped challenge keeps original ordinal after a missing control',()=>{
 const result=parse('<form id="challenge-quiz-form"><div class="question-block group-block"><div class="group-stem">共用條件</div><div class="sub-question-block"><div class="question-text">無欄位 [1]</div></div><div class="sub-question-block"><div class="question-text">可作答<input type="text" class="text-answer"></div></div></div></form>');
 assert.equal(result.questions[0].number,'2');assert.match(result.questions[0].stem,/共用條件/);
 assert.match(result.warnings[0],/原第 1 題/);
});

test('legacy blanks remain importable; entirely broken or mixed controls still give a clear error',()=>{
 assert.equal(parse('<form id="practice-quiz-form">'+block(1,'原有填空 ____________')+'</form>').questions.length,1);
 assert.throws(()=>parse('<form id="practice-quiz-form">'+block(1,'無欄位 [1]')+'</form>'),/所有題目都沒有可辨識的作答欄位/);
 assert.throws(()=>parse('<form id="practice-quiz-form">'+block(1,'混合欄位<label><input type="checkbox">選項一</label><label><input type="radio">選項二</label>')+'</form>'),/作答欄位無法辨識/);
});
