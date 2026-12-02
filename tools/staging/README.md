# Staging Artifact — HR Paper Mill

สำเนาเว็บทั้งชุด (หน้าผู้ใช้สิทธิ์ หน้าเจ้าหน้าที่ และหน้าอื่นๆ) ที่เปิดเป็น Artifact บน claude.ai ไว้ลองฟีเจอร์ใหม่ก่อนอัปเดตเว็บหลัก

- **ระบบหลังบ้าน:** รันโค้ด `apps-script/*.gs` ตัวจริงในเบราว์เซอร์ผ่าน `gas-runtime.js` ซึ่งจำลองบริการของ Apps Script (SpreadsheetApp, PropertiesService, CacheService, DriveApp, MailApp, UrlFetchApp, ScriptApp ฯลฯ)
- **ฐานข้อมูล:** สเปรดชีต staging แยกจากของจริง เชื่อมผ่าน connector Google Sheets ของผู้เปิด (`host.js`) แก้ข้อมูลแล้วบันทึกกลับอัตโนมัติเฉพาะแถวที่เปลี่ยน สเปรดชีตว่างจะได้ข้อมูลตัวอย่างให้เอง ถ้าไม่มี connector จะใช้ข้อมูลชั่วคราวในหน่วยความจำ
- **หน้าเว็บ:** ไฟล์จริงจาก repo ใส่ `bridge.js` ไว้บนสุด ทำให้คำขอไป Apps Script วิ่งเข้าระบบจำลอง, ปุ่ม Google เปิดตัวเลือกบัญชีทดสอบ, GPS ใช้ตำแหน่งจำลอง, รูปจาก Drive ใช้รูปใน staging

## สร้างและทดสอบ

```bash
node tools/staging/build.js /tmp/stg <รหัสสเปรดชีต staging>   # สร้างไฟล์สำหรับ publish
node tools/staging/test.js /tmp/stg [โฟลเดอร์ภาพ]               # ทดสอบทั้งชุดด้วย Playwright (จำลอง connector)
```

จากนั้น publish `/tmp/stg/index.html` เป็น Artifact พร้อมไฟล์ใน `files.json` (root = `/tmp/stg`) และ capabilities
`{"mcp": {"servers": [{"server": "Google Sheets", "tools": ["get_spreadsheet", "update_spreadsheet"]}]}, "assets": {}}`

## ข้อแตกต่างจากระบบจริง

| เรื่อง | ใน staging |
|---|---|
| เข้าสู่ระบบเจ้าหน้าที่ | เลือกบัญชีทดสอบ (Dev / Admin / Editor / Viewer / Billing / บัญชีใหม่) แทน Google · LINE Login ใช้ไม่ได้ |
| อีเมล / Web Push | ไม่ส่งจริง เก็บไว้ในแท็บ "อีเมล" ของแผงเครื่องมือ |
| ทริกเกอร์ตั้งเวลา | ไม่รันเอง กดรันจากแท็บ "งานตั้งเวลา" |
| รูปภาพ | เก็บใน assets ของ Artifact · รูปจาก Drive ของระบบจริงแสดงเป็นภาพแทน |
| ค่าในเซลล์ | ข้อความที่ดูเหมือนตัวเลข/วันที่ไม่ถูกแปลงอัตโนมัติแบบ Google Sheets · วันที่เก็บเป็นข้อความ ISO |
| แผนที่ / กล้อง / Service worker | แผ่นแผนที่จากภายนอกไม่โหลด · ใช้ช่องเลือกรูปแทนกล้อง · ไม่มีการแจ้งเตือนแบบ push บนเครื่อง |
| Script Properties / ไฟล์ / ทริกเกอร์ | อยู่ในแผ่นงาน `_staging_props` · `_staging_files` · `_staging_triggers` |
