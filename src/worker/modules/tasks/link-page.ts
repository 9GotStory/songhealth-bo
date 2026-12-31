const TITLES = {
  ended: 'ลิงก์นี้ใช้ไม่ได้แล้ว',
  unavailable: 'เปิดไฟล์ไม่ได้ในขณะนี้',
} as const;

/** No script, nothing from elsewhere, and no copy that outlives what the link says now. */
export const LINK_PAGE_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
};

/**
 * What the phone's own browser shows when an Attachment Link gives no file (DESIGN.md "ไฟล์แนบ"). It
 * names neither the file nor the Task, because anyone may hold the address. The web app is closed to
 * that browser, so the page stands alone: its colours copy src/client/index.css, and its letters are
 * the phone's own.
 */
export const linkPage = (failure: keyof typeof TITLES) => `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLES[failure]} · SongHealth Office</title>
<style>
body { margin: 0; padding: min(1rem, 4vw); background: #f6f9f7; color: #16211d; font: 1rem/1.7 'Noto Sans Thai', Thonburi, 'Leelawadee UI', sans-serif; overflow-wrap: anywhere; }
main { box-sizing: border-box; max-width: 30rem; margin: 2rem auto; padding: min(1.75rem, 7vw); border-radius: 1.5rem; background: #fff; box-shadow: 0 1px 2px rgb(18 60 51 / 0.05), 0 12px 28px -16px rgb(18 60 51 / 0.18); }
.office { margin: 0 0 1.5rem; color: #65736d; font-size: 0.875rem; }
.office strong { display: block; color: #123c33; font-weight: 500; }
/* Browsers break the name of the district in two (DESIGN.md "Typography"). */
.whole { white-space: nowrap; }
h1 { margin: 0 0 0.5rem; color: #123c33; font-size: 1.625rem; font-weight: 500; line-height: 1.3; }
p { margin: 0; }
</style>
</head>
<body>
<main>
<p class="office"><strong>สำนักงานสาธารณสุข<span class="whole">อำเภอสอง</span></strong><span lang="en">SongHealth Office</span></p>
<h1>${TITLES[failure]}</h1>
<p>กลับไปที่ LINE แล้วแตะชื่อไฟล์อีกครั้ง</p>
</main>
</body>
</html>
`;
