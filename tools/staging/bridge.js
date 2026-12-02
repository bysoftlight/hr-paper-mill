// tools/staging/bridge.js — ใส่ไว้บนสุดของทุกหน้าเว็บใน Artifact staging (ใส่ให้อัตโนมัติตอน build)
// หน้าเว็บทำงานเหมือนเดิมทุกอย่าง ต่างกันแค่:
// · คำขอไป Apps Script (fetch / sendBeacon) → ส่งให้ระบบหลังบ้านจำลองในหน้าหลัก (window.parent.STG)
// · ปุ่ม "เข้าสู่ระบบด้วย Google" → เลือกบัญชีทดสอบ (ไม่ติดต่อ Google จริง)
// · ตำแหน่ง GPS → ตำแหน่งจำลองที่ตั้งได้จากแถบเครื่องมือ staging · กล้อง → ใช้ช่องเลือกรูปแทน
// · รูปจาก Google Drive → รูปที่อัปโหลดใน staging
(function () {
    'use strict';
    let P = null;
    try { P = window.parent !== window && window.parent.STG ? window.parent.STG : null; } catch (e) { P = null; }
    const APP = /staff\.html/.test(location.pathname) ? 'staff' : /index\.html|\/$/.test(location.pathname) ? 'user' : location.pathname.split('/').pop().replace('.html', '');
    window.__STAGING__ = { app: APP, connected: !!P };
    if (!P) {
        // เปิดไฟล์นี้ตรงๆ (ไม่ผ่านหน้า staging): แจ้งแล้วไม่แตะอะไร
        document.addEventListener('DOMContentLoaded', () => {
            const b = document.createElement('div');
            b.textContent = 'หน้านี้ต้องเปิดผ่านหน้า Staging (ไฟล์หลักของ Artifact) จึงจะเชื่อมกับระบบหลังบ้านจำลองได้';
            b.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:99999;background:#7a2e1d;color:#fff;font:14px/1.4 system-ui;padding:10px 16px;text-align:center';
            document.body.appendChild(b);
        });
        return;
    }

    // ---------- API → ระบบหลังบ้านจำลอง ----------
    const isApi = u => /^https:\/\/script\.google(usercontent)?\.com\//.test(String(u || ''));
    const bodyText = b => (b == null ? Promise.resolve('') : typeof b === 'string' ? Promise.resolve(b) : b && typeof b.text === 'function' ? b.text() : Promise.resolve(String(b)));
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        const url = typeof input === 'string' ? input : input && input.url;
        if (!isApi(url)) return origFetch(input, init);
        const body = init && init.body !== undefined ? init.body : (input && typeof input.text === 'function' ? input : '');
        return bodyText(body).then(t => P.call(t, { app: APP })).then(text => new Response(text, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }));
    };
    if (navigator.sendBeacon) {
        const origBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function (url, data) {
            if (!isApi(url)) return origBeacon(url, data);
            bodyText(data).then(t => P.call(t, { app: APP }));
            return true;
        };
    }

    // ---------- Service worker / push / กล้อง: ไม่มีใน Artifact ----------
    // ลบออกจาก prototype → 'serviceWorker' in navigator เป็น false แอปจึงทำงานแบบเบราว์เซอร์ที่ไม่รองรับ
    try { delete Navigator.prototype.serviceWorker; } catch (e) {}
    try { delete window.PushManager; } catch (e) {}
    try { if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: undefined, configurable: true }); } catch (e) {}

    // ---------- ตำแหน่งจำลอง ----------
    function position() {
        const l = P.getLocation() || { lat: 13.7999, lng: 100.5500, acc: 12 };
        if (l.denied) return { err: { code: 1, PERMISSION_DENIED: 1, message: 'staging: ปิดตำแหน่งไว้' } };
        return { pos: { coords: { latitude: l.lat, longitude: l.lng, accuracy: l.acc || 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() } };
    }
    try {
        const geo = {
            getCurrentPosition(ok, fail) { setTimeout(() => { const r = position(); r.err ? fail && fail(r.err) : ok(r.pos); }, 250); },
            watchPosition(ok, fail) { const id = setInterval(() => { const r = position(); r.err ? fail && fail(r.err) : ok(r.pos); }, 3000); setTimeout(() => { const r = position(); r.err ? fail && fail(r.err) : ok(r.pos); }, 200); return id; },
            clearWatch(id) { clearInterval(id); }
        };
        Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
        if (navigator.permissions && navigator.permissions.query) {
            const q = navigator.permissions.query.bind(navigator.permissions);
            navigator.permissions.query = d => (d && d.name === 'geolocation' ? Promise.resolve({ state: (P.getLocation() || {}).denied ? 'denied' : 'granted', onchange: null, addEventListener() {}, removeEventListener() {} }) : q(d));
        }
    } catch (e) {}

    // ---------- รูปจาก Google Drive → รูปใน staging ----------
    const rewrite = v => { const r = P.imageUrl(v); return r || v; };
    try {
        const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
        Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, enumerable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, rewrite(v)); } });
    } catch (e) {}
    const fixNode = n => {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'IMG') { const s = n.getAttribute('src'); if (s && /drive\.google|googleusercontent/.test(s)) n.setAttribute('src', rewrite(s)); }
        const st = n.getAttribute && n.getAttribute('style');
        if (st && /url\(["']?https:\/\/(drive\.google|lh\d\.googleusercontent)/.test(st)) n.setAttribute('style', st.replace(/url\((["']?)(https:\/\/[^"')]+)\1\)/g, (m, q, u) => 'url(' + q + rewrite(u) + q + ')'));
        if (n.querySelectorAll) n.querySelectorAll('img[src*="drive.google"],img[src*="googleusercontent"],[style*="drive.google"],[style*="googleusercontent"]').forEach(fixNode);
    };
    new MutationObserver(ms => ms.forEach(m => { if (m.type === 'attributes') fixNode(m.target); else m.addedNodes.forEach(fixNode); }))
        .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'style'] });

    // ---------- เข้าสู่ระบบด้วย Google → บัญชีทดสอบ ----------
    const BLOCKED_SCRIPT = /^https:\/\/(accounts\.google\.com|apis\.google\.com|access\.line\.me)\//;
    ['appendChild', 'insertBefore'].forEach(k => {
        const orig = Node.prototype[k];
        Node.prototype[k] = function (node) {
            if (node && node.tagName === 'SCRIPT' && BLOCKED_SCRIPT.test(node.src || '')) { setTimeout(() => { node.onload && node.onload(new Event('load')); node.dispatchEvent(new Event('load')); }, 30); return node; }
            return orig.apply(this, arguments);
        };
    });
    function picker(cb) {
        const dlg = document.createElement('dialog');
        dlg.className = 'stg-picker';
        const css = document.createElement('style');
        css.textContent = `.stg-picker{border:0;border-radius:28px;padding:0;width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 48px);box-shadow:0 20px 60px rgba(0,0,0,.35);font:15px/1.45 "Noto Sans Thai",system-ui,sans-serif;color:#1d2420;background:#fff}
.stg-picker::backdrop{background:rgba(10,20,15,.45)}.stg-picker header{padding:18px 20px 8px}.stg-picker h2{margin:0;font-size:17px}.stg-picker p{margin:4px 0 0;color:#5b6660;font-size:13px}
.stg-picker ul{list-style:none;margin:0;padding:6px 8px;max-height:52vh;overflow:auto}.stg-picker li button{all:unset;box-sizing:border-box;display:flex;gap:12px;align-items:center;width:100%;padding:10px 12px;border-radius:10px;cursor:pointer}
.stg-picker li button:hover,.stg-picker li button:focus-visible{background:#F2F6FC;outline:2px solid #0850D1;outline-offset:-2px}.stg-picker .av{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#0850D1;color:#fff;font-weight:600}
.stg-picker .nm{font-weight:600}.stg-picker .em{font-size:12.5px;color:#5b6660;overflow-wrap:anywhere}.stg-picker form{display:flex;gap:8px;padding:8px 20px 6px}.stg-picker input{flex:1;min-width:0;font:inherit;padding:8px 10px;border:1px solid #c8d1cb;border-radius:8px}
.stg-picker form button,.stg-picker .cancel{font:inherit;padding:8px 14px;border-radius:999px;border:1px solid #0850D1;background:#0850D1;color:#fff;cursor:pointer}.stg-picker .cancel{background:transparent;color:#0850D1;margin:6px 20px 18px}`;
        dlg.appendChild(css);
        const head = document.createElement('header');
        head.innerHTML = '<h2>เลือกบัญชีทดสอบ</h2><p>Staging ไม่ติดต่อ Google จริง — เลือกบัญชีเพื่อเข้าสู่ระบบตามบทบาท</p>';
        dlg.appendChild(head);
        const ul = document.createElement('ul');
        P.ACCOUNTS.forEach(a => {
            const li = document.createElement('li'), b = document.createElement('button');
            b.type = 'button';
            const av = document.createElement('span'); av.className = 'av'; av.textContent = a.email[0].toUpperCase();
            const tx = document.createElement('span'); const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = a.name;
            const em = document.createElement('div'); em.className = 'em'; em.textContent = a.email + ' · ' + a.note;
            tx.append(nm, em); b.append(av, tx);
            b.addEventListener('click', () => done(a));
            li.appendChild(b); ul.appendChild(li);
        });
        dlg.appendChild(ul);
        const form = document.createElement('form');
        form.innerHTML = '<input id="stgEmail" type="email" placeholder="หรือพิมพ์อีเมลอื่น (บัญชีใหม่)" autocomplete="off"><button type="submit">ใช้อีเมลนี้</button>';
        form.addEventListener('submit', e => { e.preventDefault(); const v = form.querySelector('input').value.trim(); if (/^[^@\s]+@[^@\s]+$/.test(v)) done({ email: v, name: v.split('@')[0] }); });
        dlg.appendChild(form);
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'cancel'; cancel.textContent = 'ยกเลิก';
        cancel.addEventListener('click', () => { dlg.close(); });
        dlg.appendChild(cancel);
        dlg.addEventListener('close', () => { dlg.remove(); if (!picked) cb({ error: 'popup_closed' }); });
        let picked = false;
        function done(a) { picked = true; dlg.close(); cb({ access_token: P.tokenFor(a), token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile' }); }
        document.body.appendChild(dlg);
        dlg.showModal();
    }
    window.google = window.google || {};
    window.google.accounts = {
        id: {
            initialize(cfg) { this._cfg = cfg; }, prompt() {}, disableAutoSelect() {}, cancel() {}, revoke(_, cb) { cb && cb({}); },
            renderButton(slot) {
                const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-outline'; b.textContent = 'เข้าสู่ระบบด้วย Google (บัญชีทดสอบ)';
                const self = this; b.addEventListener('click', () => picker(r => { if (r.access_token && self._cfg) self._cfg.callback({ credential: r.access_token }); }));
                slot.innerHTML = ''; slot.appendChild(b);
            }
        },
        oauth2: {
            initTokenClient(cfg) { return { requestAccessToken() { picker(r => { if (r.error) { cfg.error_callback && cfg.error_callback({ type: 'popup_closed' }); } else cfg.callback(r); }); } }; },
            revoke(_, cb) { cb && cb(); }, hasGrantedAllScopes: () => true
        }
    };

    // ---------- ลิงก์ไปโฟลเดอร์ ("./") → index.html (Artifact ไม่มีหน้าโฟลเดอร์) ----------
    document.addEventListener('click', e => {
        const a = e.target && e.target.closest && e.target.closest('a[href]');
        if (!a || a.target === '_blank' || e.defaultPrevented) return;
        const u = new URL(a.getAttribute('href'), location.href);
        if (u.origin === location.origin && /\/$/.test(u.pathname)) { e.preventDefault(); location.href = u.pathname + 'index.html' + u.search + u.hash; }
    }, true);

    // ---------- แจ้งหน้าหลักว่าหน้าไหนเปิดอยู่ ----------
    window.addEventListener('DOMContentLoaded', () => { try { window.parent.postMessage({ stg: 'page', app: APP, title: document.title, path: location.pathname.split('/').pop() + location.search + location.hash }, '*'); } catch (e) {} });
    window.addEventListener('hashchange', () => { try { window.parent.postMessage({ stg: 'page', app: APP, title: document.title, path: location.pathname.split('/').pop() + location.search + location.hash }, '*'); } catch (e) {} });
})();
