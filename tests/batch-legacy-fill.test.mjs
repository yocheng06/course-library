import test from 'node:test';
import {parseHTML} from 'linkedom';
import {parseBatchInput} from '../assets/batch-import.mjs';
import assert from 'node:assert/strict';
import {buildIndex,parseQuestions,matchRecordedQuestions,toLibraryQuestion} from '../assets/batch-model.mjs';
const scope={course:'os',unit:'L9'};
const stem='在分段中，邏輯地址由號和組成。 (請用小寫英文回答，字母間留一個空白)';
const input='在分段中，邏輯地址由 [__1__] 號和 ____________ 組成。 (請用小寫英文回答，字母間留一個空白)';
const entry=toLibraryQuestion('os','L9',{id:'legacy',stem,options:[],answer:'segment number/offset'},true);
const lookup=(text,entries=[entry])=>matchRecordedQuestions(parseQuestions('1. '+text),buildIndex(entries),scope)[0];
test('strict lookup recovers an exact unique legacy stem with missing blanks without modifying either source',()=>{
  const before=JSON.stringify(entry);
  const result=lookup(input);
  assert.equal(result.status,'matched');
  assert.equal(result.answer,'segment number/offset');
  assert.equal(JSON.stringify(entry),before);
});
test('legacy recovery rejects changed content, wrong slot counts, missing instructions, images and ambiguous records',()=>{
  assert.equal(lookup(input.replace('分段','分頁')).status,'unmatched');
  assert.equal(lookup(input.replace('[__1__]','')).status,'unmatched');
  assert.equal(lookup(input.replace(/ \(請用.*$/,'')).status,'unmatched');
  assert.equal(lookup(input,[{...entry,stem:stem.replace(/ \(請用.*$/,'')}]).status,'unmatched');
  assert.equal(lookup(input,[{...entry,answer:'segment number'}]).status,'unmatched');
  assert.equal(lookup(input,[{...entry,needsImage:true}]).status,'unmatched');
  assert.equal(lookup(input,[entry,{...entry,id:'other'}]).status,'unmatched');
  assert.equal(lookup(input,[entry,{...entry,id:'other',answer:'offset/segment number'}]).status,'unmatched');
});
test('strict lookup still distinguishes positions and counts when bank blanks exist',()=>{
  const marked={...entry,stem:input};
  assert.equal(lookup(input,[marked]).status,'matched');
  assert.equal(lookup(input.replace('[__1__] 號','號 [__1__]'),[marked]).status,'unmatched');
  assert.equal(lookup(input.replace('____________',''),[marked]).status,'unmatched');
});

const englishSource='In segmentation, the logical address consists of the and the . (Please answer in English lowercase, one space between letters)';
const englishInput='In segmentation, the logical address consists of the ____________ and the ____________ . (Please answer in English lowercase, one space between letters)';
const englishEntry=toLibraryQuestion('os','L9',{id:'community-6a10d9a3-efad-40d5-b09d-5417a347b2f3-14',stem:englishSource,options:[],answer:'segment number/offset'},true);
test('English legacy input gaps retain word boundaries and both answer slots',()=>{
 const before=JSON.stringify(englishEntry);
 for(const question of [englishInput,englishInput.replaceAll('____________','[__1__]'),englishInput.replace('the ____________ and','the  ____________  and')]){
  const result=lookup(question,[englishEntry]);
  assert.equal(result.status,'matched');assert.equal(result.answer,'segment number/offset');
  assert.equal(result.question.stem,question);assert.equal(result.references[0].id,englishEntry.id);
 }
 assert.equal(JSON.stringify(englishEntry),before);
});
test('English legacy spacing recovery rejects different conditions and uncertain versions',()=>{
 for(const question of [englishInput.replace('segmentation','paging'),englishInput.replace('the ____________ and','the 2 ____________ and'),englishInput.replace(' and the ____________',''),englishInput.replace(/ \(Please.*$/,'')])
  assert.notEqual(lookup(question,[englishEntry]).status,'matched');
 for(const entries of [
  [{...englishEntry,stem:englishSource.replace(/ \(Please.*$/,'')}],
  [{...englishEntry,answer:'segment number'}],
  [{...englishEntry,needsImage:true}],
  [englishEntry,{...englishEntry,id:'second'}],
  [englishEntry,{...englishEntry,id:'conflict',answer:'offset/segment number'}],
 ])assert.notEqual(lookup(englishInput,entries).status,'matched');
 const marked={...englishEntry,stem:englishInput};
 assert.notEqual(lookup(englishInput.replace('the ____________ and','the and ____________'),[marked]).status,'matched');
});

test('saved practice HTML question 18 matches the legacy bank without using saved responses',()=>{
 const document=parseHTML('<html><body></body></html>').document;
 const html='<form id="practice-quiz-form"><div class="question-block"><p class="question-text">18. In segmentation, the logical address consists of the <input class="text-answer" type="text" value="saved response"> and the <input class="text-answer" type="text" value="another saved response"> . (Please answer in English lowercase, one space between letters)</p></div></form>';
 const parsed=parseBatchInput(html,{name:'segmentation.html',document});
 assert.equal(parsed.questions.length,1);assert.equal(parsed.questions[0].number,'18');
 assert.equal(parsed.questions[0].stem,englishInput);
 const result=matchRecordedQuestions(parsed.questions,buildIndex([englishEntry]),scope)[0];
 assert.equal(result.status,'matched');assert.equal(result.answer,'segment number/offset');
 assert.doesNotMatch(result.question.stem,/saved response/);
});
