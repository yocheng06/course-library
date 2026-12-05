(() => {
 'use strict';
 const template='以下水果編號、單價與重量 NO NAME WEIGHT VALUE 0 李子 4KG NT4500 1 蘋果 5KG NT5700 2 橘子 2KG NT2250 3 草莓 1KG NT1100 4 甜瓜 6KG NT6700 有一個小偷的背包負重最多可達8公斤，小偷希望在背包中裝入負重範圍內最高總價之物品。注意，水果不能切割。 ____________ (請用數字回答) 最後取的水果是那些 ____________ 填編號 由小到大 格式 : 012';
 const normalize=v=>String(v??'').replace(/\[__\d+__\]/g,'____________').replace(/\s+/g,'');
 function parse(q){
  if(q?.images?.length||q?.image||q?.imageUrl||normalize(q?.q??q?.stem)!==normalize(template))return null;
  return {capacity:8,items:[{id:0,name:'李子',weight:4,value:4500},{id:1,name:'蘋果',weight:5,value:5700},{id:2,name:'橘子',weight:2,value:2250},{id:3,name:'草莓',weight:1,value:1100},{id:4,name:'甜瓜',weight:6,value:6700}]};
 }
 function trace({capacity,items}){
  const grid=Array.from({length:items.length+1},()=>Array(capacity+1).fill(0)),cells=[];
  for(let i=1;i<=items.length;i++)for(let w=0;w<=capacity;w++){
   const item=items[i-1],skip=grid[i-1][w],fits=w>=item.weight,remaining=w-item.weight,take=fits?grid[i-1][remaining]+item.value:null;
   grid[i][w]=fits?Math.max(skip,take):skip;
   cells.push({i,w,item,skip,take,remaining,value:grid[i][w],chosen:fits&&take>skip});
  }
  const path=[];let w=capacity,ids=[];
  for(let i=items.length;i>0;i--){const item=items[i-1],chosen=grid[i][w]!==grid[i-1][w];if(chosen)ids.push(item.id);path.push({i,w,item,chosen,nextW:chosen?w-item.weight:w,ids:ids.slice()});if(chosen)w-=item.weight;}
  ids.sort((a,b)=>a-b);
  return {grid,cells,path,ids,maximum:grid[items.length][capacity]};
 }
 function body(input,d,step){
  const {items,capacity}=input,total=d.cells.length,back=Math.max(0,step-total),s=step?step<=total?d.cells[step-1]:d.path[back-1]:null,done=step===total+d.path.length;
  let note='先填第 0 列：沒有水果可選，任何容量的最高價值都是 0。';
  if(s&&step<=total)note=s.take===null?`考慮${s.item.name}，容量 ${s.w} 公斤：重量 ${s.item.weight} 公斤放不下，沿用上一列 ${s.skip} 元。`:`考慮${s.item.name}，容量 ${s.w} 公斤：不拿＝${s.skip}；拿一次＝上一列容量 ${s.remaining} 的 ${d.grid[s.i-1][s.remaining]}＋${s.item.value}＝${s.take}。取 ${s.value} 元${s.skip===s.take?'；平手先保留不拿的方案':''}。`;
  if(back)note=`回溯${s.item.name}：${s.chosen?`目前 ${d.grid[s.i][s.w]} 與上一列 ${d.grid[s.i-1][s.w]} 不同，拿取；剩餘容量 ${s.w}−${s.item.weight}＝${s.nextW}`:`目前 ${d.grid[s.i][s.w]} 與上一列相同，不拿；剩餘容量仍為 ${s.nextW}`} 公斤。`;
  let html=`<p role="status" aria-live="polite">${step<=total?'填表 '+step+'／'+total:'回溯 '+back+'／'+d.path.length} · ${note}</p>`;
  if(s&&step<=total)html+=`<div class="knapsack-comparison"><div class="${s.take===null||s.skip>=s.take?'knapsack-best':''}"><strong>不拿${s.item.name}</strong><br>上一列、相同容量 ${s.w}<br>${s.skip} 元</div><div class="${s.take!==null&&s.take>s.skip?'knapsack-best':''}"><strong>拿${s.item.name}一次</strong><br>${s.take===null?'重量超出容量，不能拿':`上一列、剩餘容量 ${s.remaining}<br>${d.grid[s.i-1][s.remaining]}＋${s.item.value}＝${s.take} 元`}</div></div>`;
  html+=`<div class="lcs-table-scroll" role="region" tabindex="0" aria-label="背包動態規劃表，可左右捲動"><table><caption>每格：前幾件水果、容量不超過 w 公斤時的最高價值（元）</caption><thead><tr><th scope="col">已考慮水果／容量</th>${Array.from({length:capacity+1},(_,w)=>`<th scope="col">${w} kg</th>`).join('')}</tr></thead><tbody>`;
  for(let i=0;i<=items.length;i++){
   const item=items[i-1];html+=`<tr><th scope="row">${i?`${item.id} ${item.name}<small>${item.weight} kg／${item.value} 元</small>`:'未拿任何水果'}</th>`;
   for(let w=0;w<=capacity;w++){
    const known=!i||(i-1)*(capacity+1)+w<step,current=s?.i===i&&s?.w===w,visited=back&&d.path.slice(0,back).some(p=>p.i===i&&p.w===w);
    const reference=s&&step<=total&&i===s.i-1&&(w===s.w||(s.take!==null&&w===s.remaining));
    html+=`<td class="${current?'lcs-current ':''}${reference?'lcs-reference ':''}${visited?'lcs-path':''}" aria-label="第 ${i} 列，容量 ${w} 公斤，${known?d.grid[i][w]+' 元':'尚未計算'}">${known?d.grid[i][w]:'—'}</td>`;
   }
   html+='</tr>';
  }
  html+='</tbody></table></div><p class="lcs-legend">粗框：目前格 · 底色：上一列參考格 · 虛線框：回溯路徑<br>拿與不拿都讀上一列，每件水果最多拿一次；同價值時先不拿。</p>';
  if(back){const selected=d.path[back-1].ids.slice().sort((a,b)=>a-b),fruits=items.filter(f=>selected.includes(f.id));html+=`<div class="lcs-result"><p>${done?'最後選取':'目前已選取'}：<strong>${fruits.map(f=>f.id+' '+f.name).join('、')||'尚未選取'}</strong></p><p>重量 ${fruits.reduce((a,f)=>a+f.weight,0)}／${capacity} 公斤 · 價值 ${fruits.reduce((a,f)=>a+f.value,0)} 元</p>${done?`<p>最高總價 ${d.maximum} 元；編號由小到大 ${d.ids.join('')}。兩格依序填 <strong>${d.maximum}/${d.ids.join('')}</strong>。</p>`:''}</div>`;}
  return html;
 }
 function markup(q){const input=parse(q);if(!input)return '';const d=trace(input);return `<section class="lcs-walkthrough knapsack-walkthrough" data-knapsack-step="0" aria-label="0/1 背包填表與回溯逐步演示"><h4>0/1 背包：比較拿與不拿，再回溯水果</h4><p>容量最多 8 公斤；每件最多拿一次，不能切割。不必剛好裝滿，目標是總價最高。</p><div class="lcs-controls">${[['previous','← 上一步'],['next','下一步 →'],['table','完成填表'],['backtrack','開始回溯'],['restart','重新開始'],['finish','看完成結果']].map(([action,label])=>`<button type="button" data-knapsack-action="${action}" ${action==='previous'?'disabled':''}>${label}</button>`).join('')}</div><div data-knapsack-body>${body(input,d,0)}</div></section>`;}
 function explanation(q,text,render){if(!parse(q))return null;const parts=text.split(/解題步驟[：:]\s*/);return markup(q)+(parts.length===2?render(parts[0]):'')+`<details class="lcs-full-calculation"><summary>查看完整文字計算</summary>${render(text)}</details>`;}
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-knapsack-action]'),root=button?.closest('[data-knapsack-step]');if(!root)return;
  const input=parse({q:template}),d=trace(input),last=d.cells.length+d.path.length,old=Number(root.dataset.knapsackStep),action=button.dataset.knapsackAction;
  const step=action==='restart'?0:action==='finish'?last:action==='table'?d.cells.length:action==='backtrack'?d.cells.length+1:Math.max(0,Math.min(last,old+(action==='next'?1:-1)));
  root.dataset.knapsackStep=String(step);root.querySelector('[data-knapsack-body]').innerHTML=body(input,d,step);root.querySelector('[data-knapsack-action="previous"]').disabled=step===0;root.querySelector('[data-knapsack-action="next"]').disabled=step===last;
 });
 window.courseKnapsack={parse,trace,markup,explanation};
})();
