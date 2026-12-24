/* node preview/build.js  ->  preview/preview.html, one file that opens in any browser (add ?screen=review) */
const fs = require('fs'), path = require('path');
const www = path.join(__dirname, '../app/src/main/assets/www/'), read = f => fs.readFileSync(f, 'utf8');
const inline = s => '<script>' + s.replace(/<\/script/g, '<\\/script') + '</script>';
const html = read(www + 'index.html').replace(/<meta http-equiv.*\n/, '')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + read(www + 'style.css') + '</style>')
  .replace('<script src="words.js"></script>', () => inline(read(path.join(__dirname, 'fake-phone.js'))) + inline(read(www + 'words.js')))
  .replace('<script src="sentences.js"></script>', () => inline(read(www + 'sentences.js')))
  .replace('<script src="logic.js"></script>', () => inline(read(www + 'logic.js')))
  .replace('<script src="app.js"></script>', () => inline(read(www + 'app.js')));
fs.writeFileSync(path.join(__dirname, 'preview.html'), html);
