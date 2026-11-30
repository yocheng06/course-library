import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {parseHTML} from 'linkedom';
import {normalizeBatch} from '../assets/contribution-model.js';
const root=resolve(import.meta.dirname,'..');
const clean=s=>String(s??'').replace(/[\u200B-\u200D\u2060\uFEFF]/g,'').trim();
export function parseFriendHTML(html){
 const {document}=parseHTML(html);
 return [...document.querySelectorAll('#results article.qcard')].map((card,i)=>{
  const type=clean(card.querySelectorAll('.meta .pill')[1]?.textContent),variants=[...card.querySelectorAll('.variant')];
  if(variants.length!==1)throw Error('來源第 '+(i+1)+' 題的版本數不明');
  return {sourceNumber:i+1,sourceId:variants[0].querySelector('[data-report]')?.getAttribute('data-report'),type,stem:clean(card.querySelector('.qtext')?.textContent),choices:[...variants[0].querySelectorAll('.opt-list>.opt')].map(o=>({text:clean(o.querySelector('.txt')?.textContent),correct:o.classList.contains('correct')}))};
 });
}
const norm=s=>clean(s).normalize('NFKC').replace(/\[__\d+__\]|_{3,}/g,'BLANK').replace(/[\s，,。.?？：:、()（）]/g,'').toLowerCase();
const bare=s=>String(s).replace(/^\s*[A-H][.、．:：)）]\s*/,'');
function key(q){const options=q.options??q.opts??[];return JSON.stringify([q.type,norm(q.stem??q.q),options.map(o=>norm(bare(o))).sort()]);}
function answerValues(q){const options=q.options??q.opts??[],answer=q.answer??q.a??'';const letters=q.choiceKey||String(answer).replace(/[^A-H]/g,'');return options.length?options.filter((_,i)=>letters.includes(String.fromCharCode(65+i))).map(o=>norm(bare(o))).sort():answer.split('/').map(norm).sort();}
function positive(choice,group){
 const x=choice.toLowerCase(),ids=group.ids;
 const has=n=>ids.includes(n);
 if(has(2)){if(/restart|啟動/.test(x))return '讀頁及更新映射後，要重啟原本因缺頁而中斷的指令，這也有處理成本。';if(/read|讀入/.test(x))return '合法非駐留頁必須由後備儲存讀入頁框，這是昂貴的 I/O 階段。';return '陷入核心、檢查原因及安排讀頁需要服務時間；若此時間已包住其他階段，總成本不能再重複計算。';}
 if(has(11))return /segmentation|分段/.test(x)?'以邏輯區段為單位，使用時才載入所需區段。':'以頁為單位，在真正需要時才載入所需頁面。';
 if(has(17)){if(/cpu/.test(x))return '當一個程序等待 I/O，其他駐留程序可使用 CPU，因而有機會提高利用率。';if(/i\/o/.test(x))return '未使用的程式部分不用預先全部讀入，可減少不必要的初始載入。';if(/more|更多/.test(x))return '每個程序只保留部分頁面，RAM 可容納較多活動程序。';return '程序的虛擬位址範圍可大於實際分配的 RAM，但仍受架構與系統資源限制。';}
 if(has(78)){if(/tlb/.test(x))return '快取最近使用的位址轉換，省下部分查表成本。';if(/table|頁面表/.test(x))return '記錄虛擬頁與實體框架的映射，屬翻譯所需的資料結構。';return '保存暫時不駐留的頁面，作為 RAM 以外的後備儲存。';}
 if(has(10)){if(/table|表/.test(x))return '位元是頁面表項目的一部分，由系統維護並供位址轉換硬體檢查。';if(/\b1\b/.test(x))return '在本題駐留位元的定義中，1 允許使用這筆記憶體映射。';return '對合法但非駐留的頁面，可以在後備儲存找到資料；0 也可能表示非法，仍須由核心檢查。';}
 if(has(44)){if(/invalid|無效|邏輯/.test(x))return '非法存取可能引發頁面相關例外，但通常要拒絕存取，不能只讀頁後繼續。';if(/swapped|換出/.test(x))return '先前被換出的頁面再次被使用時，必須重新建立駐留內容。';return '合法頁目前不在 RAM，無法直接完成此次引用，因此需要缺頁處理。';}
 if(has(45)){if(/check|檢查/.test(x))return '先查位址是否合法，以及頁面資料在哪裡，避免替非法存取載入資料。';if(/find|尋找/.test(x))return '載入之前必須有可用的實體頁框；沒有空框時需先安排置換。';if(/read|讀入/.test(x))return '把合法頁面的資料從後備儲存讀到配置好的頁框。';return '讀入完成後更新映射及狀態，讓重新執行的指令能找到頁面。';}
 if(has(62))return /fifo/.test(x)?'以最早進入記憶體的頁面作為置換候選。':/lru/.test(x)?'以過去最久未被使用的頁面作為候選。':'以未來最久才會再次使用的頁面作為候選，是理想最少缺頁基準。';
 if(has(132))return /future|未來/.test(x)?'必須知道未來每個頁面的下一次使用位置。':/benchmark|基準/.test(x)?'已知完整參考序列時可離線模擬，提供最低缺頁數的比較基準。':'一般執行中的程序無法完整預知未來引用，因此不能直接完美實作這種預知選擇。';
 if(has(33))return /counter|計數/.test(x)?'以時間戳記記錄最後一次引用，置換時找時間最舊的頁面。':'每次引用就把頁面移到頂部，底部保留最久未用者；此堆疊可以由雙向鏈結串列實作。';
 if(has(8))return /fifo/.test(x)?'保留循環的先進先出掃描順序，決定下一個候選頁。':'記錄清位後是否曾被引用；為 1 時清成 0 並給予第二次機會。';
 if(has(24))return /proportional|比例/.test(x)?'按程序大小等比例決定頁框配額。':/priority|優先/.test(x)?'按程序重要性分配頁框。':'為程序設定固定配額；在本題教材的等額情境中，各程序取得同量頁框。';
 if(has(76))return /own|自己/.test(x)?'選犧牲頁時限於這個程序已取得的頁框集合。':/fair|公平/.test(x)?'其他程序不能在置換時直接拿走本程序的配額，隔離性較好；不是保證所有程序同量。':'某程序的閒置框無法立即被其他程序直接搶用，因此可能有利用率取捨。';
 if(has(80))return /cpu/.test(x)?'程序常等讀頁，CPU 可能缺少可執行工作而利用率下降。':/fault|錯誤率/.test(x)?'需要的頁面反覆不駐留，導致每單位引用的缺頁比例上升。':/slow|反應/.test(x)?'大量讀頁等待使使用者觀察到程序回應緩慢。':'反覆換頁造成儲存裝置 I/O 繁忙；需與缺頁率等指標一起判讀。';
 if(has(135))return /multiprogram|多工/.test(x)?'同時活動程序太多，總工作集需求可能超過可用頁框。':/memory|記憶體/.test(x)?'可用實體框不足以容納目前經常使用的頁面。':'頁面剛移出又要移回，頻繁置換與缺頁形成低效率循環。';
 if(has(26))return /recent|最近/.test(x)?'集合由最近一段引用視窗中用過的頁面決定。':/change|變化/.test(x)?'程序進入不同階段後，引用模式與工作集成員會隨之改變。':'估計足夠的駐留需求，避免近期要用的頁面反覆換入換出。';
 if(has(27))return /read.only|唯讀/.test(x)?'先限制寫入，以便修改時攔截並建立私人副本。':/modification|修改/.test(x)?'真的要修改時才複製，讓其他程序仍保有原頁內容。':'沒有修改的共享頁不用先複製多份，可減少 RAM 與複製成本。';
 if(has(14))return /communication|通訊/.test(x)?'多個程序可映射同一份檔案後備頁，形成共享資料區；同步仍需另行處理。':/blocks|磁碟塊/.test(x)?'把檔案內容對應到程序可引用的記憶體頁。':'直接引用映射位址並重用頁面快取，可能減少部分系統呼叫與複製成本，但不保證每種負載都較快。';
 if(has(38))return /fragmentation|碎片/.test(x)?'向上取整為 2 的次方區塊，可能讓區塊內一部分空間未被使用。':/merg|合併/.test(x)?'同大小伙伴關係易計算，兩者都空閒時能合併成較大區塊。':'以大小分級的空閒串列與規則化二等分，管理邏輯相對直接。';
 if(has(32))return /buddy/.test(x)?'以 2 的次方區塊配置、拆分與合併底層空間。':'在已配置的頁面上管理同型物件槽位，支援核心物件重用。';
 if(has(13))return /initial|初始化/.test(x)?'重用已初始化的物件可減少反覆建構的成本；有些欄位在重用時仍必須重設。':'由物件快取中的空閒槽位直接提供同型物件，減少反覆向底層取頁。';
 if(has(101))return /initial|初始化/.test(x)?'重用已建立的物件，減少反覆建構成本。':/fragment|碎片/.test(x)?'依小物件大小安排槽位，比直接用較大的 2 次方區塊更省空間；不代表完全沒有碎片。':'依來源保留此項，但應解作降低反覆底層頁面配置的需求，不能宣稱永遠不 page fault 或不用分頁。';
 if(has(69))return /size|大小/.test(x)?'每個項目代表一頁，頁越大，每項可涵蓋的位址範圍越大。':'項目越多，可同時保存越多頁面的映射；與頁面大小相乘得到 reach。';
 if(has(54))return /i\/o/.test(x)?'預先讀入後卻沒被使用，這次讀取就是未帶來好處的 I/O。':'預載但未用的頁面占住頁框，排擠其他真正需要的頁面。';
 if(has(51))return /frames|框架/.test(x)?'通常能多保留需要的頁面；但 FIFO 等策略存在 Belady 異常，並非無條件保證。':/algorithm|演算法/.test(x)?'在相同輸入與配置下，更適合參考模式的犧牲頁選擇可減少後續缺頁。':'讓短期引用集中在較小頁面集合，較容易由既有頁框容納。';
 return group.core.split('。')[0]+'。';
}
export async function prepareFriendImport(html,live){
 const rows=parseFriendHTML(html),groups=JSON.parse(await readFile(resolve(root,'content/imports/os-l10-explanation-groups-20261130.json'),'utf8')),skip=new Set([64,99,143]);
 const catalog=new Map(groups.flatMap(g=>g.ids.map(id=>[id,g]))),existing=live.questions.filter(row=>row.unit==='L10').map(row=>row.question);
 const records=rows.filter(row=>!skip.has(row.sourceNumber)).map(row=>{
  const g=catalog.get(row.sourceNumber);if(!g)throw Error('缺少解析：'+row.sourceNumber);
  const isFill=row.type==='填空',options=isFill?[]:row.choices.map(c=>c.text),correct=row.choices.filter(c=>c.correct);
  if(!correct.length||isFill&&correct.length!==1)throw Error('答案格式不明：'+row.sourceNumber);
  const question={category:g.topic,type:isFill?'填空題':row.type==='複選'?'多選題':'單選題',stem:row.stem,options,answer:isFill?correct[0].text:row.choices.flatMap((c,i)=>c.correct?[String.fromCharCode(65+i)]:[]).join('、'),explanation:'核心觀念：'+g.core+'\n\n解題步驟：'+g.step,images:[]};
  if(!isFill)question.explanation+='\n\n選項判讀：\n'+row.choices.map(c=>'「'+c.text+'」：'+(c.correct?positive(c.text,g):g.wrong||'這一項不是題目要求的機制；請依前述定義與判斷步驟區分。')).join('\n');
  const match=existing.find(q=>key(q)===key(question)&&JSON.stringify(answerValues(q))===JSON.stringify(answerValues(question)));
  return {sourceNumber:row.sourceNumber,sourceId:row.sourceId,existingId:match?.id??match?.bookmarkId??null,question};
 });
 const payload={course:'os',unit:'L10',unitTitle:'虛擬記憶',title:'作業系統 L10・朋友題庫整理 20261130',name:'',source:'題目查詢.zip 靜態 HTML；僅採標示正確答案，原題與選項保留；依指示略過來源第 64、99、143 題；tlb 保留小寫。',questions:records.filter(r=>!r.existingId).map(r=>r.question)};
 normalizeBatch(payload);
 return {sourceSha256:createHash('sha256').update(html).digest('hex'),totalSource:rows.length,skipped:[64,99,143],valid:records.length,existing:records.filter(r=>r.existingId).length,newCount:payload.questions.length,records,payload};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const html=await readFile(resolve(root,'artifacts/friend-os-l10-source.html'),'utf8'),live=JSON.parse(await readFile(resolve(root,'artifacts/os-live-before-l10-import-20261130.json'),'utf8'));
 const plan=await prepareFriendImport(html,live);await mkdir(resolve(root,'artifacts'),{recursive:true});
 let clientRequestId;try{clientRequestId=JSON.parse(await readFile(resolve(root,'artifacts/friend-os-l10-submit.json'),'utf8')).clientRequestId;}catch{clientRequestId=randomUUID();}
 await writeFile(resolve(root,'artifacts/friend-os-l10-import-plan.json'),JSON.stringify(plan,null,2)+'\n');
 await writeFile(resolve(root,'artifacts/friend-os-l10-submit.json'),JSON.stringify({...plan.payload,clientRequestId},null,2)+'\n');
 console.log(JSON.stringify({valid:plan.valid,existing:plan.existing,new:plan.newCount,skipped:plan.skipped}));
}
