import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCourse,orderingIssues} from '../scripts/audit-topic-order-20261102.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const report=JSON.parse(await read('content/os-l7-l10-review-20261201.json'));
const recipes=JSON.parse(await read('content/os-l7-l10-supplement-20261201.json')).recipes;
const snapshot=JSON.parse(await read('assets/course-snapshots/os.json'));

test('the 669 reviewed L7-L10 questions remain covered and correctly grouped alongside newer additions',async()=>{
 const h=await loadCourse('os'),units=['synchronization','deadlocks','L9','L10'];
 assert.deepEqual(report.units.map(u=>u.count),[189,180,150,150]);
 assert.equal(report.units.reduce((n,u)=>n+u.filled,0),29);
 assert.equal(report.units.reduce((n,u)=>n+u.improved,0),6);
 assert.equal(report.units.reduce((n,u)=>n+u.categoriesCorrected,0),34);
 for(const unit of report.units){const entries=h.config.examEntries([unit.unit]);assert(entries.length>=unit.count);
  assert.deepEqual(orderingIssues(entries,h.window.courseTopicOrder,'os'),[]);
  const originalIds=new Set(unit.order.map(e=>e.id));
  assert.deepEqual(new Set(entries.filter(e=>originalIds.has(e.id)).map(e=>e.id)),originalIds);
  for(const e of entries)assert(h.window.courseQuestionTools.explanationText(e.q).trim(),e.id);
 }
 assert(h.config.examEntries(units).length>=669);
 assert.equal(JSON.stringify(JSON.parse(h.document.getElementById('course-community-snapshot').textContent)),JSON.stringify(snapshot));
 const batch=JSON.parse(await read('assets/batch-library.json'));
 const strip=data=>JSON.stringify(data,(key,value)=>key==='imageHashes'?undefined:value);
 assert.equal(batch.publicSnapshots.os.generatedAt,snapshot.generatedAt);assert(strip(batch.publicSnapshots.os.data)===strip(snapshot.data),'batch and reader source data differ');
});

test('reviewed additions explain each literal option and preserve the exact questions, choices and answers',async()=>{
 const h=await loadCourse('os');h.config.examEntries(true);const content=h.window.courseExplanationContent;
 for(const change of report.changes){const q=h.config.questionForEdit(change.id);assert(q,change.id);
  assert.equal(q.stem??q.q,change.stem);assert.equal(q.answer??q.a,change.answer);
  assert.equal(JSON.stringify(q.options??q.opts??[]),JSON.stringify(change.options));
  assert.equal(content.text(q),change.explanation);assert.equal(content.apply(q).category,change.category);
  if(change.filled||change.improved){assert.match(change.explanation,/核心觀念：/);assert.match(change.explanation,/解題步驟：/);
   assert.doesNotMatch(change.explanation,/老師|(?:選項|答案是|答案為|選)\s*[A-D](?![A-Za-z])/);
   for(const option of change.options)assert(change.explanation.includes('「'+option.replace(/^\s*[A-H][.．、:：)）]\s*/,'')+'」：'),change.id);
  }
 }
 assert.equal(Object.keys(recipes).length,35);
});

test('fresh edits invalidate reviewed content; later questions do not inherit explanations by topic alone',async()=>{
 const h=await loadCourse('os'),api=h.window.courseExplanationContent;h.config.examEntries(true);
 const change=report.changes.find(c=>c.filled&&c.options.length),q=h.config.questionForEdit(change.id);
 for(const changed of [{...q,stem:change.stem+' 額外條件'},{...q,answer:'different'},{...q,options:[...q.options].reverse()},{...q,explanation:'新的自訂解析'}])
  assert.equal(api.text(changed),changed.explanation??changed.ex??'');
 const later={...q,id:'community-00000000-0000-4000-8000-000000000099-1',explanation:''};assert.equal(api.text(later),'');
});

test('generic import categories resolve to the correct L7-L10 subject without shifting catalog indexes',async()=>{
 const h=await loadCourse('os'),tools=h.window.courseTopicOrder;
 const cases=[
  ['synchronization','程序同步','Which tool provides wait() and signal()?','Semaphore'],
  ['synchronization','程序同步','Which locking mechanisms use atomic hardware instructions?','硬體原子指令'],
  ['synchronization','程序同步','互斥鎖可以用來保護臨界區','同步工具'],
  ['synchronization','程序同步','Solaris adaptive mutex changes from spinning to blocking','系統實作'],
  ['deadlocks','死結','Which resource-allocation graph elements are included?','資源分配圖'],
  ['deadlocks','死結','What is Deadlock Prevention?','死結預防'],
  ['deadlocks','死結','When is a system in a safe state?','安全狀態'],
  ['deadlocks','死結','What does the Banker algorithm use?','銀行家演算法'],
  ['L9','HTML 匯入','Which register holds the starting address: Base Register or Limit Register?','記憶體保護'],
  ['L9','記憶體管理','Which register marks the starting physical address in contiguous allocation?','記憶體保護'],
  ['L9','HTML 匯入','Which techniques use non-contiguous memory allocation?','非連續配置方式'],
  ['L10','HTML 匯入','For kernel memory allocation, use an allocator or another allocator','核心記憶體分配'],
  ['L10','HTML 匯入','How does the Buddy allocator split blocks?','核心記憶體：Buddy'],
  ['L10','HTML 匯入','Using copy on write, parent and child share pages','寫入時複製'],
 ];
 for(const [unit,category,stem,want] of cases)assert.equal(tools.topic({category,stem},'os',unit).label,want,stem);
 assert.equal(tools.topic({category:'我的自訂主題',stem:'Banker algorithm'},'os','deadlocks').label,'我的自訂主題');
});
