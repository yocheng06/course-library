import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {randomUUID} from 'node:crypto';
import {activityField,startVisitorActivity} from '../assets/visitor-activity.mjs';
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
  assert.equal(activityField(h.document.querySelector('[data-choice]')).field,'choice');
 }finally{h.collector.stop();}
});

test('no notice or content capture remains, including previously opted-in browsers',async()=>{
 const h=harness(true);try{
  await settle();assert.equal(h.document.querySelector('[data-activity-notice]'),null);
  for(const selector of ['#search','[data-draft]','[name=explanation]']){
   const field=h.document.querySelector(selector);
   Object.defineProperty(field,'value',{get(){throw Error('must not read input values')},configurable:true});
   h.collector.capture(field);await h.collector.flush();
   assert.equal(h.sent.at(-1).contentAllowed,false);assert.equal(h.sent.at(-1).events[0].value,'');
  }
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

test('long input contents are never included in activity snapshots',async()=>{
 const h=harness(true);try{
  await settle();const search=h.document.querySelector('#search');search.value='x'.repeat(17000);h.collector.capture(search);await h.collector.flush();
  const row=h.sent.at(-1).events[0];assert.equal(row.value,'');assert.equal(row.truncated,false);
 }finally{h.collector.stop();}
});

test('timeline escapes input text, distinguishes action-only events and labels foreground estimates',()=>{
 const html=visitorActivityMarkup({kind:'edit',path:'/review',field:'explanation',question:'q1',value:'<img src=x onerror=evil()>',content_allowed:1,event_at:Date.now()});
 assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
 assert.match(visitorActivityMarkup({kind:'search',path:'/course-library/os.html',content_allowed:0,event_at:Date.now()}),/只記錄操作/);
 assert.match(visitorActivityMarkup({kind:'page',path:'/course-library/os.html',seconds:20,load_ms:100,event_at:Date.now()}),/前景停留約 20 秒/);
});
