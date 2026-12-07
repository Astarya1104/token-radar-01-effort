// check-facts.ts — read the header fact cards and the method facts straight from the DOM, as pairs.
import { chromium } from 'playwright';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
async function main(): Promise<void> {
  const a = process.argv.slice(2);
  let out = join(HERE, 'out');
  for (let i = 0; i < a.length; i++) if (a[i] === '--out' && a[i + 1]) out = resolve(a[i + 1]!);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  await p.goto(pathToFileURL(join(out, 'dashboard', 'index.html')).href);
  await p.waitForTimeout(250);
  const facts = await p.evaluate(() => [...document.querySelectorAll('#facts .fact')].map((e) => e.textContent));
  console.log('HEADER FACTS:', JSON.stringify(facts, null, 1));
  // Open a low-confidence row's detail: the most likely place for an undefined or NaN to show.
  const rowTexts: string[] = [];
  for (const slug of ['steakhouse-financial', 'avant-avusd', 'veda']) {
    await p.evaluate((s) => { const tr = document.querySelector(`tbody tr[data-slug="${s}"]`) as HTMLElement | null; tr?.click(); }, slug);
    await p.waitForTimeout(150);
    rowTexts.push(await p.evaluate((s) => { const tr = document.querySelector(`tbody tr[data-slug="${s}"]`) as HTMLElement | null; if (tr) { tr.click(); } const el = document.getElementById('detail'); return s + ' :: ' + (el ? (el as HTMLElement).innerText : 'no detail'); }, slug));
  }
  const bad = rowTexts.flatMap((t) => t.split('\n').filter((l) => /undefined|NaN|Infinity|\[object/.test(l)).map((l) => l.slice(0, 160)));
  console.log('DETAIL undefined/NaN lines:', JSON.stringify(bad, null, 1));
  await p.evaluate(() => { const x = [...document.querySelectorAll('a,button')].find((e) => /method/i.test((e as HTMLElement).innerText)); (x as HTMLElement)?.click(); });
  await p.waitForTimeout(250);
  const undef = await p.evaluate(() => document.body.innerText.split('\n').filter((l) => /undefined|n\/a|NaN|Infinity/.test(l)));
  console.log('METHOD undefined/n-a/NaN lines:', JSON.stringify(undef));
  await b.close();
}
main();
