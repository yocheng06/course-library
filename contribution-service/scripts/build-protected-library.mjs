import {execFileSync} from 'node:child_process';
import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';

const pages = ['index.html', 'os.html', 'algorithms.html', 'batch.html', 'music-player.html'];

export async function buildProtectedLibrary(project, out, origin) {
  const folder = resolve(out, 'library-assets/course-library');
  await mkdir(folder, {recursive: true});
  await cp(resolve(project, 'assets'), resolve(folder, 'assets'), {recursive: true});
  let sourceRevision=null;try{sourceRevision=execFileSync('git',['-c','safe.directory='+resolve(project).replaceAll('\\','/'),'rev-parse','HEAD'],{cwd:project,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{}
  const version=JSON.parse(await readFile(resolve(project,'assets/site-version.json'),'utf8'));
  await writeFile(resolve(folder,'assets/site-version.json'),JSON.stringify({...version,sourceRevision})+'\n');
  const hashes = {};
  for (const page of pages) {
    const html = (await readFile(resolve(project, page), 'utf8')).replace('</head>', '<link rel="stylesheet" href="/course-library/assets/visitor-activity.css"><script type="module" src="/course-library/assets/visitor-activity.mjs"></script><script type="module" src="/course-library/assets/visitor-environment.mjs"></script></head>');
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter(([, attributes, text]) => text.trim() && !/\bsrc\s*=|application\/json/i.test(attributes))
      .map(([, , text]) => "'sha256-" + createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('base64') + "'");
    hashes[page] = inline.join(' ');
    await writeFile(resolve(folder, page === 'index.html' ? 'home.html' : page), html);
  }
  hashes[''] = hashes['index.html'];
  await writeFile(resolve(folder, 'assets/contributions-config.js'),
    'window.courseContributions=Object.freeze({apiOrigin:' + JSON.stringify(origin) + '});\n');
  return hashes;
}
