// js/packages-redirect.js — แยกออกมาจาก packages.html (Content-Security-Policy ไม่อนุญาต <script> ในหน้า)
// หน้าแพ็กเกจย้ายไปเว็บไซต์ softlight — เก็บ ?query ของลิงก์ข้อเสนอไว้ (plans, to, off, ref, valid, note, cycle)
location.replace('https://bysoftlight.github.io/software/hr-paper-mill.html' + location.search + '#packages');
