// Splits public/download/dogeminer2-local.html into ~10 MB parts plus a
// manifest, so the single-file download can live in the GitHub repo as
// web-uploadable pieces (GitHub's web-upload limit is 25 MB per file) that
// server.js reassembles on request at the usual /download/ URL.
// Run AFTER tools/build-single-file.js:   node tools/split-single-file.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PART_SIZE = 10 * 1024 * 1024; // 10 MiB — comfortably under the 25 MB limit
const dlDir = path.join(__dirname, '..', 'public', 'download');
const srcPath = path.join(dlDir, 'dogeminer2-local.html');

const data = fs.readFileSync(srcPath);
const sha256 = crypto.createHash('sha256').update(data).digest('hex');

// Remove stale parts from any previous, larger build so the folder (and any
// upload of it) contains exactly the parts in the new manifest.
for (const f of fs.readdirSync(dlDir)) {
  if (/^dogeminer2-local\.html\.part\d+$/.test(f)) fs.unlinkSync(path.join(dlDir, f));
}

const parts = [];
for (let off = 0, n = 1; off < data.length; off += PART_SIZE, n++) {
  const chunk = data.subarray(off, Math.min(off + PART_SIZE, data.length));
  const name = `dogeminer2-local.html.part${String(n).padStart(2, '0')}`;
  fs.writeFileSync(path.join(dlDir, name), chunk);
  parts.push({ name, size: chunk.length });
}
const manifest = { file: 'dogeminer2-local.html', totalSize: data.length, sha256, partSize: PART_SIZE, parts };
fs.writeFileSync(path.join(dlDir, 'dogeminer2-local.parts.json'), JSON.stringify(manifest, null, 2) + '\n');

// Self-check: reassemble the parts and compare against the original.
const joined = Buffer.concat(parts.map(p => fs.readFileSync(path.join(dlDir, p.name))));
const check = crypto.createHash('sha256').update(joined).digest('hex');
if (check !== sha256 || joined.length !== data.length) { console.error('SELF-CHECK FAILED'); process.exit(1); }
console.log(`split ${data.length} bytes into ${parts.length} parts; sha256 ${sha256}; self-check OK`);
