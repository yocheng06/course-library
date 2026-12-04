(() => {
 const config=window.courseLearning;
 if(!config?.getReadingState)return;
 const key='course-library.reading-state.v1.'+config.course;
 let stored=null,restoring=false,finished=false,timer;
 try{stored=JSON.parse(localStorage.getItem(key)||'null');}catch{}
 const linked=new URL(location.href).searchParams.has('question');
 function save(){
  if(restoring||!finished)return;
  const cards=[...config.list.querySelectorAll('article[data-id]')];
  const anchor=cards.find(card=>card.getBoundingClientRect().bottom>0);
  try{localStorage.setItem(key,JSON.stringify({...config.getReadingState(),anchor:anchor?.dataset.id||'',offset:anchor?.getBoundingClientRect().top||0,y:scrollY}));}catch{}
 }
 function restore(){
  if(finished||restoring)return;
  if(linked||!stored?.unit){finished=true;return;}
  restoring=true;
  const found=config.restoreReadingState(stored);
  const anchor=[...config.list.querySelectorAll('article[data-id]')].find(card=>card.dataset.id===stored.anchor);
  if(found||document.documentElement.dataset.questionSync==='synced'||document.documentElement.dataset.questionSync==='failed'){
   finished=true;
   if(!found){const message=document.createElement('p');message.className='notice';message.setAttribute('role','status');message.textContent='原閱讀題目或篩選條件目前無法恢復，已回到原單元可用的位置。';config.list.before(message);}
   requestAnimationFrame(()=>{scrollTo(0,anchor?scrollY+anchor.getBoundingClientRect().top-(Number(stored.offset)||0):Number(stored.y)||0);restoring=false;});
  }else restoring=false;
 }
 const observer=new MutationObserver(()=>{if(!finished)restore();else observer.disconnect();});
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-question-sync']});

 const cancel=()=>{finished=true;restoring=false;observer.disconnect();};
 for(const event of ['pointerdown','wheel','touchstart','keydown'])addEventListener(event,cancel,{once:true,passive:true});
 addEventListener('scroll',()=>{clearTimeout(timer);timer=setTimeout(save,250);},{passive:true});
 addEventListener('pagehide',save);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')save();});
 document.addEventListener('change',()=>{clearTimeout(timer);timer=setTimeout(save,300);});
 document.addEventListener('input',event=>{if(event.target.id==='search'){clearTimeout(timer);timer=setTimeout(save,400);}});
 if('scrollRestoration' in history)history.scrollRestoration='manual';
 restore();
})();
