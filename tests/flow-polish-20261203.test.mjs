import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const source=fs.readFileSync(new URL('../assets/contributions-submit.js',import.meta.url),'utf8');
function controls(){
 const {document}=parseHTML(fs.readFileSync(new URL('../submit.html',import.meta.url),'utf8'));
 const $=id=>document.getElementById(id),context={document,$,questions:[],submitPending:false,editIndex:-1,imageReadPending:false,form:document.getElementById('questionForm'),importIssuesPanel:document.createElement('section'),manualImportBackup:null,importMetadata:null,groupedSubmissions:{getMetadata:()=>null},hasManualDraft:()=>false};
 vm.runInNewContext(source.slice(source.indexOf('function ready()'),source.indexOf('function render()'))+source.slice(source.indexOf('function setSubmissionMode('),source.indexOf('function updatePairStatus(')),context);
 return {context,$};
}
test('empty manual draft hides publication controls and populated draft retains consent checks',()=>{
 const {context:c,$}=controls();c.ready();assert($('manualPublishControls').hidden);assert($('submitBatch').disabled);
 c.questions.push({stem:'test'});c.ready();assert.equal($('manualPublishControls').hidden,false);assert($('submitBatch').disabled);$('consent').checked=true;c.ready();assert.equal($('submitBatch').disabled,false);
 c.questions.length=0;c.ready();assert($('manualPublishControls').hidden);
});
test('manual metadata hint is distinct and switching back restores the previous import hint',()=>{
 const {context:c,$}=controls();const initial=$('detectedScope').textContent;c.setSubmissionMode('manual');assert.match($('detectedScope').textContent,/選擇這份題目/);assert.doesNotMatch($('detectedScope').textContent,/檔案/);c.setSubmissionMode('manual');c.setSubmissionMode('import');assert.equal($('detectedScope').textContent,initial);
});
test('goal explanations cover actual choices without changing the source questions or ordering',async()=>{
 const report=JSON.parse(fs.readFileSync(new URL('../content/flow-polish-20261203.json',import.meta.url)));const h=await loadCourse('os'),es=h.config.examEntries(true),t=h.window.courseQuestionTools;
 for(const c of report.changes){const e=es.find(e=>e.id===c.id);assert(e);assert.equal(e.q.stem??e.q.q,c.stem);assert.deepEqual(Array.from(e.q.options??e.q.opts),c.options);assert.equal(e.q.answer??e.q.a,c.answer);const ex=t.explanationText(e.q);assert.equal(ex,c.explanation);for(const o of c.options)assert(ex.includes(o.replace(/^\s*[A-H][.．、:]\s*/,'')));}
 assert.equal(orderingIssues(es,h.window.courseTopicOrder,'os').length,0);
});
