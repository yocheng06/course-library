import fs from 'node:fs';
import assert from 'node:assert/strict';
import {loadCourse} from './audit-topic-order-20261102.mjs';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const audit=read('artifacts/seven-items-audit.json');
// Each entry follows the saved audit order. Choice comments describe actual option text.
const recipes=[
['exec() 以新程式映像替換目前程序的程式碼、資料與堆疊。','例如 shell 先 fork 建立子程序，子程序再 exec 載入指定命令。exec 成功時不返回舊程式的下一行，程序識別碼通常保持相同。','建立子程序，原程序仍存在|終止目前程序|用新程式替換目前程序映像|等待子程序狀態變化'],
['上下文切換時間屬於 overhead，也就是管理工作的額外成本。','切換時保存原程序暫存器、載入下一程序的狀態。在這段時間內沒有替任一程序推進其應用程式指令，因此計作系統額外負擔。','符合切換所需的管理成本|這段時間沒有推進程序的應用工作|雖然是正常必需操作，此名稱未指出本題要辨認的成本分類|切換有管理用途，但不計為程序的有效運算'],
['PCB 是 process control block，保存某個程序的管理狀態。','依題庫填 process control block，單字間保留空白。內容包括程序狀態、程式計數器、暫存器、排程及記憶體管理資訊。切換程序時，核心利用這些資訊保存與恢復執行。題幹已先寫 PCB 又問同名詞，語句重複，仍依目前填空要求解讀。'],
['一般程序完成工作後，以 exit() 結束執行並回報狀態。','核心釋放大部分程序資源，父程序可用 wait 類操作取得結束狀態。UNIX 中仍可能暫存少量結束紀錄，直到父程序回收。','表示正常結束並回報狀態|替換程式映像，不表示結束程序|建立另一個程序|通常用於異常終止，並非本題完成最後敘述後的正常結束'],
['multiprogramming 的程度表示同時留在記憶體中的程序數量。','長程排程器控制哪些工作被接納進系統，會改變記憶體中的程序總數。因此填 multiprogramming。短程排程器是在已就緒者中選下一個使用 CPU 的程序。'],
['命名管道有可識別的名稱，讓沒有父子關係的程序也能找到通訊端點。','依本題採用的支援雙向命名管道模型，選雙向通訊及不需父子關係。平台差異需分清楚，Windows named pipe 可設為 duplex，POSIX FIFO 通常以單向通道理解，雙向通訊常需兩條 FIFO。','在部分平台是正確描述，本題採雙向命名管道模型而未選入|支援 duplex 的命名管道可雙向交換訊息|名稱讓非親屬程序也能開啟同一通道|命名管道不以父子關係作必要條件'],
['Mach IPC 的基本操作涵蓋傳送、接收，以及將請求與回覆結合的 RPC。','msg_send() 送出訊息，msg_receive() 接收訊息，msg_rpc() 表示送出請求後等待回覆的組合操作，因此填 msg_rpc()，保留底線與括號。'],
['讀者只讀取共享資料，多個讀者可共存。寫者會修改資料，因此需要獨占。','依序填 multiple/single。讀者數可大於一，但寫者進入時需等其他讀者與寫者都離開。這描述存取相容性，優先讀者或優先寫者則屬另一層的排程政策。'],
['Windows 的 event 是可被設定或重設的同步物件。','事件未觸發時，等待者可阻塞。另一執行緒將事件設為 signaled 後，等待者依自動重設或手動重設規則被喚醒。與 mutex、semaphore 同列的物件名稱填複數 events。'],
['交易記憶體把一段讀寫操作視為一筆原子交易。','成功時整筆提交，衝突或失敗時撤銷或重試，其他執行緒不能把交易中途的部分結果當作已完成狀態。因此填 atomically。原子性不表示內部只執行一條 CPU 指令。'],
['等待事件完成後，程序由 waiting 轉成 ready，接著仍須等待 CPU。','例如磁碟讀取完成，程序已具備繼續執行的條件，先進入 ready queue。只有排程器選到它時才進入 running。','用於已終止的程序|阻塞條件已解除，無需繼續留在此處|喚醒不保證立即取得 CPU|表示可執行、正等待排程'],
['寫者修改共享資料時必須獨占，不能和讀者或另一寫者同時進入。','若已有讀者，寫者先等待。最後一位讀者離開且寫者取得存取權後，才能修改資料。優先權由讀者優先、寫者優先或公平政策另外決定。','僅描述競爭，未給出寫入的安全進入條件|不是所有讀寫者版本都採寫者優先|這正是寫入時所需的互斥條件|可能破壞讀者所見資料的一致性'],
['忙碌等待會在鎖尚未取得時持續檢查，占用 CPU。','本題依自旋式 acquire 的 mutex lock 解讀，所以選 Mutex Lock。實際 mutex 也可採阻塞式或混合實作，不能只靠 mutex 這個名稱斷定所有平台都自旋。','在本題自旋取得鎖的模型下成立|提供高階互斥與條件等待，不以持續輪詢作定義|通常讓執行緒等待條件並阻塞|明列等待佇列，等待者可睡眠'],
['monitor 以互斥機制限制同一時刻只有一個程序或執行緒在內執行。','進入 monitor 前先取得其互斥鎖，離開時釋放。條件變數負責等待特定條件，並不單獨取代 monitor 的進入互斥。','封裝型態與操作，本身未指明互斥手段|提供獨占進入的鎖定機制|可作為實作同步的底層工具，本題辨認 monitor 的互斥進入機制|用於條件等待及喚醒'],
['生產者放入新資料後，釋放緩衝區互斥鎖，再通知有一個新的滿格。','標準流程為 wait(empty) → wait(mutex) → 放入資料 → signal(mutex) → signal(full)。因此兩個 signal 同時出現在生產者流程。','流程需要這些同步操作|放入資料後釋放鎖並增加 full|兩者都會 signal(mutex)，但只有生產者會 signal(full)|消費者移除資料後 signal(empty)'],
['消費者取走一項資料前先確認有滿格，取走後再通知多一個空格。','消費者流程為 wait(full) → wait(mutex) → 取出資料 → signal(mutex) → signal(empty)，所以本題選 Consumer。','這兩個操作分別對應取出前有資料及取出後釋放空間|生產者使用的是 wait(empty) 與 signal(full)|放入資料會消耗 empty，增加 full|這兩個操作確實出現在標準消費者流程'],
['生產者放入資料後需要釋放互斥鎖，並增加滿格數量。','生產者先 wait(empty)、wait(mutex)，寫入一項資料後 signal(mutex)、signal(full)。消費者則增加 empty。','兩者都釋放 mutex，但只有生產者增加 full|標準流程有這些操作|消費者移除資料後增加 empty|符合放入資料後的兩個釋放操作'],
['wait 會先取得計數資源，計數不足時等待。','依現有答案，題目採生產者的取得流程，先 wait(empty) 保證有空格，再 wait(mutex) 保護緩衝區。完整有界緩衝區的消費者也會 wait(full)，原題未明列生產者範圍，需保留這項語意限制。','生產者先取得一個空格|消費者確實會使用，題目現有答案只選生產者流程|生產者與消費者都用它取得互斥存取|不是此標準版本中定義的 semaphore'],
['哲學家共餐情境中，共享食物是 rice，而 forks 是進食時需取得的共享資源。','先區分「共享資料集」與「造成互斥競爭的資源」。本題問前者，所以依情境選 Rice。每位哲學家需要左右兩支叉子，才引出資源分配與死結問題。','是競爭的工具資源，本題問共享食物|標準情境使用叉子|不是本題採用的共享食物|符合題目所稱的共享資料集'],
['哲學家共餐能測試同步方案是否兼顧互斥、持續進展與避免飢餓。','若每人都先拿一支叉子再等另一支，可能形成環狀等待。改進方案還需檢查有沒有人永遠拿不到資源，因此它常用於驗證新的同步方法。','某些解法可採訊息傳遞，但這不是案例唯一測試目標|是此經典案例主要的教學用途|案例與資源分配相關，本題問的是較直接的同步方案測試用途|效能可量測，但只看速度無法驗證同步正確性'],
['以不可變資料與純函式為主的程式設計，可以減少共享可變狀態帶來的資料競爭。','Erlang、Scala 都支援函式式程式設計。此題採理想化的純函式模型理解不可變與不維護可變狀態。Scala 等實際語言也允許可變資料，使用它們不會自動消除所有並行風險。','在此純函式模型下，建立新值而不原地改動舊值|兩者都支援函式式風格，但也各有其他語言特性|避免共享可變狀態可消除一類讀寫競爭|指不維護隱藏的可變狀態，仍可用不可變值或參數明確表示狀態']
];
assert.equal(recipes.length,audit.os.missing.length);
const algorithmRecipes=[
 ['第 i 個順序統計量是把集合按大小排列後位於第 i 位的元素。','n=1 時只有一個元素，不需要排序或比較，它自然同時是最小值、最大值與第 1 個順序統計量。','符合只有一個候選的情況|唯一元素不一定是數字 0|沒有任何條件說該元素是無窮大|元素的數值可能未知，但它是哪個元素可以確定'],
 ['順序統計量問題要求找出排名第 i 的元素，屬於選擇問題。','例如從 100 個數中找第 10 小，只需確定那個排名的元素。排序可作為一種解法，但不必輸出所有元素的完整順序。','直接對應找指定排名元素的任務|排序會決定所有元素的順序，工作目標更完整|這裡沒有頂點或邊的圖結構|這裡沒有字元比對或文字模式條件']
];
const changes=[];
for(const course of ['os','algorithms']){
 const live=read('artifacts/seven-items-'+course+'-before.json'),h=await loadCourse(course,{live});
 const curated=read('assets/'+course+'-content-explanations.json');
 const add=(row,explanation,category)=>{
  const meta=curated.questions[row.id]??={versions:[]};
  const raw=live.questions.find(e=>(e.question.id??e.question.bookmarkId)===row.id)?.question;
  for(const q of [row.q,raw].filter(Boolean)){const identity=h.window.courseExplanationContent.identity(q),sourceExplanation=q.explanation??q.ex??'';const old=meta.versions.find(v=>v.identity===identity&&[v.sourceExplanation,v.explanation].includes(sourceExplanation));if(old)Object.assign(old,{explanation,...(category?{category}:{})});else meta.versions.push({identity,sourceExplanation,explanation,...(category?{category}:{})});}
  changes.push({course,id:row.id,unit:row.unit,stem:row.q.stem??row.q.q,options:row.q.options??row.q.opts,answer:row.q.answer??row.q.a,previousExplanation:row.ex,explanation,...(category?{category}:{})});
 };
 for(const [i,row]of audit[course].missing.entries()){
  const r=(course==='os'?recipes:algorithmRecipes)[i],comments=r[2]?.split('|'),options=row.q.options??row.q.opts??[];
  if(comments)assert.equal(comments.length,options.length);
  const explanation='核心觀念\n'+r[0]+'\n\n解題步驟\n'+r[1]+(comments?'\n\n選項判讀\n'+options.map((o,j)=>'「'+o.replace(/^\s*[A-H][.．、:]\s*/,'')+'」'+comments[j]+'。').join('\n'):'');
  const category=course==='os'&&/Readers-Writers|Reader-Writer/.test(row.q.stem??row.q.q)?'Readers-Writers':undefined;
  add(row,explanation,category);
 }
 if(course==='algorithms')for(const row of audit[course].special)add(row,'核心觀念\nloop invariant（迴圈不變數）是在每次迴圈迭代開始時都成立的性質，用來證明演算法正確性。\n\n解題步驟\n以插入排序為例，第 j 輪開始時 A[1..j−1] 已排序，且包含原本該前綴的相同元素。初始化時 j=2，單一元素已排序。每輪把 A[j] 插入正確位置後，已排序範圍擴大一格，性質得以維持。當 j=n+1 時，整個 A[1..n] 已排序，便得到正確性結論。\n\n依題目要求填兩個小寫英文單字 loop invariant，中間留一個空白。');
 fs.writeFileSync('assets/'+course+'-content-explanations.json',JSON.stringify(curated,null,2)+'\n');
 let html=fs.readFileSync(course+'.html','utf8');html=html.replace(/(<script id="course-content-explanations" type="application\/json">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+JSON.stringify(curated).replaceAll('<','\\u003c')+b);fs.writeFileSync(course+'.html',html);
}
const pending=Object.entries(audit).flatMap(([course,r])=>r.pending.map(row=>({course,id:row.id,unit:row.unit,previousReview:row.q.submissionReview})));
fs.writeFileSync('content/maintenance-20261202.json',JSON.stringify({date:'2026-12-02',status:'draft',changes,pending,usage:'requires-user-read-only-token'},null,2)+'\n');
console.log(JSON.stringify({explanationsFilled:changes.length-1,rewritten:1,pendingMarkers:pending.length}));
