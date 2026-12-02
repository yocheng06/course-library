import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeStem,toLibraryQuestion,buildIndex,matchRecordedQuestions} from '../assets/batch-model.mjs';

test('English question numbers do not change exact matching or reordered choice answers',()=>{
 const stem='In a resource-allocation graph which conditions can indicate a potential deadlock?';
 const options=['There are no cycles in the graph','There is a cycle in the graph','There are no edges from processes to resources','There are multiple cycles in the graph'];
 const index=buildIndex([toLibraryQuestion('os','deadlocks',{id:'prefix-example',stem,options,answer:'B、D',answerProvided:true},true)]);
 const input={number:'1',type:'多選題',stem:'Question 1. '+stem,options:[options[0],options[3],options[2],options[1]].map((text,i)=>({label:'ABCD'[i],text})),issues:[]};
 const original=structuredClone(input);
 const result=matchRecordedQuestions([input],index,{course:'os'})[0];
 assert.equal(result.status,'matched');assert.match(result.answer,/B\. There are multiple cycles/);assert.match(result.answer,/D\. There is a cycle/);assert.deepEqual(input,original);
});

test('number prefix normalization preserves numerical conditions and meaningful question wording',()=>{
 assert.equal(normalizeStem('Question 20. Choose n=5.'),normalizeStem('Choose n=5.'));
 assert.notEqual(normalizeStem('Question 20. Choose n=5.'),normalizeStem('Choose n=6.'));
 assert.notEqual(normalizeStem('Question 20 asks whether n=5.'),normalizeStem('asks whether n=5.'));
 assert.notEqual(normalizeStem('Question 2 is correct.'),normalizeStem('is correct.'));
});
