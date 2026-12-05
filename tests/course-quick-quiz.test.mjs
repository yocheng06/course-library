import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const fixture=Array.from({length:24},(_,i)=>({id:'q'+i,unit:'測試單元',q:{stem:i<8?`已知 ${i+1} 個數值 2、3、4，請計算結果？`:`觀念題 ${i} 是什麼？`,type:'單選題',answer:'B',options:['A. 第一項','B. 第二項','C. 第三項'],answerProvided:true,explanation:'正確觀念說明。'}}));
function harness({storage=new Map(),start=100000,pool=fixture,course='algorithms'}={}){
 const {window,document}=parseHTML('<html><body><button id="practiceMode">遮答練習</button></body></html>');
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this.querySelector('option[selected]')?.value??this.querySelector('option')?.value??'';},set(v){for(const o of this.querySelectorAll('option'))o.toggleAttribute('selected',o.value===String(v));}});
 window.confirm=()=>true;window.HTMLElement.prototype.focus=function(){};window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','');};window.HTMLElement.prototype.close=function(){this.removeAttribute('open');};
 let now=start;class FakeDate extends Date{static now(){return now;}}
 window.setInterval=()=>1;window.clearInterval=()=>{};
 Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 const context=vm.createContext({window,document,Date:FakeDate,location:{search:''},URLSearchParams,requestAnimationFrame:f=>f(),console});
 for(const name of ['explanation-content','question-tools','choice-answers','practice-feedback','course-quick-quiz'])vm.runInContext(read('assets/'+name+'.js'),context);
 window.courseLearning={course,examEntries:()=>pool,examUnitLabel:()=>'測試單元'};
 vm.runInContext(read('assets/course-exam.js'),context);
 const api=window.courseExam.quickQuiz;
 const click=s=>{const el=document.querySelector(s);assert(el,s);el.dispatchEvent(new window.Event('click',{bubbles:true}));};
 const change=(s,v)=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new window.Event('change',{bubbles:true}));};
 return {window,document,api,storage,click,change,setTime:v=>now=v,advance:ms=>{now+=ms;api.tick();},now:()=>now};
}
function choose(h,correct=true){const st=h.api.getState(),q=st.entries[st.index].q,expected=(q.choiceKey||q.answer)[0].charCodeAt(0)-65,i=correct?expected:(expected+1)%3;const el=h.document.querySelector(`[data-quick-input] input[value="${i}"]`);el.checked=true;el.setAttribute('checked','');el.dispatchEvent(new h.window.Event('change',{bubbles:true}));h.click('[data-quick-next]');}
test('15 unique random questions start with non-calculations and reject insufficient pools',()=>{
 const h=harness();const a=h.window.courseQuickQuiz.select(fixture,()=>.1),b=h.window.courseQuickQuiz.select(fixture,()=>.8);assert.equal(a.entries.length,15);assert.equal(new Set(a.entries.map(e=>e.id)).size,15);assert(a.entries.slice(0,3).every(e=>!h.window.courseQuickQuiz.calculation(e.q)));assert.notDeepEqual(a.entries.map(e=>e.id),b.entries.map(e=>e.id));
 assert.match(h.window.courseQuickQuiz.select(fixture.slice(0,14)).message,/需要 15 題/);assert.match(h.window.courseQuickQuiz.select(fixture.slice(0,8).concat(fixture.slice(0,8).map(e=>({...e,id:'extra'+e.id})))).message,/非計算題不足/);
});
for(const seconds of [15,20,30])test(`independent ${seconds}s deadlines, lock timeout even if filled and no back navigation`,()=>{
 const h=harness();h.click('#examMode');h.change('[data-quick-seconds]',String(seconds));h.click('[data-quick-start]');let s=h.api.getState();assert.equal(s.seconds,seconds);assert.equal(s.deadline-h.now(),seconds*1000);assert.equal(s.entries.length,15);assert.equal(h.document.querySelectorAll('[data-exam-jump]').length,0);assert.equal(h.document.querySelectorAll('[data-quick-panel] .exam-card').length,1);
 const input=h.document.querySelector('[data-quick-input] input');input.checked=true;input.setAttribute('checked','');input.dispatchEvent(new h.window.Event('change',{bubbles:true}));h.advance(seconds*1000+5000);s=h.api.getState();assert.equal(s.records.length,1);assert.equal(s.records[0].reason,'timeout');assert.equal(s.records[0].correct,false);assert.equal(s.records[0].elapsed,seconds);assert.equal(s.deadline-h.now(),seconds*1000);assert.equal(s.index,1);assert.equal(h.document.querySelectorAll('[data-quick-panel] .exam-card').length,1);
});
test('fourth error immediately fails, counts only attempted questions and hides unseen answers',()=>{
 const h=harness();h.click('#examMode');h.click('[data-quick-start]');const st=h.api.getState();assert(st.entries.every(e=>e.q.optionOrder?.length===3));assert.equal(h.document.querySelectorAll('[data-quick-unknown]').length,0);assert(!h.api.settings.textContent.includes('前 3 題非計算暖身'));
 h.advance(1250);choose(h,true);assert.equal(st.records[0].reason,'correct');assert.equal(st.records[0].elapsed,1.25);
 choose(h,false);choose(h,false);h.advance(15000);assert.equal(st.complete,false);assert.equal(st.records.filter(r=>!r.correct).length,3);choose(h,false);
 assert.equal(st.complete,true);assert.equal(st.index,5);assert.match(h.api.panel.textContent,/挑戰失敗 · 未通過/);assert.match(h.api.panel.textContent,/答錯 4 題/);assert.match(h.api.panel.textContent,/尚餘 10 題未出題/);assert.match(h.api.panel.textContent,/超時 1 題/);assert.match(h.api.panel.textContent,/已作答但答錯 3 題/);assert.equal(h.api.panel.querySelectorAll('[data-quick-result]').length,5);assert.equal(h.api.panel.querySelectorAll('[data-quick-result]:not([hidden])').length,4);assert.equal(h.api.panel.querySelectorAll('[data-quick-clock]').length,0);
 h.advance(60000);assert.equal(st.records.length,5);h.click('[data-quick-back]');h.click('[data-quick-last]');assert.match(h.api.panel.textContent,/未通過/);
 const re=harness({storage:h.storage});re.click('#examMode');re.click('[data-quick-last]');assert.match(re.api.panel.textContent,/尚餘 10 題未出題/);
});
test('fifteen answered with at most three errors passes, including an error on the last question',()=>{
 const h=harness();h.click('#examMode');h.click('[data-quick-start]');for(let i=0;i<15;i++)choose(h,![0,6,14].includes(i));assert(h.api.getState().complete);assert.equal(h.api.getState().records.length,15);assert.match(h.api.panel.textContent,/挑戰完成 · 通過/);assert.match(h.api.panel.textContent,/答對 12 題 · 答錯 3 題/);
});
test('four timeouts also ends the challenge and no further question starts',()=>{
 const h=harness();h.click('#examMode');h.click('[data-quick-start]');for(let i=0;i<4;i++)h.advance(15000);assert.equal(h.api.getState().index,4);assert(h.api.getState().complete);assert.match(h.api.panel.textContent,/超時 4 題/);assert.match(h.api.panel.textContent,/尚餘 11 題未出題/);
});
test('reloading preserves deadline, shuffled options and response; closed dialog never starts unseen next question',()=>{
 const storage=new Map(),h=harness({storage});h.click('#examMode');h.click('[data-quick-start]');const original=JSON.stringify(h.api.getState().entries),deadline=h.api.getState().deadline;h.advance(5000);
 const el=h.document.querySelector('[data-quick-input] input');el.checked=true;el.setAttribute('checked','');el.dispatchEvent(new h.window.Event('change',{bubbles:true}));
 const re=harness({storage,start:h.now()});re.click('#examMode');re.click('[data-quick-resume]');assert.equal(re.api.getState().deadline,deadline);assert.equal(JSON.stringify(re.api.getState().entries),original);assert.equal([...re.document.querySelectorAll('[data-quick-input] input')].filter(el=>el.checked).length,1);
 re.click('[data-exam-close]');re.advance(20000);assert.equal(re.api.getState().index,1);assert.equal(re.api.getState().started,0);re.advance(60000);assert.equal(re.api.getState().index,1);re.click('#examMode');assert.equal(re.api.getState().deadline-re.now(),15000);
});
test('empty submit is not scored, deadline boundary wins over late clicks, duplicate tab cannot overwrite progress',()=>{
 const storage=new Map(),a=harness({storage});a.click('#examMode');a.click('[data-quick-start]');a.click('[data-quick-next]');assert.equal(a.api.getState().index,0);assert.match(a.api.panel.textContent,/請先作答/);
 const b=harness({storage});b.click('#examMode');b.click('[data-quick-resume]');choose(a,false);b.click('[data-quick-next]');assert.match(b.api.panel.textContent,/其他分頁已更新/);assert.equal(JSON.parse(storage.get('course-quick-quiz-v1:algorithms')).records.length,1);
 a.setTime(a.api.getState().deadline);a.click('[data-quick-next]');assert.equal(a.api.getState().records[1].reason,'timeout');
});
test('unsafe positional choices are excluded and shortage explains how to proceed',()=>{
 const unsafe=fixture.map(e=>({...e,q:{...e.q,options:['A. 以上皆是','B. 其他'],answer:'A'}}));const h=harness({pool:unsafe});h.click('#examMode');h.click('[data-quick-start]');assert.match(h.document.querySelector('[data-quick-message]').textContent,/只有 0 題/);assert.equal(h.api.getState(),null);
});
test('multi-choice requires every correct option and multi-blank answers preserve each field',()=>{
 const pool=Array.from({length:20},(_,i)=>({id:'fill'+i,unit:'練習',q:{stem:`第 ${i} 題 ____________ 與 ____________ （依序填兩格）`,answer:'one/two',options:[],type:'填空題',answerProvided:true,explanation:'兩格依序。'}}));
 const h=harness({pool});h.click('#examMode');h.click('[data-quick-start]');const fields=[...h.document.querySelectorAll('[data-quick-input] [data-fill-index]')];assert.equal(fields.length,2);fields[0].value='one';fields[1].value='two';fields[1].dispatchEvent(new h.window.Event('input',{bubbles:true}));h.click('[data-quick-next]');assert.equal(h.api.getState().records[0].correct,true);assert.deepEqual([...h.api.getState().records[0].response.fields],['one','two']);
 const multi=fixture.map(e=>({...e,q:{...e.q,type:'多選題',answer:'A、C'}})),m=harness({pool:multi});m.click('#examMode');m.click('[data-quick-start]');const q=m.api.getState().entries[0].q,correct=q.choiceKey.split('').map(c=>c.charCodeAt(0)-65);
 for(const n of correct){const el=m.document.querySelector(`[data-quick-input] input[value="${n}"]`);el.checked=true;el.setAttribute('checked','');el.dispatchEvent(new m.window.Event('change',{bubbles:true}));}m.click('[data-quick-next]');assert.equal(m.api.getState().records[0].correct,true);
});
test('both course pages load quick training before ordinary exams; OS uses its own saved record',()=>{
 for(const course of ['os','algorithms']){const html=read(course+'.html');assert(html.includes('course-quick-quiz.css'));assert(html.indexOf('course-quick-quiz.js')<html.indexOf('course-exam.js'));}
 const h=harness({course:'os'});h.click('#examMode');h.click('[data-quick-start]');assert.equal(h.api.getState().entries.length,15);assert.equal(h.api.getState().course,'os');assert(h.storage.has('course-quick-quiz-v1:os'));assert(!h.storage.has('course-exam-draft-v1:os'));
});



