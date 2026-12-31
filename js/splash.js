/* หน้าโหลดตอนเข้าเว็บ: การ์ดฟีเจอร์หมุนขึ้นทีละใบ ใบกลางขยายเด่น
   โหลดแบบ sync ต่อจาก <body> เพื่อให้ขึ้นก่อนเนื้อหาหลัก · แสดงครั้งเดียวต่อแท็บ (sessionStorage)
   ปิดเองเมื่อหน้าโหลดเสร็จ (อย่างน้อย 5 วิ ให้เห็นการ์ดเลื่อน, ไม่เกิน 8 วิ) หรือแตะเพื่อข้าม */
(() => {
    const KEY = 'hrpm-splash';
    // ช่วงปีใหม่ (เวลาไทย 31 ธ.ค. – 15 ม.ค.): หน้าโหลดเปลี่ยนเป็นการ์ดอวยพร · ดูตัวอย่างนอกช่วงได้ด้วย ?ny=1
    const NY = (() => {
        const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        const y = +d.slice(0, 4), md = d.slice(5);
        const force = /[?&]ny=1\b/.test(location.search);
        const year = md === '12-31' ? y + 1 : y; // คืนส่งท้ายปี = อวยพรปีถัดไป
        return { on: force || md === '12-31' || md <= '01-15', year, be: year + 543 };
    })();
    // กราฟิกปีใหม่ (ใช้ร่วมกับ js/newyear.js): แกะน้อยปีมะแม · ประกายดาว · สายไฟประดับ
    NY.sheep = cls => `<svg class="${cls}" viewBox="0 0 200 150"><g class="ny-wool">
        ${[[100,38,30],[70,46,24],[130,46,24],[52,70,22],[148,70,22],[60,98,22],[140,98,22],[100,60,40]].map(c => `<circle cx="${c[0]}" cy="${c[1]}" r="${c[2]}"/>`).join('')}</g>
        <g class="ny-ear ny-ear-l"><ellipse cx="58" cy="86" rx="22" ry="11" transform="rotate(-28 58 86)"/></g><g class="ny-ear ny-ear-r"><ellipse cx="142" cy="86" rx="22" ry="11" transform="rotate(28 142 86)"/></g>
        <ellipse class="ny-face" cx="100" cy="96" rx="34" ry="38"/>
        <path class="ny-tuft" d="M76 66c4-12 14-16 24-12 10-4 20 0 24 12-8-4-16-4-24 0-8-4-16-4-24 0z"/>
        <g class="ny-eyes"><circle cx="86" cy="94" r="4.6"/><circle cx="114" cy="94" r="4.6"/></g>
        <circle class="ny-cheek" cx="78" cy="108" r="6"/><circle class="ny-cheek" cx="122" cy="108" r="6"/>
        <path class="ny-nose" d="M94 108h12l-6 6z"/><path class="ny-mouth" d="M100 114v4m0 0c-2 3-6 3-7 1m7-1c2 3 6 3 7 1"/></svg>`;
    NY.spark = cls => `<svg class="ny-spark ${cls}" viewBox="-12 -12 24 24"><path d="M0-11C1-3 3-1 11 0 3 1 1 3 0 11-1 3-3 1-11 0-3-1-1-3 0-11z"/></svg>`;
    NY.lights = () => { // ลายยาว 900 หน่วย · สูงคงที่ ตัดซ้ายขวาตามความกว้างจอ (จอกว้างไม่ขยายหลอดไฟจนใหญ่เกิน)
        const pts = [];
        for (let x = -80; x <= 940; x += 60) pts.push([x, (x - 100) % 120 === 0 ? 34 : Math.abs((x - 160) / 120) % 2 === 0 ? 22 : 46]);
        let d = 'M-140 34Q-80 10 -20 34'; for (let x = 100; x <= 1000; x += 120) d += 'T' + x + ' 34';
        return `<svg class="ny-lights" viewBox="0 0 900 90" preserveAspectRatio="xMidYMin slice"><path class="ny-wire" d="${d}"/>
            ${pts.map((p, i) => `<g class="ny-bulb ny-b${i % 4}" style="--i:${i}" transform="translate(${p[0]} ${p[1]})"><rect x="-3.5" y="-1" width="7" height="6" rx="1.5"/><path d="M0 4c-7 3-10 12-7 19 2 4 12 4 14 0 3-7 0-16-7-19z"/></g>`).join('')}</svg>`;
    };
    window.HRPM_NY = NY;
    if (NY.on && /[?&]ny=1\b/.test(location.search)) try { sessionStorage.removeItem(KEY); } catch (e) {}
    // แสดงครั้งเดียวต่อการเปิดแท็บ · ไม่ขึ้นซ้ำเมื่อรีเฟรช, เปลี่ยนหน้า หรือแอปโหลดหน้าใหม่เอง (หลังล็อกอิน/ออกจากระบบ/เปลี่ยนภาษา)
    try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, '1'); } catch (e) { /* โหมดส่วนตัว: แสดงทุกครั้ง */ }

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
    const N = en
        ? { hi: 'Happy New Year', wish: staff ? 'Thank you for taking care of every participant this past year. Wishing you a year full of joy and success.' : 'Wishing you great sales, happiness, good health and every success this year.', from: 'From the HR Paper Mill team', chip: 'Tap to enter the site' }
        : { hi: 'สวัสดีปีใหม่', wish: staff ? 'ขอบคุณที่ดูแลผู้ใช้สิทธิ์ทุกคนตลอดปีที่ผ่านมา ขอให้ปีใหม่นี้มีแต่ความสุขและความสำเร็จ' : 'ขอให้ปีนี้ขายดี มีความสุข สุขภาพแข็งแรง และสมหวังทุกประการ', from: 'จากทีมงาน HR Paper Mill', chip: 'แตะเพื่อเข้าสู่เว็บไซต์' };
    if (NY.on) el.classList.add('is-ny');
    el.innerHTML = NY.on ? `
        <div class="ny2" aria-hidden="true">
            <div class="ny-waves"></div>
            ${NY.lights()}
            <div class="ny-snow">${Array.from({ length: 22 }, () => `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--s:${(3 + Math.random() * 5).toFixed(1)}px;--d:${(6 + Math.random() * 6).toFixed(1)}s;--dl:-${(Math.random() * 10).toFixed(1)}s;--o:${(.35 + Math.random() * .5).toFixed(2)}"></i>`).join('')}</div>
            <div class="ny-top">
                <div class="ny-brand"><img src="img/favicon.svg" alt="" width="22" height="22"><span>HR Paper Mill</span></div>
                <svg class="ny-arch" viewBox="0 0 320 90"><path id="nyArc" d="M20 82 Q160 -8 300 82" fill="none"/><text><textPath href="#nyArc" startOffset="50%" text-anchor="middle">${esc(en ? 'HAPPY NEW YEAR' : N.hi)}</textPath></text></svg>
                <div class="ny-year">${(en ? NY.year : NY.be).toString().split('').map((c, i) => `<i style="--i:${i}">${c}</i>`).join('')}
                    ${NY.spark('ny-sp1')}${NY.spark('ny-sp2')}${NY.spark('ny-sp3')}${NY.spark('ny-sp4')}</div>
                <span class="ny-zodiac">${esc(en ? 'Year of the Goat' : 'ปีมะแม')}</span>
            </div>
            <div class="ny-hill">
                ${NY.sheep('ny-sheep')}
                <p class="ny-wish">${esc(N.wish)}</p>
                <span class="ny-from">${esc(N.from)}</span>
                <span class="ny-chip">${esc(N.chip)}</span>
            </div>
        </div>` : `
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
    if (!reduce && cards.length) timer = setInterval(step, STEP_MS);
    const fwStop = () => {};

    // dialog แบบ modal ทำให้ทุกอย่างนอก dialog กดไม่ได้ (รวมถึงหน้าโหลด) → พักคำสั่ง showModal ไว้จนหน้าโหลดปิด
    const DP = window.HTMLDialogElement && HTMLDialogElement.prototype, showModal = DP && DP.showModal, waiting = [];
    if (showModal) DP.showModal = function () { if (!waiting.includes(this)) waiting.push(this); };

    const t0 = performance.now();
    let loaded = document.readyState === 'complete', done = false;
    const close = () => {
        if (done) return; done = true;
        clearInterval(timer); fwStop();
        el.classList.add('is-out');
        try { dispatchEvent(new Event('hrpm:splash-done')); } catch (e) {}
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
