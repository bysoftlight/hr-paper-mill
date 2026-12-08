// tools/staging/build.js — สร้างไฟล์สำหรับ Artifact staging จากโค้ดปัจจุบันของ repo
// ใช้งาน: node tools/staging/build.js <โฟลเดอร์ปลายทาง> [รหัสสเปรดชีต staging]
// ผลลัพธ์:
//   <out>/index.html          หน้าหลักของ Artifact (แถบเครื่องมือ staging + iframe)
//   <out>/site/…              เว็บจริงทั้งหมด (ใส่ staging/bridge.js ไว้บนสุดของทุกหน้า HTML)
//   <out>/staging/…           gas-runtime.js · host.js · bridge.js · gas-src.js (โค้ด .gs ทั้งหมด)
//   <out>/files.json          รายการไฟล์สำหรับพารามิเตอร์ files ของการ publish
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.resolve(process.argv[2] || path.join(require('os').tmpdir(), 'hrpm-staging'));
const SSID = process.argv[3] || process.env.STG_SSID || '';
const BUILD_ID = Date.now().toString(36);

// ลำดับไฟล์เหมือนโปรเจกต์ Apps Script (Code.gs ก่อน เพราะประกาศค่าคงที่ที่ไฟล์อื่นใช้)
const GS_ORDER = ['Code', 'Schema', 'Auth', 'Staff', 'Admin', 'Export', 'Notify', 'Analytics', 'Threats', 'Feedback', 'Inbox', 'Billing'];
const SITE_SKIP = new Set(['.git', '.github', 'apps-script', 'tests', 'tools', 'node_modules', 'DESIGN.md', 'README.md', '_config.yml', '.gitignore', 'CNAME']);
const GUIDE_KEEP = /\.(png|jpe?g|webp|svg)$/i;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'site'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'staging'), { recursive: true });

const files = [];
// ระยะหลบรอยบาก/แถบล่างของจอ (env(safe-area-inset-*)): หน้าเว็บอยู่ใน iframe กลางจอ ไม่ได้ชิดขอบจอ
// แต่ Safari บน iPhone (เช่นในแอป Claude) ส่งค่าของทั้งหน้าจอให้ iframe ด้วย → หัวแอปถูกดันลง แถบเมนูล่างลอยกลางจอ
// ใน staging แทนด้วยตัวแปร CSS ค่าเริ่มต้น 0 (หน้า staging ตั้งค่าได้เมื่อจำลอง iPhone)
const noSafeArea = t => t.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (m, side, fb) => 'var(--stg-safe-' + side + ', ' + (fb ? fb.trim() : '0px') + ')');
function copy(src, rel) {
    const dst = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (/\.html$/.test(src) && rel.startsWith('site/')) {
        let html = fs.readFileSync(src, 'utf8');
        const tag = '<script src="' + '../'.repeat(rel.split('/').length - 2) + '../staging/bridge.js?v=' + BUILD_ID + '"></script>';
        // ไว้หลัง <meta charset> (หรือหลัง <head>) ให้ทำงานก่อนสคริปต์ของหน้า
        if (/<meta charset[^>]*>/i.test(html)) html = html.replace(/(<meta charset[^>]*>)/i, '$1\n  ' + tag);
        else html = html.replace(/<head[^>]*>/i, m => m + '\n  ' + tag);
        // ไม่ให้เบราว์เซอร์ใช้ CSS/JS เก่าที่จำไว้: ต่อท้ายเลขเวอร์ชันด้วยรหัส build ทุกครั้ง (เว็บจริงใช้ ?v= เดิม)
        html = html.replace(/(\.(?:css|js|png|svg))\?v=([\w.-]+)/g, (m, ext, v) => (v === BUILD_ID ? m : ext + '?v=' + v + '-' + BUILD_ID));
        // ลิงก์ service worker / manifest ไม่ใช้ใน Artifact
        html = html.replace(/\s*<link rel="manifest"[^>]*>/gi, '');
        fs.writeFileSync(dst, noSafeArea(html));
    } else if (/\.css$/.test(src)) {
        fs.writeFileSync(dst, noSafeArea(fs.readFileSync(src, 'utf8')));
    } else if (/\.js$/.test(src)) {
        // อักขระควบคุม (เช่น ESC ในตารางโค้ดเพจของ xlsx) อยู่ในสตริงเท่านั้น — เขียนเป็น \xNN แทน เพราะ Artifact ไม่รับไฟล์ที่มีอักขระเหล่านี้
        const js = fs.readFileSync(src, 'utf8').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0')).replace(/\ufffd/g, '\\ufffd');
        fs.writeFileSync(dst, rel.startsWith('site/') ? noSafeArea(js) : js);
    } else fs.copyFileSync(src, dst);
    files.push(rel);
}
function walk(dir, relBase) {
    for (const name of fs.readdirSync(dir)) {
        if (SITE_SKIP.has(name)) continue;
        const full = path.join(dir, name), rel = relBase ? relBase + '/' + name : name;
        const st = fs.statSync(full);
        if (st.isDirectory()) walk(full, rel);
        else {
            if (rel.startsWith('guides/') && !GUIDE_KEEP.test(name)) continue;
            if (/\.(md|yml|map)$|LICENSE$/i.test(name) || name === 'sw.js' || /\.webmanifest$/.test(name)) continue;
            copy(full, 'site/' + rel);
        }
    }
}
walk(ROOT, '');

// โค้ด Apps Script
const sources = GS_ORDER.map(n => ({ name: n + '.gs', code: fs.readFileSync(path.join(ROOT, 'apps-script', n + '.gs'), 'utf8') }));
const extra = fs.readdirSync(path.join(ROOT, 'apps-script')).filter(f => /\.gs$/.test(f) && GS_ORDER.indexOf(f.replace(/\.gs$/, '')) === -1);
extra.sort().forEach(f => sources.push({ name: f, code: fs.readFileSync(path.join(ROOT, 'apps-script', f), 'utf8') }));
const ver = (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/\?v=([\d.]+)/) || [])[1] || '';
fs.writeFileSync(path.join(OUT, 'staging/gas-src.js'), '// สร้างโดย tools/staging/build.js — โค้ดจาก apps-script/*.gs (' + sources.length + ' ไฟล์)\nwindow.GAS_SOURCES = ' + JSON.stringify(sources) + ';\nwindow.SITE_VERSION = ' + JSON.stringify(ver) + ';\n');
files.push('staging/gas-src.js');
['gas-runtime.js', 'host.js', 'bridge.js'].forEach(f => { fs.copyFileSync(path.join(__dirname, f), path.join(OUT, 'staging', f)); files.push('staging/' + f); });

// หน้าหลัก
let shell = fs.readFileSync(path.join(__dirname, 'shell.html'), 'utf8');
shell = shell.replace(/\/\*STAGING_CONFIG\*\/[\s\S]*?\/\*END\*\//, '/*STAGING_CONFIG*/' + JSON.stringify({ spreadsheetId: SSID, version: ver, builtAt: new Date().toISOString() }) + '/*END*/');
shell = shell.replace(/src="staging\/([\w-]+\.js)"/g, 'src="staging/$1?v=' + BUILD_ID + '"');
fs.writeFileSync(path.join(OUT, 'index.html'), shell);

fs.writeFileSync(path.join(OUT, 'files.json'), JSON.stringify(Object.fromEntries(files.map(f => [f, f])), null, 1));
const size = files.reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0);
console.log('สร้างแล้ว: ' + OUT + ' · ' + files.length + ' ไฟล์ · ' + (size / 1048576).toFixed(2) + ' MB · เว็บ v' + ver + (SSID ? ' · สเปรดชีต ' + SSID.slice(0, 6) + '…' : ' · ยังไม่ได้ตั้งสเปรดชีต'));
