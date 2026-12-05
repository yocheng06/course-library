(() => {
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const arrows={LU:'↖',U:'↑',L:'←'};
 function parse(q){
  if(q?.images?.length||q?.image||q?.imageUrl)return null;
  const text=String(q?.q??q?.stem??'');
  // Only the reviewed L10 templates; do not invent a rule for new conditions.
  if(!/^最長共同子序列/.test(text))return null;
  const m=text.match(/已知S1\s*=\s*([A-Z]+)\s+S2\s*=\s*([A-Z]+)[,，]/);
  if(!m||!['ABCBDAB/BDCABA','ABAZDC/BACZDBA'].includes(m[1]+'/'+m[2]))return null;
  const tail=text.split(/請完成\s*LCS\s*計算並回答/).at(-1).trim();
  const points=[...tail.matchAll(/\[(\d+),(\d+)\]/g)].map(x=>[Number(x[1]),Number(x[2])]);
  if(points.length!==3&&!/^根據課本的\s*回溯矩陣\s*最後輸出的\s*字串是\s*[_\[\]\d]+\s*格式\s*[:：]\s*ABCD$/.test(tail))return null;
  if(points.length===3){
   const remainder=tail.replace(/\[\d+,\d+\]/g,'').replace(/[_\[\]\d]+/g,'').replace(/\s+/g,'');
   if(remainder!=='(請用數字)箭頭左上請填LU上請填U左請填L(請用數字)箭頭(請用數字)箭頭')return null;
   if(points.some(([i,j])=>i<1||i>m[1].length||j<1||j>m[2].length))return null;
  }
  return {x:m[1],y:m[2],points};
 }
 function trace({x,y}){
  const grid=Array.from({length:x.length+1},()=>Array(y.length+1).fill(0)),dirs=grid.map(r=>r.map(()=>'')),cells=[];
  for(let i=1;i<=x.length;i++)for(let j=1;j<=y.length;j++){
   const same=x[i-1]===y[j-1],up=grid[i-1][j],left=grid[i][j-1],diagonal=grid[i-1][j-1];
   dirs[i][j]=same?'LU':up>=left?'U':'L';grid[i][j]=same?diagonal+1:Math.max(up,left);
   cells.push({i,j,same,up,left,diagonal,value:grid[i][j],dir:dirs[i][j]});
  }
  const path=[];let i=x.length,j=y.length,collected='';
  while(i>0&&j>0){const dir=dirs[i][j];if(dir==='LU')collected+=x[i-1];path.push({i,j,dir,collected});if(dir!=='L')i--;if(dir!=='U')j--;}
  return {x,y,grid,dirs,cells,path,result:[...collected].reverse().join('')};
 }
 function body(input,data,step){
  const {x,y,grid,dirs,cells,path}=data,total=cells.length,back=Math.max(0,step-total),current=step>0?(step<=total?cells[step-1]:path[Math.min(back-1,path.length-1)]):null;
  const visited=path.slice(0,back),collected=visited.at(-1)?.collected??'',finished=step===total+path.length;
  const labels=step<=total?`填表 ${step}／${total}`:`回溯 ${back}／${path.length}`;
  let note='第 0 列和第 0 欄都是 0；下一步從 [1,1] 開始。';
  if(current&&step<=total){const s=current;note=s.same?`${x[s.i-1]}＝${y[s.j-1]}：取左上 ${s.diagonal}＋1＝${s.value}，箭頭 ↖（LU）。`:`${x[s.i-1]}≠${y[s.j-1]}：上方 ${s.up}、左方 ${s.left}，${s.up===s.left?'平手向上':s.dir==='U'?'上方較大':'左方較大'}，填 ${s.value}，箭頭 ${arrows[s.dir]}（${s.dir}）。`;}
  if(current&&back){note=`[${current.i},${current.j}] 沿 ${arrows[current.dir]}（${current.dir}）${current.dir==='LU'?'，收集 '+x[current.i-1]:'，略過目前字元'}。${finished?'已到邊界，反轉收集字元得到 '+data.result+'。':''}`;}
  let html=`<p role="status" aria-live="polite">${labels} · ${esc(note)}</p><div class="lcs-table-scroll" tabindex="0" role="region" aria-label="LCS 長度與箭頭矩陣，可左右捲動"><table><caption>列：S1＝${x}；欄：S2＝${y} · 數值表示前綴的 LCS 長度</caption><thead><tr><th scope="col">i／j</th>${['∅',...y].map((c,j)=>`<th scope="col" class="${current?.j===j?'lcs-axis':''}">${j}<br>${c}</th>`).join('')}</tr></thead><tbody>`;
  for(let i=0;i<=x.length;i++){
   html+=`<tr><th scope="row" class="${current?.i===i?'lcs-axis':''}">${i} ${i?x[i-1]:'∅'}</th>`;
   for(let j=0;j<=y.length;j++){
    const known=!i||!j||(i-1)*y.length+j<=step,active=current?.i===i&&current?.j===j,seen=visited.some(p=>p.i===i&&p.j===j);
    const ref=current&&step<=total&&((i===current.i-1&&j===current.j)||(i===current.i&&j===current.j-1)||(i===current.i-1&&j===current.j-1));
    const target=input.points.some(p=>p[0]===i&&p[1]===j);
    html+=`<td class="${active?'lcs-current ':''}${ref?'lcs-reference ':''}${seen?'lcs-path ':''}${target?'lcs-target':''}" aria-label="[${i},${j}] ${known?grid[i][j]+(dirs[i][j]?' '+dirs[i][j]:''):'尚未計算'}">${known?grid[i][j]:'—'}${known&&dirs[i][j]?`<small>${arrows[dirs[i][j]]} ${dirs[i][j]}</small>`:''}${target?'<small>本題填空</small>':''}</td>`;
   }
   html+='</tr>';
  }
  html+='</tbody></table></div><p class="lcs-legend">粗框：目前格 · 底色：參考格 · 虛線框：已走回溯路徑<br>↖ LU：左上 · ↑ U：上 · ← L：左 · 平手向上</p>';
  if(back)html+=`<div class="lcs-result"><p>回溯收集（倒序）：<strong>${[...collected].join(' → ')||'尚未收集'}</strong></p><p>${finished?'正向答案':'目前正向片段'}：<strong>${[...collected].reverse().join('')||'—'}</strong>${finished?' · 長度 '+grid[x.length][y.length]:''}</p></div>`;
  if(step>=total&&input.points.length)html+=`<p>本題依填空順序：${input.points.map(([i,j])=>`[${i},${j}]＝${grid[i][j]}／${dirs[i][j]}`).join('；')}。</p>`;
  return html;
 }
 function controls(root,step,last){root.querySelector('[data-lcs-action="previous"]').disabled=step===0;root.querySelector('[data-lcs-action="next"]').disabled=step===last;}
 function markup(q){const input=parse(q);if(!input)return '';const data=trace(input);return `<section class="lcs-walkthrough" data-lcs-input="${esc(JSON.stringify(input))}" data-lcs-step="0" aria-label="LCS 填表與回溯逐步演示"><h4>LCS：先填表，再沿箭頭回溯</h4><p>字元可以不連續，但順序不能改。不同字元時比較上、左，平手固定向上。</p><div class="lcs-controls"><button type="button" data-lcs-action="previous" disabled>← 上一步</button><button type="button" data-lcs-action="next">下一步 →</button><button type="button" data-lcs-action="table">完成填表</button><button type="button" data-lcs-action="backtrack">開始回溯</button><button type="button" data-lcs-action="restart">重新開始</button><button type="button" data-lcs-action="finish">看完成結果</button></div><div data-lcs-body>${body(input,data,0)}</div></section>`;}
 function explanation(q,text,render){
  if(!parse(q))return null;
  const parts=text.split(/解題步驟[：:]\s*/);
  // Keep conclusions and question-specific caveats visible; retain the original text in full.
  const tail=parts.length===2?parts[1].split(/\n\s*\n/).filter(b=>!/^(?:橫向字串|i=|回溯步驟[：:])/.test(b.trim())).join('\n\n'):'';
  const input=parse(q),data=trace(input),recorded=String(q.a??q.answer??'').trim();
  const warning=!input.points.length&&recorded&&recorded!==data.result?`<p class="lcs-answer-warning"><strong>條件與答案差異：</strong>依本題字串與平手向上規則，回溯得到 ${data.result}；目前收錄答案為 ${esc(recorded)}，原答案保留，請對照下方完整說明。</p>`:'';
  const fallback=parts.length===2?'':text.split(/由短前綴往右、往下填表[：:]/)[0];
  return markup(q)+warning+(parts.length===2?render(parts[0])+render(tail):render(fallback))+`<details class="lcs-full-calculation"><summary>查看完整文字計算</summary>${render(text)}</details>`;
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-lcs-action]'),root=button?.closest('[data-lcs-input]');if(!root)return;
  let input;try{input=JSON.parse(root.dataset.lcsInput);}catch{return;}
  const data=trace(input),total=data.cells.length,last=total+data.path.length,old=Number(root.dataset.lcsStep),action=button.dataset.lcsAction;
  const step=action==='restart'?0:action==='finish'?last:action==='table'?total:action==='backtrack'?total+1:Math.max(0,Math.min(last,old+(action==='next'?1:-1)));
  root.dataset.lcsStep=String(step);root.querySelector('[data-lcs-body]').innerHTML=body(input,data,step);controls(root,step,last);
 });
 window.courseLCS={parse,trace,markup,explanation};
})();
