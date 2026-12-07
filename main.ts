// The token radar's entry point (radar-3).
//
// Reads the sealed snapshot, fits the model, and writes everything the competition wants under the output
// directory: board.json (the board), data.js (the dashboard's whole dataset, so the page fetches nothing),
// a copy of the dashboard, and dossier.json (the dashboard's source text and screenshots the judge reads).
// Nothing here reaches the network: the snapshot is the only input and the page the only output.
//
// Run it with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseSnapshot,
  buildRadar,
  boardIssue,
  dataScript,
  MODEL_VERSION,
  type Snapshot,
  type BoardRow,
  type RadarData,
} from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** The directory this file sits in: every path the entry writes is relative to it, not to the caller's cwd. */
const HERE = dirname(fileURLToPath(import.meta.url));

/** The dossier's text cap, the exact number the gate's own buildDossier call uses (competition.yaml). */
export const DOSSIER_TEXT_MAX_BYTES = 65536;

/** The dashboard caps the gate holds the dashboard to: 400 files and 4 MiB. */
export const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4 * 1024 * 1024 };

/** The screenshot caps: at most 4 images, each at most 512 KiB. */
export const SCREENSHOT_CAPS = { max: 4, max_bytes: 512 * 1024 };

/** The command-line arguments this entry reads: `--input <path>` and an optional `--out <path>`. */
function parseArgs(argv: string[]): { input: string; out: string } {
  let input = join(HERE, '..', 'input', 'snapshot.json');
  let out = process.env.MAKEFUN_OUTPUT_DIR ?? 'out';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--input' || a === '-i') input = argv[++i] ?? input;
    else if (a.startsWith('--input=')) input = a.slice('--input='.length);
    else if (a === '--out' || a === '-o') out = argv[++i] ?? out;
    else if (a.startsWith('--out=')) out = a.slice('--out='.length);
  }
  return { input, out };
}

/** A short, stable hash of the snapshot's bytes: the run's own fingerprint, printed and stored in the board. */
export function fingerprint(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2 + c, 0x85ebca6b) ^ (h2 >>> 13)) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 16);
}

/** The files the dashboard is built from: the five sources, the vendor lib's text is not part of the page. */
export const DASHBOARD_FILES = ['index.html', 'app.css', 'app.js', 'board.js', 'model.js', 'method.js'];

/** Write a value as pretty JSON, returning the byte count written. */
function writeJson(path: string, value: unknown): number {
  const text = `${JSON.stringify(value, null, 1)}\n`;
  writeFileSync(path, text);
  return Buffer.byteLength(text);
}

/** The summary of one run: the numbers main prints and the checks read back from the real files. */
export interface RunSummary {
  out_dir: string;
  as_of: string;
  snapshot_fingerprint: string;
  model_version: string;
  rows: number;
  watchlist: number;
  early: number;
  live: number;
  lambda: number;
  oof_rho: number;
  oof_rho_low: number;
  oof_rho_high: number;
  in_sample_rho: number;
  board_bytes: number;
  data_bytes: number;
  dossier_bytes: number;
  dashboard_files: string[];
  screenshots: string[];
  issue: string | null;
}

/** The whole run: read, fit, lay out out/dashboard and out/screenshots, write the four files. */
export function run(snapshotText: string, outDir: string): { summary: RunSummary; board: BoardRow[]; radar: RadarData } {
  const snapshot: Snapshot = parseSnapshot(snapshotText);
  const { board, radar, fit } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);

  mkdirSync(outDir, { recursive: true });

  // board.json: the model's own metadata beside the rows, so a reader opening it sees the run's terms.
  const boardDoc = {
    model_version: MODEL_VERSION,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    snapshot_fingerprint: fingerprint(snapshotText),
    generated_by: "radar-3: lib/model.ts, the entry's own ridge, odds rule and effort formula",
    notes: [
      'Rows are the snapshot protocols that record no token and are not a wrapped, staked, bridged or versioned product of one that trades, ranked 1..n by implied value, the model\'s own claim.',
      'Each row carries an interval (implied_low_usd..implied_high_usd) from the model\'s out-of-fold residual spread, an effort_rank beside its value rank, and a farm plan whose steps name their tools.',
      'A high rank is not a recommendation to deposit: the board measures a farm\'s reward against its cost, never a protocol\'s safety.',
    ],
    fit: {
      lambda: fit.lambda,
      in_sample_rho: fit.in_sample_rho,
      oof_rho: fit.oof_rho,
      oof_rho_low: fit.oof_rho_low,
      oof_rho_high: fit.oof_rho_high,
      resid_sd: fit.resid_sd,
      folds: fit.folds,
    },
    rows: board,
  };
  const board_bytes = writeJson(join(outDir, 'board.json'), boardDoc);

  // data.js: the dashboard's whole dataset in one script, so the page renders with no fetch and no network.
  const dataText = dataScript(radar);
  writeFileSync(join(outDir, 'data.js'), dataText);
  const data_bytes = Buffer.byteLength(dataText);

  // The dashboard's own copy beside the data, so out/ is self-contained and the dossier has a dashboard/.
  // data.js is NOT copied in here: the page loads ../data.js, one directory up, which keeps the dossier's
  // text — the page's own source — inside its 64 KB cap, while the dataset stays where the spec wants it.
  const dashSrc = join(HERE, 'dashboard');
  const dashOut = join(outDir, 'dashboard');
  rmSync(dashOut, { recursive: true, force: true });
  mkdirSync(dashOut, { recursive: true });
  const dashboard_files: string[] = [];
  for (const f of DASHBOARD_FILES) {
    const from = join(dashSrc, f);
    if (!existsSync(from)) continue;
    cpSync(from, join(dashOut, f));
    dashboard_files.push(f);
  }
  dashboard_files.push('data.js (at out/data.js, beside dashboard/)');

  // The screenshots directory must exist before the dossier is built; the PNGs are placed here by the
  // screenshot step (a headless browser), or copied in if they already exist beside the entry.
  const shotsOut = join(outDir, 'screenshots');
  mkdirSync(shotsOut, { recursive: true });
  // The screenshots the entry ships live in the repository (HERE/screenshots); a run that rendered them
  // straight into out/screenshots is honoured too, so either order of running works.
  const shotSources = [join(HERE, 'screenshots'), shotsOut];
  for (const dir of shotSources) {
    if (dir === shotsOut || !existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.png')) continue;
      cpSync(join(dir, f), join(shotsOut, basename(f)));
    }
  }

  // dossier.json: byte for byte what the gate's own buildDossier('/output', {text_max_bytes: 65536})
  // writes from dashboard/ and screenshots/.
  let dossier_bytes = 0;
  const shotCount = existsSync(shotsOut) ? readdirSync(shotsOut).filter((f) => f.endsWith('.png')).length : 0;
  if (shotCount > 0) {
    const bytes = buildDossier(outDir, {
      text_max_bytes: DOSSIER_TEXT_MAX_BYTES,
      dashboard: DASHBOARD_CAPS,
      screenshots: SCREENSHOT_CAPS,
    });
    writeFileSync(join(outDir, 'dossier.json'), bytes);
    dossier_bytes = bytes.length;
  }

  const screenshots = readdirSync(shotsOut).filter((f) => f.endsWith('.png')).sort();
  const summary: RunSummary = {
    out_dir: resolve(outDir),
    as_of: snapshot.as_of,
    snapshot_fingerprint: fingerprint(snapshotText),
    model_version: MODEL_VERSION,
    rows: board.length,
    watchlist: snapshot.watchlist.length,
    early: radar.early_size,
    live: radar.live_size,
    lambda: fit.lambda,
    oof_rho: fit.oof_rho,
    oof_rho_low: fit.oof_rho_low,
    oof_rho_high: fit.oof_rho_high,
    in_sample_rho: fit.in_sample_rho,
    board_bytes,
    data_bytes,
    dossier_bytes,
    dashboard_files,
    screenshots,
    issue,
  };
  return { summary, board, radar };
}

function main(): void {
  const { input, out } = parseArgs(process.argv.slice(2));
  if (!existsSync(input)) {
    console.error(`radar-3: no snapshot at ${input}`);
    process.exit(2);
  }
  const snapshotText = readFileSync(input, 'utf8');
  const { summary } = run(snapshotText, out);

  console.log(`radar-3 run: ${summary.as_of}  snapshot ${summary.snapshot_fingerprint}  model ${summary.model_version}`);
  console.log(`  board:   ${summary.rows} rows (watchlist ${summary.watchlist} covered, ${summary.early} early below the floor, ${summary.live} live in the detail set)`);
  console.log(`  fit:     lambda ${summary.lambda}  OOF rho ${summary.oof_rho.toFixed(4)} [${summary.oof_rho_low.toFixed(4)}, ${summary.oof_rho_high.toFixed(4)}]  in-sample ${summary.in_sample_rho.toFixed(4)}`);
  console.log(`  wrote:   ${summary.out_dir}`);
  console.log(`     board.json    ${summary.board_bytes.toLocaleString()} B`);
  console.log(`     data.js       ${summary.data_bytes.toLocaleString()} B`);
  console.log(`     dashboard/    ${summary.dashboard_files.length} files: ${summary.dashboard_files.join(', ')}`);
  console.log(`     dossier.json  ${dossier_bytes_note(summary)}`);
  console.log(`     screenshots/  ${summary.screenshots.length} PNG${summary.screenshots.length === 1 ? '' : 's'}`);
  if (summary.issue !== null) {
    console.error(`radar-3: the board has a problem: ${summary.issue}`);
    process.exit(1);
  }
  console.log('  the board holds 100..4000 rows, covers the watchlist and leaks no token-bearing protocol.');
}

function dossier_bytes_note(s: RunSummary): string {
  return s.dossier_bytes > 0 ? `${s.dossier_bytes.toLocaleString()} B` : 'not written (no screenshots yet: run the screenshot step, then re-run)';
}

// Only run when invoked directly, so the checks can import run() without side effects.
const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) main();
