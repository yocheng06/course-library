import {execFileSync} from 'node:child_process';
import { readFile, writeFile, mkdir, rm, cp } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { questionKey, COURSE_UNITS, normalizeUnit } from "../worker/model.js";
const root = resolve(import.meta.dirname, ".."),
  library = resolve(root, "frontend");
await rm(resolve(root, "dist"), { recursive: true, force: true });
await mkdir(resolve(root, "dist/server"), { recursive: true });
await mkdir(resolve(root, "dist/.openai"), { recursive: true });
const entries = JSON.parse(
  await readFile(resolve(root, "existing-questions.json"), "utf8"),
);
const builtins=JSON.parse(await readFile(resolve(root,"builtin-questions.json"),"utf8"));
if(new Set(builtins.map(q=>q.course+":"+q.id)).size!==builtins.length)throw new Error("Duplicate built-in IDs");
const duplicateSearch=await import(pathToFileURL(resolve(root,"worker/batch-model.js")).href);
const duplicateIndexes=new Map(builtins.map(base=>[base.course+":"+base.id,duplicateSearch.buildIndex(duplicateSearch.expandLibraryQuestion(base.course,base.unit,base.question).map(q=>({...q,stem:"duplicate identity",needsImage:false})))]));
const duplicateCatalog=entries.flatMap(entry=>{
 const base=builtins.find(base=>base.course===entry.course && (base.id===entry.canonicalId || base.question.aliases?.includes(entry.canonicalId)));
 const index=base && duplicateIndexes.get(entry.course+":"+base.id);
 if(!index)return [];
 const result=duplicateSearch.matchQuestion({stem:"duplicate identity",options:entry.options.map((text,i)=>({label:String.fromCharCode(65+i),text})),issues:[]},index,{course:entry.course,unit:entry.unit});
 const choiceKey=entry.options.length && result.status==="matched" ? result.choiceKey : null;
 return [{...entry,id:base.id,type:base.question.type || (entry.options.length ? (choiceKey?.length>1?'多選題':'單選題') : '填空題'),answer:choiceKey?choiceKey.split("").join("、"):result.answer||base.question.answer,choiceKey,needsImage:Boolean(entry.images?.length),preferred:false}];
});
const fingerprints = entries.map((q) =>
  createHash("sha256")
    .update(questionKey(q.course, q.unit, q))
    .digest("hex"),
);
const reviewed = JSON.parse(
  await readFile(resolve(root, "content/approved-explanations.json"), "utf8"),
);
const explanations = {};
const validReviewedUnit = (course, unit) => {
  try { return normalizeUnit(course, unit) === unit; } catch { return false; }
};
for (const entry of reviewed.entries) {
  if (
    !/^community-[0-9a-f-]{36}-[1-9]\d*$/.test(entry.id) ||
    explanations[entry.id] ||
    !validReviewedUnit(entry.course, entry.unit) ||
    typeof entry.stem !== "string" ||
    !Array.isArray(entry.options) ||
    typeof entry.answer !== "string" ||
    !entry.answer.trim() ||
    typeof entry.explanation !== "string" ||
    !entry.explanation.trim() ||
    entry.explanation.length > 16000 ||
    !entry.sources?.length ||
    entry.sources.some((key) => !reviewed.sources[key])
  ) {
    throw new Error("Invalid reviewed explanation: " + entry.id);
  }
  explanations[entry.id] = {
    course: entry.course,
    unit: entry.unit,
    key: questionKey(entry.course, entry.unit, entry),
    answer: entry.answer,
    explanation: entry.explanation,
  };
}
const merges = JSON.parse(
  await readFile(resolve(root, "content/approved-merges.json"), "utf8"),
).entries;
const mergeCatalog = {};
for (const item of merges) {
  if (
    mergeCatalog[item.id] ||
    !/^community-[0-9a-f-]{36}-[1-9]\d*$/.test(item.id) ||
    item.data.id !== item.id ||
    !entries.some(
      (q) =>
        q.course === item.course &&
        q.unit === item.unit &&
        q.canonicalId === item.canonicalId,
    )
  )
    throw new Error("Invalid reviewed merge: " + item.id);
  mergeCatalog[item.id] = {
    course: item.course,
    unit: item.unit,
    target: item.canonicalId,
    snapshot: createHash("sha256")
      .update(JSON.stringify(item.data))
      .digest("hex"),
  };
}
const paths = [
  "submit.html",
  "review.html",
  "assets/contributions.css",
  "assets/theme.js",
  "assets/theme.css",
  "assets/submission-palette.css",
  "assets/ui-consistency.css",
  "assets/contributions-config.js",
  "assets/contribution-model.js",
  "assets/choice-answers.js",
  "assets/contributions-ui.js",
  "assets/question-sync.js",
  "assets/submission-feedback.mjs",
  "assets/contributions-submit.js",
  "assets/grouped-submissions.mjs",
  "assets/unit-catalog.mjs",
  "assets/unit-catalog-snapshot.mjs",
  "assets/topic-order.js",
  "assets/question-comparison.mjs",
  "assets/library-health.mjs",
  "assets/corrections-review.mjs",
  "assets/builtin-review.mjs",
  "assets/learning-enhancements.css",
  "assets/submission-inbox-ui.mjs",
  "assets/submission-inbox.mjs",
  "assets/contributions-review.js",
  "assets/admin-security.mjs",
  "assets/edit-moderation.mjs",
  "assets/visitor-access.mjs",
  "assets/visitor-activity.mjs",
  "assets/visitor-activity.css",
  "assets/management-menu.mjs",
  "assets/library-manager.mjs",
  "assets/unit-manager.mjs",
  "assets/system-backup.mjs",
  "assets/import-records.mjs",
  "assets/management.css",
];
const assets = {};
for (const path of paths) {
  const body = await readFile(resolve(library, path), "utf8");
  assets["/" + path] = {
    body: path.endsWith('.html') ? body.replace('</head>', '<link rel="stylesheet" href="/assets/visitor-activity.css"><script type="module" src="/assets/visitor-activity.mjs"></script></head>') : body,
    type: path.endsWith(".html")
      ? "text/html;charset=utf-8"
      : path.endsWith(".css")
        ? "text/css;charset=utf-8"
        : "text/javascript;charset=utf-8",
  };
}
assets["/assets/icons/course-mascot.png"] = {
  body: (
    await readFile(resolve(root, "frontend/assets/icons/course-mascot.png"))
  ).toString("base64"),
  type: "image/png",
  base64: true,
};
const healthExplanations=JSON.parse(await readFile(resolve(root,"content/health-explanations.json"),"utf8"));
let worker = await readFile(resolve(root, "worker/index.js"), "utf8");
const backupVerification=(await readFile(resolve(root,"worker/backup-verification.mjs"),"utf8")).replaceAll("export async function ","async function ");
worker=worker.replace("/* BACKUP_VERIFICATION */",()=>backupVerification);
const builtinManagement=await readFile(resolve(root,"worker/builtin-management.js"),"utf8");
const readLibraryManagement=await readFile(resolve(root,"worker/library-management.js"),"utf8");
const readFileSecurity=await readFile(resolve(root,'worker/admin-security.js'),'utf8');
worker=worker.replace('/* ADMIN_SECURITY */',()=>readFileSecurity);
const editModeration=await readFile(resolve(root,'worker/edit-moderation.js'),'utf8');
worker=worker.replace('/* EDIT_MODERATION */',()=>editModeration);
const visitorActivity=await readFile(resolve(root,'worker/visitor-activity.js'),'utf8');
const visitorAccess=await readFile(resolve(root,'worker/visitor-access.js'),'utf8');
worker=worker.replace('/* VISITOR_ACCESS */',()=>visitorAccess+'\n'+visitorActivity);
const libraryDelivery=await readFile(resolve(root,'worker/library-delivery.js'),'utf8');
worker=worker.replace('/* LIBRARY_DELIVERY */',()=>libraryDelivery);
const searchModel=(await readFile(resolve(root,"worker/batch-model.js"),"utf8")).replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"");
worker=worker.replace("/* BUILTIN_MANAGEMENT */",()=>"const builtinSearch=(()=>{"+searchModel+";return {choiceAliases,choiceCombinations,questionStemVersions,expandLibraryQuestion,buildIndex,matchQuestion,normalizeText,normalizeStem,sameOptions};})();\n"+builtinManagement);
worker=worker.replace("/* LIBRARY_MANAGEMENT */",()=>readLibraryManagement);

const model = (await readFile(resolve(root, "worker/model.js"), "utf8"))
  .replace(/^import .*;\s*$/gm, "")
  .replace(/^export /gm, "");
worker = worker.replace(
  /^import\s+\{[^}]*\}\s+from\s+["']\.\/model\.js["'];\s*/,
  "",
);
const statusVersion=JSON.parse(await readFile(resolve(root,'content/site-status.json'),'utf8'));
const snapshotDates=Object.fromEntries(await Promise.all(['os','algorithms'].map(async course=>{
  const snapshot=JSON.parse(await readFile(resolve(root,'../assets/course-snapshots',course+'.json'),'utf8'));
  return [course,{generatedAt:snapshot.generatedAt}];
})));
let sourceRevision=null;try{sourceRevision=execFileSync('git',['-c','safe.directory='+resolve(root,'..').replaceAll('\\','/'),'rev-parse','HEAD'],{cwd:resolve(root,'..'),encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{}
const buildMeta={sourceRevision,version:statusVersion.version,snapshots:snapshotDates,builtAt:new Date().toISOString(),sourceHash:createHash('sha256').update(worker).update(model).update(JSON.stringify(assets)).digest('hex')};
worker=worker.replace('/* BUILD_DATA */','const BUILD_META='+JSON.stringify(buildMeta)+';\n/* BUILD_DATA */');
const libraryBuildRevision=createHash('sha256').update(JSON.stringify([builtins,entries,mergeCatalog,explanations])).digest('hex');
worker=worker.replace('/* BUILD_DATA */', 'const LIBRARY_BUILD_REVISION='+JSON.stringify(libraryBuildRevision)+';\n/* BUILD_DATA */');
worker =
  (await readFile(resolve(root, "worker/choice-answers.js"), "utf8")) +
  "\n" +
  model +
  "\n" +
  worker.replace(
    "/* BUILD_DATA */",
    () => `const HEALTH_EXPLANATIONS=${JSON.stringify(healthExplanations)};\nconst DUPLICATE_CATALOG=${JSON.stringify(duplicateCatalog)};\nconst BUILTIN_QUESTIONS=${JSON.stringify(builtins)};\nconst BASE_FINGERPRINTS=${JSON.stringify(fingerprints)};\nconst BASE_QUESTIONS=${JSON.stringify(entries)};\nconst STATIC_ASSETS=${JSON.stringify(assets)};\nconst REVIEWED_MERGES=${JSON.stringify(mergeCatalog)};\nconst MERGE_VERSION=${JSON.stringify(createHash("sha256").update(JSON.stringify(mergeCatalog)).digest("hex"))};\nconst REVIEWED_EXPLANATIONS=${JSON.stringify(explanations)};\nconst REVIEWED_CONTENT_VERSION=${JSON.stringify(createHash("sha256").update(JSON.stringify(explanations)).digest("hex"))};`,
  );
await writeFile(resolve(root, "dist/server/index.js"), worker);
await cp(
  resolve(root, ".openai/hosting.json"),
  resolve(root, "dist/.openai/hosting.json"),
);
await cp(resolve(root, "drizzle"), resolve(root, "dist/drizzle"), {
  recursive: true,
});
const built = await import(pathToFileURL(resolve(root, "dist/server/index.js")).href);
if (typeof built.default?.fetch !== "function")
  throw new Error("Invalid Worker export");
console.log(
  `Built Worker with ${fingerprints.length} existing-question fingerprints and ${paths.length} UI assets.`,
);
