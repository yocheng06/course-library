import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
function harness(course, fixture, storage = new Map()) {
 const {window,document}=parseHTML(fixture?'<html><body><button id="practiceMode">遮答練習</button></body></html>':read(course+'.html'));
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||''},set(v){for(const o of this.querySelectorAll('option'))o.toggleAttribute('selected',o.value===v)}});
 window.confirm=()=>true;
 window.HTMLElement.prototype.focus=function(){};
 window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','')};
 window.HTMLElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new window.Event('close'))};
 Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
 const context=vm.createContext({window,document,location:{search:''},URLSearchParams,requestAnimationFrame:fn=>fn(),console});
 for(const f of ['question-tools','choice-answers','practice-feedback'])vm.runInContext(read('assets/'+f+'.js'),context);
 if(fixture)window.courseLearning={course,examEntries:all=>all?fixture:fixture.slice(0,3),examUnitLabel:()=> '測試單元'};
 else vm.runInContext(read('assets/'+course+'-learning.js'),context);
 vm.runInContext(read('assets/course-exam.js'),context);
 const click=selector=>{const el=document.querySelector(selector);assert.ok(el,selector);el.dispatchEvent(new window.Event('click',{bubbles:true}));};
 const change=(selector,value)=>{const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new window.Event('change',{bubbles:true}));};
 return {window,document,click,change};
}
const fixture=[
 {id:'single',unit:'測試單元',q:{stem:'單選測試',type:'單選題',answer:'B',options:['A. One','B. Two'],answerProvided:true,explanation:'單選解析'}},
 {id:'multi',unit:'測試單元',q:{stem:'多選測試',type:'多選題',answer:'A、C',options:['A. One','B. Two','C. Three'],answerProvided:true,explanation:'多選解析'}},
 {id:'fill',unit:'測試單元',q:{stem:'填空測試',type:'填空題',answer:'safe state',options:[],answerProvided:true,explanation:'填空解析'}},
 {id:'extra',unit:'其他單元',q:{stem:'其他題目',answer:'extra',options:[],answerProvided:true}}
];

test('algorithm L9 legacy empty stems fall back to full q text in new, resumed and completed exams',()=>{
 const storage=new Map(),stem='考慮將鍵值 10、22、31 插入長度 m = 11 的雜湊表。使用雙重雜湊，哪些項目正確？';
 const entry={id:'legacy-l9',unit:'雜湊表',q:{stem:'',q:stem,opts:['A[6]=28','A[7]=88'],a:'A、B',answerProvided:true,type:'多選題'}};
 const h=harness('algorithms',[entry],storage);h.click('#examMode');h.click('[data-exam-start]');assert.equal(h.document.querySelector('.exam-card h3').textContent,stem);
 const reload=harness('algorithms',[entry],storage);reload.click('#examMode');reload.click('[data-exam-resume]');assert.equal(reload.document.querySelector('.exam-card h3').textContent,stem);
 answerCard(reload,stem,[0,1]);reload.click('[data-exam-submit]');assert.match(reload.document.querySelector('[data-exam-results]').textContent,/100 分/);
 const last=harness('algorithms',[entry],storage);last.click('#examMode');last.click('[data-exam-last]');assert.equal(last.document.querySelector('.exam-card h3').textContent,stem);assert.match(last.document.querySelector('[data-exam-results]').textContent,/100 分/);
});

test('exam prefers a nonblank explicit stem and handles whitespace-only legacy stems',()=>{
 const entries=[{id:'whitespace',unit:'雜湊表',q:{stem:'  \n',q:'完整的原題',opts:[],a:'answer',answerProvided:true}},{id:'explicit',unit:'雜湊表',q:{stem:'已修訂題幹',q:'原題備份',opts:[],a:'answer',answerProvided:true}}];
 const h=harness('algorithms',entries);h.click('#examMode');h.click('[data-exam-start]');assert.deepEqual([...h.document.querySelectorAll('.exam-card h3')].map(el=>el.textContent).sort(),['完整的原題','已修訂題幹'].sort());
});
for(const course of ['os','algorithms'])test(course+' exam uses current unit or entire course independently of bank filters',()=>{
 const h=harness(course);h.click('#examMode');const bankIds=h.window.courseLearning.unitIds();
 assert.equal(h.window.courseLearning.examEntries(false).length,bankIds.length);
 assert.equal(h.window.courseLearning.examEntries(true).length,course==='os'?716:360);
 h.change('[data-exam-scope]','all');h.click('[data-exam-start]');
 assert.equal(h.document.querySelectorAll('.exam-card').length,20);
 assert.equal(h.document.querySelectorAll('[data-exam-review]:not([hidden])').length,0);
 assert.ok(h.document.querySelector('[data-exam-results]').hidden);
 assert.equal(h.window.courseLearning.unitIds().join(','),bankIds.join(','));
});
test('sampling excludes incomplete/unanswered questions, deduplicates IDs, and caps to available pool',()=>{
 const h=harness('os',fixture),bad={id:'bad',q:{answer:'A',options:['A. yes'],answerProvided:true,missingContext:'missing image'}};
 const sampled=h.window.courseExam.sample([...fixture,fixture[0],bad,{id:'no-answer',q:{options:[]}}],20,()=>.4);
 assert.equal(sampled.length,4);assert.equal(new Set(sampled.map(e=>e.id)).size,4);assert.ok(!sampled.some(e=>e.id==='bad'));
});
function answerCard(h,stem,indices,text){
 const card=[...h.document.querySelectorAll('.exam-card')].find(el=>el.querySelector('h3').textContent===stem);
 if(indices){for(const i of indices){const el=card.querySelector(`input[data-original-index="${i}"]`)||card.querySelector(`input[value="${i}"]`);el.checked=true;el.setAttribute('checked','');el.dispatchEvent(new h.window.Event('change',{bubbles:true}));}}
 else {const el=card.querySelector('textarea');el.value=text;el.dispatchEvent(new h.window.Event('input',{bubbles:true}));}
}
test('single, multi and fill answers are hidden until submit, then grade once and lock responses',()=>{
 const h=harness('os',fixture);h.click('#examMode');h.click('[data-exam-start]');
 answerCard(h,'單選測試',[1]);answerCard(h,'多選測試',[0,2]);answerCard(h,'填空測試',null,'SAFE   STATE');
 h.click('[data-exam-close]');h.click('#examMode');assert.match(h.document.querySelector('[data-exam-progress]').textContent,/3 \/ 3/);
 h.click('[data-exam-submit]');assert.match(h.document.querySelector('[data-exam-results]').textContent,/100 分/);
 assert.ok([...h.document.querySelectorAll('.exam-card input,.exam-card textarea')].every(el=>el.disabled));
 assert.equal(h.document.querySelectorAll('.exam-card .option.correct').length,3);
 assert.match(h.document.querySelector('[data-exam-questions]').textContent,/單選解析/);
});
test('unanswered submission requires a second click; partial multi-select is wrong',()=>{
 const h=harness('os',fixture);h.click('#examMode');h.click('[data-exam-start]');answerCard(h,'多選測試',[0]);
 h.click('[data-exam-submit]');assert.ok(h.document.querySelector('[data-exam-results]').hidden);assert.match(h.document.querySelector('[data-exam-notice]').textContent,/2 題未作答/);
 h.click('[data-exam-submit]');assert.match(h.document.querySelector('[data-exam-results]').textContent,/0 分/);
});
test('fill alternative self-assessment is explicit and reversible; reset starts fresh',()=>{
 const h=harness('os',fixture);h.click('#examMode');h.click('[data-exam-start]');answerCard(h,'填空測試',null,'alternative');
 h.click('[data-exam-submit]');h.click('[data-exam-submit]');
 h.click('[data-exam-self]');assert.match(h.document.querySelector('[data-exam-results]').textContent,/33 分/);assert.match(h.document.querySelector('[data-exam-results]').textContent,/1 題為自行確認/);
 h.click('[data-exam-self]');assert.match(h.document.querySelector('[data-exam-results]').textContent,/0 分/);
 h.click('[data-exam-reset]');assert.equal(h.document.querySelectorAll('.exam-card').length,0);assert.ok(!h.document.querySelector('[data-exam-setup]').hidden);
});

test('multi-blank exam responses use separate fields and grade the joined answer',()=>{
 const entry={id:'two-blanks',unit:'測試單元',q:{stem:'第 [__1__] 格及第 [__2__] 格',type:'填空題',answer:'O(n) / 1,2',options:[],answerProvided:true}};
 const h=harness('os',[entry]);h.click('#examMode');h.click('[data-exam-start]');
 const fields=h.document.querySelectorAll('[data-fill-index]');assert.equal(fields.length,2);
 fields[0].value='O(n)';fields[0].dispatchEvent(new h.window.Event('input',{bubbles:true}));
 fields[1].value='1, 2';fields[1].dispatchEvent(new h.window.Event('input',{bubbles:true}));
 assert.match(h.document.querySelector('[data-exam-progress]').textContent,/1 \/ 1/);
 h.click('[data-exam-submit]');assert.match(h.document.querySelector('[data-exam-results]').textContent,/100 分/);
});

for(const course of ['os','algorithms'])test(course+' custom L2–L5 range includes both boundaries and never draws outside selected units',()=>{
 const h=harness(course),config=h.window.courseLearning;
 h.click('#examMode');const before=config.unitIds().join(','),units=config.examUnits();
 assert.match(units[0].label,/^L2 · /);assert.match(units[3].label,/^L5 · /);
 h.change('[data-exam-scope]','range');h.change('[data-exam-from]',units[0].id);h.change('[data-exam-to]',units[3].id);
 const selectedIds=units.slice(0,4).map(unit=>unit.id),pool=config.examEntries(selectedIds);
 assert.deepEqual([...new Set(pool.map(entry=>entry.unitId))].sort(),[...selectedIds].sort());
 assert.match(h.document.querySelector('[data-exam-range-hint]').textContent,/包含 4 個單元/);
 const eligible=pool.filter(h.window.courseExam.eligible),ids=new Set(eligible.map(entry=>entry.id));
 assert.match(h.document.querySelector('[data-exam-pool]').textContent,new RegExp(`可抽 ${eligible.length} 題`));
 h.click('[data-exam-start]');const cards=[...h.document.querySelectorAll('.exam-card')];assert.equal(cards.length,20);
 assert(cards.every(card=>ids.has(card.dataset.examQuestionId)));
 assert.match(h.document.querySelector('[data-exam-description]').textContent,/L2.*L5/);
 assert.equal(config.unitIds().join(','),before);
});

for(const course of ['os','algorithms'])test(course+' same-unit range works, reversed bounds block start, and range selection survives closing',()=>{
 const h=harness(course),units=h.window.courseLearning.examUnits();h.click('#examMode');
 h.change('[data-exam-scope]','range');h.change('[data-exam-from]',units[2].id);h.change('[data-exam-to]',units[1].id);
 assert.equal(h.document.querySelector('[data-exam-start]').disabled,true);
 assert.equal(h.document.querySelector('[data-exam-from]').getAttribute('aria-invalid'),'true');
 assert.match(h.document.querySelector('[data-exam-range-hint]').textContent,/結束單元不能/);
 h.click('[data-exam-start]');assert.equal(h.document.querySelectorAll('.exam-card').length,0);
 h.change('[data-exam-to]',units[2].id);assert.equal(h.document.querySelector('[data-exam-start]').disabled,false);
 assert.match(h.document.querySelector('[data-exam-range-hint]').textContent,/包含 1 個單元/);
 h.click('[data-exam-close]');h.click('#examMode');assert.equal(h.document.querySelector('[data-exam-from]').value,units[2].id);
 const ids=new Set(h.window.courseLearning.examEntries([units[2].id]).map(e=>e.id));h.click('[data-exam-start]');
 assert([...h.document.querySelectorAll('.exam-card')].every(card=>ids.has(card.dataset.examQuestionId)));
});

for (const course of ['os','algorithms']) test(course+' saves only the last completed exam across reset and reload with original choice order and answers',()=>{
 const storage=new Map(),h=harness(course,fixture,storage);
 h.click('#examMode'); assert.equal(h.document.querySelector('[data-exam-last]').hidden,true);
 h.click('[data-exam-start]'); answerCard(h,'單選測試',[1]);answerCard(h,'多選測試',[0]);answerCard(h,'填空測試',null,'alternative');
 const optionText=[...h.document.querySelectorAll('.option')].map(e=>e.textContent);
 h.click('[data-exam-submit]'); h.click('[data-exam-self]');
 const saved=storage.get('course-exam-last-v1:'+course); assert.ok(saved);assert.match(h.document.querySelector('[data-exam-results]').textContent,/67 分/);
 h.click('[data-exam-reset]'); h.click('[data-exam-last]');
 assert.deepEqual([...h.document.querySelectorAll('.option')].map(e=>e.textContent),optionText);
 assert.equal([...h.document.querySelectorAll('.exam-card input')].filter(e=>e.checked).length,2);
 assert.equal(h.document.querySelector('textarea').value,'alternative');
 assert.match(h.document.querySelector('[data-exam-results]').textContent,/67 分/);
 h.change('[data-exam-result-filter]','wrong');
 assert.equal([...h.document.querySelectorAll('.exam-card')].filter(e=>!e.hidden).length,1);
 h.click('[data-exam-reset]');h.click('[data-exam-start]'); assert.equal(storage.get('course-exam-last-v1:'+course),saved);
 const reload=harness(course,fixture,storage);reload.click('#examMode');reload.click('[data-exam-last]');
 assert.deepEqual([...reload.document.querySelectorAll('.option')].map(e=>e.textContent),optionText);
 assert.match(reload.document.querySelector('[data-exam-results]').textContent,/67 分/);
 reload.click('[data-exam-reset]');reload.click('[data-exam-start]');reload.click('[data-exam-submit]');reload.click('[data-exam-submit]');
 assert.deepEqual([...storage.keys()].sort(),['course-exam-last-v1:'+course,'course-exam-settings-v1:'+course].sort()); assert.notEqual(storage.get('course-exam-last-v1:'+course),saved);
 reload.click('[data-exam-reset]');reload.click('[data-exam-last]');reload.change('[data-exam-result-filter]','unanswered');
 assert.equal([...reload.document.querySelectorAll('.exam-card')].filter(e=>!e.hidden).length,3);
});

test('stored multi-blank fields survive reloading and corrupt or blocked storage does not block exams',()=>{
 const storage=new Map(),entry={id:'two',unit:'單元',q:{stem:'第 [__1__] 格及第 [__2__] 格',type:'填空題',answer:'one / two',options:[],answerProvided:true}};
 const h=harness('os',[entry],storage);h.click('#examMode');h.click('[data-exam-start]');
 [...h.document.querySelectorAll('[data-fill-index]')].forEach((el,i)=>{el.value=['one','two'][i];el.dispatchEvent(new h.window.Event('input',{bubbles:true}));});h.click('[data-exam-submit]');
 const reload=harness('os',[entry],storage);reload.click('#examMode');reload.click('[data-exam-last]');
 assert.deepEqual([...reload.document.querySelectorAll('[data-fill-index]')].map(e=>e.value),['one','two']);assert.match(reload.document.querySelector('[data-exam-results]').textContent,/100 分/);
 const broken=harness('os',fixture,new Map([['course-exam-last-v1:os','{broken']]));broken.click('#examMode');assert.equal(broken.document.querySelector('[data-exam-last]').hidden,true);
 const blocked=harness('os',fixture,{get(){throw Error('blocked')},set(){throw Error('quota')}});blocked.click('#examMode');blocked.click('[data-exam-start]');blocked.click('[data-exam-submit]');blocked.click('[data-exam-submit]');
 assert.match(blocked.document.querySelector('[data-exam-results]').textContent,/0 分/);assert.match(blocked.document.querySelector('[data-exam-notice]').textContent,/無法儲存/);
 blocked.click('[data-exam-reset]');blocked.click('[data-exam-last]');assert.equal(blocked.document.querySelectorAll('.exam-card').length,3);
});

for(const course of ['os','algorithms'])test(course+' restores unfinished responses and shuffled choices after reload without replacing the last result',()=>{
 const storage=new Map(),h=harness(course,fixture,storage);h.click('#examMode');h.click('[data-exam-start]');
 answerCard(h,'單選測試',[1]);answerCard(h,'填空測試',null,'my draft');
 const choices=[...h.document.querySelectorAll('.option')].map(e=>e.textContent);
 assert.ok(storage.has('course-exam-draft-v1:'+course));
 const reload=harness(course,fixture,storage);reload.click('#examMode');assert.equal(reload.document.querySelector('[data-exam-resume]').hidden,false);reload.click('[data-exam-resume]');
 assert.deepEqual([...reload.document.querySelectorAll('.option')].map(e=>e.textContent),choices);
 assert.equal(reload.document.querySelector('textarea').value,'my draft');assert.match(reload.document.querySelector('[data-exam-progress]').textContent,/2 \/ 3/);
 assert.equal(reload.document.querySelector('[data-exam-results]').hidden,true);assert.equal(reload.document.querySelectorAll('[data-exam-review]:not([hidden])').length,0);
 answerCard(reload,'多選測試',[0,2]);reload.click('[data-exam-submit]');
 assert.equal(storage.has('course-exam-draft-v1:'+course),false);const last=storage.get('course-exam-last-v1:'+course);
 reload.click('[data-exam-retry]');assert.equal(reload.document.querySelectorAll('.exam-card').length,1);assert.match(reload.document.querySelector('.exam-card h3').textContent,/填空/);
 assert.equal(storage.get('course-exam-last-v1:'+course),last);assert.equal(reload.document.querySelector('textarea').value,'');
 answerCard(reload,'填空測試',null,'safe state');reload.click('[data-exam-submit]');assert.match(reload.document.querySelector('[data-exam-results]').textContent,/100 分/);
 assert.equal(reload.document.querySelector('[data-exam-retry]').hidden,true);
});

test('unfinished multiblank values restore separately, intentional reset clears the draft, and another tab cannot overwrite it',()=>{
 const entry={id:'two',unit:'單元',q:{stem:'[__1__] 及 [__2__]',answer:'one / two',options:[],answerProvided:true}},storage=new Map(),h=harness('os',[entry],storage);
 h.click('#examMode');h.click('[data-exam-start]');[...h.document.querySelectorAll('[data-fill-index]')].forEach((el,i)=>{el.value=['one','draft2'][i];el.dispatchEvent(new h.window.Event('input',{bubbles:true}));});
 const reload=harness('os',[entry],storage);reload.click('#examMode');reload.click('[data-exam-resume]');assert.deepEqual([...reload.document.querySelectorAll('[data-fill-index]')].map(e=>e.value),['one','draft2']);
 reload.click('[data-exam-reset]');assert.ok(storage.has('course-exam-draft-v1:os'));reload.click('[data-exam-reset]');assert.equal(storage.has('course-exam-draft-v1:os'),false);
 reload.click('[data-exam-start]');const snapshot=storage.get('course-exam-draft-v1:os');answerCard(h,entry.q.stem,null,'obsolete');
 assert.equal(storage.get('course-exam-draft-v1:os'),snapshot);assert.match(h.document.querySelector('[data-exam-notice]').textContent,/其他分頁/);
});

test('retrying a wrong choice reshuffles the saved version and still grades the correct content',()=>{
 const h=harness('os',fixture);h.click('#examMode');h.click('[data-exam-start]');
 answerCard(h,'單選測試',[0]);answerCard(h,'多選測試',[0,2]);answerCard(h,'填空測試',null,'safe state');h.click('[data-exam-submit]');
 assert.match(h.document.querySelector('[data-exam-results]').textContent,/67 分/);h.click('[data-exam-retry]');assert.equal(h.document.querySelectorAll('.exam-card').length,1);
 const correct=[...h.document.querySelectorAll('.exam-card .option')].find(label=>/Two/.test(label.textContent)).querySelector('input');
 correct.checked=true;correct.setAttribute('checked','');correct.dispatchEvent(new h.window.Event('change',{bubbles:true}));h.click('[data-exam-submit]');
 assert.match(h.document.querySelector('[data-exam-results]').textContent,/100 分/);
});

function reviewUI(h,marks){
 h.window.learningUI={isSaved:id=>marks.has(id),persistent:true,
 addReviews:ids=>{const changed=[...ids].filter(id=>!marks.has(id));changed.forEach(id=>marks.add(id));return {changed,persistent:true};},
 removeReviews:ids=>{const changed=[...ids].filter(id=>marks.has(id));changed.forEach(id=>marks.delete(id));return {changed,persistent:true};},
 addReview:id=>{marks.add(id);return {saved:true,persistent:true};}};
}
function toggleWrong(h,checked){const el=h.document.querySelector('[data-exam-mark-wrong]');el.checked=checked;el.dispatchEvent(new h.window.Event('change',{bubbles:true}));}
for(const course of ['os','algorithms'])test(course+' exam bulk wrong-review checkbox is opt-in and reversible, including last exam and self-assessment',()=>{
 const storage=new Map(),marks=new Set(['single','multi']),h=harness(course,fixture,storage);reviewUI(h,marks);
 h.click('#examMode');h.click('[data-exam-start]');answerCard(h,'單選測試',[1]);answerCard(h,'多選測試',[0]);answerCard(h,'填空測試',null,'alternative');h.click('[data-exam-submit]');
 assert(!h.document.querySelector('[data-exam-mark-wrong]').checked);assert.deepEqual([...marks],['single','multi']);
 toggleWrong(h,true);assert(marks.has('fill'));assert.equal(marks.size,3);
 toggleWrong(h,false);assert(!marks.has('fill'));assert(marks.has('multi'));assert(marks.has('single'));
 toggleWrong(h,true);h.click('[data-exam-reset]');h.click('[data-exam-last]');assert(h.document.querySelector('[data-exam-mark-wrong]').checked);
 const reload=harness(course,fixture,storage);reviewUI(reload,marks);reload.click('#examMode');reload.click('[data-exam-last]');
 assert(reload.document.querySelector('[data-exam-mark-wrong]').checked);toggleWrong(reload,false);assert(!marks.has('fill'));assert(marks.has('multi'));
 toggleWrong(reload,true);reload.click('[data-exam-self]');assert(!marks.has('fill'));assert(marks.has('multi'));assert(marks.has('single'));
 reload.click('[data-exam-reset]');reload.click('[data-exam-start]');reload.click('[data-exam-submit]');reload.click('[data-exam-submit]');assert(!reload.document.querySelector('[data-exam-mark-wrong]').checked);
});

for(const course of ['os','algorithms'])test(course+' exam language selection supports custom ratios, preserves source and blocks shortages',()=>{
 const entries=Array.from({length:20},(_,i)=>({id:'lang-'+i,unit:'單元',q:{stem:i<14?'中文題目 '+i:'English question '+i,options:['Yes','No'],answer:'A',answerProvided:true}}));
 const before=JSON.stringify(entries),h=harness(course,entries);
 h.click('#examMode');h.change('[data-exam-scope]','all');
 h.change('[data-exam-language]','zh');h.click('[data-exam-start]');assert.equal(h.document.querySelectorAll('.exam-card').length,14);assert([...h.document.querySelectorAll('.exam-card h3')].every(n=>n.textContent.includes('中文')));
 h.click('[data-exam-reset]');h.click('[data-exam-reset]');
 h.change('[data-exam-language]','en');h.click('[data-exam-start]');assert.equal(h.document.querySelectorAll('.exam-card').length,6);
 h.click('[data-exam-reset]');h.click('[data-exam-reset]');h.change('[data-exam-language]','ratio');h.change('[data-exam-ratio]','70');
 assert.equal(h.document.querySelector('[data-exam-start]').disabled,false);h.click('[data-exam-start]');
 const stems=[...h.document.querySelectorAll('.exam-card h3')].map(n=>n.textContent);assert.equal(stems.filter(s=>s.includes('中文')).length,14);assert.equal(stems.filter(s=>s.includes('English')).length,6);
 h.click('[data-exam-reset]');h.click('[data-exam-reset]');h.change('[data-exam-ratio]','90');assert(h.document.querySelector('[data-exam-start]').disabled);assert.match(h.document.querySelector('[data-exam-pool]').textContent,/數量不足/);
 for(const percent of ['101','-1','3.5','']){h.change('[data-exam-ratio]',percent);assert(h.document.querySelector('[data-exam-start]').disabled);}
 assert.equal(JSON.stringify(entries),before);
});

test('exam backup validates snapshots, merges by date and never owns imported review marks',()=>{
 const h=harness('os',fixture),marks=new Set();reviewUI(h,marks);h.click('#examMode');h.click('[data-exam-start]');h.click('[data-exam-submit]');h.click('[data-exam-submit]');toggleWrong(h,true);
 const backup=h.window.courseExam.exportBackup();assert(backup.last);assert.equal(backup.last.entries.length,3);
 const newer=JSON.parse(JSON.stringify(backup));newer.last.completedAt='2090-01-01T00:00:00Z';
 const prepared=h.window.courseExam.prepareBackup(newer);assert.equal(prepared.last.markWrong,false);assert.equal(prepared.last.addedWrongReviews.length,0);
 h.window.courseExam.applyBackup(prepared);assert.equal(h.window.courseExam.exportBackup().last.completedAt,newer.last.completedAt);
 const bad=JSON.parse(JSON.stringify(newer));bad.last.entries=[];assert.throws(()=>h.window.courseExam.prepareBackup(bad),/不正確/);
 h.click('[data-exam-reset]');h.click('[data-exam-start]');const draft=h.window.courseExam.exportBackup().draft;assert(draft.updatedAt);assert(draft.sessionId);
 assert(h.window.courseExam.prepareBackup({last:null,draft}).draft);
});

test('custom counts, all questions and topic/type selection survive a fresh page',()=>{
 const storage=new Map();
 const list=Array.from({length:36},(_,i)=>({id:'custom-'+i,unit:'測試單元',topicLabel:i<34?'排程':'同步',q:{stem:'題目 '+i,category:'其他',type:'單選題',answer:'A',options:['yes','no'],answerProvided:true}}));
 list.push({id:'fill',unit:'測試單元',topicLabel:'排程',q:{stem:'填空',answer:'yes',options:[],answerProvided:true}});
 const h=harness('os',list,storage);h.click('#examMode');h.change('[data-exam-scope]','all');
 h.change('[data-exam-topic]','排程');h.change('[data-exam-type]','單選題');h.change('[data-exam-size]','custom');
 h.change('[data-exam-custom-size]','0');assert(h.document.querySelector('[data-exam-start]').disabled);
 h.change('[data-exam-custom-size]','33');assert(!h.document.querySelector('[data-exam-start]').disabled);
 const reload=harness('os',list,storage);reload.click('#examMode');
 assert.equal(reload.document.querySelector('[data-exam-size]').value,'custom');
 assert.equal(reload.document.querySelector('[data-exam-topic]').value,'排程');
 assert.equal(reload.document.querySelector('[data-exam-type]').value,'單選題');
 assert.equal(reload.document.querySelector('[data-exam-custom-size]').value,'33');
 reload.click('[data-exam-start]');assert.equal(reload.document.querySelectorAll('.exam-card').length,33);
 reload.click('[data-exam-reset]');reload.click('[data-exam-reset]');
 reload.change('[data-exam-size]','all');reload.click('[data-exam-start]');
 assert.equal(reload.document.querySelectorAll('.exam-card').length,34);
 assert.equal(reload.window.courseExam.exportBackup().draft.entries.length,34);
});

test('navigation and flags restore with the draft and result analysis uses the last exam',()=>{
 const storage=new Map(),list=fixture.map((item,i)=>({...item,topicLabel:i===0?'CPU':'其他'}));
 const h=harness('os',list,storage);h.click('#examMode');h.click('[data-exam-start]');
 const idx=[...h.document.querySelectorAll('.exam-card')].findIndex(card=>card.dataset.examQuestionId==='single');
 h.click(`[data-exam-flag="${idx}"]`);
 assert.equal(h.document.querySelector(`[data-exam-jump="${idx}"]`).dataset.state,'flagged');
 answerCard(h,'單選測試',[1]);
 const reload=harness('os',list,storage);reload.click('#examMode');reload.click('[data-exam-resume]');
 assert.equal(reload.document.querySelector(`[data-exam-jump="${idx}"]`).dataset.state,'flagged');
 reload.click('[data-exam-next-flag]');reload.click(`[data-exam-jump="${idx}"]`);
 reload.click('[data-exam-submit]');reload.click('[data-exam-submit]');
 assert.equal(reload.document.querySelector(`[data-exam-jump="${idx}"]`).dataset.state,'right');
 assert.match(reload.document.querySelector('.exam-analysis').textContent,/依單元.*依主題.*依題型/s);
 assert.match(reload.document.querySelector('.exam-analysis').textContent,/CPU.*1／1.*100%/s);
 reload.change('[data-exam-result-filter]','flagged');
 assert.equal([...reload.document.querySelectorAll('.exam-card')].filter(card=>!card.hidden).length,1);
 reload.click('[data-exam-reset]');reload.click('[data-exam-last]');
 assert.equal(reload.window.courseExam.exportBackup().last.flags[0],idx);
});

test('optional countdown keeps an absolute deadline and submits a resumed expired exam',()=>{
 const storage=new Map(),h=harness('os',fixture,storage);h.click('#examMode');
 const check=h.document.querySelector('[data-exam-timed]');
 assert.ok(!check.checked);
 check.checked=true;check.dispatchEvent(new h.window.Event('change',{bubbles:true}));
 h.change('[data-exam-minutes]','0');assert(h.document.querySelector('[data-exam-start]').disabled);
 h.change('[data-exam-minutes]','1');h.click('[data-exam-start]');
 assert.match(h.document.querySelector('[data-exam-clock]').textContent,/剩餘 1:00/);
 answerCard(h,'單選測試',[1]);
 const expiredStorage=new Map(storage);
 const draft=JSON.parse(expiredStorage.get('course-exam-draft-v1:os'));
 assert.equal(draft.deadline-draft.startedAt,60000);
 draft.startedAt=Date.now()-61000;draft.deadline=Date.now()-1000;
 expiredStorage.set('course-exam-draft-v1:os',JSON.stringify(draft));
 h.click('[data-exam-reset]');h.click('[data-exam-reset]');
 const reload=harness('os',fixture,expiredStorage);reload.click('#examMode');reload.click('[data-exam-resume]');
 assert.match(reload.document.querySelector('[data-exam-results]').textContent,/33 分/);
 assert.match(reload.document.querySelector('[data-exam-notice]').textContent,/已自動交卷/);
 assert.equal(expiredStorage.has('course-exam-draft-v1:os'),false);
});

test('result details are collapsed and a compact slash answer uses two fields, including legacy snapshots',()=>{
 const entry={id:'stack',unit:'堆疊',q:{stem:'2 ____________ <- x 4 return ____________',answer:'S[top[S]]/S[top[S]+1]',options:[],answerProvided:true}};
 const storage=new Map(),h=harness('algorithms',[entry],storage);
 h.click('#examMode');h.click('[data-exam-start]');
 const fields=h.document.querySelectorAll('[data-fill-index]');assert.equal(fields.length,2);
 ['S[top[S]]','S[top[S]+1]'].forEach((value,i)=>{fields[i].value=value;fields[i].dispatchEvent(new h.window.Event('input',{bubbles:true}));});
 h.click('[data-exam-submit]');
 const result=h.document.querySelector('[data-exam-results]');
 assert.deepEqual([...result.children].map(node=>node.tagName),['H3','P','DETAILS']);
 assert.match(result.querySelector('h3').textContent,/100 分/);
 assert.equal(result.querySelector('details').hasAttribute('open'),false);
 assert.ok(result.querySelector('details [data-exam-result-filter]'));
 assert.ok(result.querySelector('details .exam-analysis'));
 const saved=JSON.parse(storage.get('course-exam-last-v1:algorithms'));
 saved.responses[0][1]={chosen:[],text:entry.q.answer,fields:[]};
 storage.set('course-exam-last-v1:algorithms',JSON.stringify(saved));
 const reload=harness('algorithms',[entry],storage);reload.click('#examMode');reload.click('[data-exam-last]');
 assert.deepEqual([...reload.document.querySelectorAll('[data-fill-index]')].map(field=>field.value),['S[top[S]]','S[top[S]+1]']);
 assert.equal(reload.document.querySelector('[data-exam-result-details]').hasAttribute('open'),false);
});
