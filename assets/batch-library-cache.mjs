// Only the public lookup bundle is cached; drafts and visitor data are excluded.
export async function loadLookupBundle({url,fetch,cacheStorage,validate,onRefresh}) {
  let cache;
  try { cache=await cacheStorage?.open('course-library.lookup-bundle.v1'); } catch {}
  let cached;
  try { const response=await cache?.match(url);if(response){cached=await response.json();validate(cached);} } catch { cached=null;try{await cache?.delete(url);}catch{} }
  const network=(async()=>{
    const response=await fetch(url,{signal:AbortSignal.timeout(12000),cache:'no-cache'});
    if(!response.ok)throw Error('library');
    const copy=response.clone?.(),data=await response.json();validate(data);
    if(copy)try{await cache?.put(url,copy);}catch{}
    return data;
  })();
  if(!cached)return network;
  void network.then(data=>{if(JSON.stringify(data)!==JSON.stringify(cached))onRefresh(data);}).catch(()=>{});
  return cached;
}
