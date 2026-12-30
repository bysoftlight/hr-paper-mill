// tools/staging/gas-runtime.js — จำลอง Google Apps Script ให้โค้ด .gs ตัวจริงรันได้ในเบราว์เซอร์ (และใน Node สำหรับทดสอบ)
// ใช้กับ Artifact สำหรับพัฒนา (staging): ข้อมูลอยู่ใน Workbook (ดู sheets-store.js) ซึ่งซิงก์กับสเปรดชีต staging
// บริการที่จำลอง: SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, DriveApp, MailApp,
//                 UrlFetchApp, ScriptApp (ทริกเกอร์), ContentService, HtmlService, Session, Logger
// ไม่ส่งอะไรออกไปภายนอกจริง: อีเมล การแจ้งเตือน push และการเรียก URL ถูกเก็บไว้ให้ดูในหน้า staging แทน
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.GasRuntime = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ---------- ไบต์ / UTF-8 / base64 ----------
    const enc = new TextEncoder(), dec = new TextDecoder();
    const toU8 = v => {
        if (v instanceof Uint8Array) return v;
        if (typeof v === 'string') return enc.encode(v);
        if (Array.isArray(v)) return Uint8Array.from(v, b => b & 255);
        if (v && typeof v.getBytes === 'function') return toU8(v.getBytes());
        return enc.encode(String(v));
    };
    const toSigned = u8 => Array.from(u8, b => (b > 127 ? b - 256 : b)); // GAS คืน byte[] ของ Java (มีเครื่องหมาย)
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    function b64enc(u8) {
        let s = '', i = 0;
        for (; i + 2 < u8.length; i += 3) { const n = (u8[i] << 16) | (u8[i + 1] << 8) | u8[i + 2]; s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63]; }
        if (i < u8.length) { const n = (u8[i] << 16) | ((u8[i + 1] || 0) << 8); s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < u8.length ? B64[(n >> 6) & 63] : '=') + '='; }
        return s;
    }
    function b64dec(s) {
        s = String(s || '').replace(/[-_]/g, c => (c === '-' ? '+' : '/')).replace(/[^A-Za-z0-9+/]/g, '');
        const out = new Uint8Array(Math.floor(s.length * 3 / 4));
        let o = 0, buf = 0, bits = 0;
        for (let i = 0; i < s.length; i++) { buf = (buf << 6) | B64.indexOf(s[i]); bits += 6; if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; } }
        return out.slice(0, o);
    }

    // ---------- SHA-256 / HMAC / MD5 (ต้องทำงานแบบ sync เหมือน Utilities ของ GAS) ----------
    const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
    function sha256(data) {
        const m = toU8(data), len = m.length, n = ((len + 9 + 63) >> 6) << 6, b = new Uint8Array(n);
        b.set(m); b[len] = 0x80;
        const bl = len * 8; for (let i = 0; i < 4; i++) b[n - 1 - i] = (bl / Math.pow(2, 8 * i)) & 255;
        const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), w = new Uint32Array(64);
        for (let o = 0; o < n; o += 64) {
            for (let i = 0; i < 16; i++) w[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
            for (let i = 16; i < 64; i++) {
                const x = w[i - 15], y = w[i - 2];
                w[i] = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) + w[i - 16];
            }
            let [A, B, C, D, E, F, G, H] = h;
            for (let i = 0; i < 64; i++) {
                const t1 = (H + (((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7))) + ((E & F) ^ (~E & G)) + K[i] + w[i]) >>> 0;
                const t2 = ((((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10))) + ((A & B) ^ (A & C) ^ (B & C))) >>> 0;
                H = G; G = F; F = E; E = (D + t1) >>> 0; D = C; C = B; B = A; A = (t1 + t2) >>> 0;
            }
            h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
        }
        const out = new Uint8Array(32);
        for (let i = 0; i < 8; i++) { out[4 * i] = h[i] >>> 24; out[4 * i + 1] = (h[i] >>> 16) & 255; out[4 * i + 2] = (h[i] >>> 8) & 255; out[4 * i + 3] = h[i] & 255; }
        return out;
    }
    function hmacSha256(data, key) {
        let k = toU8(key);
        if (k.length > 64) k = sha256(k);
        const ip = new Uint8Array(64 + toU8(data).length), op = new Uint8Array(96);
        for (let i = 0; i < 64; i++) { ip[i] = (k[i] || 0) ^ 0x36; op[i] = (k[i] || 0) ^ 0x5c; }
        ip.set(toU8(data), 64);
        op.set(sha256(ip), 64);
        return sha256(op);
    }
    function md5(data) {
        const m = toU8(data), n = ((m.length + 8 >> 6) + 1) * 16, x = new Int32Array(n);
        for (let i = 0; i < m.length; i++) x[i >> 2] |= m[i] << ((i % 4) * 8);
        x[m.length >> 2] |= 0x80 << ((m.length % 4) * 8);
        x[n - 2] = m.length * 8;
        const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], T = [];
        for (let i = 0; i < 64; i++) T[i] = (Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
        let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
        for (let o = 0; o < n; o += 16) {
            const [aa, bb, cc, dd] = [a, b, c, d];
            for (let i = 0; i < 64; i++) {
                let f, g; const r = i >> 4;
                if (r === 0) { f = (b & c) | (~b & d); g = i; } else if (r === 1) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
                else if (r === 2) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
                const t = d; d = c; c = b;
                const s = S[r * 4 + (i % 4)], y = (a + f + T[i] + x[o + g]) | 0;
                b = (b + ((y << s) | (y >>> (32 - s)))) | 0; a = t;
            }
            a = (a + aa) | 0; b = (b + bb) | 0; c = (c + cc) | 0; d = (d + dd) | 0;
        }
        const out = new Uint8Array(16);
        [a, b, c, d].forEach((v, i) => { for (let j = 0; j < 4; j++) out[i * 4 + j] = (v >>> (8 * j)) & 255; });
        return out;
    }

    // ---------- วันที่ตามเขตเวลา (Utilities.formatDate / parseDate) ----------
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function tzOffsetMin(tz, date) {
        const m = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(String(tz || ''));
        if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
        if (!tz || tz === 'UTC' || tz === 'GMT' || tz === 'Etc/UTC') return 0;
        try {
            const p = {};
            new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
                .formatToParts(date).forEach(x => { p[x.type] = Number(x.value); });
            return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
        } catch (e) { return 420; }
    }
    function tokens(pattern) {
        const out = []; let i = 0;
        while (i < pattern.length) {
            const ch = pattern[i];
            if (ch === "'") { let j = i + 1, s = ''; while (j < pattern.length && pattern[j] !== "'") s += pattern[j++]; out.push({ lit: s || "'" }); i = j + 1; continue; }
            if (/[A-Za-z]/.test(ch)) { let j = i; while (pattern[j] === ch) j++; out.push({ t: ch, n: j - i }); i = j; continue; }
            out.push({ lit: ch }); i++;
        }
        return out;
    }
    function formatDate(date, tz, pattern) {
        const d = date instanceof Date ? date : new Date(date);
        if (isNaN(d)) throw new Error('Utilities.formatDate: วันที่ไม่ถูกต้อง');
        const off = tzOffsetMin(tz, d), b = new Date(d.getTime() + off * 60000);
        const pad = (v, n) => String(v).padStart(n, '0');
        return tokens(String(pattern)).map(k => {
            if (k.lit !== undefined) return k.lit;
            const n = k.n;
            switch (k.t) {
                case 'y': return n === 2 ? pad(b.getUTCFullYear() % 100, 2) : pad(b.getUTCFullYear(), n);
                case 'M': return n >= 4 ? MONTHS[b.getUTCMonth()] : n === 3 ? MONTHS[b.getUTCMonth()].slice(0, 3) : pad(b.getUTCMonth() + 1, n);
                case 'd': return pad(b.getUTCDate(), n);
                case 'H': return pad(b.getUTCHours(), n);
                case 'h': return pad(b.getUTCHours() % 12 || 12, n);
                case 'm': return pad(b.getUTCMinutes(), n);
                case 's': return pad(b.getUTCSeconds(), n);
                case 'S': return pad(b.getUTCMilliseconds(), 3).slice(0, Math.max(n, 3));
                case 'E': return n >= 4 ? DAYS[b.getUTCDay()] : DAYS[b.getUTCDay()].slice(0, 3);
                case 'u': return String(b.getUTCDay() || 7);
                case 'a': return b.getUTCHours() < 12 ? 'AM' : 'PM';
                case 'Z': { const s = off < 0 ? '-' : '+', a = Math.abs(off); return s + pad(Math.floor(a / 60), 2) + pad(a % 60, 2); }
                case 'X': { const s = off < 0 ? '-' : '+', a = Math.abs(off); return off === 0 ? 'Z' : s + pad(Math.floor(a / 60), 2) + ':' + pad(a % 60, 2); }
                case 'z': return 'GMT' + (off < 0 ? '-' : '+') + pad(Math.floor(Math.abs(off) / 60), 2) + ':' + pad(Math.abs(off) % 60, 2);
                default: return k.t.repeat(n);
            }
        }).join('');
    }
    function parseDate(str, tz, pattern) {
        const s = String(str), f = { y: 1970, M: 1, d: 1, H: 0, m: 0, s: 0, S: 0 };
        let i = 0;
        for (const k of tokens(String(pattern))) {
            if (k.lit !== undefined) { i += k.lit.length; continue; }
            if (k.t === 'M' && k.n >= 3) { const idx = MONTHS.findIndex(x => s.slice(i).toLowerCase().startsWith((k.n === 3 ? x.slice(0, 3) : x).toLowerCase())); f.M = idx + 1; i += k.n === 3 ? 3 : MONTHS[idx].length; continue; }
            const m = /^\d+/.exec(s.slice(i)); if (!m) throw new Error('Utilities.parseDate: อ่านวันที่ไม่ได้ "' + s + '"');
            const take = k.n > 1 && /[MdHhms]/.test(k.t) ? m[0].slice(0, Math.max(k.n, Math.min(m[0].length, 2))) : (k.t === 'y' && k.n === 4 ? m[0].slice(0, 4) : m[0]);
            i += take.length;
            f[k.t === 'h' ? 'H' : k.t] = Number(take);
        }
        const utc = Date.UTC(f.y, f.M - 1, f.d, f.H, f.m, f.s, f.S);
        return new Date(utc - tzOffsetMin(tz, new Date(utc)) * 60000);
    }

    // ---------- Blob ----------
    function Blob_(data, type, name) {
        let bytes = data === undefined || data === null ? new Uint8Array(0) : toU8(data);
        let ct = type || null, nm = name || null;
        const self = {
            getBytes: () => toSigned(bytes), getDataAsString: () => dec.decode(bytes),
            getContentType: () => ct, setContentType: t => { ct = t; return self; },
            getName: () => nm, setName: n => { nm = n; return self; },
            setBytes: b => { bytes = toU8(b); return self; }, setDataFromString: s => { bytes = enc.encode(String(s)); return self; },
            getAs: t => Blob_(bytes, t, nm), getBlob: () => self, copyBlob: () => Blob_(bytes, ct, nm), isGoogleType: () => false,
            _u8: () => bytes
        };
        return self;
    }

    // ---------- แผ่นงาน (Range / Sheet / Spreadsheet บน Workbook ในหน่วยความจำ) ----------
    const isEmpty = v => v === '' || v === null || v === undefined;
    function colToNum(s) { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
    function numToCol(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
    // ค่าที่อ่านจากแผ่นงาน: คืนสำเนา (Date ใหม่) เหมือน GAS ที่ไม่แชร์อ็อบเจกต์กับเซลล์
    const readCell = v => (isEmpty(v) ? '' : v instanceof Date ? new Date(v.getTime()) : v);
    function writeCell(v) {
        if (v === null || v === undefined) return '';
        if (v instanceof Date) return isNaN(v) ? String(v) : new Date(v.getTime());
        if (typeof v === 'number') return isFinite(v) ? v : String(v);
        if (typeof v === 'boolean' || typeof v === 'string') return v;
        if (v && typeof v.getBytes === 'function') return '[Blob]';
        return String(v);
    }

    function makeSheetApi(ss, wsh, hooks) {
        // wsh = { name, id, rows: any[][], frozen } — ข้อมูลจริงของแผ่นงาน (แก้ตรงๆ แล้วแจ้ง hooks.touch)
        const touch = () => hooks.touch(ss, wsh);
        const lastRow = () => { for (let r = wsh.rows.length - 1; r >= 0; r--) { const row = wsh.rows[r]; if (row && row.some(v => !isEmpty(v))) return r + 1; } return 0; };
        const lastCol = () => { let c = 0; wsh.rows.forEach(row => { if (!row) return; for (let i = row.length - 1; i >= c; i--) if (!isEmpty(row[i])) { c = i + 1; break; } }); return c; };
        const cell = (r, c) => { const row = wsh.rows[r - 1]; return row ? readCell(row[c - 1]) : ''; };
        // เหมือน Google Sheets: ข้อความตัวเลขที่ขึ้นต้นด้วย 0 ("0625014595") กลายเป็นตัวเลข (เลข 0 หาย) ยกเว้นช่องที่ตั้งรูปแบบเป็นข้อความ '@'
        const textFmt = wsh.textFmt || (wsh.textFmt = {});
        const put = (r, c, v) => { if (typeof v === 'string' && /^0\d+$/.test(v) && !textFmt[r + ',' + c]) v = Number(v); while (wsh.rows.length < r) wsh.rows.push([]); const row = wsh.rows[r - 1] || (wsh.rows[r - 1] = []); while (row.length < c - 1) row.push(''); row[c - 1] = writeCell(v); };
        const maxCols = () => Math.max(wsh.cols || 26, lastCol());
        const maxRows = () => Math.max(wsh.gridRows || 1000, lastRow());

        function range(r, c, nr, nc) {
            if (!(r >= 1 && c >= 1 && nr >= 1 && nc >= 1)) throw new Error('ช่วงข้อมูลไม่ถูกต้อง: แถว ' + r + ' คอลัมน์ ' + c + ' จำนวน ' + nr + '×' + nc);
            const R = {
                getRow: () => r, getColumn: () => c, getNumRows: () => nr, getNumColumns: () => nc, getLastRow: () => r + nr - 1, getLastColumn: () => c + nc - 1,
                getSheet: () => api, getA1Notation: () => numToCol(c) + r + (nr > 1 || nc > 1 ? ':' + numToCol(c + nc - 1) + (r + nr - 1) : ''),
                getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(cell(r + i, c + j)); out.push(row); } return out; },
                getDisplayValues() { return R.getValues().map(row => row.map(v => (v instanceof Date ? formatDate(v, 'Asia/Bangkok', 'd/M/yyyy H:mm:ss') : String(v)))); },
                getValue: () => cell(r, c), getDisplayValue: () => R.getDisplayValues()[0][0],
                setValues(vals) {
                    if (!Array.isArray(vals) || vals.length !== nr || vals.some(row => !Array.isArray(row) || row.length !== nc))
                        throw new Error('จำนวนแถว/คอลัมน์ของข้อมูล (' + (Array.isArray(vals) ? vals.length + '×' + (vals[0] ? vals[0].length : 0) : '?') + ') ไม่ตรงกับช่วง (' + nr + '×' + nc + ')');
                    vals.forEach((row, i) => row.forEach((v, j) => put(r + i, c + j, v))); touch(); return R;
                },
                setValue(v) { put(r, c, v); touch(); return R; },
                clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (wsh.rows[r + i - 1]) put(r + i, c + j, ''); touch(); return R; },
                clear() { return R.clearContent(); },
                sort(spec) {
                    const specs = (Array.isArray(spec) ? spec : [spec]).map(s => (typeof s === 'number' ? { column: s, ascending: true } : s));
                    const vals = R.getValues();
                    vals.sort((a, b) => { for (const s of specs) { const x = a[s.column - c], y = b[s.column - c]; const k = x < y ? -1 : x > y ? 1 : 0; if (k) return s.ascending === false ? -k : k; } return 0; });
                    return R.setValues(vals);
                },
                offset: (dr, dc, nnr, nnc) => range(r + dr, c + dc, nnr || nr, nnc || nc)
            };
            R.setNumberFormat = f => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { if (f === '@') textFmt[(r + i) + ',' + (c + j)] = 1; else delete textFmt[(r + i) + ',' + (c + j)]; } return R; };
            ['setNumberFormats', 'setFontWeight', 'setFontWeights', 'setBackground', 'setBackgrounds', 'setFontColor', 'setWrap', 'setHorizontalAlignment', 'setVerticalAlignment',
                'setFontSize', 'setBorder', 'merge', 'setDataValidation', 'setNote', 'protect', 'createFilter', 'setFontFamily', 'setWrapStrategy', 'activate', 'setTextStyle'].forEach(k => { R[k] = () => R; });
            return R;
        }
        function a1(s) {
            s = String(s).replace(/^.*!/, '').replace(/\$/g, '');
            let m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i.exec(s);
            if (m) { const r1 = +m[2], c1 = colToNum(m[1]), r2 = m[4] ? +m[4] : r1, c2 = m[3] ? colToNum(m[3]) : c1; return range(Math.min(r1, r2), Math.min(c1, c2), Math.abs(r2 - r1) + 1, Math.abs(c2 - c1) + 1); }
            m = /^([A-Z]+):([A-Z]+)$/i.exec(s);
            if (m) { const c1 = colToNum(m[1]), c2 = colToNum(m[2]); return range(1, Math.min(c1, c2), maxRows(), Math.abs(c2 - c1) + 1); }
            m = /^(\d+):(\d+)$/.exec(s);
            if (m) return range(Math.min(+m[1], +m[2]), 1, Math.abs(+m[2] - +m[1]) + 1, maxCols());
            throw new Error('รูปแบบช่วงข้อมูลไม่รองรับใน staging: ' + s);
        }
        const api = {
            getName: () => wsh.name, setName: n => { hooks.rename(ss, wsh, n); return api; }, getSheetId: () => wsh.id, getParent: () => ss.api,
            getLastRow: lastRow, getLastColumn: lastCol, getMaxRows: maxRows, getMaxColumns: maxCols,
            getRange(a, b, nr, nc) { return typeof a === 'string' ? a1(a) : range(a, b, nr || 1, nc || 1); },
            getDataRange: () => range(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)),
            appendRow(vals) { const r = lastRow() + 1; (vals || []).forEach((v, j) => put(r, j + 1, v)); if (!vals || !vals.length) put(r, 1, ''); touch(); return api; },
            deleteRow(r) { return api.deleteRows(r, 1); },
            deleteRows(r, n) { if (!(r >= 1)) throw new Error('แถวไม่ถูกต้อง: ' + r); wsh.rows.splice(r - 1, n || 1); touch(); return api; },
            insertRowBefore(r) { return api.insertRowsBefore(r, 1); }, insertRowAfter(r) { return api.insertRowsAfter(r, 1); },
            insertRowsBefore(r, n) { while (wsh.rows.length < r - 1) wsh.rows.push([]); wsh.rows.splice(r - 1, 0, ...Array.from({ length: n }, () => [])); touch(); return api; },
            insertRowsAfter(r, n) { return api.insertRowsBefore(r + 1, n); },
            insertColumnsAfter(c, n) { wsh.rows.forEach(row => { if (row && row.length > c) row.splice(c, 0, ...Array(n).fill('')); }); wsh.cols = maxCols() + n; touch(); return api; },
            insertColumnAfter(c) { return api.insertColumnsAfter(c, 1); },
            deleteColumn(c) { wsh.rows.forEach(row => { if (row) row.splice(c - 1, 1); }); touch(); return api; },
            setFrozenRows(n) { if (wsh.frozen !== n) { wsh.frozen = n; touch(); } return api; }, getFrozenRows: () => wsh.frozen || 0,
            setFrozenColumns: () => api, clear() { wsh.rows = []; touch(); return api; }, clearContents() { return api.clear(); },
            sort(col, asc) { const n = lastRow(); if (n > 1) range(2, 1, n - 1, Math.max(lastCol(), col)).sort({ column: col, ascending: asc !== false }); return api; },
            hideSheet: () => api, showSheet: () => api, isSheetHidden: () => false, activate: () => api, setTabColor: () => api,
            setColumnWidth: () => api, setColumnWidths: () => api, autoResizeColumn: () => api, autoResizeColumns: () => api, setRowHeight: () => api, hideColumns: () => api,
            getFilter: () => null, getCharts: () => [], getIndex: () => ss.sheets.indexOf(wsh) + 1
        };
        return api;
    }

    function makeSpreadsheet(book, hooks, url) {
        // book = { id, name, sheets: wsh[] }
        const cache = new Map();
        const ss = { book, sheets: book.sheets };
        const wrap = w => { if (!cache.has(w)) cache.set(w, makeSheetApi(ss, w, hooks)); return cache.get(w); };
        const api = {
            getId: () => book.id, getName: () => book.name, rename: n => { book.name = n; }, getUrl: () => url || ('https://docs.google.com/spreadsheets/d/' + book.id + '/edit'),
            getSheetByName: n => { const w = book.sheets.find(s => s.name === n); return w ? wrap(w) : null; },
            getSheets: () => book.sheets.map(wrap), getActiveSheet: () => wrap(book.sheets[0]),
            insertSheet(name, idx) {
                if (typeof name === 'number') { idx = name; name = undefined; }
                name = name || 'Sheet' + (book.sheets.length + 1);
                if (book.sheets.some(s => s.name === name)) throw new Error('มีแผ่นงานชื่อ "' + name + '" อยู่แล้ว');
                const w = { name, id: Math.floor(Math.random() * 2e9), rows: [], frozen: 0, isNew: true };
                if (typeof idx === 'number') book.sheets.splice(idx, 0, w); else book.sheets.push(w);
                hooks.touch(ss, w); return wrap(w);
            },
            deleteSheet(sh) { const i = book.sheets.findIndex(s => s.id === sh.getSheetId()); if (i >= 0) { const [w] = book.sheets.splice(i, 1); hooks.removed(ss, w); } },
            setSpreadsheetTimeZone: () => api, getSpreadsheetTimeZone: () => 'Asia/Bangkok', getSpreadsheetLocale: () => 'th_TH', setActiveSheet: s => s, toast: () => api,
            getRange: a => { const m = /^(.*)!(.*)$/.exec(a); return (m ? api.getSheetByName(m[1].replace(/^'|'$/g, '')) : api.getActiveSheet()).getRange(m ? m[2] : a); }
        };
        ss.api = api;
        return api;
    }

    // ---------- สร้าง runtime ----------
    // opts.workbook: { id, name, url, sheets: [{name,id,rows,frozen}] } · opts.props: {} · opts.hooks: { touch, removed, rename, onMail, onFetch, onFile, onTrigger, log }
    function create(opts) {
        const H = Object.assign({ touch() {}, removed() {}, rename(ss, w, n) { w.name = n; }, onMail() {}, onFetch: null, onFile() {}, log() {}, now: () => new Date() }, opts.hooks || {});
        const props = opts.props || {};
        const files = opts.files || new Map(); // id → { id, name, mime, blob?, trashed, assetUrl? }
        const sheetHooks = { touch: (ss, w) => H.touch(ss.book, w), removed: (ss, w) => H.removed(ss.book, w), rename: (ss, w, n) => H.rename(ss.book, w, n) };
        const main = makeSpreadsheet(opts.workbook, sheetHooks, opts.workbook.url);
        const extra = new Map(); // สเปรดชีตที่สร้างใหม่ (เช่นไฟล์ส่งออก) — อยู่ในหน่วยความจำเท่านั้น

        const randId = (n = 33) => { const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'; let s = '1stg'; for (let i = 0; i < n - 4; i++) s += a[Math.floor(Math.random() * 64)]; return s; };
        const uuid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));

        const SpreadsheetApp = {
            getActiveSpreadsheet: () => main, getActive: () => main,
            openById: id => { if (!id || id === opts.workbook.id) return main; if (extra.has(id)) return extra.get(id); throw new Error('staging: ไม่พบสเปรดชีต ' + id); },
            openByUrl: u => SpreadsheetApp.openById((/\/d\/([\w-]+)/.exec(u) || [])[1]),
            create(name) {
                const book = { id: randId(44), name, sheets: [{ name: 'Sheet1', id: 0, rows: [], frozen: 0 }] };
                const s = makeSpreadsheet(book, { touch() {}, removed() {}, rename(ss, w, n) { w.name = n; } });
                extra.set(book.id, s);
                const f = { id: book.id, name, mime: 'application/vnd.google-apps.spreadsheet', trashed: false, spreadsheet: s, createdAt: H.now() };
                files.set(f.id, f); H.onFile(f, 'create');
                return s;
            },
            flush() {}, getUi: () => ({ alert() {}, createMenu: () => ({ addItem() { return this; }, addToUi() {} }) }),
            newDataValidation: () => { const b = new Proxy({}, { get: (t, k) => (k === 'build' ? () => ({}) : () => b) }); return b; }
        };

        const Properties = {
            getProperty: k => (Object.prototype.hasOwnProperty.call(props, k) ? String(props[k]) : null),
            setProperty(k, v) { props[k] = String(v); H.propsChanged && H.propsChanged(); return Properties; },
            setProperties(o, del) { if (del) Object.keys(props).forEach(k => delete props[k]); Object.keys(o || {}).forEach(k => { props[k] = String(o[k]); }); H.propsChanged && H.propsChanged(); return Properties; },
            deleteProperty(k) { delete props[k]; H.propsChanged && H.propsChanged(); return Properties; },
            deleteAllProperties() { Object.keys(props).forEach(k => delete props[k]); H.propsChanged && H.propsChanged(); return Properties; },
            getProperties: () => Object.assign({}, props), getKeys: () => Object.keys(props)
        };
        const PropertiesService = { getScriptProperties: () => Properties, getUserProperties: () => Properties, getDocumentProperties: () => Properties };

        const cacheStore = new Map();
        const Cache = {
            get(k) { const e = cacheStore.get(k); if (!e) return null; if (e.exp < Date.now()) { cacheStore.delete(k); return null; } return e.v; },
            put(k, v, ttl) { cacheStore.set(k, { v: String(v), exp: Date.now() + Math.min(Number(ttl) || 600, 21600) * 1000 }); },
            getAll(keys) { const o = {}; keys.forEach(k => { const v = Cache.get(k); if (v !== null) o[k] = v; }); return o; },
            putAll(o, ttl) { Object.keys(o).forEach(k => Cache.put(k, o[k], ttl)); },
            remove(k) { cacheStore.delete(k); }, removeAll(keys) { keys.forEach(k => cacheStore.delete(k)); }
        };
        const CacheService = { getScriptCache: () => Cache, getUserCache: () => Cache, getDocumentCache: () => Cache };
        const Lock = { tryLock: () => true, waitLock() {}, releaseLock() {}, hasLock: () => true };
        const LockService = { getScriptLock: () => Lock, getUserLock: () => Lock, getDocumentLock: () => Lock };

        const Utilities = {
            getUuid: uuid, sleep() {},
            formatDate, parseDate, formatString: (f, ...a) => { let i = 0; return String(f).replace(/%[sd]/g, () => String(a[i++])); },
            base64Encode: (v, cs) => b64enc(toU8(v)), base64EncodeWebSafe: v => b64enc(toU8(v)).replace(/\+/g, '-').replace(/\//g, '_'),
            base64Decode: s => toSigned(b64dec(s)), base64DecodeWebSafe: s => toSigned(b64dec(s)),
            newBlob: (d, t, n) => Blob_(d, t, n),
            computeDigest: (alg, v) => toSigned(alg === 'MD5' ? md5(v) : alg === 'SHA_256' ? sha256(v) : (() => { throw new Error('staging: ยังไม่รองรับ ' + alg); })()),
            computeHmacSha256Signature: (v, k) => toSigned(hmacSha256(v, k)),
            DigestAlgorithm: { MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256', SHA_512: 'SHA_512', MD2: 'MD2', SHA_384: 'SHA_384' },
            Charset: { UTF_8: 'UTF_8', US_ASCII: 'US_ASCII' },
            jsonStringify: JSON.stringify, jsonParse: JSON.parse,
            zip: (blobs, name) => Blob_(new Uint8Array(0), 'application/zip', name), unzip: () => []
        };

        // ---------- Drive ----------
        function fileApi(f) {
            const blob = () => (f.blob ? f.blob.copyBlob().setName(f.name) : (() => { throw new Error('staging: ไฟล์ ' + f.id + ' ยังไม่ได้โหลดเนื้อหา'); })());
            const api = {
                getId: () => f.id, getName: () => f.name, setName: n => { f.name = n; H.onFile(f, 'update'); return api; },
                getBlob: blob, getAs: t => blob().getAs(t), getThumbnail: blob, getMimeType: () => f.mime, getSize: () => (f.blob ? f.blob._u8().length : 0),
                getDownloadUrl: () => 'https://drive.google.com/uc?id=' + f.id + '&export=download', getUrl: () => f.spreadsheet ? f.spreadsheet.getUrl() : 'https://drive.google.com/file/d/' + f.id + '/view?usp=drivesdk',
                setTrashed: t => { f.trashed = !!t; H.onFile(f, 'update'); return api; }, isTrashed: () => !!f.trashed,
                setSharing: (access, perm) => { f.sharing = access; return api; }, getSharingAccess: () => f.sharing || 'PRIVATE',
                moveTo: () => api, addEditor: () => api, addViewer: () => api, setDescription: () => api, getDateCreated: () => f.createdAt || new Date(0), getLastUpdated: () => f.createdAt || new Date(0)
            };
            return api;
        }
        const iter = arr => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
        function folderApi(id, name) {
            const api = {
                getId: () => id, getName: () => name || 'staging-folder',
                createFile(a, content, mime) {
                    const blob = typeof a === 'string' ? Blob_(content || '', mime || 'text/plain', a) : a;
                    const f = { id: randId(33), name: blob.getName() || 'file', mime: blob.getContentType() || 'application/octet-stream', blob: blob.copyBlob(), trashed: false, folder: id, createdAt: H.now() };
                    files.set(f.id, f); H.onFile(f, 'create'); return fileApi(f);
                },
                getFilesByName: n => iter([...files.values()].filter(f => f.folder === id && f.name === n && !f.trashed).map(fileApi)),
                getFiles: () => iter([...files.values()].filter(f => f.folder === id && !f.trashed).map(fileApi)),
                createFolder: n => folderApi(randId(33), n), setSharing: () => api, addEditor: () => api, getUrl: () => 'https://drive.google.com/drive/folders/' + id
            };
            return api;
        }
        const DriveApp = {
            getFolderById: id => { if (!id) throw new Error('ไม่พบโฟลเดอร์'); return folderApi(id); },
            getFileById: id => { const f = files.get(String(id)); if (!f) throw new Error('ไม่พบไฟล์ ' + id + ' (ไฟล์จาก Drive จริงไม่มีใน staging)'); return fileApi(f); },
            createFolder: n => folderApi(randId(33), n), getRootFolder: () => folderApi('root', 'My Drive'), createFile: (a, c, m) => folderApi('root').createFile(a, c, m),
            Access: { ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', DOMAIN: 'DOMAIN', DOMAIN_WITH_LINK: 'DOMAIN_WITH_LINK', PRIVATE: 'PRIVATE' },
            Permission: { VIEW: 'VIEW', EDIT: 'EDIT', COMMENT: 'COMMENT', NONE: 'NONE' }
        };

        const MailApp = {
            sendEmail(a, subject, body, o) {
                const m = typeof a === 'object' ? Object.assign({}, a) : Object.assign({ to: a, subject, body }, o || {});
                m.attachments = (m.attachments || []).map(b => ({ name: b.getName && b.getName(), type: b.getContentType && b.getContentType() }));
                H.onMail(m);
            },
            getRemainingDailyQuota: () => 100
        };
        const GmailApp = { sendEmail: MailApp.sendEmail };

        function response(r) {
            const body = r.body === undefined ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
            return { getResponseCode: () => r.code || 200, getContentText: () => body, getContent: () => toSigned(enc.encode(body)), getHeaders: () => r.headers || {}, getAllHeaders: () => r.headers || {}, getBlob: () => Blob_(body, 'application/json') };
        }
        const UrlFetchApp = {
            fetch(url, params) {
                const r = (H.onFetch && H.onFetch(String(url), params || {})) || { code: 200, body: '{}' };
                if (r.code >= 400 && !(params && params.muteHttpExceptions)) throw new Error('Request failed for ' + url + ' returned code ' + r.code);
                return response(r);
            },
            fetchAll: reqs => reqs.map(q => UrlFetchApp.fetch(typeof q === 'string' ? q : q.url, typeof q === 'string' ? {} : q))
        };

        const triggers = opts.triggers || [];
        const ScriptApp = {
            newTrigger(fn) {
                const t = { id: randId(20), fn, kind: 'CLOCK', desc: [] };
                const b = {
                    timeBased: () => b, everyMinutes: n => (t.desc.push('ทุก ' + n + ' นาที'), b), everyHours: n => (t.desc.push('ทุก ' + n + ' ชั่วโมง'), b), everyDays: n => (t.desc.push('ทุก ' + n + ' วัน'), b),
                    everyWeeks: n => (t.desc.push('ทุก ' + n + ' สัปดาห์'), b), onWeekDay: d => (t.desc.push('วัน ' + d), b), onMonthDay: d => (t.desc.push('วันที่ ' + d + ' ของเดือน'), b),
                    atHour: h => (t.desc.push(h + ':00 น.'), b), nearMinute: () => b, inTimezone: () => b, after: ms => (t.desc.push('อีก ' + Math.round(ms / 1000) + ' วินาที'), b), at: () => b,
                    forSpreadsheet: () => b, onEdit: () => b, onChange: () => b, onFormSubmit: () => b, onOpen: () => b,
                    create() { triggers.push({ id: t.id, fn: t.fn, desc: t.desc.join(' · ') }); H.triggersChanged && H.triggersChanged(); return trig(triggers[triggers.length - 1]); }
                };
                return b;
            },
            getProjectTriggers: () => triggers.map(trig),
            deleteTrigger(t) { const i = triggers.findIndex(x => x.id === t.getUniqueId()); if (i >= 0) { triggers.splice(i, 1); H.triggersChanged && H.triggersChanged(); } },
            getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/STAGING/exec' }), getScriptId: () => 'STAGING',
            EventType: { CLOCK: 'CLOCK' }, TriggerSource: { CLOCK: 'CLOCK' }, AuthMode: { FULL: 'FULL' }
        };
        function trig(t) { return { getHandlerFunction: () => t.fn, getUniqueId: () => t.id, getEventType: () => 'CLOCK', getTriggerSource: () => 'CLOCK' }; }

        const ContentService = {
            createTextOutput(s) { let c = s === undefined ? '' : String(s); const o = { setMimeType: () => o, getContent: () => c, setContent: x => { c = String(x); return o; }, append: x => { c += x; return o; } }; return o; },
            MimeType: { JSON: 'JSON', TEXT: 'TEXT', JAVASCRIPT: 'JAVASCRIPT', CSV: 'CSV' }
        };
        const htmlOut = () => { const o = new Proxy({}, { get: (t, k) => (k === 'getContent' ? () => '' : () => o) }); return o; };
        const HtmlService = { createHtmlOutputFromFile: htmlOut, createHtmlOutput: htmlOut, createTemplateFromFile: htmlOut, XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' }, SandboxMode: { IFRAME: 'IFRAME' } };
        const Session = { getActiveUser: () => ({ getEmail: () => 'owner@staging.test' }), getEffectiveUser: () => ({ getEmail: () => 'owner@staging.test' }), getScriptTimeZone: () => 'Asia/Bangkok', getTemporaryActiveUserKey: () => 'staging' };
        const out = (lvl, args) => H.log(lvl, args.map(a => (a instanceof Error ? a.stack || String(a) : typeof a === 'object' ? (() => { try { return JSON.stringify(a); } catch (e) { return String(a); } })() : String(a))).join(' '));
        const gconsole = { log: (...a) => out('log', a), info: (...a) => out('info', a), warn: (...a) => out('warn', a), error: (...a) => out('error', a), time() {}, timeEnd() {} };
        const Logger = { log: (...a) => (out('log', a), Logger), getLog: () => '', clear() {} };

        const env = { SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, DriveApp, MailApp, GmailApp, UrlFetchApp, ScriptApp, ContentService, HtmlService, Session, Logger, console: gconsole };
        const names = Object.keys(env);

        // โหลดไฟล์ .gs ทั้งหมดในขอบเขตเดียว (เหมือนโปรเจกต์ Apps Script) · __eval เข้าถึงฟังก์ชัน/ตัวแปรระดับบนได้ทุกตัว
        const src = opts.sources.map(s => '//# sourceURL-part ' + s.name + '\n' + s.code).join('\n;\n') + '\n;return function __eval(__s){ return eval(__s); };\n//# sourceURL=apps-script.gs.js';
        const fn = new Function(...names, src);
        const __eval = fn(...names.map(k => env[k]));

        return {
            env, files, triggers, props, spreadsheet: main, eval: __eval,
            call(name, ...args) { const f = __eval('typeof ' + name + " === 'function' ? " + name + ' : null'); if (!f) throw new Error('ไม่พบฟังก์ชัน ' + name); return f(...args); },
            doPost(bodyText) {
                const outp = __eval('doPost')({ postData: { contents: bodyText, type: 'text/plain', length: bodyText.length }, parameter: {}, parameters: {}, contentLength: bodyText.length });
                return outp && typeof outp.getContent === 'function' ? outp.getContent() : JSON.stringify(outp);
            },
            doGet(params) { const o = __eval('doGet')({ parameter: params || {}, parameters: {} }); return o && o.getContent ? o.getContent() : ''; },
            util: { sha256, hmacSha256, md5, b64enc, b64dec, formatDate, parseDate, Blob: Blob_ }
        };
    }

    return { create, util: { sha256, hmacSha256, md5, b64enc, b64dec, formatDate, parseDate, toU8 } };
});
