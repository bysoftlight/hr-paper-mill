// js/newyear.js — กิมมิกต้อนรับปีใหม่ (ใช้ช่วงเดียวกับการ์ดอวยพรใน js/splash.js: window.HRPM_NY)
// 1) พลุกระดาษ (confetti) ครั้งแรกที่เปิดแอปในช่วงปีใหม่ (ครั้งเดียวต่อเครื่องต่อปี)
// 2) การ์ด "สวัสดีปีใหม่" บนหน้าส่งรายงาน · แตะเพื่อจุดพลุอีกครั้ง · ปิดได้ (จำไว้ต่อปี)
(() => {
    'use strict';
    const NY = window.HRPM_NY;
    if (!NY || !NY.on) return;
    const en = () => typeof isEN === 'function' && isEN();
    const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
    const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
    const SEEN = 'HRPM_NY_SEEN', HIDE = 'HRPM_NY_HIDE';

    // ---------- พลุกระดาษ ----------
    function confetti(fromEl) {
        if (reduce()) return;
        const cv = document.createElement('canvas');
        cv.className = 'ny-confetti'; cv.setAttribute('aria-hidden', 'true');
        document.body.appendChild(cv);
        const cx = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
        cv.width = W * dpr; cv.height = H * dpr; cx.scale(dpr, dpr);
        const COLORS = ['#C3262C', '#FFC542', '#FFF4E2', '#B9D4F5', '#E98A95', '#2E7D4F'];
        const r = fromEl && fromEl.getBoundingClientRect();
        const ox = r ? r.left + r.width / 2 : W / 2, oy = r ? r.top + r.height / 2 : H * .35;
        const parts = Array.from({ length: 140 }, () => {
            const a = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.3, v = 6 + Math.random() * 8;
            return { x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 5 + Math.random() * 5, h: 8 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - .5) * .3, c: COLORS[Math.random() * COLORS.length | 0], life: 1 };
        });
        let last = 0, raf = 0;
        const tick = t => {
            const dt = Math.min(2, (t - (last || t)) / 16.7); last = t;
            cx.clearRect(0, 0, W, H);
            let alive = 0;
            for (const p of parts) {
                if (p.life <= 0) continue;
                p.vy = Math.min(p.vy + .16 * dt, 2.6 + p.w * .12); p.vx = p.vx * .97 + Math.sin(t / 260 + p.rot) * .08; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; // ร่วงช้าแบบกระดาษ + ส่ายซ้ายขวา
                if (p.y > H * .8) p.life -= .025 * dt;
                if (p.y > H + 20) p.life = 0;
                if (p.life <= 0) continue;
                alive++;
                cx.save(); cx.globalAlpha = Math.max(0, p.life); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.c;
                cx.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.rot * 2)), p.w, p.h * Math.abs(Math.cos(p.rot * 2)) + 1); cx.restore();
            }
            if (alive) raf = requestAnimationFrame(tick); else cv.remove();
        };
        raf = requestAnimationFrame(tick);
        setTimeout(() => { cancelAnimationFrame(raf); cv.remove(); }, 9000);
    }
    window.HRPM_confetti = confetti;

    // ---------- การ์ดบนหน้าส่งรายงาน (ผู้ใช้สิทธิ์) ----------
    function banner() {
        const top = document.querySelector('#formView .area-top');
        if (!top || get(HIDE) === String(NY.year) || document.querySelector('.ny-banner')) return;
        const y = en() ? NY.year : NY.be;
        const b = document.createElement('section');
        b.className = 'card ny-banner';
        b.setAttribute('aria-label', en() ? `Happy New Year ${y}` : `สวัสดีปีใหม่ ${y}`);
        b.innerHTML = `
            <button type="button" class="ny-b-main" data-ny-pop>
                <span class="ny-b-sheep" aria-hidden="true">${NY.sheep('')}</span>
                <span class="ny-b-text"><b>${en() ? 'Happy New Year' : 'สวัสดีปีใหม่'} <span>${y}</span></b><small>${en() ? 'Wishing you great sales all year · tap to celebrate' : 'ขอให้ขายดีตลอดปี · แตะเพื่อฉลอง'}</small></span>
            </button>
            ${NY.spark('ny-bs1')}${NY.spark('ny-bs2')}
            <button type="button" class="ny-b-x" aria-label="${en() ? 'Close' : 'ปิด'}"><svg class="ic ic-16" aria-hidden="true"><use href="#i-x"/></svg></button>`;
        top.prepend(b);
        b.querySelector('[data-ny-pop]').addEventListener('click', e => { confetti(e.currentTarget.querySelector('.ny-b-sheep')); b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop'); });
        b.querySelector('.ny-b-x').addEventListener('click', () => { set(HIDE, String(NY.year)); b.classList.add('is-out'); setTimeout(() => b.remove(), 260); });
    }

    // ---------- ครั้งแรกของปี: พลุกระดาษหลังหน้าโหลดปิด ----------
    function firstTime() {
        if (get(SEEN) === String(NY.year)) return;
        set(SEEN, String(NY.year));
        setTimeout(() => confetti(), 350);
    }
    const start = () => { banner(); if (document.getElementById('splash')) addEventListener('hrpm:splash-done', firstTime, { once: true }); else firstTime(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
