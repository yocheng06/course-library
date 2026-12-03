(() => {
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const numbers=s=>s.trim().split(/\s+/).map(Number),cache=new Map();
 function parse(q){
  if(q?.images?.length||q?.image||q?.imageUrl)return null;
  const t=String(q?.q??q?.stem??'').normalize('NFKC').replace(/\[__\d+__\]/g,'____________').replace(/\s+/g,' ').trim();
  let m=t.match(/^已知某檔案中僅包含 6 個字元\(a 到 f\),其出現頻率如下表所示\(單位:百次\)。 字元 a b c d e f 出現頻率 \(hundred\) ([\d ]+) 請使用霍夫曼編碼法\(Huffman Coding\)構建最優前綴碼\(Optimal Prefix Code\)樹 ((?:字元 [a-f]+ 最終霍夫曼編碼 _+ )+)用二進位表示$/);
  if(m){const frequencies=numbers(m[1]),words=[...m[2].matchAll(/字元 ([a-f]+) /g)].map(x=>x[1]);if(frequencies.length!==6||frequencies.some(v=>!Number.isSafeInteger(v)||v<1||v>1e6))return null;return {kind:'huffman',frequencies,words};}
  m=t.match(/^活動選擇問題\(Activity-Selection Problem\) 項目 \/ 活動 \(i\) ((?:a\d+ )+)開始時間 \(si\) ([\d ]+) 結束時間 \(fi\) ([\d ]+) 寫出最終最優解集合(中 沒有被選中的項目)? _+ \(請由編號小的寫到大的 EX a1a2a3a10a11\)$/);
  if(m){const names=m[1].trim().split(' '),starts=numbers(m[2]),finishes=numbers(m[3]);if(names.length<2||names.length>20||new Set(names).size!==names.length||starts.length!==names.length||finishes.length!==names.length||starts.some((s,i)=>!Number.isSafeInteger(s)||s<0||s>=finishes[i]||finishes[i]>1e6))return null;return {kind:'activity',items:names.map((name,i)=>({name,start:starts[i],finish:finishes[i]})),excluded:!!m[4]};}
  m=t.match(/^有一個背包最多可裝重量 W = (\d+) 公斤的物品。 現有 3 個物品,其重量與價值如下表所示。 物品 \(i\) ((?:[A-Z] )+)價值 \(vi\) ([\d ]+) 重量 \(wi\) ([\d kg]+) 請以貪婪演算法\(Greedy\) 以單位價值最高策略求解 算總價值 _+ \(填數字\),還有是拿的物品 _+ \(格式 : ABC\) 請以動態規劃\(DP\) 求解 算總價值 _+ \(填數字\),還有是拿的物品 _+ \(格式 : ABC\)$/);
  if(m){const capacity=Number(m[1]),names=m[2].trim().split(' '),values=numbers(m[3]),weights=numbers(m[4].replace(/kg/g,' '));if(capacity<1||capacity>100||names.length<2||names.length>8||new Set(names).size!==names.length||values.length!==names.length||weights.length!==names.length||[...values,...weights].some(v=>!Number.isSafeInteger(v)||v<1||v>10000))return null;return {kind:'knapsack',capacity,items:names.map((name,i)=>({name,value:values[i],weight:weights[i]}))};}
  return null;
 }
 function huffman(input){
  let serial=0,forest=input.frequencies.map((frequency,i)=>({id:serial++,frequency,label:String.fromCharCode(97+i)}));const states=[{forest:forest.slice()}];
  const sort=()=>forest.sort((a,b)=>a.frequency-b.frequency||a.id-b.id);sort();states[0].forest=forest.slice();
  while(forest.length>1){const left=forest.shift(),right=forest.shift(),parent={id:serial++,frequency:left.frequency+right.frequency,left,right};forest.push(parent);sort();states.push({forest:forest.slice(),left,right,parent});}
  const codes={};function visit(node,path){if(node.label)codes[node.label]=path;else{visit(node.left,path+'0');visit(node.right,path+'1');}}visit(forest[0],'');
  return {input,states,codes,encoded:input.words.map(word=>[...word].map(c=>codes[c]).join(''))};
 }
 function activity(input){
  const items=input.items.slice().sort((a,b)=>a.finish-b.finish||Number(a.name.slice(1))-Number(b.name.slice(1))),selected=[],states=[{selected:[],last:null}];let last=null;
  for(const item of items){const previous=last,accept=last===null||item.start>=last;if(accept){selected.push(item.name);last=item.finish;}states.push({item,accept,previous,last,selected:selected.slice()});}
  const byIndex=a=>a.sort((a,b)=>Number(a.slice(1))-Number(b.slice(1))).join('');
  return {input,items,states,selected:byIndex(selected.slice()),excluded:byIndex(items.filter(x=>!selected.includes(x.name)).map(x=>x.name))};
 }
 function knapsack(input){
  const {items,capacity}=input,ranked=items.slice();
  ranked.sort((a,b)=>b.value*a.weight-a.value*b.weight||items.indexOf(a)-items.indexOf(b));
  const selected=[],states=[{kind:'initial',selected:[],weight:0,value:0}],n=items.length,table=Array.from({length:n+1},()=>Array(capacity+1).fill(0));let weight=0,value=0;
  for(const item of ranked){const previous=weight,accept=weight+item.weight<=capacity;if(accept){weight+=item.weight;value+=item.value;selected.push(item.name);}states.push({kind:'greedy',item,accept,previous,weight,value,selected:selected.slice()});}
  const greedy={value,weight,selected:selected.join('')};
  for(let i=1;i<=n;i++){const item=items[i-1];for(let w=0;w<=capacity;w++)table[i][w]=Math.max(table[i-1][w],w>=item.weight?item.value+table[i-1][w-item.weight]:0);states.push({kind:'dp',row:i,item,skip:table[i-1][capacity],take:capacity>=item.weight?item.value+table[i-1][capacity-item.weight]:null,value:table[i][capacity]});}
  let w=capacity;const best=[];for(let i=n;i>0;i--)if(table[i][w]!==table[i-1][w]){best.unshift(items[i-1].name);w-=items[i-1].weight;}
  return {input,states,ranked,table,greedy,best:{value:table[n][capacity],selected:best.join('')}};
 }
 function trace(input){return input.kind==='huffman'?huffman(input):input.kind==='activity'?activity(input):knapsack(input);}
 function dataFor(input){const key=JSON.stringify(input);if(!cache.has(key)){if(cache.size>=40)cache.delete(cache.keys().next().value);cache.set(key,trace(input));}return cache.get(key);}
 const label=node=>node.label||'合併節點';
 function tree(node,current){
  const leaves=n=>n.label?1:leaves(n.left)+leaves(n.right),depth=n=>n.label?0:1+Math.max(depth(n.left),depth(n.right)),width=leaves(node)*60,height=(depth(node)+1)*64;let paths='',nodes='';
  function draw(n,start,end,level){const x=(start+end)/2,y=level*64+24;
   if(!n.label){const mid=start+(end-start)*leaves(n.left)/leaves(n),lx=(start+mid)/2,rx=(mid+end)/2;for(const [cx,bit]of [[lx,'0'],[rx,'1']])paths+=`<line x1="${x}" y1="${y+12}" x2="${cx}" y2="${y+52}"/><text x="${(x+cx)/2+(bit==='0'?-7:7)}" y="${y+34}">${bit}</text>`;draw(n.left,start,mid,level+1);draw(n.right,mid,end,level+1);}
   nodes+=`<g class="${n.id===current?'greedy-node-current':''}"><circle cx="${x}" cy="${y}" r="19"/><text x="${x}" y="${y+4}">${n.frequency}</text>${n.label?`<text class="greedy-leaf" x="${x}" y="${y+34}">${n.label}</text>`:''}</g>`;
  }draw(node,0,width,0);return `<svg class="greedy-tree" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label(node)}，總頻率 ${node.frequency}；左邊 0，右邊 1">${paths}${nodes}</svg>`;
 }
 function table(headers,rows,caption){return `<div class="greedy-scroll" tabindex="0" role="region" aria-label="${esc(caption)}，可左右捲動"><table><caption>${esc(caption)}</caption><thead><tr>${headers.map(x=>`<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
 function huffmanBody(d,index){
  const s=d.states[index],complete=index===d.states.length-1;
  return `<p class="greedy-step-detail">${s.parent?`取出 ${label(s.left)}(${s.left.frequency}) 與 ${label(s.right)}(${s.right.frequency})：${s.left.frequency} + ${s.right.frequency} = ${s.parent.frequency}，合併後放回佇列。`:'先依頻率排序；下一步取出最小的兩棵樹。'}</p><p>目前佇列（由小到大）：${s.forest.map(n=>`${label(n)} ${n.frequency}`).join(' → ')}</p><div class="greedy-scroll" tabindex="0" role="region" aria-label="霍夫曼森林，可左右捲動"><div class="greedy-forest">${s.forest.map(n=>tree(n,s.parent?.id)).join('')}</div></div><p>左邊標 0、右邊標 1；較小頻率放左邊。頻率相同時依加入佇列順序處理。</p>${complete?table(['字元','頻率（百次）','由根到葉的編碼'],Object.entries(d.codes).sort().map(([c,code])=>[c,d.input.frequencies[c.charCodeAt(0)-97],code]),'完成後的字元編碼')+d.input.words.map((word,i)=>`<p class="greedy-encoded">${esc(word)}：${[...word].map(c=>`${c}(${d.codes[c]})`).join(' + ')} = <strong>${d.encoded[i]}</strong></p>`).join(''):''}`;
 }
 function activityBody(d,index){
  const s=d.states[index],max=Math.max(...d.items.map(x=>x.finish)),chosen=new Set(s.selected);
  return `<p class="greedy-step-detail">${s.item?`${s.item.name} [${s.item.start},${s.item.finish})：${s.previous===null?'尚未選活動':`開始 ${s.item.start} ${s.accept?'≥':'<'} 上次結束 ${s.previous}`}，${s.accept?'選入':'與已選活動重疊，略過'}。`:'按結束時間由小到大檢查；開始時間等於上次結束也可以選。'}</p><div class="greedy-scroll" tabindex="0" role="region" aria-label="活動時間線，可左右捲動"><div class="greedy-timeline"><div class="greedy-time-scale"><span>時間 0</span><span>${max}</span></div>${d.items.map((item,i)=>{
   const state=i<index?(chosen.has(item.name)?'chosen':'skipped'):'pending',current=i===index-1;
   return `<div class="greedy-activity ${current?'greedy-active':''}"><strong>${esc(item.name)}</strong><div class="greedy-time-track"><span class="greedy-time-bar greedy-${state}" style="margin-left:${item.start/max*100}%;width:${(item.finish-item.start)/max*100}%" aria-label="${item.name}，${item.start} 至 ${item.finish}"></span></div><span>${item.start}–${item.finish}</span><span>${state==='chosen'?'已選':state==='skipped'?'略過':'未檢查'}</span></div>`;
  }).join('')}</div></div><p>已選：<strong>${s.selected.join('、')||'尚未選取'}</strong> · ${s.selected.length} 個；下次開始須 ≥ ${s.last??'第一個活動的開始時間'}。</p>${index===d.states.length-1?`<p>選入集合：${d.selected}；未選集合：${d.excluded}。</p><p><strong>本題問${d.input.excluded?'沒有被選中':'最優解集合'}：${d.input.excluded?d.excluded:d.selected}</strong></p>`:''}`;
 }
 const gcd=(a,b)=>b?gcd(b,a%b):a;
 function knapsackBody(d,index){
  const {input:{items,capacity},states}=d,s=states[index],dp=s.kind==='dp',complete=index===states.length-1;
  let html=table(['物品','重量 kg','價值','單位價值'],d.ranked.map(x=>[x.name,x.weight,x.value,Number((x.value/x.weight).toFixed(4))]),'單位價值由高到低；每件只能整件拿或不拿');
  const current=dp?d.greedy:s;
  const selectedText=Array.isArray(current.selected)?current.selected.join(''):current.selected;
  html+=`<p class="greedy-step-detail">${s.kind==='initial'?'先做單位價值貪婪，再逐列比較 DP 的拿與不拿。':dp?`DP 納入物品 ${s.item.name}，容量 ${capacity}：不拿 = ${s.skip}；拿取 = ${s.take===null?'放不下':s.item.value+' + '+d.table[s.row-1][capacity-s.item.weight]+' = '+s.take}；取最大 ${s.value}。`:`檢查 ${s.item.name}：目前 ${s.previous} + 物品 ${s.item.weight} ${s.accept?'≤':'>'} 容量 ${capacity}，${s.accept?'整件拿取':'放不下，略過'}。`}</p><p>貪婪已拿：${selectedText||'尚未拿取'} · 價值 ${current.value} · 重量 ${current.weight}/${capacity} kg</p><div class="greedy-capacity" role="img" aria-label="貪婪已用 ${current.weight}，容量 ${capacity}"><span style="width:${current.weight/capacity*100}%"></span></div>`;
  if(dp){const unit=items.map(x=>x.weight).reduce(gcd,capacity),columns=Array.from({length:capacity/unit+1},(_,i)=>i*unit);
   html+=table(['已考慮物品／容量',...columns],d.table.slice(0,s.row+1).map((row,i)=>[i?items.slice(0,i).map(x=>x.name).join(''):'未拿任何物品',...columns.map(w=>row[w])]),'DP 最佳價值表；每列只讀取上一列，避免重複拿同一件物品');
  }
  if(complete)html+=`<p><strong>貪婪：${d.greedy.value}，${d.greedy.selected}；DP：${d.best.value}，${d.best.selected}。</strong></p><p>DP 從最後一列回溯：本列比上一列更好才拿該物品，再扣除它的重量。本題依序填 ${d.greedy.value}/${d.greedy.selected}/${d.best.value}/${d.best.selected}。</p>`;
  return html;
 }
 function body(d,index){return d.input.kind==='huffman'?huffmanBody(d,index):d.input.kind==='activity'?activityBody(d,index):knapsackBody(d,index);}
 function status(d,index){const last=d.states.length-1;if(index===0)return '第 0／'+last+' 步：尚未開始';return `第 ${index}／${last} 步：`+(d.input.kind==='huffman'?(index===last?'合併完成，沿路讀取編碼':'合併兩個最小頻率'):d.input.kind==='activity'?(index===last?'活動檢查完成':'檢查 '+d.states[index].item.name):d.states[index].kind==='dp'?'DP 比較拿與不拿':'單位價值貪婪');}
 function markup(q){
  const input=parse(q);if(!input)return '';const d=dataFor(input),title={huffman:'霍夫曼編碼：一步一步合併建樹',activity:'活動選擇：一步一步看選入與略過',knapsack:'0/1 背包：比較貪婪與動態規劃'}[input.kind];
  return `<section class="greedy-walkthrough" data-greedy-input="${esc(JSON.stringify(input))}" data-greedy-step="0" aria-label="${title}"><h4>${title}</h4><div class="greedy-controls"><button type="button" data-greedy-action="previous" disabled>← 上一步</button><button type="button" data-greedy-action="next">下一步 →</button><button type="button" data-greedy-action="restart">重新開始</button><button type="button" data-greedy-action="finish">看完成結果</button></div><p data-greedy-status role="status" aria-live="polite">${status(d,0)}</p><div data-greedy-body>${body(d,0)}</div></section>`;
 }
 function explanation(q,text,render){if(!parse(q))return null;const kept=text.split(/\n\s*\n/).filter(block=>!/^\s*(解題步驟|各字元編碼|逐項計算|貪婪步驟|最佳組合核對)[：:]?\s*\n/.test(block)).join('\n\n');return markup(q)+`<div class="greedy-answer-summary">${render(kept)}</div><details class="greedy-full-calculation"><summary>查看完整文字計算</summary>${render(text)}</details>`;}
 document.addEventListener('click',event=>{const button=event.target.closest?.('[data-greedy-action]'),root=button?.closest('[data-greedy-input]');if(!root)return;let d;try{d=dataFor(JSON.parse(root.dataset.greedyInput));}catch{return;}const last=d.states.length-1,current=Number(root.dataset.greedyStep),action=button.dataset.greedyAction,index=action==='restart'?0:action==='finish'?last:Math.max(0,Math.min(last,current+(action==='next'?1:-1)));root.dataset.greedyStep=String(index);root.querySelector('[data-greedy-body]').innerHTML=body(d,index);root.querySelector('[data-greedy-status]').textContent=status(d,index);root.querySelector('[data-greedy-action="previous"]').disabled=index===0;root.querySelector('[data-greedy-action="next"]').disabled=index===last;});
 window.courseGreedy={parse,trace,markup,explanation};
})();
