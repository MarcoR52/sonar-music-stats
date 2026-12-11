// Captures the README screenshots from a temporary database filled with sample data (never your real data).
// Usage: npm run screenshots
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-shots-'));
const out = path.join(root, 'docs', 'screenshots');
const electron = require('electron');
const env = { ...process.env, SONAR_DATA_DIR: data };

execFileSync(process.execPath, [path.join(__dirname, 'seed.js')], { env, stdio: 'inherit' });
for (const lang of ['en', 'es']) {
  execFileSync(electron, [root], {
    env: {
      ...env,
      SONAR_SCREENSHOTS: out,
      SONAR_LANG: lang,
      SONAR_ROUTES: lang === 'en' ? 'overview,top,habits,discover,wrapped,settings' : 'overview,wrapped',
    },
    stdio: 'inherit',
  });
}
fs.rmSync(data, { recursive: true, force: true });
console.log(`Screenshots saved to ${path.relative(root, out)}`);
