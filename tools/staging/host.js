// tools/staging/host.js — ระบบหลังบ้านจำลองของ Artifact staging (รันในหน้าหลักของ Artifact)
// · โหลดโค้ด .gs ตัวจริง (gas-src.js) ผ่าน gas-runtime.js
// · ข้อมูลอยู่ใน Workbook ในหน่วยความจำ ซิงก์กับสเปรดชีต staging ผ่าน connector Google Sheets (capability mcp)
//   ไม่มี connector → ทำงานในหน่วยความจำ (รีเฟรชแล้วข้อมูลหาย)
// · หน้าเว็บใน iframe (index.html / staff.html …) เรียกผ่าน window.STG.call() แทน fetch ไป Apps Script (ดู bridge.js)
(function () {
    'use strict';
    const SERVER = 'Google Sheets';
    const SPECIAL = { props: '_staging_props', files: '_staging_files', triggers: '_staging_triggers' };
    const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

    const S = {
        mode: 'starting', // starting · loading · sheets · memory · error
        modeReason: '', ssId: LS.get('STG_SSID') || (window.STAGING_CONFIG && window.STAGING_CONFIG.spreadsheetId) || '',
        book: null, rt: null, synced: new Map(), removedSheets: [], props: {}, files: new Map(), triggers: [],
        sync: { state: 'idle', at: 0, error: '', pendingCount: 0 }, requests: [], outbox: [], logs: [], mcp: null, assets: null,
        listeners: new Set(), location: null, ready: null
    };
    const emit = what => S.listeners.forEach(fn => { try { fn(what); } catch (e) { console.error(e); } });

    // ---------- แปลงค่าเซลล์ ⇄ Google Sheets (เก็บชนิดข้อมูลให้ตรง: วันที่เป็นข้อความ ISO) ----------
    function fromEffective(ev) {
        if (!ev) return '';
        if ('stringValue' in ev) return ISO.test(ev.stringValue) ? new Date(ev.stringValue) : ev.stringValue;
        if ('numberValue' in ev) return ev.numberValue;
        if ('boolValue' in ev) return ev.boolValue;
        if ('errorValue' in ev) return '#ERROR!';
        return '';
    }
    function toUserEntered(v) {
        if (v === '' || v === null || v === undefined) return {};
        if (v instanceof Date) return { userEnteredValue: { stringValue: isNaN(v) ? String(v) : v.toISOString() } };
        if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
        if (typeof v === 'boolean') return { userEnteredValue: { boolValue: v } };
        return { userEnteredValue: { stringValue: String(v) } };
    }
    const sig = v => (v instanceof Date ? 'd' + v.getTime() : typeof v === 'number' ? 'n' + v : typeof v === 'boolean' ? 'b' + v : v === '' || v == null ? '' : 's' + v);
    const rowSig = row => { const a = (row || []).map(sig); while (a.length && a[a.length - 1] === '') a.pop(); return a.join('\u0001'); };

    // ---------- เรียก connector ----------
    async function tool(name, input) {
        const r = await S.mcp.callTool(SERVER, name, input, { cache: false });
        const p = r && r.payload !== undefined ? r.payload : r;
        return p && p.content && typeof p.content === 'object' && !Array.isArray(p.content) ? p.content : p;
    }
    function mcpErrorText(e) {
        const code = e && e.code;
        if (code === 'server_not_connected' || code === 'server_not_found') return 'ยังไม่ได้เชื่อม Google Sheets — เพิ่มได้ที่ claude.ai › Settings › Connectors แล้วเปิดหน้านี้ใหม่';
        if (code === 'needs_reauth') return 'การเชื่อม Google Sheets หมดอายุ — เชื่อมใหม่ที่ claude.ai › Settings › Connectors';
        if (code === 'not_in_manifest' || code === 'approval_required' || code === 'consent_required') return 'ยังไม่ได้อนุญาตให้หน้านี้ใช้ Google Sheets — กด "เชื่อมต่อใหม่" แล้วกดอนุญาต';
        if (code === 'selection_required') return 'มี Google Sheets หลายบัญชี — เลือกบัญชีในหน้าต่างที่ claude.ai แสดง';
        if (code === 'blocked_by_policy') return 'องค์กรไม่อนุญาตให้ใช้ Google Sheets จากหน้านี้';
        if (code === 'tool_error') return 'Google Sheets ตอบกลับว่าผิดพลาด: ' + String(e.message || '').slice(0, 200);
        if (code === 'server_unavailable' || code === 'upstream_error') return 'ติดต่อ Google Sheets ไม่ได้ชั่วคราว — ลองใหม่อีกครั้ง';
        return (e && e.message) || String(e);
    }

    // ---------- โหลดสเปรดชีต ----------
    async function loadFromSheets() {
        const p = await tool('get_spreadsheet', { spreadsheetId: S.ssId, includeGridData: true, fields: ['properties.title', 'sheets.properties.sheetId', 'sheets.properties.title', 'sheets.properties.gridProperties', 'sheets.data.rowData.values.effectiveValue'] });
        const sheets = (p.sheets || []).map(sh => {
            const pr = sh.properties || {}, gp = pr.gridProperties || {};
            const rows = ((sh.data && sh.data[0] && sh.data[0].rowData) || []).map(rd => (rd && rd.values ? rd.values.map(c => fromEffective(c && c.effectiveValue)) : []));
            return { name: pr.title, id: pr.sheetId, rows, frozen: gp.frozenRowCount || 0, gridRows: gp.rowCount || 1000, cols: gp.columnCount || 26 };
        });
        return { id: S.ssId, name: (p.properties && p.properties.title) || 'HR Paper Mill (Staging)', url: 'https://docs.google.com/spreadsheets/d/' + S.ssId + '/edit', sheets };
    }
    function snapshot() {
        S.synced = new Map();
        S.book.sheets.forEach(w => { S.synced.set(w.id, { name: w.name, frozen: w.frozen || 0, rows: w.rows.map(rowSig) }); w.isNew = false; });
        S.removedSheets = [];
    }

    // ---------- เขียนกลับ: เทียบกับสำเนาที่ซิงก์ล่าสุด แล้วส่งเฉพาะแถวที่เปลี่ยน (updateCells) ในคำขอเดียว ----------
    function buildRequests() {
        writeSpecialSheets();
        const reqs = [];
        S.removedSheets.forEach(id => { if (S.synced.has(id)) reqs.push({ deleteSheet: { sheetId: id } }); });
        S.book.sheets.forEach((w, index) => {
            const prev = S.synced.get(w.id);
            const cols = Math.max(1, ...w.rows.map(r => (r ? r.length : 0)));
            const nRows = w.rows.length;
            w._planRows = w.gridRows || 1000; w._planCols = w.cols || 26;
            if (!prev) { w._planRows = Math.max(1000, nRows + 200); w._planCols = Math.max(26, cols); reqs.push({ addSheet: { properties: { sheetId: w.id, title: w.name, index, gridProperties: { rowCount: w._planRows, columnCount: w._planCols, frozenRowCount: w.frozen || 0 } } } }); }
            else {
                if (prev.name !== w.name) reqs.push({ updateSheetProperties: { properties: { sheetId: w.id, title: w.name }, fields: 'title' } });
                if ((prev.frozen || 0) !== (w.frozen || 0)) reqs.push({ updateSheetProperties: { properties: { sheetId: w.id, gridProperties: { frozenRowCount: w.frozen || 0 } }, fields: 'gridProperties.frozenRowCount' } });
            }
            if (prev && nRows > w._planRows) { reqs.push({ appendDimension: { sheetId: w.id, dimension: 'ROWS', length: nRows - w._planRows + 200 } }); w._planRows = nRows + 200; }
            if (prev && cols > w._planCols) { reqs.push({ appendDimension: { sheetId: w.id, dimension: 'COLUMNS', length: cols - w._planCols } }); w._planCols = cols; }
            const old = prev ? prev.rows : [];
            const total = Math.max(nRows, old.length);
            const width = Math.max(cols, prev ? Math.max(1, ...prev.rows.map(s => (s ? s.split('\u0001').length : 0))) : 1);
            let start = -1;
            const flushRun = end => {
                if (start < 0) return;
                const rows = [];
                for (let r = start; r < end; r++) { const row = w.rows[r] || []; const vals = []; for (let c = 0; c < width; c++) vals.push(toUserEntered(row[c])); rows.push({ values: vals }); }
                reqs.push({ updateCells: { range: { sheetId: w.id, startRowIndex: start, endRowIndex: end, startColumnIndex: 0, endColumnIndex: width }, rows, fields: 'userEnteredValue' } });
                start = -1;
            };
            for (let r = 0; r < total; r++) {
                const changed = rowSig(w.rows[r]) !== (old[r] === undefined ? '' : old[r]);
                if (changed && start < 0) start = r;
                if (!changed) flushRun(r);
            }
            flushRun(total);
        });
        return reqs;
    }
    // แบ่งคำขอให้แต่ละครั้งไม่เกิน ~700 KB (connector รับได้ไม่เกิน 1 MiB ต่อครั้ง)
    function chunks(reqs) {
        const out = []; let cur = [], size = 0;
        reqs.forEach(q => {
            const n = JSON.stringify(q).length;
            if (n > 700000 && q.updateCells) {
                // แถวจำนวนมาก: แบ่งเป็นช่วงย่อย
                const u = q.updateCells, per = Math.max(1, Math.floor(u.rows.length * 600000 / n));
                for (let i = 0; i < u.rows.length; i += per) {
                    const part = { updateCells: { range: Object.assign({}, u.range, { startRowIndex: u.range.startRowIndex + i, endRowIndex: u.range.startRowIndex + Math.min(i + per, u.rows.length) }), rows: u.rows.slice(i, i + per), fields: u.fields } };
                    if (cur.length) { out.push(cur); cur = []; size = 0; }
                    out.push([part]);
                }
                return;
            }
            if (size + n > 700000 && cur.length) { out.push(cur); cur = []; size = 0; }
            cur.push(q); size += n;
        });
        if (cur.length) out.push(cur);
        return out;
    }
    let flushTimer = null, flushing = null, flushAgain = false;
    function scheduleFlush(delay) {
        if (S.mode !== 'sheets') return;
        clearTimeout(flushTimer);
        flushTimer = setTimeout(flush, delay === undefined ? 700 : delay);
        S.sync.state = 'pending'; emit('sync');
    }
    async function flush() {
        if (S.mode !== 'sheets') return;
        if (flushing) { flushAgain = true; return flushing; }
        flushing = (async () => {
            const reqs = buildRequests();
            if (!reqs.length) { S.sync.state = 'saved'; emit('sync'); return; }
            S.sync.state = 'saving'; S.sync.pendingCount = reqs.length; emit('sync');
            // จำสถานะที่กำลังส่ง — ถ้ามีการแก้ระหว่างส่ง รอบถัดไปจะเห็นความต่างอีกครั้ง
            const sent = new Map(); S.book.sheets.forEach(w => sent.set(w.id, { name: w.name, frozen: w.frozen || 0, rows: w.rows.map(rowSig) }));
            const grid = new Map(S.book.sheets.map(w => [w.id, { rows: w._planRows || w.gridRows || 1000, cols: w._planCols || w.cols || 26 }]));
            try {
                for (const part of chunks(reqs)) await tool('update_spreadsheet', { spreadsheetId: S.ssId, requests: part });
                S.synced = sent; S.removedSheets = [];
                S.book.sheets.forEach(w => { const g = grid.get(w.id); if (g) { w.gridRows = g.rows; w.cols = g.cols; } w.isNew = false; });
                S.sync = { state: 'saved', at: Date.now(), error: '', pendingCount: 0 };
            } catch (e) {
                S.sync = { state: 'error', at: S.sync.at, error: mcpErrorText(e), pendingCount: reqs.length };
                console.warn('[staging] บันทึกลง Google Sheets ไม่สำเร็จ', e);
            }
            emit('sync');
        })();
        try { await flushing; } finally { flushing = null; }
        if (flushAgain) { flushAgain = false; scheduleFlush(300); }
    }

    // ---------- แผ่นงานพิเศษของ staging: ค่าตั้งค่า (Script Properties) ไฟล์ และทริกเกอร์ ----------
    function special(name, headers) {
        let w = S.book.sheets.find(s => s.name === name);
        if (!w) { w = { name, id: Math.floor(Math.random() * 2e9), rows: [headers], frozen: 1, isNew: true }; S.book.sheets.push(w); }
        return w;
    }
    function readSpecialSheets() {
        const get = n => S.book.sheets.find(s => s.name === n);
        const p = get(SPECIAL.props); S.props = {};
        if (p) p.rows.slice(1).forEach(r => { if (r && r[0] !== '' && r[0] != null) S.props[String(r[0])] = r[1] === undefined || r[1] === null ? '' : String(r[1] instanceof Date ? r[1].toISOString() : r[1]); });
        const f = get(SPECIAL.files); S.files = new Map();
        if (f) f.rows.slice(1).forEach(r => { if (r && r[0]) S.files.set(String(r[0]), { id: String(r[0]), name: String(r[1] || ''), mime: String(r[2] || ''), assetId: String(r[3] || ''), trashed: r[4] === true, folder: String(r[5] || ''), createdAt: r[6] instanceof Date ? r[6] : new Date(0), assetUrl: r[3] ? '/_blob/' + r[3] : '' }); });
        const t = get(SPECIAL.triggers); S.triggers = [];
        if (t) t.rows.slice(1).forEach(r => { if (r && r[0]) S.triggers.push({ id: String(r[0]), fn: String(r[1] || ''), desc: String(r[2] || '') }); });
    }
    function writeSpecialSheets() {
        const p = special(SPECIAL.props, ['key', 'value']);
        p.rows = [['key', 'value']].concat(Object.keys(S.props).sort().map(k => [k, S.props[k]]));
        const f = special(SPECIAL.files, ['file_id', 'name', 'mime', 'asset_id', 'trashed', 'folder_id', 'created_at']);
        f.rows = [['file_id', 'name', 'mime', 'asset_id', 'trashed', 'folder_id', 'created_at']].concat([...S.files.values()].filter(x => !x.spreadsheet).map(x => [x.id, x.name, x.mime, x.assetId || '', !!x.trashed, x.folder || '', x.createdAt || '']));
        const t = special(SPECIAL.triggers, ['trigger_id', 'handler', 'schedule']);
        t.rows = [['trigger_id', 'handler', 'schedule']].concat(S.triggers.map(x => [x.id, x.fn, x.desc]));
    }

    // ---------- บัญชีจำลองสำหรับเข้าสู่ระบบ Staff (แทน Google) ----------
    const CLIENT_ID = 'staging.apps.googleusercontent.com';
    const ACCOUNTS = [
        { email: 'dev@staging.test', name: 'Dev (ทดสอบ)', note: 'ผู้พัฒนา · เห็นทุกองค์กร + Dev console' },
        { email: 'admin@staging.test', name: 'ผู้ดูแลระบบ (ทดสอบ)', note: 'Admin · ทุกสิทธิ์ในองค์กร' },
        { email: 'editor@staging.test', name: 'เจ้าหน้าที่แก้ไข (ทดสอบ)', note: 'Editor · ดู/แก้ไข/ส่งออก' },
        { email: 'viewer@staging.test', name: 'เจ้าหน้าที่ดูอย่างเดียว (ทดสอบ)', note: 'Viewer · ดูอย่างเดียว' },
        { email: 'billing@staging.test', name: 'ฝ่ายบัญชี (ทดสอบ)', note: 'Billing · แพ็กเกจ/ใบแจ้งหนี้' },
        { email: 'newcomer@staging.test', name: 'พนักงานใหม่ (ทดสอบ)', note: 'บัญชีใหม่ · รอ Admin อนุมัติ' }
    ];
    const tokenFor = a => 'stg.' + btoa(unescape(encodeURIComponent(JSON.stringify({ email: String(a.email).toLowerCase().trim(), name: a.name || a.email })))).replace(/=+$/, '');
    function parseToken(t) { try { const s = String(t || ''); if (!s.startsWith('stg.')) return null; return JSON.parse(decodeURIComponent(escape(atob(s.slice(4))))); } catch (e) { return null; } }
    const subOf = email => 'stg-' + email.replace(/[^a-z0-9]/gi, '-');

    function onFetch(url, params) {
        const rec = { at: new Date(), url, method: (params.method || 'get').toUpperCase() };
        let res = null;
        const tk = /[?&](?:access_token|id_token)=([^&]+)/.exec(url);
        if (/oauth2\.googleapis\.com\/tokeninfo/.test(url) && tk) {
            const who = parseToken(decodeURIComponent(tk[1]));
            res = who ? { code: 200, body: { aud: S.props.GOOGLE_CLIENT_ID || CLIENT_ID, azp: S.props.GOOGLE_CLIENT_ID || CLIENT_ID, iss: 'https://accounts.google.com', sub: subOf(who.email), email: who.email, email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3600), expires_in: '3600', name: who.name } } : { code: 400, body: { error: 'invalid_token' } };
        } else if (/googleapis\.com\/oauth2\/v3\/userinfo/.test(url)) {
            const auth = (params.headers && (params.headers.Authorization || params.headers.authorization)) || '';
            const who = parseToken(auth.replace(/^Bearer\s+/i, ''));
            res = who ? { code: 200, body: { sub: subOf(who.email), name: who.name, email: who.email, email_verified: true, picture: '' } } : { code: 401, body: {} };
        } else if (/api\.line\.me/.test(url)) {
            res = { code: 400, body: { error: 'staging: LINE Login ใช้ไม่ได้ใน staging — ใช้ปุ่ม Google (บัญชีทดสอบ)' } };
        } else if (/fcm\.googleapis|push\.services\.mozilla|notify\.windows|push\.apple\.com|web\.push/.test(url) || (params.headers && /vapid/i.test(String(params.headers.Authorization || '')))) {
            res = { code: 201, body: '' };
            S.outbox.unshift({ kind: 'push', at: new Date(), to: url.replace(/^https?:\/\//, '').slice(0, 60) + '…', subject: 'Web Push (เข้ารหัสแล้ว)', body: 'ส่ง push จำลองสำเร็จ (201) — staging ไม่ส่งจริง' });
            emit('outbox');
        } else {
            res = { code: 503, body: { error: 'staging: ไม่ได้เชื่อมต่อภายนอก' } };
        }
        rec.code = res.code;
        S.logs.unshift({ level: 'fetch', at: rec.at, text: rec.method + ' ' + url.slice(0, 160) + ' → ' + res.code });
        emit('logs');
        return res;
    }

    // ---------- ไฟล์ (รูป) — เก็บใน assets ของ Artifact เมื่อทำได้ ----------
    function onFile(f, what) {
        if (what === 'create' && f.blob && !f.spreadsheet) {
            const u8 = f.blob._u8();
            try { f.objUrl = URL.createObjectURL(new Blob([u8], { type: f.mime || 'application/octet-stream' })); } catch (e) {}
            if (S.assets && /^image\//.test(f.mime || '')) {
                S.assets.upload(new Blob([u8], { type: f.mime })).then(a => { f.assetId = a.id; f.assetUrl = a.url; scheduleFlush(); emit('files'); })
                    .catch(e => console.warn('[staging] อัปโหลดรูปไป assets ไม่สำเร็จ (รูปจะหายเมื่อรีเฟรช)', e));
            }
        }
        scheduleFlush(); emit('files');
    }
    async function hydrateFiles(obj) {
        const ids = new Set();
        const scan = v => { if (typeof v === 'string') { const m = v.match(/[\w-]{25,}/g); if (m) m.forEach(x => ids.add(x)); } else if (v && typeof v === 'object') Object.values(v).forEach(scan); };
        scan(obj);
        for (const id of ids) {
            const f = S.files.get(id) || S.files.get((/[?&]id=([\w-]+)/.exec(id) || [])[1]);
            if (!f || f.blob || !f.assetUrl) continue;
            try { const b = await (await fetch(f.assetUrl)).arrayBuffer(); f.blob = S.rt.util.Blob(new Uint8Array(b), f.mime, f.name); } catch (e) { console.warn('[staging] โหลดรูป ' + id + ' ไม่สำเร็จ', e); }
        }
    }
    function imageUrl(src) {
        const s = String(src || '');
        if (!/drive\.google\.com|googleusercontent\.com/.test(s)) return null;
        const m = /[?&]id=([\w-]{20,})/.exec(s) || /\/d\/([\w-]{20,})/.exec(s);
        const f = m && S.files.get(m[1]);
        if (!f) return PLACEHOLDER;
        return f.objUrl || f.assetUrl || PLACEHOLDER;
    }
    const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="#e8ece9"/><path d="M52 78l18-22 14 16 10-12 16 18z" fill="#b7c2bb"/><circle cx="104" cy="44" r="8" fill="#b7c2bb"/><text x="80" y="104" font-family="sans-serif" font-size="10" text-anchor="middle" fill="#6f7c74">รูปจาก Drive จริง (ไม่มีใน staging)</text></svg>');

    // ---------- สร้าง runtime ----------
    function buildRuntime() {
        S.rt = GasRuntime.create({
            workbook: S.book, sources: window.GAS_SOURCES, props: S.props, files: S.files, triggers: S.triggers,
            hooks: {
                touch() { scheduleFlush(); },
                removed(book, w) { S.removedSheets.push(w.id); scheduleFlush(); },
                rename(book, w, n) { w.name = n; scheduleFlush(); },
                propsChanged() { scheduleFlush(); }, triggersChanged() { scheduleFlush(); emit('triggers'); },
                onMail(m) { S.outbox.unshift({ kind: 'email', at: new Date(), to: m.to || m.bcc || '', subject: m.subject || '', body: m.body || '', html: m.htmlBody || '', attachments: m.attachments || [] }); emit('outbox'); },
                onFetch, onFile,
                log(level, text) { S.logs.unshift({ level, at: new Date(), text }); if (S.logs.length > 400) S.logs.length = 400; emit('logs'); }
            }
        });
    }

    // ---------- ข้อมูลตัวอย่าง (สเปรดชีตว่าง) ----------
    function seed() {
        const rt = S.rt, P = rt.env.PropertiesService.getScriptProperties();
        rt.call('setup');
        P.setProperties({ GOOGLE_CLIENT_ID: CLIENT_ID, DEV_EMAILS: 'dev@staging.test', ADMIN_EMAILS: 'admin@staging.test', ALERT_EMAILS: 'dev@staging.test', STAGING: '1' });
        const secret = 'MY_SUPER_SECRET_KEY_2026';
        const post = o => JSON.parse(rt.doPost(JSON.stringify(Object.assign({ secret, device: 'staging-seed', ua: 'staging-seed' }, o))));
        // บัญชีเจ้าหน้าที่: เข้าสู่ระบบครั้งแรกด้วยโค้ดจริง แล้วตั้งบทบาท
        const tokens = {};
        ACCOUNTS.forEach(a => { const r = post({ action: 'staff.auth.google', accessToken: tokenFor(a) }); if (r.token) tokens[a.email] = r.token; });
        const sh = rt.spreadsheet.getSheetByName('Staff');
        const roles = { 'editor@staging.test': 'editor', 'viewer@staging.test': 'viewer', 'billing@staging.test': 'billing' };
        const n = sh.getLastRow();
        if (n > 1) sh.getRange(2, 1, n - 1, 17).getValues().forEach((r, i) => {
            const role = roles[String(r[3]).toLowerCase()];
            if (role) sh.getRange(i + 2, 7, 1, 3).setValues([[role, '', 'active']]);
        });
        rt.call('clearStaffCache_');
        // ผู้ใช้สิทธิ์ตัวอย่าง (บันทึกผ่าน API ของเจ้าหน้าที่ตัวจริง)
        const people = [
            ['STG001', 'สมชาย ใจดี', 'ตลาดนัดจตุจักร', 13.7999, 100.5500, '0810000001', 'สมศรี ใจดี (ภรรยา)', 'ลอตเตอรี่, น้ำดื่ม'],
            ['STG002', 'สมหญิง รักงาน', 'ตลาดบางกะปิ', 13.7650, 100.6430, '0810000002', '', 'ขนมไทย, ข้าวเหนียวมะม่วง, น้ำสมุนไพร'],
            ['STG003', 'ประเสริฐ มีสุข', 'หน้าโรงพยาบาลราชวิถี', 13.7663, 100.5340, '0810000003', 'ประภา มีสุข (บุตรสาว)', 'ลอตเตอรี่'],
            ['STG004', 'วันดี ศรีสวัสดิ์', 'ตลาดสะพานควาย', 13.7930, 100.5490, '0810000004', 'วิชัย ศรีสวัสดิ์ (สามี)', 'ผลไม้ตามฤดูกาล, ผักสด'],
            ['STG005', 'บุญมี ทองคำ', 'ตลาดยิ่งเจริญ', 13.8680, 100.6100, '0810000005', '', 'พวงมาลัย, ดอกไม้ไหว้พระ'],
            ['STG006', 'มาลี ดวงดี', 'ตลาดนัดรถไฟ', 13.6950, 100.6500, '0810000006', '', 'เสื้อผ้ามือสอง']
        ];
        const dev = tokens['dev@staging.test'];
        people.forEach(([id, name, site, lat, lng, phone, caretaker, products], i) => post({ action: 'staff.participants.save', token: dev, participant: { id, name, status: 'ใช้สิทธิ์ปี 2569 (มาตรา 35)', site, siteLat: lat, siteLng: lng, phone, active: i !== 5, note: i === 5 ? 'ตัวอย่างบัญชีที่ปิดใช้งาน' : '', seq: String(i + 1), caretaker, products } }));
        // รายงานย้อนหลัง 21 วัน (ไม่มีรูป · ตำแหน่งใกล้จุดขาย)
        const rec = rt.spreadsheet.getSheetByName('Records'), F = rt.env.Utilities.formatDate;
        const rows = [], now = Date.now();
        for (let d = 21; d >= 1; d--) people.slice(0, 5).forEach(([id, name, site, lat, lng], i) => {
            if ((d * 7 + i * 3) % 5 === 0) return; // เว้นบางวัน
            const t = new Date(now - d * 86400000); t.setUTCHours(1 + (i % 4), (d * 13 + i * 7) % 60, 0, 0);
            const far = (d + i) % 11 === 0 ? 0.02 : 0;
            const la = +(lat + far + ((i * 37 + d) % 9 - 4) * 0.00005).toFixed(6), lo = +(lng + ((i * 53 + d) % 9 - 4) * 0.00005).toFixed(6);
            rows.push([t, F(t, 'Asia/Bangkok', 'yyyy-MM-dd'), F(t, 'Asia/Bangkok', 'HH:mm:ss'), id, name, (d + i) % 3 === 0 ? 'ทำการขายโดยตัวแทน' : 'ทำการขายด้วยตัวเอง', '', la, lo, 'https://maps.google.com/maps?q=' + la + ',' + lo, '', 'active', '', '', 'seed', 12 + ((d * i) % 30), '', t]);
        });
        rows.sort((a, b) => a[0] - b[0]);
        if (rows.length) rec.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
        rt.call('log_', { id: 'staging', name: 'staging', role: 'dev' }, 'staging.seed', 'ข้อมูลตัวอย่าง', { participants: people.length, records: rows.length }, '');
        S.seeded = { participants: people.map(p => ({ id: p[0], name: p[1], active: p !== people[5] })) };
    }

    // ---------- เริ่มทำงาน ----------
    async function boot() {
        S.mode = 'loading'; emit('mode');
        let mcp = null;
        try { mcp = window.claude && window.claude.use ? await window.claude.use('mcp') : null; } catch (e) { mcp = null; }
        try { S.assets = window.claude && window.claude.use ? await window.claude.use('assets') : null; } catch (e) { S.assets = null; }
        S.mcp = mcp;
        S.book = null;
        if (mcp && S.ssId) {
            try { S.book = await loadFromSheets(); S.mode = 'sheets'; S.modeReason = ''; }
            catch (e) { S.modeReason = mcpErrorText(e); console.warn('[staging] โหลดสเปรดชีตไม่สำเร็จ', e); }
        } else S.modeReason = !mcp ? 'หน้านี้ไม่ได้เปิดใน claude.ai หรือยังไม่ได้อนุญาต Google Sheets' : 'ยังไม่ได้ตั้งค่ารหัสสเปรดชีต staging';
        if (!S.book) { S.mode = 'memory'; S.book = { id: 'memory', name: 'HR Paper Mill (หน่วยความจำ)', url: '', sheets: [{ name: 'Sheet1', id: 0, rows: [], frozen: 0 }] }; }
        readSpecialSheets();
        if (S.mode === 'sheets') snapshot();
        buildRuntime();
        if (!S.book.sheets.some(w => w.name === 'Users')) { seed(); }
        S.participants = listParticipants();
        if (S.mode === 'sheets') { await flush(); }
        emit('mode');
    }
    function listParticipants() {
        const sh = S.rt.spreadsheet.getSheetByName('Users');
        if (!sh || sh.getLastRow() < 2) return [];
        return sh.getRange(2, 1, sh.getLastRow() - 1, 17).getValues().filter(r => r[0] && !r[13]).map(r => ({ id: String(r[0]), name: String(r[1]), active: !(r[8] === false || String(r[8]).toUpperCase() === 'FALSE') })).slice(0, 40);
    }

    // ---------- คำขอจากหน้าเว็บ ----------
    let queue = Promise.resolve();
    function call(bodyText, meta) {
        const run = async () => {
            await S.ready;
            let req = {}; try { req = JSON.parse(bodyText); } catch (e) {}
            const t0 = performance.now();
            let out;
            try {
                await hydrateFiles(req);
                out = S.rt.doPost(bodyText);
            } catch (e) {
                console.error('[staging] Apps Script error', e);
                S.logs.unshift({ level: 'error', at: new Date(), text: (req.action || '?') + ': ' + (e && e.stack || e) });
                out = JSON.stringify({ success: false, message: 'staging: เกิดข้อผิดพลาดในโค้ด Apps Script — ' + (e && e.message || e) });
            }
            let res = null; try { res = JSON.parse(out); } catch (e) {}
            const entry = { at: new Date(), app: (meta && meta.app) || '', action: req.action || '(ไม่ระบุ)', ms: Math.round(performance.now() - t0), ok: !!(res && res.success), code: res && (res.code || ''), message: res && !res.success ? String(res.message || '') : '', reqSize: bodyText.length, resSize: out.length };
            if (req.action === 'analytics.track') entry.events = (req.events || []).length;
            S.requests.unshift(entry); if (S.requests.length > 300) S.requests.length = 300;
            if (/^staff\.participants\.(save|delete|restore)/.test(req.action)) S.participants = listParticipants();
            emit('requests');
            return out;
        };
        const p = queue.then(run, run);
        queue = p.catch(() => {});
        return p;
    }

    async function runTrigger(fn) {
        await S.ready;
        const t0 = performance.now();
        try { S.rt.call(fn); S.logs.unshift({ level: 'info', at: new Date(), text: 'รันทริกเกอร์ ' + fn + ' เสร็จใน ' + Math.round(performance.now() - t0) + ' ms' }); }
        catch (e) { S.logs.unshift({ level: 'error', at: new Date(), text: 'ทริกเกอร์ ' + fn + ' ล้มเหลว: ' + (e && e.stack || e) }); }
        emit('logs'); emit('requests');
    }
    async function setSpreadsheet(id) {
        S.ssId = String(id || '').trim().replace(/^.*\/d\/([\w-]+).*$/, '$1');
        LS.set('STG_SSID', S.ssId);
        return reload();
    }
    async function reload() { await flush().catch(() => {}); S.ready = boot(); await S.ready; emit('reload'); }
    async function resetData() {
        // ล้างทุกแผ่นงานแล้วใส่ข้อมูลตัวอย่างใหม่ (เฉพาะสเปรดชีต staging)
        await S.ready;
        S.book.sheets.forEach(w => { if (w.id !== 0) S.removedSheets.push(w.id); });
        S.book.sheets = S.book.sheets.filter(w => w.id === 0);
        if (!S.book.sheets.length) S.book.sheets.push({ name: 'Sheet1', id: 0, rows: [], frozen: 0 });
        S.book.sheets[0].rows = [];
        S.props = {}; S.files = new Map(); S.triggers = [];
        buildRuntime(); seed(); S.participants = listParticipants();
        if (S.mode === 'sheets') await flush();
        emit('reload');
    }
    function sheetSummary() {
        if (!S.book) return [];
        return S.book.sheets.filter(w => !w.name.startsWith('_staging_')).map(w => ({ name: w.name, rows: Math.max(0, w.rows.filter(r => r && r.some(v => v !== '' && v != null)).length - 1) }));
    }

    window.STG = {
        S, ACCOUNTS, CLIENT_ID, tokenFor, call, runTrigger, reload, resetData, setSpreadsheet, flush: () => flush(), imageUrl, sheetSummary,
        on(fn) { S.listeners.add(fn); return () => S.listeners.delete(fn); },
        setLocation(loc) { S.location = loc; LS.set('STG_LOC', JSON.stringify(loc)); emit('location'); },
        getLocation() { if (S.location) return S.location; try { const l = JSON.parse(LS.get('STG_LOC') || 'null'); if (l) return (S.location = l); } catch (e) {} return null; }
    };
    S.ready = boot();
})();
