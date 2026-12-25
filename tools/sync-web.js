// Copies the tracker into the website. Usage: node tools/sync-web.js <website folder>
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'src'), out = path.join(process.argv[2], 'public', 'app');
for (const f of ['app.js', 'styles.css']) fs.copyFileSync(path.join(src, f), path.join(out, f));
const sdk = ['app', 'auth', 'database'].map(n => `<script src="https://www.gstatic.com/firebasejs/10.14.1/firebase-${n}-compat.js"></script>`);
let html = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
for (const tag of sdk) html = html.replace(tag, '');
if (!html.includes('<script src="cloud.js"></script>')) throw new Error('cloud.js tag missing from index.html');
html = html.replace('<script src="cloud.js"></script>', '<script src="web.js"></script>')
  .replace('</head>', sdk.join('') + '<script src="/auth.js" data-gate></script>\n</head>');
// The start menu is desktop only for now
html = html.replace('<script src="menu.js"></script>', '').replace('<link rel="stylesheet" href="menu.css">', '').replace('<link rel="stylesheet" href="theme.css">', '');
fs.writeFileSync(path.join(out, 'index.html'), html);

// Baseball: same sign-in gate as the rest of the site
for (const f of ['baseball.js', 'bstats.js', 'baseball.css']) fs.copyFileSync(path.join(src, f), path.join(out, f));
const gate = sdk.join('') + '<script src="/auth.js" data-gate></script>';
const ball = fs.readFileSync(path.join(src, 'baseball.html'), 'utf8')
  .replace('<meta charset="UTF-8">', '<meta charset="UTF-8">' + gate)
  .replace('<a href="index.html">Menu</a>', '<a href="index.html">Basketball</a> <a href="/index.html">MRP home</a>');
fs.writeFileSync(path.join(out, 'baseball.html'), ball);
html = html.replace(/<body[^>]*>/, m => m + '<a href="baseball.html" style="display:block;padding:6px 12px">Switch to Baseball</a>');
fs.writeFileSync(path.join(out, 'index.html'), html);

// One upload file for both versions, plus the stats window
fs.copyFileSync(path.join(src, 'cloud.js'), path.join(out, 'web.js'));
for (const f of ['stats-app.js', 'stats.css']) fs.copyFileSync(path.join(src, f), path.join(out, f));
const stats = fs.readFileSync(path.join(src, 'stats.html'), 'utf8');
const gated = stats.replace(/<meta charset="utf-8">/i, m => m + gate);
if (gated === stats) throw new Error('Could not add the sign-in gate to stats.html');
fs.writeFileSync(path.join(out, 'stats.html'), gated);
