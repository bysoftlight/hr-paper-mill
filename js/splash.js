/* หน้าโหลดตอนเข้าเว็บ: การ์ดฟีเจอร์หมุนขึ้นทีละใบ ใบกลางขยายเด่น
   โหลดแบบ sync ต่อจาก <body> เพื่อให้ขึ้นก่อนเนื้อหาหลัก · แสดงตอนเปิดแท็บและรีเฟรช (sessionStorage + ชนิดการนำทาง)
   ปิดเองเมื่อหน้าโหลดเสร็จ (อย่างน้อย 5 วิ ให้เห็นการ์ดเลื่อน, ไม่เกิน 8 วิ) หรือแตะเพื่อข้าม */
(() => {
    const KEY = 'hrpm-splash';
    // แสดงเมื่อเปิดแท็บใหม่หรือกดรีเฟรช · ไม่แสดงเมื่อเปลี่ยนหน้าในแท็บเดิม (ลิงก์ภายในเว็บ, ย้อนกลับ/ไปข้างหน้า)
    const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0] || {}).type;
    try { const v = sessionStorage.getItem(KEY); if (v === 'skip' || (v && nav !== 'reload')) return; /* 'skip' = ชุดทดสอบอัตโนมัติ */ sessionStorage.setItem(KEY, '1'); } catch (e) { /* โหมดส่วนตัว: แสดงทุกครั้ง */ }

    const en = typeof isEN === 'function' && isEN();
    const staff = document.body.classList.contains('staff');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const MIN_MS = 5000, MAX_MS = 8000, STEP_MS = 1300;

    // ไอคอนเส้น 24×24 (ชุดเดียวกับในแอป)
    const IC = {
        camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
        history: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 15l2.5 2.5L16 12"/>',
        inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
        cloud: '<path d="M16 16l-4-4-4 4M12 12v9"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>',
        users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
        check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/>',
        chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
        bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/>'
    };
    // [ไอคอน, หัวข้อ TH, รายละเอียด TH, หัวข้อ EN, รายละเอียด EN] — ต้องมี 5 ใบพอดี (บน/กลาง/ล่าง + ซ่อนบนล่าง)
    const CARDS = staff ? [
        ['users', 'ภาพรวมผู้ใช้สิทธิ์', 'ติดตามการส่งงานของทุกคนแบบเรียลไทม์', 'Participant overview', 'Track every report in real time'],
        ['check', 'ตรวจรายงานรายวัน', 'ดูรูปและพิกัดของแต่ละวันได้ทันที', 'Daily report review', 'Each day’s photo and location'],
        ['chart', 'วิเคราะห์ข้อมูล', 'สถิติรายเดือนและแนวโน้มการส่งงาน', 'Analytics', 'Monthly stats and trends'],
        ['file', 'ส่งออกเอกสาร', 'ไฟล์ Excel และ PDF พร้อมใช้งาน', 'Export documents', 'Excel and PDF, ready to use'],
        ['bell', 'ประกาศถึงผู้ใช้สิทธิ์', 'แจ้งข่าวถึงทุกคนได้ในครั้งเดียว', 'Announcements', 'Reach every participant at once']
    ] : [
        ['camera', 'ส่งรายงานประจำวัน', 'ถ่ายรูปพร้อมพิกัดในไม่กี่วินาที', 'Daily report', 'Photo with location in seconds'],
        ['history', 'ประวัติการส่งงาน', 'ดูย้อนหลังได้ทุกวันที่ส่ง', 'Report history', 'Look back at every day you sent'],
        ['calendar', 'สรุปรายเดือน', 'ติดตามวันที่ส่งและวันที่ยังขาด', 'Monthly summary', 'Track sent and missed days'],
        ['inbox', 'กล่องข้อความ', 'รับประกาศจากเจ้าหน้าที่โดยตรง', 'Inbox', 'Announcements from staff'],
        ['cloud', 'ส่งได้แม้ไม่มีสัญญาณ', 'ระบบส่งให้เองเมื่อกลับมาออนไลน์', 'Works offline', 'Sends automatically once online']
    ];
    const T = en
        ? { title: staff ? 'Everything your team needs' : 'Your daily work, all in one place', sub: staff ? 'HR Paper Mill for staff · Section 35 program' : 'HR Paper Mill · Section 35 program', chip: 'Getting things ready…', label: 'Loading HR Paper Mill', skip: 'Tap to skip' }
        : { title: staff ? 'ครบทุกงานของเจ้าหน้าที่' : 'ส่งงานรายวัน ครบในที่เดียว', sub: staff ? 'HR Paper Mill สำหรับเจ้าหน้าที่ · โครงการมาตรา 35' : 'HR Paper Mill · โครงการใช้สิทธิ์มาตรา 35', chip: 'กำลังเตรียมระบบ…', label: 'กำลังโหลด HR Paper Mill', skip: 'แตะเพื่อข้าม' };
    const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const el = document.createElement('div');
    el.id = 'splash';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', T.label);
    el.innerHTML = `
        <div class="sp-inner" aria-hidden="true">
            <div class="sp-brand"><img src="img/favicon.svg" alt="" width="28" height="28"><span>HR Paper Mill</span></div>
            <h1 class="sp-title">${esc(T.title)}</h1>
            <p class="sp-sub">${esc(T.sub)}</p>
            <div class="sp-track">${CARDS.map(c => `
                <div class="sp-card"><span class="sp-ic"><svg viewBox="0 0 24 24">${IC[c[0]]}</svg></span>
                <span class="sp-txt"><b>${esc(en ? c[3] : c[1])}</b><small>${esc(en ? c[4] : c[2])}</small></span></div>`).join('')}
            </div>
            <span class="sp-chip">${esc(T.chip)}</span>
            <div class="sp-bar"><i></i></div>
            <span class="sp-skip">${esc(T.skip)}</span>
        </div>`;
    document.body.prepend(el);
    document.documentElement.classList.add('splash-on');

    // ตำแหน่งการ์ด: -1 ซ่อนด้านบน · 0 บน · 1 กลาง (เด่น) · 2 ล่าง · 3 ซ่อนด้านล่าง
    const cards = [...el.querySelectorAll('.sp-card')];
    let pos = cards.map((_, i) => (i + 2) % 5 - 1); // ใบแรกเริ่มที่ตรงกลาง, ใบสุดท้ายอยู่บน
    const place = jump => cards.forEach((c, i) => {
        c.classList.toggle('no-anim', jump === i);
        c.dataset.pos = pos[i];
    });
    place(-2);
    let timer = 0;
    const step = () => {
        let jumped = -2;
        pos = pos.map((p, i) => { if (p - 1 < -1) { jumped = i; return 3; } return p - 1; });
        place(jumped);
    };
    if (!reduce) timer = setInterval(step, STEP_MS);

    // dialog แบบ modal ทำให้ทุกอย่างนอก dialog กดไม่ได้ (รวมถึงหน้าโหลด) → พักคำสั่ง showModal ไว้จนหน้าโหลดปิด
    const DP = window.HTMLDialogElement && HTMLDialogElement.prototype, showModal = DP && DP.showModal, waiting = [];
    if (showModal) DP.showModal = function () { if (!waiting.includes(this)) waiting.push(this); };

    const t0 = performance.now();
    let loaded = document.readyState === 'complete', done = false;
    const close = () => {
        if (done) return; done = true;
        clearInterval(timer);
        el.classList.add('is-out');
        document.documentElement.classList.remove('splash-on');
        if (showModal) { DP.showModal = showModal; waiting.forEach(d => { if (d.isConnected && !d.open) try { showModal.call(d); } catch (e) {} }); }
        setTimeout(() => el.remove(), 450);
    };
    // ตัวจับเวลาอาจตื่นก่อนเวลาเล็กน้อย → ถ้ายังไม่ครบให้นัดใหม่ (ไม่หลุดไปรอถึง MAX_MS)
    const maybe = () => { if (!loaded || done) return; const left = MIN_MS - (performance.now() - t0); if (left <= 0) close(); else setTimeout(maybe, left + 20); };
    if (loaded) maybe(); else addEventListener('load', () => { loaded = true; maybe(); });
    setTimeout(close, MAX_MS);
    el.addEventListener('click', close);
})();
