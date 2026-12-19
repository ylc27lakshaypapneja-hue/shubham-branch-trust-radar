#!/usr/bin/env node
/**
 * 1-scrape-branches.mjs
 * Scrapes the official Shubham Housing Finance branch directory from
 * https://www.shubham.co/branch-network (embedded Next.js RSC payload)
 * and writes data/branches-latest.json.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const URL = 'https://www.shubham.co/branch-network';

async function main() {
  const cachePath = path.join(DATA_DIR, 'branch-network-raw.html');
  let html;
  try {
    console.log(`Fetching ${URL} via curl...`);
    html = execFileSync(
      'curl',
      ['-sL', '-m', '15', '-A', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', URL],
      { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
    );
    fs.writeFileSync(cachePath, html);
  } catch (err) {
    if (fs.existsSync(cachePath)) {
      console.log(`Live fetch timed out; using cached snapshot ${cachePath}`);
      html = fs.readFileSync(cachePath, 'utf8');
    } else if (fs.existsSync('/tmp/shubham_network.html')) {
      console.log('Live fetch timed out; copying /tmp/shubham_network.html snapshot');
      html = fs.readFileSync('/tmp/shubham_network.html', 'utf8');
      fs.writeFileSync(cachePath, html);
    } else {
      throw err;
    }
  }

  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,"(.*?)"\]\)/gs)];
  if (!chunks.length) throw new Error('No Next.js RSC payload chunks found');

  const full = chunks.map(c => JSON.parse('"' + c[1] + '"')).join('');
  const pos = full.indexOf('"stateCode"');
  if (pos === -1) throw new Error('Could not locate branch array ("stateCode")');

  const start = full.lastIndexOf('[', pos);
  let depth = 0;
  let end = start;
  for (let i = start; i < full.length; i++) {
    if (full[i] === '[') depth++;
    else if (full[i] === ']') {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  const raw = JSON.parse(full.slice(start, end));
  const branches = raw.map(b => ({
    id: b.id,
    branchName: b.branchName || b.name,
    slug: b.slug,
    state: b.state,
    city: b.city,
    address: b.address,
    pincode: b.pincode,
    latitude: typeof b.latitude === 'number' ? b.latitude : Number(b.latitude) || null,
    longitude: typeof b.longitude === 'number' ? b.longitude : Number(b.longitude) || null,
    officialUrl: b.slug ? `https://www.shubham.co/branch/${b.slug}` : null,
  }));

  const byState = {};
  for (const b of branches) {
    byState[b.state] = (byState[b.state] || 0) + 1;
  }

  const payload = {
    fetchedAt: new Date().toISOString(),
    sourceUrl: URL,
    totalBranches: branches.length,
    stateCounts: byState,
    branches,
  };

  const outPath = path.join(DATA_DIR, 'branches-latest.json');
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`Saved ${branches.length} branches across ${Object.keys(byState).length} states -> ${outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
