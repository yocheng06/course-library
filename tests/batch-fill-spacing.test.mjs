import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIndex,expandLibraryQuestion,matchQuestion} from '../assets/batch-model.mjs';

const source='Virtual to physical address translation is handled by[__1__]. (Please answer using English abbreviations in uppercase.)';
const pasted='Virtual to physical address translation is handled by ____________ . (Please answer using English abbreviations in uppercase.)';
const entry=(id,stem,answer)=>expandLibraryQuestion('os','L10',{id,stem,answer,type:'填空題',options:[]});
const lookup=(stem,entries,completeOnly=false)=>matchQuestion({stem,options:[],issues:[]},buildIndex(entries),{course:'os',unit:'L10',completeOnly});

test('blank padding from HTML inputs does not change a fill question identity',()=>{
 const entries=[...entry('mmu',source,'MMU'),...entry('tlb','For faster translation, hardware uses ____________ . (Please answer using English abbreviations in uppercase.)','tlb')];
 for(const completeOnly of [false,true]){
  const result=lookup(pasted,entries,completeOnly);
  assert.equal(result.status,'matched');assert.equal(result.answer,'MMU');
  assert.deepEqual(result.references.map(r=>r.id),['mmu']);
 }
});

test('blank padding still rejects conflicting answers and changed conditions',()=>{
 const entries=[...entry('one',source,'MMU'),...entry('two',source,'TLB')];
 assert.equal(lookup(pasted,entries).status,'review');
 assert.notEqual(lookup(pasted.replace('Virtual to physical','Physical to virtual'),entry('one',source,'MMU')).status,'matched');
 assert.notEqual(lookup(pasted.replace('____________','____________ and ____________'),entry('one',source,'MMU')).status,'matched');
});
