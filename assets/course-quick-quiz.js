/* Sequential timed training, separate from ordinary exam drafts. */
(() => {
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const stem=q=>String(q.stem?.trim()?q.stem:q.q??''),opts=q=>q.options??q.opts??[],answer=q=>q.answer??q.a??'';
 function calculation(q){
  const s=stem(q);
  return Boolean(window.courseHashProbing?.parse?.(q)||window.courseAssemblyLine?.parse?.(q)||window.courseMatrixChain?.parse?.(q)||window.courseLCS?.parse?.(q)||window.courseKnapsack?.parse?.(q))||
   /(?:請計算|求出|計算下列|計算結果|逐步|插入.*(?:鍵值|雜湊)|(?:鍵值|keys?).*\d.*(?:插入|insert)|已知.*\d.*(?:求|多少|最少|計算)|陣列.*\[\s*\d|到達時間.*\d|處理時間.*\d|\d\s*(?:KB|MB|GB|公斤).*\d|calculate|compute the|how many.*(?:comparisons|page faults)|given.*\d.*(?:find|minimum|time))/i.test(s)||
   /(?:裝配線|矩陣相乘|最長共同子序列|背包|Build.Max.Heap|頁面置換|page replacement|排程|scheduling)/i.test(s)&&/\d.*\d.*\d/s.test(s);
 }
 function difficulty(entry){const q=entry.q;return (calculation(q)?1000:0)+(opts(q).length?(window.courseQuestionTools.answerType(q)==='多選題'?120:0):180)+Math.min(500,stem(q).length)+opts(q).join('').length/5;}
 function select(pool,random=Math.random){
  const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  const unique=shuffle([...new Map(pool.map(e=>[e.id,e])).values()]),basic=unique.filter(e=>!calculation(e.q));
  if(unique.length<15||basic.length<3)return {entries:[],message:unique.length<15?`目前條件只有 ${unique.length} 題可用，小考需要 15 題；請放寬範圍或篩選。`:'目前非計算題不足 3 題，無法安排暖身；請放寬範圍或篩選。'};
  const first=basic.slice(0,3),used=new Set(first.map(e=>e.id));
  // Random within the pool, then stable ordering by estimated complexity.
  return {entries:[...first,...unique.filter(e=>!used.has(e.id)).slice(0,12)].sort((a,b)=>Number(calculation(a.q))-Number(calculation(b.q))||difficulty(a)-difficulty(b)),message:''};
 }
 function install({dialog,getPlan}){
  const tools=window.courseQuestionTools,practice=window.coursePractice,config=window.courseLearning;
  const find=s=>dialog.querySelector(s),setup=find('[data-exam-setup]'),body=find('.exam-body'),title=find('#examTitle');
  const settings=document.createElement('section');settings.className='quick-settings';settings.innerHTML=`<h3>小考模式</h3><p>15 題挑戰 · 累計錯 4 題即未通過並結束。</p><label>訓練難度<select data-quick-seconds aria-label="小考每題秒數"><option value="30">入門 · 每題 30 秒</option><option value="20">進階 · 每題 20 秒</option><option value="15" selected>挑戰 · 每題 15 秒</option></select></label><div class="exam-start-actions"><button type="button" class="reveal" data-quick-start>開始 15 題小考</button><button type="button" class="plain" data-quick-resume hidden>繼續未完成小考</button><button type="button" class="plain" data-quick-last hidden>上次小考結果</button></div><p data-quick-message role="status"></p><details><summary>抽題與計時方式</summary><p>沿用上方測驗範圍、語言、主題與題型，不沿用題數及整場限時。難度依題型、題幹長度及計算特徵估計，並非實測難度。選項每場隨機排列；引用其他選項位置、無法安全重排或資料不完整的題目不納入。計時不因關閉視窗或重新整理而重設；關閉或切換分頁後，當前題仍會到期，下一題等回來才開始。</p><p>紀錄僅保存在此瀏覽器，與一般測驗分開；輸入文字不會因小考模式新增上傳。</p></details>`;
  setup.append(settings);
  const panel=document.createElement('section');panel.className='quick-panel';panel.hidden=true;panel.setAttribute('data-quick-panel','');body.append(panel);
  const storeKey='course-quick-quiz-v1:'+config.course,lastKey=storeKey+':last',settingKey=storeKey+':seconds';
  let state=null,last=null,timer=null,autoAdvance=null,blocked=false;
  const clock=()=>Date.now(),visible=()=>dialog.hasAttribute('open')&&!document.hidden;
  const secondsControl=settings.querySelector('[data-quick-seconds]'),message=settings.querySelector('[data-quick-message]');
  const validResponse=r=>r&&Array.isArray(r.chosen)&&r.chosen.every(n=>Number.isInteger(n)&&n>=0&&n<8)&&typeof r.text==='string'&&Array.isArray(r.fields)&&r.fields.every(s=>typeof s==='string');
  function valid(s){
   return s?.version===1&&s.course===config.course&&typeof s.session==='string'&&[15,20,30].includes(s.seconds)&&Array.isArray(s.entries)&&s.entries.length===15&&s.entries.every(e=>typeof e?.id==='string'&&e.q&&typeof answer(e.q)==='string'&&typeof stem(e.q)==='string'&&Array.isArray(opts(e.q)))&&Array.isArray(s.records)&&s.records.length<=15&&s.records.every((r,i)=>r?.index===i&&typeof r.correct==='boolean'&&Number.isFinite(r.elapsed)&&r.elapsed>=0&&r.elapsed<=s.seconds&&['timeout','unknown','wrong','correct'].includes(r.reason)&&validResponse(r.response))&&validResponse(s.response)&&s.index===s.records.length&&Number.isSafeInteger(s.started)&&s.started>=0&&Number.isSafeInteger(s.deadline)&&s.deadline>=0&&(s.started===0?s.deadline===0:s.deadline===s.started+s.seconds*1000)&&s.complete===(s.index===15||(s.errorLimit===4&&s.records.filter(r=>!r.correct).length>=4))&&typeof s.label==='string';
  }
  try{
   const old=JSON.parse(window.localStorage.getItem(lastKey)||'null');if(valid(old)&&old.complete)last=old;
   const saved=JSON.parse(window.localStorage.getItem(storeKey)||'null');
   if(valid(saved)&&!saved.complete){
    saved.errorLimit=4;
    if(saved.records.filter(r=>!r.correct).length>=4){saved.complete=true;saved.started=0;saved.deadline=0;saved.completedAt=new Date(clock()).toISOString();last=saved;window.localStorage.setItem(lastKey,JSON.stringify(saved));window.localStorage.removeItem(storeKey);}
    else state=saved;
   }
   const pref=Number(window.localStorage.getItem(settingKey));if([15,20,30].includes(pref))secondsControl.value=String(pref);
  }catch{}
  function availability(){settings.querySelector('[data-quick-resume]').hidden=!state||state.complete;settings.querySelector('[data-quick-last]').hidden=!last;}
  function save(){
   try{
    const current=JSON.parse(window.localStorage.getItem(storeKey)||'null');
    if(current?.session&&current.session!==state.session){blocked=true;stop();message.textContent='另一分頁已開始不同小考；本頁不覆蓋其紀錄。';return false;}
    window.localStorage.setItem(storeKey,JSON.stringify(state));return true;
   }catch{message.textContent='此瀏覽器無法保存小考紀錄，請勿重新整理或關閉頁面。';return true;}
  }
  function stop(){if(timer!==null)window.clearInterval?.(timer);if(autoAdvance!==null)window.clearTimeout?.(autoAdvance);timer=null;autoAdvance=null;}
  function currentSession(){
   try{const current=JSON.parse(window.localStorage.getItem(storeKey)||'null');if(current&&(current.session!==state.session||current.index!==state.index)){blocked=true;stop();panel.innerHTML='<p role="alert">其他分頁已更新小考，本頁已停止計時與作答，避免覆蓋。請回到正在作答的分頁。</p>';return false;}}catch{}
   return !blocked;
  }
  function mode(on){panel.hidden=!on;setup.hidden=on;dialog.classList.toggle('quick-mode',on);find('[data-exam-session]').hidden=true;find('.exam-footer').hidden=true;find('[data-exam-nav-panel]').hidden=true;const unit=String(state?.label||'').match(/\bL\d+\s*[^·]*/i)?.[0]?.trim();title.textContent=on?`${unit?unit+' ':''}限時小考模擬`:'單元測驗';}
  function beginQuestion(){if(state.complete||state.started)return;if(!visible())return;state.started=clock();state.deadline=state.started+state.seconds*1000;state.response={chosen:[],text:'',fields:[]};save();}
  function draw(){
   mode(true);if(state.complete){result();return;}
   beginQuestion();const e=state.entries[state.index],q=e.q,multiple=tools.answerType(q)==='多選題';
   const single=!multiple&&opts(q).length>0;
   const inputs=opts(q).length?`<div class="options">${opts(q).map((o,i)=>`<label class="option"><input type="${multiple?'checkbox':'radio'}" name="quick-choice" value="${i}"><span>${esc(o)}${q.optionTranslations?.[i]?`<small>${esc(q.optionTranslations[i])}</small>`:''}</span></label>`).join('')}</div>`:practice.entryMarkup(q,e.id,'',{className:'',icon:''});
   const left=state.started?Math.max(0,Math.ceil((state.deadline-clock())/1000)):state.seconds;
   panel.innerHTML=`<div class="quick-status"><span>第 ${state.index+1}／15 題</span><strong data-quick-clock role="timer" aria-label="本題剩餘秒數">${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}</strong></div><div class="quick-timebar" role="progressbar" aria-label="本題剩餘時間" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><span data-quick-timebar></span></div><article class="exam-card"><h3 tabindex="-1">${esc(stem(q))}</h3>${q.translation?`<p class="quick-translation">${esc(q.translation)}</p>`:''}${tools.questionImagesMarkup(q)}<div data-quick-input>${inputs}</div></article><p class="quick-no-answer">作答期間不顯示正解；單選題作答後自動換題，多選與填空請按「完成作答」，超時會鎖定並算錯。</p><p data-quick-hint role="status"></p><div class="quick-actions"><button type="button" class="reveal" data-quick-next ${single?'hidden':''}>${state.index===14?'確認作答並交卷':'完成作答，下一題'}</button></div>`;
   const response=state.response??{chosen:[],text:'',fields:[]};panel.querySelectorAll('input[type="radio"],input[type="checkbox"]').forEach(el=>{el.checked=response.chosen?.includes(Number(el.value))??false;});
   panel.querySelectorAll('[data-fill-index]').forEach((el,i)=>el.value=response.fields?.[i]??'');const draft=panel.querySelector('[data-draft]');if(draft)draft.value=response.text??'';
   body.scrollTop=0;panel.querySelector('h3')?.focus();tick();
  }
  function readResponse(){const fields=[...panel.querySelectorAll('[data-fill-index]')].map(el=>el.value);return {chosen:[...panel.querySelectorAll('input:checked')].map(el=>Number(el.value)),text:fields.length?fields.join(' / '):panel.querySelector('textarea')?.value??'',fields};}
  function completeQuestion(reason){
   if(!state||state.complete||blocked||!currentSession())return;
   // Use the absolute deadline even if a click beats a delayed interval callback.
   const expired=state.started&&clock()>=state.deadline;if(expired)reason='timeout';
   if(!state.started)return;
   const response=state.response??{chosen:[],text:'',fields:[]},q=state.entries[state.index].q;
   if(reason==='answer'&&!response.chosen.length&&!response.text.trim()){panel.querySelector('[data-quick-hint]').textContent='請先作答再確認。';return;}
   if(autoAdvance!==null)window.clearTimeout?.(autoAdvance);autoAdvance=null;
   const correct=reason==='answer'&&practice.evaluate(answer(q),opts(q),response.chosen,q,response.text).correct===true;
   state.records.push({index:state.index,response:JSON.parse(JSON.stringify(response)),elapsed:reason==='timeout'?state.seconds:Math.min(state.seconds,Math.max(0,(clock()-state.started)/1000)),correct,reason:reason==='timeout'?'timeout':correct?'correct':'wrong'});
   state.index++;state.complete=state.index===15||state.records.filter(r=>!r.correct).length>=4;state.started=0;state.deadline=0;state.response={chosen:[],text:'',fields:[]};
   if(!save())return;
   if(state.complete){stop();state.completedAt=new Date(clock()).toISOString();last=JSON.parse(JSON.stringify(state));try{window.localStorage.setItem(lastKey,JSON.stringify(last));window.localStorage.removeItem(storeKey);}catch{}availability();draw();}
   else if(visible())draw();else panel.innerHTML='<p>本題時間已到，已鎖定並算錯。返回後開始下一題。</p>';
  }
  function tick(){
   if(!state||state.complete||blocked||!currentSession())return;
   if(!state.started){if(visible())draw();return;}
   const remaining=Math.max(0,state.deadline-clock()),left=Math.ceil(remaining/1000),el=panel.querySelector('[data-quick-clock]');if(el)el.textContent=`${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}`;const bar=panel.querySelector('[data-quick-timebar]'),progress=panel.querySelector('.quick-timebar');if(bar)bar.style.width=`${Math.max(0,remaining/(state.seconds*1000)*100)}%`;if(progress)progress.setAttribute('aria-valuenow',String(Math.max(0,Math.ceil(remaining/(state.seconds*1000)*100))));
   if(left===0)completeQuestion('timeout');
  }
  function startTimer(){stop();tick();if(!state.complete&&!blocked)timer=window.setInterval?.(tick,200)??null;}
  const reasons={timeout:'超時／時間不足',unknown:'舊紀錄：略過',wrong:'已作答但答錯（原因未確認）',correct:'答對'};
  function result(){
   const correct=state.records.filter(r=>r.correct).length,wrong=state.records.length-correct,failed=wrong>=4,counts=reason=>state.records.filter(r=>r.reason===reason).length;
   panel.innerHTML=`<h3 tabindex="-1">${failed?'挑戰失敗 · 未通過':'挑戰完成 · 通過'}</h3><p>已作答 ${state.records.length}／15 題 · 答對 ${correct} 題 · 答錯 ${wrong} 題${failed?` · 尚餘 ${15-state.records.length} 題未出題`:""}</p><details><summary>原因統計與每題作答時間</summary><p>超時 ${counts('timeout')} 題${counts('unknown')?' · 舊紀錄略過 '+counts('unknown')+' 題':''} · 已作答但答錯 ${counts('wrong')} 題。</p><p>超時只表示未在期限內確認，不代表一定懂題；答錯也可能是粗心，系統不自行判定為不會。</p><div class="quick-table"><table><thead><tr><th>題號</th><th>結果</th><th>作答時間</th></tr></thead><tbody>${state.records.map((r,i)=>`<tr><th>${i+1}</th><td>${reasons[r.reason]}</td><td>${r.elapsed.toFixed(1)} 秒</td></tr>`).join('')}</tbody></table></div></details><label><input type="checkbox" data-quick-review-all> 同時顯示答對題（預設只看錯題）</label><div data-quick-reviews>${state.entries.slice(0,state.records.length).map((e,i)=>{const r=state.records[i],q=e.q,yours=opts(q).length?r.response.chosen.map(n=>opts(q)[n]).join('；'):r.response.text;return `<article class="exam-card" data-quick-result="${i}" ${r.correct?'hidden':''}><h4>第 ${i+1} 題 · ${reasons[r.reason]} · ${r.elapsed.toFixed(1)} 秒</h4><h3>${esc(stem(q))}</h3>${tools.questionImagesMarkup(q)}${opts(q).length?`<ul class="quick-result-options">${opts(q).map(o=>`<li>${esc(o)}</li>`).join('')}</ul>`:''}<p>你的答案：${esc(yours||'未作答')}${r.reason==='timeout'?'（期限內未確認，算錯）':''}</p><div class="answer"><strong>題庫答案</strong>${tools.answerValueMarkup(q)}<div class="explain">${tools.explanationMarkup(q,esc)}</div></div><button type="button" class="plain" data-quick-review-id="${esc(e.id)}">加入待複習</button></article>`;}).join('')}</div><button type="button" class="plain" data-quick-back>返回測驗設定</button>`;
   body.scrollTop=0;panel.querySelector('h3')?.focus();
  }
  settings.querySelector('[data-quick-start]').addEventListener('click',()=>{
   const plan=getPlan(),selected=select(plan.entries);if(plan.shortage||selected.message){message.textContent=plan.shortage?'目前語言比例的可用題數不足，請調整範圍或比例。':selected.message;return;}
   if(state&&!state.complete&&!window.confirm('開始新小考會取代未完成的小考；一般測驗紀錄保留。確定開始？'))return;
   const seconds=Number(secondsControl.value);if(![15,20,30].includes(seconds))return;
   const session=tools.createOptionSession();state={version:1,errorLimit:4,course:config.course,session:clock().toString(36)+Math.random().toString(36).slice(2),seconds,label:plan.label,entries:selected.entries.map(e=>({...e,q:session.get(e.q,e.id)})),index:0,records:[],response:{chosen:[],text:'',fields:[]},started:0,deadline:0,complete:false};blocked=false;
   try{window.localStorage.setItem(storeKey,JSON.stringify(state));window.localStorage.setItem(settingKey,String(seconds));}catch{message.textContent='無法暫存；請勿重新整理。';}
   availability();draw();startTimer();
  });
  settings.querySelector('[data-quick-resume]').addEventListener('click',()=>{if(state&&!state.complete){blocked=false;draw();startTimer();}});
  settings.querySelector('[data-quick-last]').addEventListener('click',()=>{if(last){state=JSON.parse(JSON.stringify(last));mode(true);result();}});
  panel.addEventListener('input',()=>{if(!state||state.complete||blocked)return;if(state.started&&clock()>=state.deadline){tick();return;}state.response=readResponse();save();});
  panel.addEventListener('change',event=>{if(event.target.matches('[data-quick-review-all]')){panel.querySelectorAll('[data-quick-result]').forEach((el,i)=>el.hidden=state.records[i].correct&&!event.target.checked);return;}if(!state?.complete&&!blocked){if(clock()>=state.deadline){tick();return;}state.response=readResponse();save();if(event.target.matches('input[type="radio"]')){const hint=panel.querySelector('[data-quick-hint]');if(hint)hint.textContent='答案已記錄，前往下一題…';if(autoAdvance!==null)window.clearTimeout?.(autoAdvance);autoAdvance=window.setTimeout(()=>{autoAdvance=null;completeQuestion('answer');},0);}}});
  panel.addEventListener('click',event=>{
   if(event.target.closest('[data-quick-next]'))completeQuestion('answer');
   if(event.target.closest('[data-quick-back]')){stop();mode(false);try{const pending=JSON.parse(window.localStorage.getItem(storeKey)||'null');if(valid(pending)&&!pending.complete)state=pending;}catch{}availability();}
   const review=event.target.closest('[data-quick-review-id]');if(review&&window.learningUI?.addReview){window.learningUI.addReview(review.dataset.quickReviewId);review.textContent='已加入待複習';review.disabled=true;}
  });
  document.addEventListener('visibilitychange',()=>{if(!panel.hidden&&!state?.complete){tick();startTimer();}});
  document.getElementById('examMode').addEventListener('click',()=>{if(!panel.hidden&&state&&!state.complete){draw();startTimer();}});
  availability();
  return {select,calculation,difficulty,tick,getState:()=>state,settings,panel};
 }
 window.courseQuickQuiz={install,select,calculation,difficulty};
})();
