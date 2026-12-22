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
fs.writeFileSync(path.join(out, 'index.html'), html);
