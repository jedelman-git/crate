/* node preview/build.js  ->  preview/crate-preview.html, one file that opens in any browser */
const fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www/'), read = f => fs.readFileSync(f, 'utf8');
const inline = s => '<script>' + s.replace(/<\/script/g, '<\\/script') + '</script>';
const frame = 'html{background:#0a1217}body{max-width:430px;margin:0 auto;height:100dvh}.sleeve img{display:none}';
const html = read(www + 'index.html').replace(/<meta http-equiv.*\n/, '')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + read(www + 'style.css') + frame + '</style>')
  .replace('<script src="logic.js"></script>', () => inline(read(path.join(__dirname, 'fake-phone.js'))) + inline(read(www + 'logic.js')))
  .replace('<script src="app.js"></script>', () => inline(read(www + 'app.js').replace(/<img alt="" loading="lazy"[^>]*>/, '')));
fs.writeFileSync(path.join(__dirname, 'crate-preview.html'), html);
