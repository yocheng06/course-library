import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {randomUUID} from 'node:crypto';
import {activityField,activityValue,startVisitorActivity} from '../assets/visitor-activity.mjs';
import {visitorActivityMarkup} from '../assets/visitor-access.mjs';

function harness(allow=false){
 const {document,window:dom}=parseHTML('<html><body><input id="search"><form><input type="password" id="password" value="NEVER"><input autocomplete="one-time-code" id="otp"><textarea id="random">PRIVATE</textarea></form><article data-id="q1"><textarea data-draft="q1"></textarea><label><input type="checkbox" data-choice="q1" data-index="0">選項內容</label></article><form id="managedQuestionForm" data-activity-question="q2"><textarea name="explanation"></textarea><input name="secret" value="SECRET"></form></body></html>');
 let clock=0,visibility='visible';Object.defineProperty(document,'visibilityState',{get:()=>visibility});
 const timers=new Map(),store=new Map(allow?[['course-library.activity-content.v1','yes']]:[]),sent=[];
 const win=new EventTarget();Object.assign(win,{crypto:{randomUUID},location:{pathname:'/course-library/os.html'},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},performance:{now:()=>clock,getEntriesByType:()=>[{loadEventEnd:250}]},setInterval:(fn,ms)=>{timers.set(fn,ms);return fn},clearInterval:id=>timers.delete(id)});
 const collector=startVisitorActivity({win,doc:document,send:async body=>{sent.push(structuredClone(body));return {ok:true}}});
 return {document,win,sent,collector,timers,event:(el,type)=>el.dispatchEvent(new dom.Event(type,{bubbles:true})),clock:value=>clock=value,visibility:value=>visibility=value};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('only approved search, answer and question-edit fields can supply content',()=>{
 const h=harness();try{
  for(const selector of ['#password','#otp','#random','[name=secret]'])assert.equal(activityField(h.document.querySelector(selector)),null,selector);
  assert.equal(activityField(h.document.querySelector('#search')).scope,'search');
  assert.equal(activityField(h.document.querySelector('[data-draft]')).question,'q1');
  assert.equal(activityField(h.document.querySelector('[name=explanation]')).question,'q2');
  assert.match(activityValue(h.document.querySelector('[data-choice]')),/已取消.*選項內容/);
 }finally{h.collector.stop();}
});

test('content defaults off, explicit opt-in includes unsent drafts, revoking strips queued text',async()=>{
 const h=harness();try{
  await settle();const search=h.document.querySelector('#search');search.value='not sent';h.collector.capture(search);await h.collector.flush();
  assert.equal(h.sent.at(-1).events[0].value,'');assert.equal(h.sent.at(-1).contentAllowed,false);
  const toggle=h.document.querySelector('[data-activity-content]');toggle.checked=true;h.event(toggle,'change');
  search.value='未送出的搜尋';h.collector.capture(search);await h.collector.flush();assert.equal(h.sent.at(-1).events[0].value,'未送出的搜尋');
  const answer=h.document.querySelector('[data-draft]');answer.value='尚未交卷答案';h.event(answer,'input');
  h.clock(2000);for(const [fn,ms] of h.timers)if(ms===1000)fn();await h.collector.flush();assert.equal(h.sent.at(-1).events[0].value,'尚未交卷答案');
  const edit=h.document.querySelector('[name=explanation]');edit.value='尚未儲存解析';h.collector.capture(edit);
  toggle.checked=false;h.event(toggle,'change');await h.collector.flush();assert.equal(h.sent.at(-1).events[0].value,'');
  assert.doesNotMatch(JSON.stringify(h.sent),/NEVER|SECRET|PRIVATE/);
 }finally{h.collector.stop();}
});

test('dwell excludes background time and copy/paste never reads clipboard payloads',async()=>{
 const h=harness(true);try{
  await settle();const field=h.document.querySelector('[data-draft]');
  h.event(field,'paste');await h.collector.flush();assert.equal(h.sent.at(-1).events[0].kind,'paste');assert.equal(h.sent.at(-1).events[0].value,'');
  h.clock(10000);h.visibility('hidden');h.event(h.document,'visibilitychange');await settle();assert.equal(h.sent.at(-1).events.find(e=>e.kind==='page').seconds,10);
  h.clock(100000);for(const [fn,ms] of h.timers)if(ms===60000)fn();await settle();assert.equal(h.sent.at(-1).events.find(e=>e.kind==='page').seconds,10);
  h.visibility('visible');h.event(h.document,'visibilitychange');h.clock(105000);h.win.dispatchEvent(new Event('pagehide'));await settle();assert.equal(h.sent.at(-1).events.find(e=>e.kind==='page').seconds,15);
 }finally{h.collector.stop();}
});

test('long field snapshots are bounded and explicitly marked truncated',async()=>{
 const h=harness(true);try{
  await settle();const search=h.document.querySelector('#search');search.value='x'.repeat(17000);h.collector.capture(search);await h.collector.flush();
  const row=h.sent.at(-1).events[0];assert.equal(row.value.length,16000);assert.equal(row.truncated,true);
 }finally{h.collector.stop();}
});

test('timeline escapes input text, distinguishes action-only events and labels foreground estimates',()=>{
 const html=visitorActivityMarkup({kind:'edit',path:'/review',field:'explanation',question:'q1',value:'<img src=x onerror=evil()>',content_allowed:1,event_at:Date.now()});
 assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
 assert.match(visitorActivityMarkup({kind:'search',path:'/course-library/os.html',content_allowed:0,event_at:Date.now()}),/只記錄操作/);
 assert.match(visitorActivityMarkup({kind:'page',path:'/course-library/os.html',seconds:20,load_ms:100,event_at:Date.now()}),/前景停留約 20 秒/);
});
