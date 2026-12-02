import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {loadCourse,orderingIssues} from './audit-topic-order-20261102.mjs';
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const live=await read('artifacts/algorithms-l11-before.json');
const rows=live.questions.filter(e=>e.unit==='L11');
// The source order is fixed in the saved review. Each choice comment follows its actual content.
const recipes={
1:['活動選擇要最大化互不重疊活動的數量。貪婪是有效方法，但也能用其他搜尋方法。','窮舉所有子集合並檢查相容性，或用區間動態規劃比較分割，都能求解。其他未證明正確的策略可能只得到次優解。','可列出全部集合求最佳，但成本較高|仍有窮舉及動態規劃可求解|隨意挑選或不完整搜尋可能得到次優解，並非所有非貪婪方法都次優|可定義子問題並比較所有合法分割'],
2:['活動選擇每次選擇結束最早且與已選活動相容的活動。','結束越早，剩下可供後續活動使用的時間越多。把任一最佳解的第一個活動換成最早結束者，不會減少可接的活動數。','短活動若位於關鍵中段，仍可能擋住前後安排|長活動可能占滿整段時間|這是有交換論證支持的安全選擇|早開始的活動可能很晚才結束'],
4:['霍夫曼樹使用兩個子節點表示二進位的兩種分支。','每次取出兩棵樹，建立一個父節點，直到只剩一棵樹，因此結果是一棵二元樹。','圖是較廣義的結構，這裡的特定結構是樹|每個內部節點有兩個子節點|雜湊表以鍵定位槽位|B-Tree 是多路搜尋樹'],
5:['活動相容表示可在同一資源上依序執行。','採半開區間 [s,f)，一個活動結束的時刻可以是下一個的開始時刻。','重疊時會同時占用資源|非零長度且區間相同會衝突|部分重疊仍會衝突|互不重疊即可依序執行'],
7:['一般問題使用局部最佳策略，未必能得到全局最佳。','面額 1、3、4 湊 6，選最大面額得到 4+1+1，共三枚，但 3+3 只要兩枚。必須證明貪婪選擇安全，才能保證整體最佳。','正確與否取決於所求目標及演算法設計，題目著重全局最佳性|反例顯示局部選擇可能錯過整體最佳|每一步的局部最佳正是貪婪的選擇規則|遵守限制的貪婪流程可以建立可行解，但未必最佳'],
8:['full binary tree 指每個內部節點恰有兩個子節點。','霍夫曼每次合併兩棵子樹，新父節點一定有兩個子節點，所以填 full。這與每層填滿、所有葉深度相同的 perfect binary tree 有別。'],
9:['霍夫曼樹的原始字元全部放在葉節點，內部節點表示合併後的頻率。','最低頻率字元通常較早合併，最後得到較深的葉節點。因此依題目要求填 leaves。這個位置特性也適用於其他原始字元。'],
11:['兩個活動只要一個結束後另一個才開始，就能相容。','活動 i 在前時需 sj ≥ fi，活動 j 在前時需 si ≥ fj。這兩個條件是替代關係，不要求同時成立。','半開區間沒有交集就是相容|相同開始時間不能保證相容|表示活動 j 可接在活動 i 後|表示活動 i 可接在活動 j 後'],
12:['貪婪每次依目前狀態做出局部最佳選擇，並固定已做的決定。','例如活動選擇挑最早結束者，再只處理剩下相容的活動，不回頭枚舉其他第一步。選擇安全性需另外證明。','標準貪婪流程不回頭撤銷選擇|每次採當下評估規則最佳的候選|已做的決定固定，不再重選|指逐步做當前選擇，不代表完全忽略後續相容性或限制'],
13:['題目以 n 個候選逐一處理的典型貪婪流程估算選擇次數。','例如掃描 n 個活動，每個活動至多檢查一次，因此用 n 次描述線性次數。實際選中的活動可能少於 n，霍夫曼則合併 n−1 次。','通常需處理多個候選|對半縮小的搜尋才常見這種次數|有限輸入的演算法應終止|本題用 n 表示典型的線性次數，並非每種貪婪都恰做 n 次'],
14:['部分路徑、資源分配與編碼問題具備安全的貪婪選擇。','例如非負權最短路徑可用 Dijkstra，部分背包可依單位價值取用，霍夫曼可逐次合併最小頻率。每個方法都各有適用條件。','一般棋盤搜尋需考慮未來局面與對手，沒有普遍安全的局部規則|特定路徑模型可用貪婪，負權情形要另行分析|部分背包等模型可用，0/1 背包不能直接套用|霍夫曼是標準的貪婪壓縮方法'],
15:['局部最佳是依目前狀態選最有利的一步，全局最佳是整體所有選擇的最佳結果。','活動選擇先挑目前可選且最早結束者，再縮小剩餘問題。','全局最佳是最終目標，需要正確性證明|這正是每一步直接執行的選擇|隨機挑選不是此規則|貪婪不會刻意挑局部最差'],
16:['局部評估若無法反映未來影響，固定選擇就可能錯過最佳解。','0/1 背包只按單位價值挑選，可能留下無法利用的容量，而另一些組合總價值更高。','只走一條選擇路徑，可能漏掉更佳組合|資料量大主要影響成本，本身不是貪婪正確性失敗的理由|局部利益可能犧牲後續安排|流程不撤銷已選內容，錯誤決定就無法靠回溯修補'],
17:['霍夫曼讓高頻字元使用較短的碼，以降低總位元數。','檔案成本為各字元頻率乘碼長後加總。減少常見字元的碼長，能降低較多成本。','降低表示資料所需的位元數|編碼可公開解碼，不提供保密性|不負責把資料按大小排列|不負責查找目標項目'],
18:['原字元位於霍夫曼樹的葉節點，內部節點保存子樹的頻率總和。','從葉節點的頻率開始，每次合併兩個最小值形成父節點，所以每個內部節點有兩個子節點。','目標是最小化加權碼長|走到葉節點才能確定完整字元|非單一字元的標準二進位霍夫曼樹具此性質|葉節點保存原字元頻率，內部節點也會保存合併頻率，並非頻率只能存在葉節點'],
19:['greedy 表示每一步先選目前最有利且合法的候選。','活動選擇先按結束時間排序，再挑最早結束的相容活動，所以填 greedy。'],
20:['霍夫曼需要反覆取得目前頻率最小的兩個節點。','先統計頻率、建立最小優先佇列，反覆取出兩個最小節點合併，再將父節點放回佇列。','頻率是加權碼長的輸入|這是每一步的貪婪選擇|任意分配不能保證前綴性與最少成本|可有效取出當前最小頻率節點'],
23:['可變碼長可讓常見字元用較短表示，降低平均長度。','霍夫曼依輸入頻率建立樹。Morse Code 的常見字母通常採較短碼，但它不是針對每份檔案重新建樹的霍夫曼算法。','ASCII 的碼值分配不按當前字元頻率最佳化|直接依頻率建立最優二進位前綴碼|常見字母通常有較短的點劃表示，這是此處選入的理由|Unicode 的碼位標準不按一份資料的字元頻率配置'],
24:['前綴碼的任一完整碼字，都不是另一個碼字的開頭。','霍夫曼只在葉節點放字元。走到一個字元時就到葉端，無法再沿相同路徑繼續走到另一字元，所以具有前綴性。','重點是避免完整碼字成為另一碼字的開頭|前綴性讓串接碼可逐字解出|不同頻率可產生不同碼長|這正是樹的葉節點編碼所保證的性質'],
25:['frequency 是字元出現頻率。','霍夫曼每次合併最低頻率，並以頻率乘碼長評估成本，因此填 frequency。'],
26:['用二元最小堆實作優先佇列時，霍夫曼建樹為 O(n log n)。','建立 n 個葉節點，做 n−1 次合併。每次兩次 EXTRACT-MIN 與一次 INSERT，各需 O(log n)，所以總成本為 O(n log n)。','硬體記憶體影響實際速度，這裡問演算法操作數|取最小值與插入的成本由佇列實作決定|n 決定節點與合併次數|樹由 n−1 次合併建立，這些操作構成主要工作'],
27:['標準貪婪演算法會固定已做的選擇，再求剩餘子問題。','例如先選一個活動後，直接排除與它衝突的活動，繼續處理剩下候選。','沒有隨機改動已選結果的步驟|決定後固定，符合貪婪特性|不是貪婪的定義|回溯會撤銷選擇，屬另一種搜尋流程'],
28:['optimal 意為最佳，但它不是時間複雜度的完整表示式。','本題題庫答案保留 optimal。題幹把它接在「時間複雜度」前，語意不精確。真正的複雜度要看操作及資料結構，例如已排序活動掃描為 O(n)，含排序為 O(n log n)，最小堆霍夫曼為 O(n log n)。不能由「貪婪」一詞直接推出統一複雜度。'],
29:['貪婪正確性通常要證明安全的第一步，以及剩餘問題仍可由最佳子解組合。','先用交換論證證明某個最佳解能包含貪婪選擇，再在剩餘問題重複同樣論證。','它是另一種求解方法，不是貪婪必備條件|最佳解的剩餘部分必須也是相應子問題的最佳解|貪婪流程固定選擇，不靠回溯枚舉|表示可先安全採取局部最佳選擇'],
30:['霍夫曼的字元碼來自根到葉的路徑。','沒有字元放在另一字元路徑的中途，所以任一碼字都不是另一碼字的前綴，填 prefix。'],
32:['貪婪選擇性質表示存在一個全局最佳解，包含當前依規則做出的局部最佳選擇。','用交換論證把某個最佳解的第一步換成貪婪選擇，若品質不降低，就證明這步安全。','在具備該性質及正確規則時成立|「一定」若解讀為所有最佳解皆包含同一選擇就太強，平手時可有其他最佳解|規則可選最早結束、最大單位價值等，不限最小數值|任意隨機選擇沒有安全性保證'],
33:['貪婪通常只延伸一條選擇路徑，動態規劃保存並比較多個子問題狀態。','活動已排序後只需線性掃描，而一般區間動態規劃還需枚舉分割。這是典型比較，不代表任意兩個實作的成本都有固定大小關係。','常見例子所需狀態與轉移較少|通常不需保存完整狀態表|正確性取決於適用條件，不能以方法名稱判斷誰更精確|標準貪婪常較簡單'],
35:['貪婪逐步固定局部最佳選擇，回溯則能撤銷選擇並探索其他分支。','檢查選項是否描述「選定後繼續縮小問題」，或描述「退回先前狀態重試」。','符合每一步的評估規則|符合由已選內容逐步擴充解的流程|這是撤銷並重試的搜尋方式，不是標準貪婪流程|符合決定後固定的特性'],
39:['活動選擇可以用動態規劃求解，也有更直接的最早結束貪婪法。','動態規劃比較某區間內選哪個活動及前後子問題。正確的兩種方法都達到最大活動數，但若有多個最佳集合，實際選出的集合可能不同。','一般區間動態規劃比排序後掃描的貪婪花更多工作|最佳解拆出的相容區間也必須最佳|可建立合法的區間狀態與轉移|指最佳活動數相同，並不保證平手時輸出同一集合'],
40:['霍夫曼最小化固定字元頻率下的二進位前綴碼加權長度。','從根到葉得到碼字。高頻字元可放較淺處，若高頻字元比低頻字元更深，交換可改善成本。','這與優先縮短高頻字元的原則相反|葉節點不會是另一葉路徑的中途|是高頻傾向較短的定性描述，同頻或不同頻仍可能同碼長|指固定頻率下最小的加權總碼長'],
41:['頻率越高，編碼長度通常越短。','總成本是 Σ 頻率×碼長，將短碼給高頻字元能降低成本。因此選字元出現頻率。此處「成反比」是定性說法，並非碼長恰等於常數除以頻率。','字典項目數不能決定某個字元的碼長|它直接參與加權成本及建樹|碼長等於根到葉的深度，是同向關係|字元總數不是此處比較單一字元碼長的依據'],
43:['貪婪設計需要定義選擇、證明安全性，並分析剩餘子問題。','先把問題寫成逐步選取候選，再證明貪婪選擇可納入某個最佳解，最後用最佳子結構遞迴完成證明。','不要求枚舉所有完整解|是排除局部最佳可能破壞全局最佳的關鍵|先定義候選、限制及選擇規則|確保剩餘部分可用子問題最佳解完成'],
44:['霍夫曼讓高頻字元取得較短路徑。','所有字元仍在葉節點。最高頻率字元通常在較淺的葉節點，也就是距離根較近，並不是把字元放進內部節點。','所有字元本來就在葉節點，沒有指出深度差異|指較淺的葉節點，符合縮短高頻碼的目標|建樹由頻率決定|深層會增加常見字元成本'],
45:['最小生成樹可以用 Kruskal 或 Prim 的安全貪婪選擇求解。','例如 Kruskal 按邊權由小到大，加入不造成環的邊，利用切割性質證明所選邊安全。','標準貪婪可得到最佳生成樹|任意貪婪著色不保證最少顏色|通常用動態規劃比較字串前綴狀態|一般最近鄰貪婪不能保證最短巡迴'],
46:['compatible 表示活動彼此相容。','活動選擇要在同一資源上排出最多互不重疊的活動，因此填 compatible。相鄰活動可以前一個剛結束、下一個就開始。'],
47:['典型貪婪常比同問題的動態規劃保留更少狀態。','例如活動選擇排序後只需 O(n) 掃描，含排序 O(n log n)。這是本題「通常較低」的比較依據，不是所有貪婪與動態規劃都能脫離問題直接比較。','不符合本題的典型比較|典型流程工作量較少|兩種方法不必具有相同成本|特定問題與實作確實需要分別分析，但本題問的是常見趨勢'],
48:['本題用自頂向下描述貪婪先替完整問題做一次選擇，再處理縮小的剩餘問題。','活動選擇先選最早結束者，再排除與它衝突者，對剩餘活動繼續。貪婪也可用迴圈實作，自頂向下不代表一定要使用遞迴。','每一步有明確評估規則|常用來描述從小狀態填表的動態規劃|貪婪不枚舉整個解空間|符合本題先決定一部分、再縮小問題的描述'],
50:['標準無權重活動選擇要最大化可同時安排的活動數量。','只要活動不重疊就可排入，同一個解中每個活動的貢獻都是一個，不以時間長短當收益。','最長活動可能排擠很多短活動|早開始並不保證留最多時間|晚結束可能占滿後段資源|這是標準問題的目標函數'],
51:['最佳子結構表示某個最佳解中使用的子解，也必須是相應子問題的最佳解。','若子解還能改善，替換後就可改善整體，與原解最佳矛盾。具此性質仍不等於任意貪婪規則都正確。','選定安全活動後，剩餘相容活動仍須最佳|合併最小兩頻率後，縮小問題的最優樹可延伸回原問題|安全邊縮約後仍可求剩餘最佳樹|部分背包可依單位價值取用，也具有最佳子結構'],
52:['最早結束的活動留下最早可用的後續起點。','一般輸入先依結束時間排序 O(n log n)，再掃描 O(n)。若已按結束時間排序，掃描本身只需 O(n)。','交換論證保證最大活動數|這裡的空間指後續可用時間|選定後直接處理相容活動|指一般包含排序的總成本，已排序時可更低'],
53:['霍夫曼字典把字元映射到根至葉的二進位路徑。','葉節點深度可能不同，所以碼長可變，但前綴性仍讓串接後能唯一解碼。','任一完整碼字不會是另一碼字的開頭|一般可有不同長度，特殊頻率分布也可能同長|它不依秘密金鑰保護內容|頻率參與合併次序及加權碼長最佳化'],
54:['貪婪只固定安全的一步，動態規劃保存子問題的最佳值並比較轉移。','0/1 背包中單位價值貪婪可能失敗，正確的容量狀態動態規劃則會比較拿與不拿，取得全局最佳。','常見例子狀態少、流程短，但仍要看特定問題|沒有安全性證明的局部規則可能失敗|指狀態、轉移、邊界均正確且完整的模型|相同子問題結果可重用，避免反覆計算'],
55:['貪婪是否最佳取決於問題結構與選擇規則。','活動選擇的最早結束規則可證明正確，0/1 背包的單位價值規則則可能失敗。','活動選擇與霍夫曼都有正確的貪婪法|固定選擇通常比枚舉所有組合少很多工作|缺少貪婪選擇性質時可能失敗|流程常容易描述，但安全性的證明仍可能困難'],
56:['選擇規則容易寫，安全性證明才決定是否可用。','例如活動選擇先排序，每次挑一個活動後刪除不相容候選，剩下同型子問題。','需證明至少有一個最佳解包含這一步|活動選擇、Kruskal 等常先排序，霍夫曼也可用優先佇列|處理一個候選後剩餘問題變小|貪婪通常不枚舉全部可能，但證明仍需涵蓋所有合法情況'],
57:['最佳子結構讓子問題最佳解可組合，貪婪選擇性質讓當前一步可安全固定。','兩者搭配，才能先做局部選擇，再重複求剩餘問題而維持全局最佳。','重疊子問題常是動態規劃重用結果的依據，不能單獨保證貪婪|沒有可利用結構就無從證明安全|這是標準的兩個關鍵性質|不需要是 NP 問題'],
58:['霍夫曼以二元樹表示碼字，以最小優先佇列反覆取最小頻率。','優先佇列可用陣列儲存的二元堆實作，所以陣列也能參與實作，但不代表陣列本身就是編碼樹。','標準建樹不需要後進先出的堆疊作主要結構，遍歷時則可能使用|根到葉路徑表示編碼|能取出當前最小的兩個頻率|可儲存字元資料或實作二元堆'],
59:['local 表示局部。','每一步依目前可見狀態做局部最佳選擇，所以填 local。能否達到 global optimum，還要看規則是否具備貪婪選擇性質。']
};

function category(q){
 const s=q.q;
 if(/背包/.test(s))return '背包問題與貪婪限制';
 if(/活動/.test(s))return /開始時間/.test(s)?'活動選擇逐步計算':/虛擬碼/.test(s)?'活動選擇虛擬碼':'活動選擇基本觀念';
 if(/HUFFMAN/.test(s))return '霍夫曼演算法虛擬碼';
 if(/出現頻率 \(hundred\)/.test(s))return '霍夫曼編碼逐步計算';
 if(/哈夫曼|霍夫曼|編碼方式/.test(s))return '霍夫曼編碼基本觀念';
 return '貪婪策略與正確性';
}
function huffman(q){
 const weights=/\t35\t20/.test(q.q)?[35,20,18,12,10,5]:[45,13,12,16,9,5];
 let serial=0;const queue=weights.map((w,i)=>({w,chars:String.fromCharCode(97+i),serial:serial++})),steps=[];
 while(queue.length>1){queue.sort((a,b)=>a.w-b.w||a.serial-b.serial);const left=queue.shift(),right=queue.shift();const node={w:left.w+right.w,chars:left.chars+right.chars,left,right,serial:serial++};steps.push(`${left.chars}(${left.w}) + ${right.chars}(${right.w}) → ${node.w}`);queue.push(node);}
 const codes={};function visit(n,path){if(!n.left){codes[n.chars]=path;return;}visit(n.left,path+'0');visit(n.right,path+'1');}visit(queue[0],'');
 const words=[...q.q.matchAll(/字元 ([a-f]+) 最終/g)].map(m=>m[1]);const values=words.map(w=>[...w].map(c=>codes[c]).join(''));
 let text='核心觀念\n每次合併目前頻率最小的兩個節點。此處採較小頻率在左標 0、較大在右標 1，從根到葉串接位元得到碼字。\n\n解題步驟\n'+steps.map((s,i)=>`${i+1}. ${s}`).join('\n')+'\n\n各字元編碼\n'+Object.entries(codes).sort().map(([c,v])=>`${c} = ${v}`).join('\n')+'\n\n依填空順序\n'+words.map((w,i)=>`${w}：${[...w].map(c=>`${c}(${codes[c]})`).join(' + ')} = ${values[i]}`).join('\n')+'\n依序填 '+values.join('/')+'。前導 0 必須保留。';
 const issue=values.join('/')!==q.a;
 if(issue)text+='\n\n答案差異\n目前題庫存為 '+q.a+'，與上述逐步推導不同。'+(q.a==='100/1101'?'本題有三格，舊答案漏了字元 a 的 0，完整三格為 0/100/1101。':'按此頻率表及小頻率在左的規則，應得到 '+values.join('/')+'。若採其他左右標記，需一致重建整棵樹，不能只任意更換個別字元的碼。')+' 現有答案保留供對照。';
 return {text,issue:issue?'huffman-source-answer':null};
}
function activity(q){
 const first=/\(si\) 2/.test(q.q),starts=first?[2,1,4,3,6,5,7,9,8,11,13]:[1,3,0,5,3,5,6,8,8,2,12],ends=first?[4,5,6,7,8,9,11,12,13,14,16]:[4,5,6,7,8,9,10,11,12,13,14];
 let last=-Infinity;const chosen=[],rejected=[],steps=[];
 for(let i=0;i<starts.length;i++){const ok=starts[i]>=last;steps.push(`a${i+1} [${starts[i]},${ends[i]})：${last===-Infinity?'尚未選活動':`開始 ${starts[i]} ${ok?'≥':'<'} 上次結束 ${last}`}，${ok?'選入':'略過'}。`);if(ok){chosen.push('a'+(i+1));last=ends[i];}else rejected.push('a'+(i+1));}
 return {text:'核心觀念\n先按結束時間遞增排列，每次只選與上一個已選活動相容者。題目表格已按結束時間排列，直接由左至右掃描。\n\n逐項計算\n'+steps.join('\n')+'\n\n選入集合為 '+chosen.join('')+'，共 '+chosen.length+' 個。未選集合為 '+rejected.join('')+'。\n本題要求'+(/沒有被選中/.test(q.q)?'未選集合，填 '+rejected.join(''):'最優解集合，填 '+chosen.join(''))+'。'};
}
function knapsack(q){
 const small=/W = 40/.test(q.q),items=small?[[70,10],[120,20],[140,25],[60,15]]:[[60,10],[100,20],[120,30]],cap=small?40:50;
 const subsets=[];for(let mask=0;mask<2**items.length;mask++){let value=0,weight=0,names='';items.forEach(([v,w],i)=>{if(mask&(1<<i)){value+=v;weight+=w;names+=String.fromCharCode(65+i);}});if(weight<=cap)subsets.push({names:names||'空集合',weight,value});}
 const best=subsets.reduce((a,b)=>b.value>a.value?b:a);let remaining=cap,total=0,names='';const trace=items.map(([v,w],i)=>{const take=w<=remaining;if(take){remaining-=w;total+=v;names+=String.fromCharCode(65+i);}return `物品 ${String.fromCharCode(65+i)}：單位價值 ${v}/${w}=${v/w}，${take?'拿取':'剩餘容量不足，略過'}，剩餘 ${remaining} 公斤。`;});
 return {text:'核心觀念\n依題目要填物品集合及比較 DP，此處按每件只能整件拿或不拿的 0/1 背包計算。若允許切割，便是另一個模型。\n\n貪婪步驟\n'+trace.join('\n')+`\n貪婪總價值 ${total}，物品 ${names}。\n\n最佳組合核對\n`+subsets.map(s=>`${s.names}：重量 ${s.weight}，價值 ${s.value}`).join('\n')+`\n所有合法組合中最大為 ${best.value}，物品 ${best.names}。DP 可用 V[i,w]=max(V[i−1,w],vi+V[i−1,w−wi]) 比較不拿與拿取物品，得到同一最佳值。\n依序填 ${total}/${names}/${best.value}/${best.names}。`+(small?'\n\n題幹說有 3 個物品，但表格列出四個。此處採表格四個物品計算，現有題幹保留。':'')};
}
function code(q){
 if(/HUFFMAN/.test(q.q)){
  const reverse=/小的在右/.test(q.q),left=reverse?'right[z]':'left[z]',right=reverse?'left[z]':'right[z]';
  return {issue:'huffman-blank-order',text:`核心觀念\n第一次 EXTRACT-MIN 取出最小頻率 x，第二次取出次小頻率 y。父節點 z 保存左右子節點及兩者頻率總和。\n\n逐行推導\n第 5 行將 x 放在${reverse?'右':'左'}子節點，所以第一格填 ${left}。\n第 6 行將 y 放在${reverse?'左':'右'}子節點，所以第二格填 ${right}。\n第 7 行把父節點頻率設為 f[x]+f[y]，因此第三格填 f[z]，第四格填 f[y]。\n第 8 行將合併節點放回優先佇列。n 個葉節點需合併 n−1 次，最後取出根。\n\n答案順序差異\n依畫面由上至下、由左至右的四格順序，應是 ${left}/${right}/f[z]/f[y]。目前題庫存為 ${q.a}，把頻率欄位放在前面，與題面格位順序不同。現有答案保留，使用時須核對實際欄位。`};
 }
 return {text:'核心觀念\n活動已依結束時間排序，i 記錄最後選入的活動，m 是正檢查的候選活動。\n\n逐行推導\n先選 a_1，令 i=1。掃描 m=2 到 n 時，候選開始時間 s_m 必須大於或等於已選活動結束時間 f_i，才沒有重疊。因此第一格填 s_m。相容就把候選活動 a_m 加入集合，第二格填 a_m，接著令 i=m。\n依題目順序填 s_m/a_m，下標以底線表示。'};
}
const reviewed=[];
for(const [i,{question:q}] of rows.entries()){
 let result;
 if(/出現頻率 \(hundred\)/.test(q.q))result=huffman(q);
 else if(/活動選擇.*[\s\S]*開始時間/.test(q.q))result=activity(q);
 else if(/背包最多/.test(q.q))result=knapsack(q);
 else if(/虛擬碼/.test(q.q))result=code(q);
 else {const r=recipes[i+1];assert(r,'Missing recipe '+(i+1));const comments=r[2]?.split('|');if(comments)assert.equal(comments.length,q.opts.length);result={text:'核心觀念\n'+r[0]+'\n\n解題步驟\n'+r[1]+(comments?'\n\n選項判讀\n'+q.opts.map((o,j)=>'「'+o+'」'+comments[j]+'。').join('\n'):'')};}
 reviewed.push({id:q.bookmarkId,unit:'L11',category:category(q),type:q.type,stem:q.q,options:q.opts,answer:q.a,previousExplanation:q.ex,explanation:result.text,...(result.issue?{issue:result.issue}:{})});
}
const before=await loadCourse('algorithms',{live});
const curated=await read('assets/algorithms-content-explanations.json');
const runtime=new Map(before.config.examEntries(['L11']).map(e=>[e.id,e.q]));
for(const r of reviewed){const meta=curated.questions[r.id]??={versions:[]};for(const q of [runtime.get(r.id),rows.find(e=>e.question.bookmarkId===r.id).question].filter(Boolean)){const identity=before.window.courseExplanationContent.identity(q),sourceExplanation=String(q.explanation??q.ex??'');const entry=meta.versions.find(v=>v.identity===identity&&[v.sourceExplanation,v.explanation].includes(sourceExplanation));if(entry)Object.assign(entry,{category:r.category,explanation:r.explanation});else meta.versions.push({identity,sourceExplanation,category:r.category,explanation:r.explanation});}}
curated.date='2026-12-02';
await fs.writeFile('assets/algorithms-content-explanations.json',JSON.stringify(curated,null,2)+'\n');
const snapshot=await read('assets/course-snapshots/algorithms.json');snapshot.data=structuredClone(live);snapshot.generatedAt=new Date().toISOString();
Object.assign(snapshot.data.units.find(u=>u.id==='L11'),{title:'貪婪演算法',label:'L11 · 貪婪演算法',en:'Greedy Algorithms'});
const snapshotJSON=JSON.stringify(snapshot).replaceAll('<','\\u003c');
await fs.writeFile('assets/course-snapshots/algorithms.json',snapshotJSON+'\n');
let html=await fs.readFile('algorithms.html','utf8');
html=html.replace(/(<script id="course-content-explanations" type="application\/json">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+JSON.stringify(curated).replaceAll('<','\\u003c')+b);
html=html.replace(/(<script id="course-community-snapshot" type="application\/json">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+snapshotJSON+b);
html=html.replace(/assets\/topic-order\.js\?[^" ]+/g,'assets/topic-order.js?v=algorithms-l11-20261202');
await fs.writeFile('algorithms.html',html);
const after=await loadCourse('algorithms',{live:snapshot.data}),entries=after.config.examEntries(['L11']);
assert.equal(entries.length,rows.length);assert.deepEqual(orderingIssues(entries,after.window.courseTopicOrder,'algorithms'),[]);
for(const entry of entries){const r=reviewed.find(r=>r.id===entry.id),q=entry.q;assert.equal(q.q??q.stem,r.stem);assert.equal(q.a??q.answer,r.answer);assert.equal(JSON.stringify(q.opts??q.options),JSON.stringify(r.options));assert(after.window.courseQuestionTools.explanationText(q).length>60);assert.equal(entry.topicLabel,r.category);}
await fs.writeFile('content/algorithms-l11-review-20261202.json',JSON.stringify({date:'2026-12-02',status:'draft',course:'algorithms',unit:'L11',title:'貪婪演算法',en:'Greedy Algorithms',sourceRevision:live.revision,count:rows.length,questions:reviewed,order:entries.map((e,i)=>({id:e.id,number:i+1,topic:e.topicLabel,type:e.q.type}))},null,2)+'\n');
console.log(JSON.stringify({count:rows.length,filled:reviewed.filter(r=>!r.previousExplanation).length,topics:[...new Set(entries.map(e=>e.topicLabel))],issues:reviewed.filter(r=>r.issue).map(r=>({id:r.id,issue:r.issue}))}));
