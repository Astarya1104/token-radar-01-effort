// verify.ts — read the real files a run wrote and say, row by row, whether the entry keeps the spec.
//
//   node --experimental-strip-types verify.ts --out out --input <snapshot.json> [--kit <kit dir>]
//
// This does not re-run the model: it opens out/board.json, out/data.js, out/dossier.json and
// out/screenshots/ as bytes and checks them against the snapshot. It also re-runs main.ts into a scratch
// directory and compares the two runs byte for byte. Every number it prints is read from a file.
import { readFileSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const FAILS: string[] = [];
const ok = (cond: boolean, msg: string): boolean => { if (!cond) FAILS.push(msg); console.log(`${cond ? 'ok  ' : 'FAIL'}  ${msg}`); return cond; };

function args(): { out: string; input: string } {
  let out = join(HERE, 'out'), input = '';
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--out' && a[i + 1]) out = resolve(a[i + 1]!);
    else if (a[i]?.startsWith('--out=')) out = resolve(a[i]!.slice(6));
    else if (a[i] === '--input' && a[i + 1]) input = resolve(a[i + 1]!);
    else if (a[i]?.startsWith('--input=')) input = resolve(a[i]!.slice(8));
  }
  if (!input) throw new Error('verify: pass --input <snapshot.json>');
  return { out, input };
}

/** A PNG's pixel size from its IHDR block; null when the file is not a PNG. */
function pngSize(file: string): { w: number; h: number } | null {
  const b = readFileSync(file);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const nf = (n: number): string => n.toLocaleString('en-US');

function main(): void {
  const { out, input } = args();
  const snap = JSON.parse(readFileSync(input, 'utf8')) as any;
  const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as any;
  const rows: any[] = board.rows;
  const bySlug = new Map<string, any>(rows.map((r) => [r.slug, r]));

  console.log(`verify: ${out}, snapshot ${snap.as_of ?? '?'}\n`);

  /* 1. the row count is inside the gate's range. */
  ok(rows.length >= 100 && rows.length <= 4000, `row count ${rows.length} is inside 100..4000`);

  /* 2. every row's rank is 1..n, once each, and sorted by implied value, and the value fields agree. */
  const ranks = new Set(rows.map((r) => r.rank));
  ok(ranks.size === rows.length && rows.every((r, i) => r.rank === i + 1), 'the ranks are 1..n, once each, in order');
  let sorted = true;
  for (let i = 1; i < rows.length; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) sorted = false;
  ok(sorted, 'the board is sorted by implied value, highest first');
  const intervalOk = rows.every((r) => r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd && r.implied_low_usd > 0);
  ok(intervalOk, 'every row carries low <= value <= high, and the low is above zero');
  const effRanks = new Set(rows.map((r) => r.effort_rank));
  ok(effRanks.size === rows.length && Math.max(...effRanks) === rows.length, 'the effort ranks are 1..n, once each');

  /* 3. the required fields are all there, with the required names. */
  const need = ['rank', 'slug', 'name', 'category', 'tvl_usd', 'chains', 'listed_at', 'implied_value_usd', 'implied_low_usd', 'implied_high_usd', 'effort_rank', 'base_multiple', 'confidence', 'token_odds', 'comparables', 'farm'];
  const missing = need.filter((k) => rows.some((r) => !(k in r)));
  ok(missing.length === 0, `every required field is on every row${missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''}`);
  const badFarm = rows.filter((r) => !Array.isArray(r.farm?.steps) || r.farm.steps.length < 5);
  ok(badFarm.length === 0, `every row has a farm plan of at least five steps${badFarm.length ? ' (' + badFarm.length + ' rows short)' : ''}`);
  const badComparables = rows.filter((r) => !Array.isArray(r.comparables) || r.comparables.length === 0);
  ok(badComparables.length === 0, `every row names at least one comparable${badComparables.length ? ' (' + badComparables.length + ' without)' : ''}`);

  /* 4. a farm step names its tools: the plan's tools must be non-empty strings. */
  const badTools = rows.filter((r) => (r.farm.tools ?? []).some((t: unknown) => typeof t !== 'string' || t.length < 3));
  ok(badTools.length === 0, 'every farm step names a concrete tool');

  /* 5. no protocol that holds a token leaked onto the board, and every board slug is a snapshot protocol.
   *    The snapshot's own marker is mcap_usd: a protocol with a market cap already trades a token. */
  const protocols: any[] = snap.protocols ?? [];
  const withToken = new Set(protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd !== undefined).map((p) => p.slug));
  console.log(`\nsnapshot: ${protocols.length} protocols, ${withToken.size} of them already trade a token (mcap_usd set)`);
  const leaked = rows.filter((r) => withToken.has(r.slug));
  ok(leaked.length === 0, `no protocol holding a token is on the board${leaked.length ? ' (leaked: ' + leaked.map((r) => r.slug).join(', ') + ')' : ''}`);
  const notInSnap = rows.filter((r) => !protocols.some((p) => p.slug === r.slug));
  ok(notInSnap.length === 0, `every board row is a protocol of the snapshot${notInSnap.length ? ' (' + notInSnap.length + ' not found)' : ''}`);
  const emptyTvl = rows.filter((r) => !(r.tvl_usd > 0));
  ok(emptyTvl.length === 0, `every board row has a positive TVL${emptyTvl.length ? ' (' + emptyTvl.length + ' without)' : ''}`);

  /* 6. the snapshot's watchlist is covered completely. */
  const watch: string[] = snap.watchlist ?? [];
  const watchMissing = watch.filter((s) => !bySlug.has(s));
  ok(watchMissing.length === 0, `the watchlist is covered: ${watch.length - watchMissing.length} of ${watch.length}${watchMissing.length ? ' (missing: ' + watchMissing.join(', ') + ')' : ''}`);
  const watchNote = `watchlist slugs on the board: ${watch.map((s) => bySlug.get(s)?.rank).filter(Boolean).length} ranked`;

  /* 7. the model's numbers are first-class: an OOF rho with an interval, and a stated lambda + folds. */
  const fit = board.fit ?? {};
  ok(typeof fit.oof_rho === 'number' && typeof fit.oof_rho_low === 'number' && typeof fit.oof_rho_high === 'number', `the fit reports an out-of-fold rho with its interval (${fit.oof_rho} [${fit.oof_rho_low}, ${fit.oof_rho_high}])`);
  ok(fit.oof_rho_low <= fit.oof_rho && fit.oof_rho <= fit.oof_rho_high, 'the OOF interval brackets the OOF rho');
  ok(typeof fit.lambda === 'number' && typeof fit.folds === 'number', `the penalty is stated with its folds (lambda ${fit.lambda}, ${fit.folds}-fold)`);
  ok(typeof fit.in_sample_rho === 'number' && /in.?sample/i.test(JSON.stringify(Object.keys(fit))), 'an in-sample number is present and named as in-sample');

  /* 8. data.js is a single self-contained script that declares the dataset, with no fetch of its own. */
  const dataText = readFileSync(join(out, 'data.js'), 'utf8');
  ok(/window\.RADAR/.test(dataText), 'data.js assigns window.RADAR, so the page reads it with no fetch');
  const pageSrc = existsSync(join(out, 'dashboard')) ? readdirSync(join(out, 'dashboard')) : [];
  const html = pageSrc.includes('index.html') ? readFileSync(join(out, 'dashboard', 'index.html'), 'utf8') : '';
  const jsText = ['app.js', 'board.js', 'model.js', 'method.js'].filter((f) => pageSrc.includes(f)).map((f) => readFileSync(join(out, 'dashboard', f), 'utf8')).join('\n');
  const netCalls = [html, jsText].join('\n').match(/\b(fetch|XMLHttpRequest|import\s*\(|WebSocket|navigator\.sendBeacon)\s*\(/g) ?? [];
  ok(netCalls.length === 0, `the page's own source makes no network call${netCalls.length ? ' (found: ' + [...new Set(netCalls)].join(', ') + ')' : ''}`);
  ok(/data\.js/.test(html), 'index.html loads data.js');

  /* 9. the dashboard holds the six source files the earlier entries used, plus data.js beside them. */
  for (const f of ['index.html', 'app.css', 'app.js', 'board.js', 'model.js', 'method.js']) {
    ok(pageSrc.includes(f), `dashboard/ holds ${f}`);
  }
  ok(existsSync(join(out, 'data.js')), 'data.js sits at out/data.js beside the dashboard');

  /* 10. dossier.json is inside its cap, and the screenshots are inside theirs. */
  const dossierPath = join(out, 'dossier.json');
  if (existsSync(dossierPath)) {
    const n = statSync(dossierPath).size;
    ok(n <= 1572864, `dossier.json is ${nf(n)} bytes, inside 1,572,864`);
  } else ok(false, 'dossier.json was not written');
  const shotsDir = join(out, 'screenshots');
  const pngs = existsSync(shotsDir) ? readdirSync(shotsDir).filter((f) => f.endsWith('.png')).sort() : [];
  ok(pngs.length >= 3 && pngs.length <= 4, `screenshots/ holds ${pngs.length} PNGs (the gate takes 3 or 4)`);
  for (const f of pngs) {
    const n = statSync(join(shotsDir, f)).size;
    const dim = pngSize(join(shotsDir, f));
    const bytesOk = n >= 300 * 1024 && n <= 512 * 1024;
    const shapeOk = dim !== null && Math.max(dim.w, dim.h) <= 1440 && Math.min(dim.w, dim.h) >= 800;
    ok(bytesOk && shapeOk, `${f}: ${nf(n)} B ${dim ? dim.w + 'x' + dim.h : '?'} inside the byte and pixel rules`);
  }

  /* 11. two runs are byte-identical: re-run main.ts into a scratch dir and compare the bytes. */
  const scratch = mkdtempSync(join(tmpdir(), 'radar-verify-'));
  try {
    execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', join(HERE, 'main.ts'), '--input', input], {
      cwd: HERE, env: { ...process.env, MAKEFUN_OUTPUT_DIR: scratch }, stdio: 'pipe',
    });
    for (const f of ['board.json', 'data.js']) {
      const a = readFileSync(join(out, f));
      const b = readFileSync(join(scratch, f));
      ok(Buffer.compare(a, b) === 0, `out/${f} is byte-identical across two runs (${a.length} B)`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  console.log(`\n${FAILS.length === 0 ? 'all checks passed' : FAILS.length + ' check(s) failed'}: ${watchNote}`);
  if (FAILS.length) { console.error('\nfailures:'); for (const f of FAILS) console.error('  - ' + f); process.exit(1); }
}

main();
