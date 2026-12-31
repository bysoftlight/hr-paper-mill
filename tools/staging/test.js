// tools/staging/test.js — ทดสอบ Artifact staging ทั้งชุดในเบราว์เซอร์ (Playwright)
// ใช้งาน: node tools/staging/build.js /tmp/stg && node tools/staging/test.js /tmp/stg [โฟลเดอร์ภาพ]
// · จำลอง window.claude (connector Google Sheets + assets) ด้วยสเปรดชีตในหน่วยความจำที่ทำงานแบบ Sheets API
// · ตรวจ: ข้อมูลตัวอย่าง → บันทึกลง "Sheets" → เปิดใหม่แล้วข้อมูลเดิมกลับมาครบ (ชนิดข้อมูลตรง)
//         ผู้ใช้สิทธิ์เข้าสู่ระบบ + ส่งรายงาน (รูป + GPS จำลอง) · เจ้าหน้าที่เข้าสู่ระบบด้วยบัญชีทดสอบ · งานตั้งเวลา
//         ไม่มี error ใน console · ไม่มีเนื้อหากว้างเกินจอ ที่ 320 / 390 / 768 / 1280 px · โหมดไม่มี connector
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const DIST = path.resolve(process.argv[2] || '/tmp/stg');
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.jpg': 'image/jpeg' };
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log((ok ? '  ✓ ' : '  ✗ ') + msg); };

// สเปรดชีตจำลอง (อยู่ฝั่ง Node · หน้าเว็บเรียกผ่าน exposeFunction)
const sheet = { sheets: [{ properties: { sheetId: 0, title: 'Sheet1', gridProperties: { rowCount: 1000, columnCount: 26, frozenRowCount: 0 } }, grid: [] }], calls: [] };
function fakeTool(name, input) {
    sheet.calls.push(name);
    if (name === 'get_spreadsheet') return { content: { properties: { title: 'HR Paper Mill (Staging)' }, sheets: sheet.sheets.map(s => ({ properties: s.properties, data: [{ rowData: s.grid.map(r => ({ values: (r || []).map(c => (c ? { effectiveValue: c } : {})) })) }] })) } };
    if (name === 'update_spreadsheet') {
        const before = JSON.stringify(sheet.sheets);
        try {
            for (const q of input.requests) {
                const k = Object.keys(q)[0], v = q[k];
                if (k === 'addSheet') { if (sheet.sheets.some(s => s.properties.title === v.properties.title || s.properties.sheetId === v.properties.sheetId)) throw new Error('duplicate sheet ' + v.properties.title); sheet.sheets.splice(v.properties.index === undefined ? sheet.sheets.length : v.properties.index, 0, { properties: JSON.parse(JSON.stringify(v.properties)), grid: [] }); }
                else if (k === 'deleteSheet') sheet.sheets = sheet.sheets.filter(s => s.properties.sheetId !== v.sheetId);
                else if (k === 'updateSheetProperties') { const s = sheet.sheets.find(x => x.properties.sheetId === v.properties.sheetId); if (v.properties.title) s.properties.title = v.properties.title; if (v.properties.gridProperties) Object.assign(s.properties.gridProperties, v.properties.gridProperties); }
                else if (k === 'appendDimension') { const s = sheet.sheets.find(x => x.properties.sheetId === v.sheetId); s.properties.gridProperties[v.dimension === 'ROWS' ? 'rowCount' : 'columnCount'] += v.length; }
                else if (k === 'updateCells') {
                    const s = sheet.sheets.find(x => x.properties.sheetId === v.range.sheetId), g = s.properties.gridProperties;
                    if (v.range.endRowIndex > g.rowCount || v.range.endColumnIndex > g.columnCount) throw new Error('range exceeds grid ' + JSON.stringify(v.range) + ' grid ' + g.rowCount + 'x' + g.columnCount);
                    v.rows.forEach((row, i) => { const r = v.range.startRowIndex + i; s.grid[r] = s.grid[r] || []; row.values.forEach((c, j) => { const uv = c.userEnteredValue; s.grid[r][v.range.startColumnIndex + j] = uv ? { stringValue: uv.stringValue, numberValue: uv.numberValue, boolValue: uv.boolValue } : null; Object.keys(s.grid[r][v.range.startColumnIndex + j] || {}).forEach(key => { if (s.grid[r][v.range.startColumnIndex + j][key] === undefined) delete s.grid[r][v.range.startColumnIndex + j][key]; }); }); });
                } else throw new Error('unsupported request ' + k);
            }
        } catch (e) { sheet.sheets = JSON.parse(before); throw e; }
        return { content: { replies: [] } };
    }
    throw new Error('unknown tool ' + name);
}
const INIT_CLAUDE = `
  window.claude = { use: name => new Promise(res => setTimeout(() => {
    if (name === 'mcp') res(Object.freeze({ callTool: (server, tool, input) => window.__fakeTool(tool, input).then(p => { if (p && p.__error) { const e = new Error(p.__error); e.code = 'tool_error'; throw e; } return { content: [], payload: p }; }) }));
    else if (name === 'assets') res(Object.freeze({ upload: b => b.arrayBuffer().then(() => ({ id: 'a' + Math.random().toString(36).slice(2), url: URL.createObjectURL(b) })) }));
    else res(null);
  }, 20)) };`;

function serve() {
    const srv = http.createServer((req, res) => {
        const p = decodeURIComponent(req.url.split(/[?#]/)[0]);
        const file = path.join(DIST, p === '/' ? 'index.html' : p);
        if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
// รูป JPEG เล็กๆ สำหรับส่งรายงาน
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

(async () => {
    const srv = await serve(), BASE = 'http://127.0.0.1:' + srv.address().port + '/';
    const browser = await chromium.launch();
    const errors = [];
    async function open(opts = {}) {
        const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 860 }, deviceScaleFactor: 1, reducedMotion: opts.reduced ? 'reduce' : 'no-preference', storageState: opts.state });
        await ctx.addInitScript(() => { try { sessionStorage.setItem('hrpm-splash', 'skip'); } catch (e) {} }); // ข้ามหน้าโหลด (js/splash.js)
        if (!opts.noClaude) { await ctx.exposeFunction('__fakeTool', (t, i) => { try { return fakeTool(t, i); } catch (e) { return { __error: e.message }; } }); await ctx.addInitScript(INIT_CLAUDE); }
        const page = await ctx.newPage();
        const tag = opts.tag || '';
        page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::|tile|arcgis|openstreetmap/i.test(m.text())) errors.push(tag + ' console: ' + m.text().slice(0, 300)); });
        page.on('pageerror', e => errors.push(tag + ' pageerror: ' + e.message));
        await page.goto(BASE);
        await page.waitForFunction(() => window.STG && STG.S.mode !== 'loading' && STG.S.mode !== 'starting', null, { timeout: 30000 });
        await page.evaluate(() => STG.S.ready);
        return { ctx, page };
    }
    const frameOf = async page => { await page.waitForFunction(() => { const f = document.getElementById('frame'); return f && f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentWindow.__STAGING__; }, null, { timeout: 20000 }); return page.frames().find(f => f.url().includes('/site/')); };

    console.log('1) เปิดครั้งแรก: สเปรดชีตว่าง → ข้อมูลตัวอย่าง → บันทึกลง Sheets');
    let { ctx, page } = await open({ tag: 'first' });
    check(await page.evaluate(() => STG.S.mode) === 'sheets', 'โหมด sheets');
    await page.waitForFunction(() => STG.S.sync.state === 'saved', null, { timeout: 20000 });
    const titles = sheet.sheets.map(s => s.properties.title);
    check(['Users', 'Records', 'Staff', 'Logs', '_staging_props'].every(t => titles.includes(t)), 'สร้างแผ่นงานใน Sheets: ' + titles.join(', '));
    const users = sheet.sheets.find(s => s.properties.title === 'Users').grid;
    check(users.length === 7 && users[1][0].stringValue === 'STG001' && users[1][5].numberValue === 13.7999, 'Users 6 คน + ชนิดข้อมูลตัวเลขถูกต้อง');
    const recs = sheet.sheets.find(s => s.properties.title === 'Records').grid;
    check(recs.length > 50 && /^\d{4}-\d\d-\d\dT/.test(recs[1][0].stringValue), 'Records ' + (recs.length - 1) + ' รายการ · วันที่เก็บเป็น ISO');
    const staffRows = sheet.sheets.find(s => s.properties.title === 'Staff').grid;
    check(staffRows.length === 7, 'บัญชีเจ้าหน้าที่ทดสอบ 6 บัญชี');
    const nCalls = sheet.calls.length, nRecs = recs.length;

    console.log('2) ผู้ใช้สิทธิ์: เข้าสู่ระบบ + ส่งรายงาน (มือถือ)');
    await page.evaluate(() => STG.setLocation({ lat: 13.7999, lng: 100.55, acc: 10 }));
    let f = await frameOf(page);
    check(!!f && /site\/index\.html/.test(f.url()), 'iframe เปิดหน้าผู้ใช้สิทธิ์');
    // หน้าเข้าสู่ระบบ: กรอกรหัส
    const idInput = f.locator('#loginId');
    await idInput.waitFor({ timeout: 15000 });
    if (await f.locator('#rulesModal[open]').count()) { await f.check('#rulesAck'); await f.click('#rulesAccept'); }
    await idInput.click(); await idInput.pressSequentially('STG001', { delay: 30 });
    await f.locator('#loginBtn').click();
    await page.waitForFunction(() => STG.S.requests.some(r => r.action === 'login' && r.ok), null, { timeout: 15000 });
    check(true, 'login สำเร็จผ่านโค้ด Code.gs จริง');
    await f.waitForTimeout(1500);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '1-user-home.png') });
    // ส่งรายงานผ่าน API โดยตรงจากในหน้า (เหมือนแอปเรียก) — ทดสอบรูป + Drive + Sheets
    const submit = await f.evaluate(async b64 => {
        const r = await callApi('submit', { userId: 'STG001', formData: { userName: 'สมชาย ใจดี', salesType: 'ทำการขายด้วยตัวเอง', imageFile: { name: 'a.jpg', data: b64, mimeType: 'image/jpeg' }, lat: '13.7999', long: '100.55', accuracy: 10, capturedAt: Date.now() } });
        return r;
    }, JPG.toString('base64')).catch(e => ({ success: false, message: String(e) }));
    check(submit && submit.success, 'ส่งรายงานวันนี้: ' + (submit && submit.message));
    const dup = await f.evaluate(async b64 => callApi('submit', { userId: 'STG001', formData: { salesType: 'ทำการขายด้วยตัวเอง', imageFile: { data: b64 }, lat: '13.7999', long: '100.55', capturedAt: Date.now() } }), JPG.toString('base64'));
    check(dup && !dup.success && /วันนี้/.test(dup.message), 'ส่งซ้ำวันเดียวกันถูกปฏิเสธ: ' + (dup && dup.message));
    await page.waitForFunction(() => STG.S.sync.state === 'saved', null, { timeout: 20000 });
    check(sheet.calls.length > nCalls, 'บันทึกรายงานใหม่ลง Sheets');
    const fileRow = sheet.sheets.find(s => s.properties.title === '_staging_files').grid;
    check(fileRow.length === 2 && fileRow[1][3] && fileRow[1][3].stringValue, 'รูปถูกเก็บใน assets และจดไว้ใน _staging_files');

    console.log('2b) ข้อมูลหน้าบัญชี: ลำดับที่ · ผู้ดูแล · สินค้า (Staff.gs จริง)');
    const pf = await page.evaluate(() => {
        const rt = STG.S.rt, post = o => JSON.parse(rt.doPost(JSON.stringify(Object.assign({ device: 'stg-test', ua: 'stg-test' }, o))));
        const token = post({ action: 'staff.auth.google', accessToken: STG.tokenFor(STG.ACCOUNTS.find(a => a.email === 'dev@staging.test')) }).token;
        const get = () => { rt.call('clearStaffCache_'); return rt.call('readParticipants_', true).find(x => x.id === 'STG002'); };
        const p0 = get(), base = { id: p0.id, name: p0.name, status: p0.status, site: p0.site, siteLat: p0.siteLat, siteLng: p0.siteLng, phone: p0.phone, active: p0.active, note: p0.note };
        const save = extra => post({ action: 'staff.participants.save', token, originalId: base.id, participant: Object.assign({}, base, extra) });
        const out = { list: rt.call('productsList_', 'น้ำดื่ม, ลอตเตอรี่\nน้ำดื่ม, ,ขนม') };
        const s1 = save({ seq: '01', caretaker: 'ทดสอบ', products: 'ก, ข' }); out.r1 = s1.success; out.m1 = s1.message; out.a = get().seq;
        out.r2 = save({ seq: '3/1', caretaker: 'ทดสอบ', products: 'ก, ข' }).success; out.b = get().seq;
        out.r3 = save({}).success; const p3 = get(); out.keepSeq = p3.seq; out.keepCare = p3.caretaker; out.keepProd = p3.products.join(', ');
        save({ seq: '2', caretaker: '', products: p0.products.join(', ') });
        return out;
    });
    check(JSON.stringify(pf.list) === JSON.stringify(['น้ำดื่ม', 'ลอตเตอรี่', 'ขนม']), 'productsList_ ตัดซ้ำ/ช่องว่าง: ' + JSON.stringify(pf.list));
    check(pf.r1 && pf.a === '01', 'บันทึกลำดับที่ "01" ได้ตรงตามที่กรอก (ได้ ' + pf.a + (pf.r1 ? '' : ' · ' + pf.m1) + ')');
    check(pf.r2 && pf.b === '3/1', 'บันทึกลำดับที่ "3/1" ได้ตรงตามที่กรอก (ได้ ' + pf.b + ') · หมายเหตุ: staging ไม่จำลองการแปลงค่าของ Sheets จริง');
    check(pf.r3 && pf.keepSeq === '3/1' && pf.keepCare === 'ทดสอบ' && pf.keepProd === 'ก, ข', 'หน้าเว็บรุ่นเก่า (ไม่ส่งช่องใหม่) ไม่ล้างค่าเดิม');

    console.log('2c) ช่วงใช้สิทธิ์ของรหัส: วันเริ่มส่ง/วันหมดอายุ (Staff.gs + Code.gs จริง)');
    const vr = await page.evaluate(() => {
        const rt = STG.S.rt, post = o => JSON.parse(rt.doPost(JSON.stringify(Object.assign({ device: 'stg-test', ua: 'stg-test' }, o))));
        const token = post({ action: 'staff.auth.google', accessToken: STG.tokenFor(STG.ACCOUNTS.find(a => a.email === 'dev@staging.test')) }).token;
        const today = rt.call('fmtDate_', new Date());
        const shift = n => rt.call('fmtDate_', new Date(Date.now() + n * 86400000));
        const user = () => { rt.eval('USERS_DATA_ = null'); return rt.call('findUser_', 'STG003'); };
        const list = () => post({ action: 'staff.participants.list', token }).participants.find(x => x.id === 'STG003');
        // ส่งรายงานตรงถึง submitSalesData (ตรวจช่วงใช้สิทธิ์ก่อนอัปโหลดรูป)
        const submit = () => { rt.eval('USERS_DATA_ = null'); return rt.call('submitSalesData', { userId: 'STG003', salesType: rt.eval('SALES_TYPES[0]'), lat: '13.7', long: '100.5', imageFile: { name: 'x.jpg', mimeType: 'image/jpeg', data: 'AAAA' } }); };
        const setV = (from, until) => post({ action: 'staff.participants.validity', token, ids: ['STG003'], validFrom: from, validUntil: until });
        const NY = +today.slice(0, 4) + 1; // ปีหน้า (ค.ศ.) — รหัสที่ยังไม่เริ่มต้องเป็นปีถัดไปเสมอ ไม่ผูกกับปีตายตัว
        const out = { today, NY };
        out.bulk = setV(shift(10), shift(375)); out.u1 = user(); out.l1 = list(); out.s1 = submit();
        out.bad = setV(shift(5), shift(1));
        setV(shift(-400), shift(-1)); out.u2 = user(); out.s2 = submit(); out.l2 = list();
        // แบบฟอร์มรายคน: รับ "1/1/2570" (พ.ศ.) แล้วเก็บเป็น yyyy-MM-dd · หน้าเว็บรุ่นเก่าที่ไม่ส่งช่องนี้ = คงค่าเดิม
        const p0 = rt.call('readParticipants_', true).find(x => x.id === 'STG003');
        const base = { id: p0.id, name: p0.name, status: p0.status, site: p0.site, siteLat: p0.siteLat, siteLng: p0.siteLng, phone: p0.phone, active: p0.active, note: p0.note, seq: p0.seq, caretaker: p0.caretaker, products: p0.products.join(', ') };
        out.f1 = post({ action: 'staff.participants.save', token, originalId: 'STG003', participant: Object.assign({}, base, { validFrom: '1/1/' + (NY + 543), validUntil: '31/12/' + (NY + 543) }) });
        out.u3 = user();
        out.f2 = post({ action: 'staff.participants.save', token, originalId: 'STG003', participant: base }); out.u4 = user();
        out.ov = post({ action: 'staff.overview', token });
        setV('', ''); out.u5 = user(); out.s5 = submit();
        // คอลัมน์ prev_user_id / year (U–V): ปีอย่างเดียว = ทั้งปี · ตั้งช่วงวันที่แล้วไม่เขียนทับสองคอลัมน์นี้
        const cell = js => rt.eval('(() => { const sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET.USERS); const d = sh.getDataRange().getValues(); const row = d.findIndex(r => r[0] === "STG003") + 1; ' + js + ' })()');
        cell('sh.getRange(row, UCOL.PREV_ID + 1, 1, 2).setValues([["69OLD3", 2570]]);');
        out.u6 = user();
        setV(shift(-1), shift(30)); out.pv = cell('return sh.getRange(row, UCOL.PREV_ID + 1, 1, 2).getValues()[0].join("|");');
        setV('', ''); cell('sh.getRange(row, UCOL.PREV_ID + 1, 1, 2).setValues([["", ""]]);');
        return out;
    });
    check(vr.bulk.success && vr.bulk.updated === 1, 'ตั้งช่วงใช้สิทธิ์หลายรหัส (staff.participants.validity) ' + (vr.bulk.message || ''));
    check(vr.u1.validFrom > vr.today && vr.l1.validity === 'not_started', 'รหัสที่ยังไม่ถึงวันเริ่ม: findUser_ ส่งวันที่มา และรายชื่อเจ้าหน้าที่ขึ้น "ยังไม่เริ่ม"');
    check(vr.s1.success === false && vr.s1.code === 'NOT_STARTED' && /ตั้งแต่/.test(vr.s1.message), 'ส่งรายงานก่อนวันเริ่ม → ปฏิเสธ: ' + vr.s1.message);
    check(vr.bad.success === false, 'วันหมดอายุก่อนวันเริ่ม → ปฏิเสธ: ' + vr.bad.message);
    check(vr.s2.success === false && vr.s2.code === 'EXPIRED' && vr.l2.validity === 'expired', 'ส่งรายงานหลังวันหมดอายุ → ปฏิเสธ: ' + vr.s2.message);
    check(vr.f1.success && vr.u3.validFrom === vr.NY + '-01-01' && vr.u3.validUntil === vr.NY + '-12-31', 'ฟอร์มรายคนรับวันที่ พ.ศ. แล้วเก็บเป็น ค.ศ. (ได้ ' + vr.u3.validFrom + ' – ' + vr.u3.validUntil + ')');
    check(vr.f2.success && vr.u4.validFrom === vr.NY + '-01-01', 'หน้าเว็บรุ่นเก่า (ไม่ส่งช่องวันที่) ไม่ล้างช่วงใช้สิทธิ์เดิม');
    check(vr.ov.success && !vr.ov.missing.some(m => m.id === 'STG003'), 'ภาพรวม: รหัสที่ยังไม่เริ่มไม่นับเป็น "ยังไม่ส่ง" (ไม่ถูกแจ้งเตือน)');
    check(vr.u6.validFrom === '2027-01-01' && vr.u6.validUntil === '2027-12-31', 'คอลัมน์ year = 2570 → ช่วงใช้สิทธิ์ทั้งปี 2570 (ได้ ' + vr.u6.validFrom + ' – ' + vr.u6.validUntil + ')');
    check(vr.pv === '69OLD3|2570', 'ตั้งช่วงวันที่แล้วไม่เขียนทับ prev_user_id / year (ได้ ' + vr.pv + ')');
    check(!vr.u5.validFrom && !vr.u5.validUntil && vr.s5.code !== 'NOT_STARTED' && vr.s5.code !== 'EXPIRED', 'ล้างช่วงใช้สิทธิ์ = ไม่จำกัด กลับมาส่งได้');

    console.log('2d) สรุปสำหรับวิดเจ็ต iPhone: GET ?summary=1 (Staff.gs จริง)');
    const ws = await page.evaluate(() => { const raw = STG.S.rt.doGet({ summary: '1' }); return { raw, names: STG.S.rt.call('readParticipants_', true).map(p => p.name).filter(Boolean) }; });
    const wj = JSON.parse(ws.raw);
    check(wj.success && typeof wj.participants === 'number' && wj.month && Array.isArray(wj.month.days) && wj.year && wj.year.months.length === 12, 'ได้ตัวเลขวันนี้/เดือน/ปี (' + wj.reported + '/' + wj.participants + ' · เดือน ' + (wj.month && wj.month.records) + ' · ปี ' + (wj.year && wj.year.total) + ')');
    check(!ws.names.some(n => ws.raw.includes(n)) && !/STG\d{3}/.test(ws.raw), 'ไม่มีชื่อหรือรหัสผู้ใช้สิทธิ์ในคำตอบ');
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'widget-summary.json'), ws.raw);

    console.log('2e) เบอร์โทรขึ้นต้นด้วย 0 ไม่หายตอนบันทึก (ชีตจำลองแปลง "0..." เป็นตัวเลขเหมือน Google Sheets)');
    const ph = await page.evaluate(() => {
        const rt = STG.S.rt, post = o => JSON.parse(rt.doPost(JSON.stringify(Object.assign({ device: 'stg-test', ua: 'stg-test' }, o))));
        const token = post({ action: 'staff.auth.google', accessToken: STG.tokenFor(STG.ACCOUNTS.find(a => a.email === 'dev@staging.test')) }).token;
        const read = id => rt.call('readParticipants_', true).find(x => x.id === id);
        const p0 = read('STG003'), base = { id: p0.id, name: p0.name, status: p0.status, site: p0.site, siteLat: p0.siteLat, siteLng: p0.siteLng, active: p0.active, note: p0.note, seq: p0.seq, caretaker: p0.caretaker, products: p0.products.join(', ') };
        const out = {};
        out.edit = post({ action: 'staff.participants.save', token, originalId: 'STG003', participant: Object.assign({}, base, { phone: '0625014595' }) });
        out.p1 = read('STG003').phone;
        out.add = post({ action: 'staff.participants.save', token, participant: { id: 'STG099', name: 'ทดสอบ เบอร์โทร', status: p0.status, site: p0.site, phone: '0810041830', active: true } });
        out.p2 = (read('STG099') || {}).phone;
        post({ action: 'staff.participants.save', token, originalId: 'STG003', participant: Object.assign({}, base, { phone: p0.phone }) });
        if (out.add.success) post({ action: 'staff.participants.delete', token, id: 'STG099', reason: 'ลบข้อมูลทดสอบ' });
        return out;
    });
    check(ph.edit.success && ph.p1 === '0625014595', 'แก้ไขผู้ใช้สิทธิ์: เบอร์ 0625014595 ยังขึ้นต้นด้วย 0 (ได้ ' + ph.p1 + ')');
    check(ph.add.success && ph.p2 === '0810041830', 'เพิ่มผู้ใช้สิทธิ์ใหม่: เบอร์ 0810041830 ยังขึ้นต้นด้วย 0 (ได้ ' + ph.p2 + ' ' + (ph.add.message || '') + ')');

    console.log('3) เจ้าหน้าที่: เข้าสู่ระบบด้วยบัญชีทดสอบ (Dev)');
    await page.click('#vStaff');
    await page.waitForFunction(() => /staff\.html/.test(document.getElementById('frame').getAttribute('src')));
    await page.waitForTimeout(800);
    f = await frameOf(page);
    const gbtn = f.locator('#googleSignIn, #googleBtn button').first();
    await gbtn.waitFor({ timeout: 15000 });
    await gbtn.click();
    await f.locator('dialog.stg-picker').waitFor();
    await f.locator('dialog.stg-picker li button').first().click();
    await page.waitForFunction(() => STG.S.requests.some(r => r.action === 'staff.auth.google' && r.ok), null, { timeout: 15000 });
    check(true, 'staff.auth.google สำเร็จ (Auth.gs จริง + tokeninfo จำลอง)');
    await page.waitForFunction(() => STG.S.requests.some(r => /^staff\.(overview|records|participants)/.test(r.action) && r.ok), null, { timeout: 20000 }).catch(() => {});
    check(await page.evaluate(() => STG.S.requests.some(r => /^staff\.(overview|records|participants)/.test(r.action) && r.ok)), 'โหลดข้อมูลหน้าเจ้าหน้าที่ได้');
    await page.waitForTimeout(1500);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '2-staff-desktop.png') });
    const failed = await page.evaluate(() => STG.S.requests.filter(r => !r.ok && r.action !== 'submit' && r.code !== 'CHALLENGE') /* CHALLENGE = ขั้นตรวจความปลอดภัยตามปกติ หน้าเว็บคำนวณแล้วส่งใหม่ */.map(r => r.action + ':' + r.message));
    check(failed.length === 0, 'ไม่มีคำขอที่ล้มเหลว ' + (failed.length ? JSON.stringify(failed.slice(0, 5)) : ''));

    console.log('4) งานตั้งเวลา + อีเมล');
    await page.evaluate(() => STG.runTrigger('sendDailySummary'));
    const logsErr = await page.evaluate(() => STG.S.logs.filter(l => l.level === 'error').map(l => l.text.slice(0, 200)));
    check(logsErr.length === 0, 'รัน sendDailySummary ไม่มี error ' + (logsErr.length ? JSON.stringify(logsErr) : ''));

    console.log('5) เปิดใหม่ (โหลดจาก Sheets) — ข้อมูลเดิมกลับมาครบ');
    const state = await ctx.storageState();
    await ctx.close();
    ({ ctx, page } = await open({ tag: 'reopen', state }));
    const again = await page.evaluate(() => { const sh = STG.S.rt.spreadsheet.getSheetByName('Records'); const v = sh.getRange(2, 1, sh.getLastRow() - 1, 18).getValues(); const today = v.filter(r => r[3] === 'STG001' && r[14] === 'app'); return { n: v.length, isDate: v[0][0] instanceof Date, lat: typeof v[0][7], today: today.length, img: today[0] && today[0][6] }; });
    check(again.isDate && again.lat === 'number' && again.today === 1, 'ชนิดข้อมูลหลังโหลดใหม่ถูกต้อง (Date/number) และมีรายงานวันนี้ 1 รายการ');
    const props = await page.evaluate(() => STG.S.props.SESSION_SECRET && STG.S.props.DEV_EMAILS);
    check(!!props, 'Script Properties โหลดกลับมาจาก _staging_props');
    // token เจ้าหน้าที่ยังใช้ได้ (SESSION_SECRET เดิม)
    await page.click('#vStaff'); await page.waitForTimeout(1500);
    await page.waitForFunction(() => STG.S.requests.some(r => r.action === 'staff.me' || /^staff\.overview/.test(r.action)), null, { timeout: 15000 }).catch(() => {});
    check(await page.evaluate(() => STG.S.requests.some(r => (r.action === 'staff.me' || /^staff\.overview/.test(r.action)) && r.ok)), 'เปิดใหม่แล้วยังอยู่ในระบบเจ้าหน้าที่ (token เดิมใช้ได้)');
    await ctx.close();

    console.log('6) ขนาดจอ: ไม่มีเนื้อหากว้างเกินจอ');
    for (const [w, h, reduced] of [[320, 640], [390, 844], [768, 1024], [1280, 860], [390, 844, true]]) {
        const o = await open({ tag: w + 'px', viewport: { width: w, height: h }, reduced });
        await o.page.waitForTimeout(700);
        const ov = await o.page.evaluate(() => ({ doc: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width || r.right <= innerWidth + 1 || getComputedStyle(e).position === 'fixed') return false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return a.getBoundingClientRect().right > innerWidth + 1; } return true; }).slice(0, 3).map(e => e.className || e.tagName) }));
        check(ov.doc <= 0 && ov.wide.length === 0, w + 'px' + (reduced ? ' (reduced motion)' : '') + ': ไม่ล้นจอ ' + (ov.wide.length ? JSON.stringify(ov) : ''));
        // เปิดแผงเครื่องมือทุกแท็บ
        if (await o.page.locator('#panel').isHidden()) await o.page.click('#panelBtn');
        for (const t of ['data', 'req', 'mail', 'jobs', 'log']) {
            await o.page.click(`.tabs button[data-tab="${t}"]`);
            const pov = await o.page.evaluate(() => { const p = document.getElementById('pane'); return p.scrollWidth - p.clientWidth; });
            if (pov > 0) check(false, w + 'px แท็บ ' + t + ' กว้างเกินแผง ' + pov + 'px');
        }
        if (SHOTS) await o.page.screenshot({ path: path.join(SHOTS, `3-${w}${reduced ? '-rm' : ''}.png`) });
        await o.ctx.close();
    }

    console.log('7) ไม่มี connector → ใช้ข้อมูลชั่วคราว');
    const m = await open({ tag: 'memory', noClaude: true });
    check(await m.page.evaluate(() => STG.S.mode === 'memory' && STG.S.participants.length === 6), 'โหมดหน่วยความจำ + ข้อมูลตัวอย่าง');
    await m.page.waitForTimeout(1500);
    const ff = await frameOf(m.page);
    check(!!ff, 'หน้าเว็บเปิดได้ในโหมดหน่วยความจำ');
    await m.ctx.close();

    console.log('8) ล้างข้อมูลแล้วใส่ตัวอย่างใหม่');
    const r = await open({ tag: 'reset' });
    await r.page.evaluate(() => STG.resetData());
    await r.page.waitForFunction(() => STG.S.sync.state === 'saved', null, { timeout: 20000 });
    const recs2 = sheet.sheets.find(s => s.properties.title === 'Records').grid.filter(x => x && x.some(Boolean));
    check(recs2.length === nRecs, 'Records กลับเป็นชุดตัวอย่าง (' + (recs2.length - 1) + ')');
    await r.ctx.close();

    errors.forEach(e => check(false, e));
    await browser.close(); srv.close();
    console.log(fails.length ? '\n✗ ไม่ผ่าน ' + fails.length + ' ข้อ' : '\n✓ ผ่านทั้งหมด');
    process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
