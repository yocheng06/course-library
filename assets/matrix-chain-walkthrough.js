(() => {
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const name=(i,j)=>Array.from({length:j-i+1},(_,k)=>String.fromCharCode(65+i+k)).join('');
 const cache=new Map();
 // Match complete known text templates; extra conditions must retain their own explanation.
 const suffixes=new Set(['',
  '請回答(1)____________(2)____________(10)____________(請用數字回答)',
  '請回答(1)____________(2)____________(3)____________(請用數字回答)',
  '請回答(ABC)結合方式____________格式EX(A(BC))(ABCD)結合方式____________格式EX(A(B(CD))',
  '請回答(6)____________(請用數字回答)(7)____________(請用數字回答)已知最少次數的相乘之矩陣結合(AB)一定要先做____________寫出相乘的結合式子EX((A((BC)D)))']);
 function parse(q){
  if(q?.images?.length||q?.image||q?.imageUrl)return null;
  const text=String(q?.q??q?.stem??'').normalize('NFKC').replace(/\s+/g,'').replace(/\[__\d+__\]/g,'____________');
  const match=text.match(/^矩陣相乘的動態規劃計算選出正確的項目((?:[A-Z]isa\d+[x×]\d+Matrix,)+)m矩陣([|()\d]+)s矩陣([|()a-z]+)(.*)$/);
  if(!match||!suffixes.has(match[4]))return null;
  const matrices=[...match[1].matchAll(/([A-Z])isa(\d+)[x×](\d+)Matrix,/g)];
  if(matrices.length<2||matrices.length>6||matrices.some((m,i)=>m[1]!==name(i,i)||(i&&Number(m[2])!==Number(matrices[i-1][3]))))return null;
  const p=matrices.map(m=>Number(m[2])).concat(Number(matrices.at(-1)[3]));
  if(p.some(v=>!Number.isSafeInteger(v)||v<1||v>10000))return null;
  return {p,constrained:match[4].includes('(AB)一定要先做')};
 }
 function trace(input){
  const {p}=input,n=p.length-1,m=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?0:null)),cuts=Array.from({length:n},()=>Array.from({length:n},()=>[]));
  const states=[{kind:'initial',grid:m.map(row=>row.slice())}];
  for(let length=2;length<=n;length++)for(let i=0;i+length<=n;i++){
   const j=i+length-1;let best=Infinity;
   for(let k=i;k<j;k++){
    const left=m[i][k],right=m[k+1][j],merge=p[i]*p[k+1]*p[j+1],cost=left+right+merge,previous=best;
    if(cost<best){best=cost;cuts[i][j]=[k];}else if(cost===best)cuts[i][j].push(k);
    m[i][j]=best;
    states.push({kind:'cut',length,i,j,k,left,right,merge,cost,best,tie:cost===previous,last:k===j-1,grid:m.map(row=>row.slice())});
   }
  }
  const expressions=(i,j)=>i===j?[name(i,j)]:cuts[i][j].flatMap(k=>expressions(i,k).flatMap(a=>expressions(k+1,j).map(b=>'('+a+b+')')));
  const minimum=m[0][n-1],optimal=expressions(0,n-1);
  // A completion frame reuses an actual optimal final split, never fixed preview values.
  const optimalCut=states.find(s=>s.i===0&&s.j===n-1&&s.cost===minimum);
  states.push({...optimalCut,kind:'complete',grid:m.map(row=>row.slice()),best:minimum});
  return {input,n,states,cost:m,cuts,minimum,expressions:optimal};
 }
 function dataFor(input){const key=JSON.stringify(input);if(!cache.has(key)){if(cache.size>=40)cache.delete(cache.keys().next().value);cache.set(key,trace(input));}return cache.get(key);}
 function matrix(rows,cols,role){
  const r=Math.min(rows,6),c=Math.min(cols,6);let rects='';
  for(let y=0;y<r;y++)for(let x=0;x<c;x++)rects+=`<rect x="${x*14+1}" y="${y*14+1}" width="12" height="12"/>`;
  return `<svg class="matrix-shape matrix-${role}" width="${c*14+2}" height="${r*14+2}" role="img" aria-label="${rows} 列 ${cols} 欄${rows>6||cols>6?'（縮略示意）':''}">${rects}</svg>`;
 }
 function product(label,rows,cols,cost,role){return `<div class="matrix-product"><span>${role==='left'?'左段':role==='right'?'右段':'相乘結果'}</span><strong>${esc(label)}</strong>${matrix(rows,cols,role)}<span>${rows}×${cols}</span><span>${role==='result'?'本次合併':'已算成本'} ${cost} 次</span></div>`;}
 function body(data,index){
  const {input:{p,constrained},n,states}=data,s=states[index],active=s.kind!=='initial',complete=s.kind==='complete';
  let html=active?`<div class="matrix-products" aria-label="本次切點的矩陣相乘">${product(name(s.i,s.k),p[s.i],p[s.k+1],s.left,'left')}<span aria-hidden="true">×</span>${product(name(s.k+1,s.j),p[s.k+1],p[s.j+1],s.right,'right')}<span aria-hidden="true">=</span>${product(name(s.i,s.j),p[s.i],p[s.j+1],s.merge,'result')}</div><p class="matrix-expression">${s.left} + ${s.right} + ${p[s.i]}×${p[s.k+1]}×${p[s.j+1]} = <strong>${s.cost} 次</strong></p>`:'';
  const candidates=active?states.slice(1,complete?-1:index+1).filter(t=>t.i===s.i&&t.j===s.j):[],max=Math.max(1,...candidates.map(t=>t.cost));
  html+=`<div class="matrix-candidates" aria-label="目前子鏈的切點比較">${candidates.map(t=>`<div class="matrix-candidate"><span>${name(t.i,t.k)} | ${name(t.k+1,t.j)}</span><svg role="img" aria-label="${t.cost} 次${t.cost===s.best?'，目前最佳':''}" viewBox="0 0 100 8" preserveAspectRatio="none"><rect class="${t.cost===s.best?'matrix-best':'matrix-other'}" width="${t.cost/max*100}" height="8"/></svg><span>${t.cost}${t.cost===s.best?'（目前最佳）':''}</span></div>`).join('')}</div>`;
  html+=`<div class="matrix-table-scroll" role="region" aria-label="最少乘法次數表，可左右捲動" tabindex="0"><table><caption>最少乘法次數表 m：列為起點，欄為終點</caption><thead><tr><th scope="col">起／迄</th>${p.slice(1).map((_,i)=>`<th scope="col">${name(i,i)}</th>`).join('')}</tr></thead><tbody>${s.grid.map((row,i)=>`<tr><th scope="row">${name(i,i)}</th>${row.map((value,j)=>{
   if(j<i)return '<td aria-label="不使用"></td>';
   const role=!active?'':i===s.i&&j===s.j?'current':i===s.i&&j===s.k?'left':i===s.k+1&&j===s.j?'right':'';
   return `<td class="matrix-${role}" aria-label="${name(i,j)}：${value===null?'尚未計算':value+' 次'}">${value===null?'—':value}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table></div><p class="matrix-legend"><span class="matrix-left">左段</span><span class="matrix-right">右段</span><span class="matrix-current">目前最少值</span><span>— 尚未計算</span></p>`;
  const detail=!active?'單一矩陣不需相乘，對角線先填 0；下一步從 AB 開始。':complete?`整條鏈最少 ${data.minimum} 次；同成本切點全部保留。`:s.tie?`此切點也得到 ${s.best} 次，保留並列切點。`:s.cost>s.best?`本次 ${s.cost} 次較大，沿用目前最少 ${s.best} 次。`:s.last?`本段切點已比完：m[${name(s.i,s.i)},${name(s.j,s.j)}] = ${s.best}，供較長的鏈使用。`:`目前最少 ${s.best} 次，繼續比較本段其他切點。`;
  html+=`<p class="matrix-detail">${detail}</p>`;
  if(complete){
   html+=`<h5>${data.minimum} 次 · ${data.expressions.length} 種${constrained?'未加先算 AB 限制的':''}最佳括號化</h5><div class="matrix-optima">${data.expressions.slice(0,12).map(e=>`<code>${esc(e.slice(1,-1))}</code>`).join('')}${data.expressions.length>12?'<span>其餘同成本組合省略顯示。</span>':''}</div>`;
  }
  return html;
 }
 function status(data,index){const s=data.states[index];return s.kind==='initial'?'初始化':s.kind==='complete'?'計算完成':`第 ${index}／${data.states.length-2} 個切點 · 鏈長 ${s.length} · ${name(s.i,s.j)} · 切在 ${name(s.k,s.k)} 後面`;}
 function markup(q){
  const input=parse(q);if(!input)return '';const data=dataFor(input),initial=1;
  return `<section class="matrix-walkthrough" data-matrix-input="${esc(JSON.stringify(input))}" data-matrix-step="${initial}" aria-label="矩陣鏈乘法逐步演示"><h4>矩陣鏈乘法：一步一步比較切點</h4><p>${input.p.slice(0,-1).map((v,i)=>`${name(i,i)}：${v}×${input.p[i+1]}`).join(' · ')}</p><p>先算短鏈，再利用已算出的左右成本，比較每個切點。括號化不能交換矩陣順序。</p>${input.constrained?'<p class="matrix-condition"><strong>本題另有限制：AB 必須先做。</strong>圖表展示一般動態規劃成本；本題填答須再依下方說明篩選括號式。</p>':''}<div class="matrix-controls"><button type="button" data-matrix-action="previous">← 上一步</button><button type="button" data-matrix-action="next">下一步 →</button><button type="button" data-matrix-action="restart">重新開始</button><button type="button" data-matrix-action="finish">看完成結果</button></div><p data-matrix-status role="status" aria-live="polite">${status(data,initial)}</p><div data-matrix-body>${body(data,initial)}</div></section>`;
 }
 function explanation(q,text,render){
  if(!parse(q))return null;
  // Keep all question-specific option, diagram-index and answer caveats visible.
  // Only the long numeric calculation block moves into the disclosure.
  const split=text.split(/解題步驟：\s*/);if(split.length!==2)return markup(q)+render(text);
  const following=split[1].split(/\n\s*\n/).filter(block=>!/^\s*(?:尺寸向量|[A-Z]+ 的分割比較：)/.test(block)).join('\n\n');
  return markup(q)+`<div class="matrix-answer-summary">${render(split[0])}${following?render(following):''}</div><details class="matrix-full-calculation"><summary>查看完整文字計算</summary>${render(text)}</details>`;
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-matrix-action]'),root=button?.closest('[data-matrix-input]');if(!root)return;
  let data;try{const input=JSON.parse(root.dataset.matrixInput);if(!Array.isArray(input.p))return;data=dataFor(input);}catch{return;}
  const current=Number(root.dataset.matrixStep),last=data.states.length-1,action=button.dataset.matrixAction;
  const index=action==='restart'?0:action==='finish'?last:Math.max(0,Math.min(last,current+(action==='next'?1:-1)));
  root.dataset.matrixStep=String(index);root.querySelector('[data-matrix-body]').innerHTML=body(data,index);root.querySelector('[data-matrix-status]').textContent=status(data,index);
  root.querySelector('[data-matrix-action="previous"]').disabled=index===0;root.querySelector('[data-matrix-action="next"]').disabled=index===last;
 });
 window.courseMatrixChain={parse,trace,markup,explanation};
})();
