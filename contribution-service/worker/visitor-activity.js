const activityKinds = new Set(['page','search','answer','edit','copy','paste','submit']);
const activityScopes = new Set(['page','search','answer','edit']);
const activityFields = new Set(['','query','answer','choice','category','type','stem','options','option','translation','optionTranslations','optionTranslation','explanation','note','questionNote','editNote','answerProvided']);
const activityPaths = new Set(['/course-library/','/course-library/index.html','/course-library/os.html','/course-library/algorithms.html','/course-library/batch.html','/course-library/music-player.html','/submit','/submit.html','/review','/review.html']);

async function activityVisitor(request,env) {
  if (!env.LIBRARY_ASSETS) throw new HttpError(404,'此入口尚未啟用。');
  const identity=await visitorIdentity(request,env);
  if (!identity.browser) throw new HttpError(403,'請先開啟網站頁面。');
  if (!localReadLimit(env,'visitor-activity',identity.browser,18)) throw new HttpError(429,'活動回報過於頻繁。',{retryAfter:60});
  await ensureVisitorTables(env);
  await enforceVisitorBlock(env,identity);
  const found=await env.DB.prepare('SELECT 1 AS found FROM library_visitors WHERE browser=? AND last_at>? LIMIT 1').bind(identity.browser,Date.now()-visitorRetention).first();
  if (!found) throw new HttpError(403,'請重新開啟網站頁面。');
  return identity;
}

async function recordVisitorActivity(request,env) {
  if (request.method!=='POST') throw new HttpError(405,'不支援此操作。');
  requireOrigin(request,true);
  const body=await readBody(request,60000);
  if (!body || !Array.isArray(body.events) || !body.events.length || body.events.length>8) throw new HttpError(400,'活動資料格式不正確。');
  const text=(s,max)=>typeof s==='string'&&s.length<=max;
  const rows=body.events.map(event=>{
    if (!event || !uuid.test(event.id||'') || !activityKinds.has(event.kind) || !activityScopes.has(event.scope) || !activityPaths.has(event.path) ||
        !activityFields.has(event.field) || !text(event.question,160) || !text(event.unit,100) || !text(event.value??'',16000) || !/^(?:\d{1,3})?$/.test(event.part??'') ||
        !Number.isFinite(event.seconds) || event.seconds<0 || event.seconds>86400 || !Number.isFinite(event.loadMs) || event.loadMs<0 || event.loadMs>600000 ||
        !Number.isSafeInteger(event.at) || Math.abs(Date.now()-event.at)>86400000) throw new HttpError(400,'活動欄位不正確。');
    // Copy/paste records contain the action only; arbitrary text, URLs and credentials have no accepted field.
    const hasContent=body.contentAllowed===true && ['search','answer','edit','submit'].includes(event.kind) && event.scope!=='page';
    return {...event,part:event.part??'',value:hasContent?(event.value||''):'',contentAllowed:hasContent,truncated:hasContent&&event.truncated===true};
  });
  const identity=await activityVisitor(request,env),now=Date.now();
  await env.DB.batch(rows.map(event=>env.DB.prepare(
    'INSERT INTO library_visitor_activity (id,browser,kind,path,scope,field,question,unit,value,content_allowed,truncated,seconds,load_ms,event_at,received_at,part) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) '+
    'ON CONFLICT(id) DO UPDATE SET seconds=MAX(library_visitor_activity.seconds,excluded.seconds),received_at=excluded.received_at '+
    "WHERE library_visitor_activity.browser=excluded.browser AND library_visitor_activity.kind='page' AND excluded.kind='page'"
  ).bind(event.id,identity.browser,event.kind,event.path,event.scope,event.field,event.question,event.unit,event.value,event.contentAllowed?1:0,event.truncated?1:0,Math.floor(event.seconds),Math.round(event.loadMs),event.at,now,event.part)));
  // Keep one bounded timeline per browser, not an unlimited keypress log.
  await env.DB.prepare('DELETE FROM library_visitor_activity WHERE browser=? AND id NOT IN (SELECT id FROM library_visitor_activity WHERE browser=? ORDER BY event_at DESC,id DESC LIMIT 1000)').bind(identity.browser,identity.browser).run();
  return json({ok:true});
}

async function manageVisitorActivity(request,env) {
  await owner(request,env);
  if (request.method!=='POST') throw new HttpError(405,'不支援此操作。');
  requireOrigin(request,true);
  const body=await readBody(request,1024);
  if (!body || !/^[a-f0-9]{64}$/.test(body.browser||'')) throw new HttpError(400,'瀏覽器代號不正確。');
  await ensureVisitorTables(env);
  let before=Number.MAX_SAFE_INTEGER,beforeId='~';
  if (body.before) {
    const match=/^(\d+):([0-9a-f-]{36})$/.exec(body.before);
    if (!match || !uuid.test(match[2]) || !Number.isSafeInteger(Number(match[1]))) throw new HttpError(400,'分頁參數不正確。');
    before=Number(match[1]);beforeId=match[2];
  }
  const {results}=await env.DB.prepare('SELECT id,kind,path,scope,field,question,unit,value,content_allowed,truncated,seconds,load_ms,event_at,part FROM library_visitor_activity WHERE browser=? AND received_at>? AND (event_at<? OR (event_at=? AND id<?)) ORDER BY event_at DESC,id DESC LIMIT 31').bind(body.browser,Date.now()-visitorRetention,before,before,beforeId).all();
  const events=results.slice(0,30),last=events.at(-1);
  return json({events,nextCursor:results.length>30?`${last.event_at}:${last.id}`:null});
}

async function serviceVisitorDocument(request,env,response,path) {
  if (!env.LIBRARY_ASSETS || !response.ok) return response;
  await ensureVisitorTables(env);
  const identity=await visitorIdentity(request,env);
  await enforceVisitorBlock(env,identity);
  const headers=new Headers(response.headers);
  await recordVisitorDocument(request,env,headers,path,identity);
  headers.set('cache-control','private, no-store');
  return new Response(response.body,{status:response.status,headers});
}
