import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {loadCourse,orderingIssues} from './audit-topic-order-20261102.mjs';
const root=resolve(import.meta.dirname,'..');
const read=p=>readFile(resolve(root,p),'utf8');
const write=(p,s)=>writeFile(resolve(root,p),s);
const units=['synchronization','deadlocks','L9','L10'];
export function reviewedCategory(row){
 const s=row.stem;
 if(row.unit==='synchronization'&&/程序的執行由一個CPU執行.*等待.*週期/.test(s))return '執行週期與等待佇列';
 if(row.unit==='deadlocks'){
  if(/非結構化|advantages of deadlock handling methods/i.test(s))return '處理方法總覽';
  if(/When a process terminates which resources|為了打破死結.*終止/i.test(s))return '死結恢復';
  if(/most difficult.*deadlock prevention|simplest.*lowest resource utilization|Deadlock prevention strategies.*Hold and Wait/i.test(s))return '死結預防';
  if(row.id==='community-4c3c7bd2-5b1f-480a-bbd6-12ad0ee2bb3c-5')return '死結偵測與恢復';
  if(/deadlock avoidance algorithm.*single instance/i.test(s))return '死結避免';
 }
 if(row.unit==='L9'){
  if(/register.*(?:starting|起始).*physical|暫存器.*起始物理|Valid\/Invalid Bit/i.test(s))return '記憶體保護';
  if(!/segment|分段/i.test(s)&&/(?:logical address|邏輯地址).*(?:two parts|兩部分)|special, fast lookup hardware cache/i.test(s))return '分頁與 TLB';
 }
 return row.topic;
}
export async function stageReview(){
 const before=JSON.parse(await read('artifacts/os-l7-l10-review-20261201/audit-before.json'));
 const live=JSON.parse(await read('artifacts/os-l7-l10-review-20261201/live-before.json'));
 const input=JSON.parse(await read('content/os-l7-l10-supplement-20261201.json'));
 const curated=JSON.parse(await read('artifacts/os-l7-l10-review-20261201/curation-before.json'));
 const h=await loadCourse('os',{live}),content=h.window.courseExplanationContent;
 const runtime=new Map(h.config.examEntries(units).map(e=>[e.id,e.q]));
 const raw=new Map([...live.questions,...live.overrides.filter(r=>!r.deleted)].map(r=>[r.question.id??r.question.bookmarkId,r.question]));
 const changes=[];
 for(const row of before.flatMap(u=>u.rows)){
  let recipe=input.recipes[row.id];if(recipe?.use)recipe=input.recipes[recipe.use];
  const category=recipe?.category||reviewedCategory(row);
  const options=recipe?.options;
  if(options)assert.equal(options.length,row.options.length,row.id);
  const explanation=recipe?'核心觀念：'+recipe.core+'\n\n解題步驟：'+recipe.steps+
    (options?'\n\n選項判讀：\n'+row.options.map((option,i)=>'「'+option.replace(/^\s*[A-H][.．、:：)）]\s*/,'')+'」：'+options[i]).join('\n'):''):row.effectiveExplanation;
  assert(explanation.trim(),'Missing explanation '+row.id);
  if(!recipe&&category===row.topic)continue;
  const meta=curated.questions[row.id]??={versions:[]};
  for(const q of [runtime.get(row.id),raw.get(row.id)].filter(Boolean)){
   const identity=content.identity(q),sourceExplanation=String(q.explanation??q.ex??'');
   const old=meta.versions.find(v=>v.identity===identity&&[v.sourceExplanation,v.explanation].includes(sourceExplanation));
   if(old)Object.assign(old,{explanation,category});
   else meta.versions.push({identity,sourceExplanation,explanation,category});
  }
  changes.push({id:row.id,unit:row.unit,identity:content.identity(runtime.get(row.id)),stem:row.stem,options:row.options,answer:row.answer,type:row.type,beforeTopic:row.topic,category,previousExplanation:row.effectiveExplanation,explanation,filled:!row.effectiveExplanation.trim(),improved:!!recipe&&!!row.effectiveExplanation.trim(),categoryChanged:category!==row.topic});
 }
 curated.date='2026-12-01';const curatedJSON=JSON.stringify(curated);
 await write('assets/os-content-explanations.json',JSON.stringify(curated,null,2)+'\n');
 const snapshot=JSON.parse(await read('assets/course-snapshots/os.json'));snapshot.generatedAt=new Date().toISOString();snapshot.data=live;
 const snapshotJSON=JSON.stringify(snapshot).replaceAll('<','\\u003c');
 await write('assets/course-snapshots/os.json',snapshotJSON+'\n');
 let html=await read('os.html');
 html=html.replace(/(<script id="course-content-explanations" type="application\/json">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+curatedJSON.replaceAll('<','\\u003c')+b);
 html=html.replace(/(<script id="course-community-snapshot" type="application\/json">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+snapshotJSON+b);
 html=html.replace(/assets\/topic-order\.js\?[^" ]+/g,'assets/topic-order.js?v=os-l7-l10-review-20261201');
 await write('os.html',html);
 const after=await loadCourse('os',{live}),report=[];
 for(const unit of units){const entries=after.config.examEntries([unit]),issues=orderingIssues(entries,after.window.courseTopicOrder,'os');assert.equal(issues.length,0,JSON.stringify(issues));
  const old=before.find(r=>r.unit===unit);assert.equal(entries.length,old.count);
  for(const e of entries){const original=old.rows.find(r=>r.id===e.id);assert(original,e.id);const q=e.q;assert.equal(q.stem??q.q,original.stem);assert.equal(q.answer??q.a,original.answer);assert.equal(JSON.stringify(q.options??q.opts??[]),JSON.stringify(original.options));assert(after.window.courseQuestionTools.explanationText(q).trim(),e.id);}
  const local=changes.filter(c=>c.unit===unit);report.push({unit,count:entries.length,filled:local.filter(c=>c.filled).length,improved:local.filter(c=>c.improved).length,categoriesCorrected:local.filter(c=>c.categoryChanged).length,orderingIssues:issues,topics:[...new Set(entries.map(e=>e.topicLabel))],order:entries.map(e=>({id:e.id,number:e.displayNumber,topic:e.topicLabel,type:e.q.type}))});
 }
 const output={date:'2026-12-01',course:'os',status:'draft; not published',sourceRevision:live.revision,units:report,changes};
 await write('content/os-l7-l10-review-20261201.json',JSON.stringify(output,null,2)+'\n');
 console.log(JSON.stringify(report.map(({order,topics,...r})=>r)));
 return output;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await stageReview();
