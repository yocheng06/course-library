import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=new URL('../',import.meta.url);
const origin='https://course-library-submissions.orange06.workers.dev';
// A verified local export also supports environments where Node cannot reach the API.
const argument=name=>{const index=process.argv.indexOf(name);if(index<0)return null;const value=process.argv[index+1];if(!value||value.startsWith('--'))throw Error(name+' requires a value');return value;};
const sourceDirectory=argument('--source-directory');
// Export anonymous public data only; keep every existing explanation and curation block.
const snapshots=await Promise.all(['os','algorithms'].map(async course=>{
 const file=course+'.html',html=await readFile(new URL(file,root),'utf8');
 const pattern=/<script id="course-community-snapshot" type="application\/json">([\s\S]*?)<\/script>/;
 const match=html.match(pattern);if(!match)throw new Error(file+': missing public snapshot');
 const existing=JSON.parse(match[1]);
 let data;
 if(sourceDirectory)data=JSON.parse(await readFile(resolve(sourceDirectory,course+'.json'),'utf8'));
 else {
  const response=await fetch(origin+'/api/questions?course='+course,{signal:AbortSignal.timeout(30000),cache:'no-store'});
  if(!response.ok)throw new Error(course+': public endpoint returned '+response.status);
  data=await response.json();
 }
 if(!['questions','aliases','overrides','units'].every(key=>Array.isArray(data[key])))throw new Error(course+': incomplete public response');
 return {file,html,pattern,snapshot:{...existing,schema:1,course,generatedAt:new Date().toISOString(),data}};
}));
await mkdir(new URL('assets/course-snapshots/',root),{recursive:true});
for(const {file,html,pattern,snapshot} of snapshots){
 const json=JSON.stringify(snapshot).replace(/</g,'\\u003c');
 await writeFile(new URL(file,root),html.replace(pattern,()=>'<script id="course-community-snapshot" type="application/json">'+json+'</script>'));
 await writeFile(new URL('assets/course-snapshots/'+snapshot.course+'.json',root),json+'\n');
 console.log(file+': '+snapshot.data.questions.length+' public questions; all curation blocks retained');
}
await import('./build-batch-library.mjs');
const metadataPath=new URL('contribution-service/content/site-status.json',root);
const metadata=JSON.parse(await readFile(metadataPath,'utf8'));
metadata.version=argument('--version')||metadata.version;
metadata.snapshots=Object.fromEntries(snapshots.map(({snapshot})=>[snapshot.course,{generatedAt:snapshot.generatedAt}]));
await writeFile(metadataPath,JSON.stringify(metadata,null,2)+'\n');
await writeFile(new URL('assets/site-version.json',root),JSON.stringify({version:metadata.version,description:metadata.description,snapshots:metadata.snapshots},null,2)+'\n');
