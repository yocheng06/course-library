const consentKey='course-library.activity-content.v1';
const editFields=new Set(['category','type','stem','options','option','translation','optionTranslations','optionTranslation','answer','explanation','note','questionNote','editNote','answerProvided']);
const clampText=(value,max=16000)=>String(value??'').slice(0,max);

// Explicit selectors only. Never read arbitrary forms, credentials, file inputs or clipboard payloads.
export function activityField(element) {
  if (!element?.matches?.('input,textarea,select') || element.disabled || element.closest('[hidden],[data-private],[data-activity-private]') ||
      /^(password|file|hidden)$/i.test(element.type||'') || /password|otp|one-time|backup|recovery|token|secret/i.test([element.name,element.id,element.autocomplete].join(' '))) return null;
  const editor=element.closest('.correction-dialog [data-edit-fields],#managedQuestionForm,[data-editor] [data-edit]');
  if (editor && editFields.has(element.name)) return {scope:'edit',field:element.name,question:editor.closest('[data-activity-question]')?.dataset.activityQuestion||''};
  if (element.matches('#search,#libraryQuery,[data-search] [name=q]')) return {scope:'search',field:'query',question:''};
  const card=element.closest('article[data-id],[data-exam-card]');
  if (card && element.matches('[data-draft],[data-fill-index],[data-choice],[data-exam-index]')) {
    return {scope:'answer',field:element.matches('[type=checkbox],[type=radio]')?'choice':'answer',question:card.dataset.examQuestionId||card.dataset.id||'',part:element.dataset.fillIndex||''};
  }
  return null;
}

export function activityValue(element) {
  if (element.matches('[type=checkbox],[type=radio]')) return `${element.checked?'已選取':'已取消'}：${element.closest('label')?.textContent.trim()||element.value}`;
  return String(element.value??'');
}

export function startVisitorActivity({win=window,doc=document,send=body=>fetch('/api/visitor-activity',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true})}={}) {
  if (doc.querySelector('[data-activity-notice]')) return;
  let contentAllowed=false;
  try {contentAllowed=win.localStorage.getItem(consentKey)==='yes';} catch {}
  const notice=doc.createElement('details');notice.className='visitor-activity-notice';notice.dataset.activityNotice='';
  notice.innerHTML='<summary>本站操作紀錄與內容分享設定</summary><p>本站會記錄頁面、前景停留時間與搜尋、作答、編輯、複製及貼上操作，供站主管理，保留 30 天。啟用下方選項後，會另外保存搜尋、作答及題目編輯內容，包含尚未送出的文字；每筆最多 16,000 字。密碼、驗證碼、備援碼與選取檔案的內容不收集，也不直接讀取剪貼簿。</p><label><input type="checkbox" data-activity-content>允許記錄本站搜尋、作答及題目編輯內容（含未送出）</label><p>貼到上述欄位的文字會依此開關保存。可隨時取消，取消後停止保存後續內容；既有紀錄仍於期限內保留。未啟用時只保存操作，不保存輸入文字。</p>';
  let noticeSeen=false;try{noticeSeen=win.localStorage.getItem('course-library.activity-notice.v1')==='seen';}catch{}
  if (!noticeSeen) notice.open=true;
  doc.body.prepend(notice);
  const consent=notice.querySelector('[data-activity-content]');consent.checked=contentAllowed;
  const listeners=[],pending=new Map(),drafts=new Map(),lastValues=new Map();
  const listen=(target,type,handler)=>{target.addEventListener(type,handler);listeners.push(()=>target.removeEventListener(type,handler));};
  const now=()=>win.performance?.now?.()??Date.now();
  const pageLoad=()=>win.performance?.getEntriesByType?.('navigation')?.[0]?.loadEventEnd||0;
  const path=win.location.pathname;
  let seconds=0,activeSince=doc.visibilityState==='hidden'?null:now(),pageId=win.crypto.randomUUID(),entered=Date.now(),sending=false,destroyed=false;
  const unit=()=>clampText(win.courseLearning?.examUnitLabel?.()||win.courseLearning?.examUnitId?.()||doc.querySelector('.course-menu [aria-current="page"] strong')?.textContent||'',100);
  let pageUnit=unit();
  function event(kind,extra={}) {return {id:win.crypto.randomUUID(),kind,path,scope:'page',field:'',question:'',unit:unit(),value:'',seconds:0,loadMs:0,at:Date.now(),...extra};}
  function queue(kind,extra={},key) {const row=event(kind,extra);pending.set(key||row.id,row);if(pending.size>40)pending.delete(pending.keys().next().value);}
  function pageSnapshot(){
    const elapsed=seconds+(activeSince===null?0:(now()-activeSince)/1000);
    pending.set(pageId,event('page',{id:pageId,at:entered,unit:pageUnit,seconds:Math.min(86400,Math.max(0,elapsed)),loadMs:Math.min(600000,Math.max(0,pageLoad()))}));
  }
  async function flush() {
    if (sending||destroyed||!pending.size) return;
    const batch=[];let size=0;
    for (const [key,row] of pending) {const bytes=new TextEncoder().encode(JSON.stringify(row)).length;if(batch.length===8||size+bytes>56000)break;batch.push([key,row]);size+=bytes;}
    if(!batch.length)return;
    const allow=contentAllowed;
    const rows=batch.map(([,row])=>({...row,value:allow?row.value:'',truncated:allow&&row.truncated===true}));
    sending=true;
    try {const result=await send({contentAllowed:allow,events:rows});if(result?.ok)for(const [key,row] of batch)if(pending.get(key)===row)pending.delete(key);}catch{}finally{sending=false;}
  }
  function capture(element,kind) {
    const field=activityField(element);if(!field)return;
    const key=field.scope+':'+field.question+':'+field.field+':'+(field.part||'')+':'+(element.dataset.originalIndex||element.dataset.index||element.dataset.choice||'');
    const value=activityValue(element),signature=value;
    if(lastValues.get(key)===signature&&kind!=='search'&&kind!=='submit')return;
    lastValues.set(key,signature);
    if(lastValues.size>200)lastValues.delete(lastValues.keys().next().value);
    queue(kind||field.scope,{...field,value:contentAllowed?clampText(value):'',truncated:contentAllowed&&value.length>16000},key);
  }
  function settleDrafts(){for(const [element] of drafts){capture(element);drafts.delete(element);}}
  listen(notice,'toggle',()=>{if(!notice.open)try{win.localStorage.setItem('course-library.activity-notice.v1','seen');}catch{}});
  listen(consent,'change',()=>{contentAllowed=consent.checked;try{win.localStorage.setItem(consentKey,contentAllowed?'yes':'no');}catch{}lastValues.clear();drafts.clear();if(!contentAllowed)for(const row of pending.values()){row.value='';row.truncated=false;}});
  listen(doc,'input',e=>{if(e.isComposing||!activityField(e.target))return;drafts.set(e.target,now());});
  listen(doc,'change',e=>{if(activityField(e.target)){drafts.delete(e.target);capture(e.target);}});
  listen(doc,'focusout',e=>{if(activityField(e.target)){drafts.delete(e.target);capture(e.target);}});
  listen(doc,'submit',e=>{for(const field of e.target.querySelectorAll('input,textarea,select'))if(activityField(field)){drafts.delete(field);capture(field,'submit');}});
  for(const kind of ['copy','paste'])listen(doc,kind,e=>{
    const element=kind==='paste'?e.target:win.getSelection?.()?.anchorNode?.parentElement;
    const field=activityField(element),card=element?.closest?.('article[data-id],[data-exam-card]');
    if(field||card)queue(kind,{scope:field?.scope||'answer',field:field?.field||'',question:field?.question||card?.dataset.examQuestionId||card?.dataset.id||''});
  });
  listen(doc,'click',e=>{
    if(e.target.closest?.('[data-unit],[data-lesson]'))Promise.resolve().then(()=>{
      const next=unit();if(next===pageUnit)return;settleDrafts();pageSnapshot();pageUnit=next;pageId=win.crypto.randomUUID();entered=Date.now();seconds=0;activeSince=doc.visibilityState==='hidden'?null:now();pageSnapshot();void flush();
    });
    const button=e.target.closest?.('button');if(!button)return;
    if(/複製/.test(button.textContent))queue('copy');
    if(button.matches('[data-exam-submit]')){settleDrafts();queue('submit',{scope:'answer'});}
    if(button.matches('[data-correction]')){const dialog=doc.querySelector('.correction-dialog');if(dialog)dialog.dataset.activityQuestion=button.dataset.correction;}
  });
  const leave=()=>{settleDrafts();if(activeSince!==null){seconds+=(now()-activeSince)/1000;activeSince=null;}pageSnapshot();void flush();};
  listen(doc,'visibilitychange',()=>{if(doc.visibilityState==='hidden')leave();else if(activeSince===null)activeSince=now();});
  listen(win,'pagehide',leave);
  listen(win,'pageshow',()=>{if(doc.visibilityState!=='hidden'&&activeSince===null)activeSince=now();});
  const draftTimer=win.setInterval(()=>{for(const [field,time] of drafts)if(now()-time>=1500){capture(field);drafts.delete(field);}},1000);
  const sendTimer=win.setInterval(()=>{void flush();},15000);
  const pageTimer=win.setInterval(()=>{if(doc.visibilityState!=='hidden'){pageSnapshot();void flush();}},60000);
  pageSnapshot();void flush();
  return {flush,notice,stop(){destroyed=true;win.clearInterval(draftTimer);win.clearInterval(sendTimer);win.clearInterval(pageTimer);listeners.forEach(fn=>fn());notice.remove();},capture};
}

if(typeof window!=='undefined'&&typeof document!=='undefined'&&!globalThis.__visitorActivityTest) {
  const run=()=>startVisitorActivity();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
}
