/** v1.4 official manufacturer images: robots, parsing, matching, polite host client, crawl. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HostClient,
  OFFICIAL_SOURCES,
  OfficialBlockedError,
  cleanOfficialImageUrl,
  crawlBrand,
  firstH1,
  listingLinks,
  matchOfficial,
  metaContent,
  parseProductPage,
  parseRobots,
  robotsAllows,
  sitemapLocs,
  type HttpFetch,
  type OfficialProduct,
  type OfficialSource,
} from './official.js';
import { IMAGE_USER_AGENT, type Clock } from './wikimedia.js';

const src = (brand: string) => OFFICIAL_SOURCES.find((s) => s.brand === brand)!;

function fakeClock(start = 5_000_000): Clock & { t: number } {
  const c = { t: start, now: () => c.t, sleep: async (ms: number) => void (c.t += ms) };
  return c;
}

// ------------------------------------------------------------------ fixtures (shapes seen live 2026-12-19)

const YAMAHA_SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url><loc>https://yamaha-motor.com.vn/xe/</loc></url>
  <url><loc>https://yamaha-motor.com.vn/xe/exciter-155-vva-tcs-phien-ban-tieu-chuan-d193/</loc><lastmod>2026-07-01T00:00:00+00:00</lastmod></url>
  <url><loc><![CDATA[https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/]]></loc></url>
  <url><loc>https://yamaha-motor.com.vn/xe/sirius-phien-ban-phanh-co-mau-moi-bgya/</loc>
    <image:image><image:loc>https://yamaha-motor.com.vn/wp/wp-content/uploads/2021/11/Sirius-Black-Metallic-004.png</image:loc></image:image></url>
  <url><loc>https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/</loc></url>
  <url><loc>https://yamaha-motor.com.vn/tin-tuc/abc/</loc></url>
</urlset>`;

const yamahaPage = (h1: string, img: string) => `<!doctype html><html><head>
<title>${h1} - Yamaha Motor Việt Nam</title>
<meta property="og:title" content="${h1} - Yamaha Motor Việt Nam" />
<meta property="og:image" content="${img}" />
<meta name="twitter:image" content="${img}">
</head><body><header><a href="/">Yamaha</a></header><h1 class="product-title">${h1}</h1>
<img src="https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/12/YMH_06B_4_Mat-na-truoc-768x750.png"></body></html>`;

const HONDA_LISTING = `<html><body>
<a href="https://www.honda.com.vn/xe-may">Xe máy</a>
<div class="item" title="Vision"><a href="/xe-may/san-pham/vision?category=2 "><h3>Vision</h3><p>Giá từ: <b>31.506.545</b> VNĐ</p></a></div>
<div class="item"><a href="/xe-may/san-pham/air-blade-160125?category=2 "><h3>Air Blade 160/125</h3><p>Giá từ: 42.404.727 VNĐ</p></a></div>
<div class="item"><a href="/xe-may/san-pham/winner-r?category=3 "><h3>WINNER R</h3></a></div>
<div class="item"><a href="/xe-may/san-pham/wave-alpha-phien-ban-co-dien?category=1 "><h3>Wave Alpha phiên bản cổ điển</h3></a></div>
<div class="item"><a href="/xe-may/san-pham/wave-alpha-110?category=1 "><h3>Wave Alpha 110</h3></a></div>
<a href="https://evil.example/xe-may/san-pham/vision">phish</a>
</body></html>`;

const hondaPage = (id: string) => `<html><head><title>Honda | Xe máy | Chi tiết</title></head><body>
<img src="https://cdn.honda.com.vn/motorbikes/December2025/rPwrOwZWgXLCwstFaA9L.png">
<img alt="example" data-src="https://cdn.honda.com.vn/motorbike-versions/Image360/December2025/${id}/0.png">
<img src="https://cdn.honda.com.vn/motorbike-strong-points/December2025/NpvIVInE4SINEoGsD5in.png"></body></html>`;

// ------------------------------------------------------------------ robots

test('robots.txt: our group or *, longest match, Allow ties, * and $', () => {
  const txt = `# comment
User-agent: GPTBot
Disallow: /

User-agent: *
Disallow: /wp/wp-admin/
Disallow: /*?s=
Allow: /wp/wp-content/uploads/
Disallow: /*.pdf$
Sitemap: https://x/sitemap.xml`;
  const r = parseRobots(txt);
  assert.ok(robotsAllows(r, '/xe/mt-03/'));
  assert.ok(!robotsAllows(r, '/wp/wp-admin/x'));
  assert.ok(!robotsAllows(r, '/?s=honda'));
  assert.ok(!robotsAllows(r, '/a/b.pdf'));
  assert.ok(robotsAllows(r, '/a/b.pdf?x=1'));
  const own = parseRobots('User-agent: GarageDo\nDisallow: /xe/\n\nUser-agent: *\nDisallow:');
  assert.ok(!robotsAllows(own, '/xe/vision/'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow:'), '/anything'));
  assert.ok(robotsAllows(parseRobots('<html>not robots</html>'), '/anything'));
  const tie = parseRobots('User-agent: *\nDisallow: /xe/\nAllow: /xe/');
  assert.ok(robotsAllows(tie, '/xe/a'));
});

// ------------------------------------------------------------------ parsing

test('sitemap + listing + meta + h1 parsing', () => {
  assert.deepEqual(sitemapLocs(YAMAHA_SITEMAP).slice(0, 3), [
    'https://yamaha-motor.com.vn/xe/',
    'https://yamaha-motor.com.vn/xe/exciter-155-vva-tcs-phien-ban-tieu-chuan-d193/',
    'https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/',
  ]);
  const links = listingLinks(HONDA_LISTING, 'https://www.honda.com.vn/xe-may/san-pham');
  assert.deepEqual(links[1], { url: 'https://www.honda.com.vn/xe-may/san-pham/vision', title: 'Vision' });
  assert.equal(links[2].title, 'Air Blade 160/125');
  const page = yamahaPage('Exciter 155 VVA Phiên bản Tiêu chuẩn 2026', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/06B.png');
  assert.equal(metaContent(page, 'og:image'), 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/06B.png');
  assert.equal(firstH1(page), 'Exciter 155 VVA Phiên bản Tiêu chuẩn 2026');
  assert.equal(metaContent(`<meta content="X &amp; Y" property='og:title'>`, 'og:title'), 'X & Y');
});

test('product page: og:image (Yamaha), <img> pattern (Honda), host allow-list, CDN params', () => {
  const y = parseProductPage(
    yamahaPage('MT-03 2025', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/MT03-1024x860.png?utm_source=fb'),
    'https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/',
    src('Yamaha'),
  );
  assert.deepEqual(y, {
    url: 'https://yamaha-motor.com.vn/xe/mt-03-2025-brgb/',
    title: 'MT-03 2025',
    imageUrl: 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/MT03-1024x860.png',
  });
  const h = parseProductPage(hondaPage('1765585834'), 'https://www.honda.com.vn/xe-may/san-pham/vision', src('Honda'), 'Vision');
  assert.equal(h.title, 'Vision');
  assert.equal(h.imageUrl, 'https://cdn.honda.com.vn/motorbike-versions/Image360/December2025/1765585834/0.png');
  // Host not allowed / not https / logo → no image.
  const bad = parseProductPage(yamahaPage('MT-03', 'https://cdn.example.com/mt03.png'), 'https://yamaha-motor.com.vn/xe/x/', src('Yamaha'));
  assert.equal(bad.imageUrl, null);
  assert.equal(cleanOfficialImageUrl('http://yamaha-motor.com.vn/a.png', src('Yamaha')), null);
  assert.equal(cleanOfficialImageUrl('https://yamaha-motor.com.vn.evil.com/a.png', src('Yamaha')), null);
  assert.equal(cleanOfficialImageUrl('https://yamaha-motor.com.vn/logo-yamaha.png', src('Yamaha')), null);
  assert.equal(
    cleanOfficialImageUrl('https://images.ctfassets.net/x/y/z/Monster.png', src('Ducati')),
    'https://images.ctfassets.net/x/y/z/Monster.png?w=640',
  );
});

// ------------------------------------------------------------------ matching

const P = (title: string, url = title) => ({ url: `https://site/${url}`, title, imageUrl: `https://img/${url}.png` });

test('matchOfficial: strict words, wrong model rejected, fewest extra words wins', () => {
  const honda: OfficialProduct[] = [
    P('ADV350'),
    P('Vario 160'),
    P('Vario 125'),
    P('Air Blade 160/125', 'ab'),
    P('Vision'),
    P('SH 160i/125i', 'sh'),
    P('Sh mode 125', 'shmode'),
    P('Wave Alpha phiên bản cổ điển', 'wa-cd'),
    P('Wave Alpha 110', 'wa110'),
    P('Wave RSX'),
    P('WINNER R', 'winner-r'),
    P('CBR1000RR-R Fireblade SP 2024', 'fireblade'),
    P('Rebel 1100'),
    P('REBEL 500 2025', 'rebel500'),
    P('Future 125 FI', 'future'),
  ];
  const m = (model: string) => matchOfficial('Honda', model, honda)?.url.replace('https://site/', '') ?? null;
  assert.equal(m('Air Blade 125'), 'ab');
  assert.equal(m('Air Blade 160'), 'ab');
  assert.equal(m('Vario 125'), 'Vario 125');
  assert.equal(m('Vario 160'), 'Vario 160');
  assert.equal(m('SH 125i'), 'sh');
  assert.equal(m('SH Mode'), 'shmode');
  assert.equal(m('Wave Alpha'), 'wa110');
  assert.equal(m('Wave RSX'), 'Wave RSX');
  assert.equal(m('Future'), 'future');
  assert.equal(m('Vision'), 'Vision');
  assert.equal(m('Winner X'), null); // WINNER R is another bike
  assert.equal(m('Blade'), null); // not "Fireblade"
  assert.equal(m('Rebel 300'), null); // 500 / 1100 conflict
  assert.equal(m('ADV 160'), null);
  assert.equal(m('Lead'), null);
  const yamaha = [
    P('Exciter 155 VVA Phiên bản Giới hạn ABS GP', 'gp'),
    P('Exciter 155 VVA Phiên bản Tiêu chuẩn 2026', 'std'),
    P('Exciter 150 Phiên bản Giới hạn Màu mới', 'e150'),
    P('MT-03 2025', 'mt03'),
    P('YZF-R15 hoàn toàn mới', 'r15'),
    P('YZF-R15M hoàn toàn mới', 'r15m'),
  ];
  const y = (model: string) => matchOfficial('Yamaha', model, yamaha)?.url.replace('https://site/', '') ?? null;
  assert.equal(y('Exciter 155 VVA'), 'std');
  assert.equal(y('Exciter 150'), 'e150');
  assert.equal(y('MT-03'), 'mt03');
  assert.equal(y('MT-07'), null);
  assert.equal(y('R15 V4'), null); // V4 not stated on the page → do not guess
  // Products without image never match.
  assert.equal(matchOfficial('Yamaha', 'MT-03', [{ ...P('MT-03'), imageUrl: null }]), null);
});

// ------------------------------------------------------------------ host client

type Route = (url: string, method: string) => { status?: number; body?: string; headers?: Record<string, string | undefined>; url?: string };
function fakeFetch(route: Route, log: { url: string; method: string; t: number; ua: string }[], clock: Clock): HttpFetch {
  return async (url, init) => {
    log.push({ url, method: init.method, t: clock.now(), ua: init.headers['user-agent'] });
    const r = route(url, init.method);
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      url: r.url ?? url,
      headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null },
      text: async () => r.body ?? '',
    };
  };
}

test('HostClient: robots first, ≥ 2 s spacing, our UA, robots disallow, 429 pauses the host', async () => {
  const clock = fakeClock();
  const log: { url: string; method: string; t: number; ua: string }[] = [];
  let busy = false;
  const fetch = fakeFetch((url) => {
    if (url.endsWith('/robots.txt')) return { body: 'User-agent: *\nDisallow: /private/' };
    if (busy) return { status: 429, headers: { 'retry-after': '600' } };
    return { body: '<html></html>', headers: { 'content-type': 'text/html' } };
  }, log, clock);
  const c = new HostClient('https://yamaha-motor.com.vn', { fetch, clock, spacingMs: 2000 });
  await Promise.all([c.request('https://yamaha-motor.com.vn/xe/a/'), c.request('https://yamaha-motor.com.vn/xe/b/')]);
  assert.deepEqual(log.map((l) => new URL(l.url).pathname), ['/robots.txt', '/xe/a/', '/xe/b/']);
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t - log[i - 1].t >= 2000);
  assert.ok(log.every((l) => l.ua === IMAGE_USER_AGENT));
  await assert.rejects(c.request('https://yamaha-motor.com.vn/private/x'), (e: unknown) => e instanceof OfficialBlockedError && /robots/.test(String(e)));
  assert.equal(log.length, 3); // disallowed URL never fetched
  busy = true;
  await assert.rejects(c.request('https://yamaha-motor.com.vn/xe/c/'), OfficialBlockedError);
  const t429 = clock.now();
  busy = false;
  await c.request('https://yamaha-motor.com.vn/xe/d/');
  assert.ok(log[log.length - 1].t - t429 >= 600_000, 'waited Retry-After');
  await assert.rejects(c.request('https://other.example/x'), /wrong host/);
});

test('HostClient: off-site redirect refused; robots.txt 404 = allowed; 5xx robots = blocked', async () => {
  const clock = fakeClock();
  const log: { url: string; method: string; t: number; ua: string }[] = [];
  const c = new HostClient('https://www.honda.com.vn', {
    clock,
    spacingMs: 2000,
    fetch: fakeFetch((url) => (url.endsWith('robots.txt') ? { status: 404 } : { url: 'https://login.example/' }), log, clock),
  });
  await assert.rejects(c.request('https://www.honda.com.vn/xe-may/san-pham'), /off-site/);
  const d = new HostClient('https://www.ducati.com', {
    clock,
    spacingMs: 2000,
    fetch: fakeFetch((url) => (url.endsWith('robots.txt') ? { status: 500 } : { body: 'x' }), log, clock),
  });
  await assert.rejects(d.request('https://www.ducati.com/ww/en/bikes/monster/monster'), /robots/);
});

test('HostClient: same-origin redirect followed by hand, off-site hop never requested, unsized body capped', async () => {
  const clock = fakeClock();
  const log: { url: string; method: string; t: number; ua: string }[] = [];
  const big = new Uint8Array(1024 * 1024).fill(97);
  const c = new HostClient('https://www.honda.com.vn', {
    clock,
    spacingMs: 2000,
    fetch: async (url, init) => {
      log.push({ url, method: init.method, t: clock.now(), ua: init.headers['user-agent'] });
      assert.equal(init.redirect, 'manual');
      const p = new URL(url).pathname;
      const loc: Record<string, string> = { '/a': '/b', '/off': 'https://169.254.169.254/latest', '/private-hop': '/private/x' };
      if (p === '/robots.txt') return { ok: true, status: 200, text: async () => 'User-agent: *\nDisallow: /private/' };
      if (loc[p]) return { ok: false, status: 301, headers: { get: (n: string) => (n === 'location' ? loc[p] : null) }, text: async () => '' };
      if (p === '/huge') {
        let n = 0;
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          body: { getReader: () => ({ read: async () => (n++ < 10 ? { done: false, value: big } : { done: true }), cancel: async () => {} }) },
          text: async () => { throw new Error('must stream'); },
        };
      }
      return { ok: true, status: 200, text: async () => 'page ' + p };
    },
  });
  const r = await c.request('https://www.honda.com.vn/a');
  assert.equal(r.text, 'page /b');
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t - log[i - 1].t >= 2000, 'redirect hop spaced');
  await assert.rejects(c.request('https://www.honda.com.vn/off'), /off-site/);
  await assert.rejects(c.request('https://www.honda.com.vn/private-hop'), /robots/);
  assert.ok(!log.some((l) => l.url.includes('169.254') || l.url.includes('/private/')));
  const h = await c.request('https://www.honda.com.vn/huge');
  assert.equal(h.ok, false);
  assert.equal(h.text, '');
});

// ------------------------------------------------------------------ crawl

test('crawlBrand (Yamaha sitemap): include filter, dedupe, og:image, products without image kept out of matching', async () => {
  const clock = fakeClock();
  const log: { url: string; method: string; t: number; ua: string }[] = [];
  const fetch = fakeFetch((url) => {
    if (url.endsWith('/robots.txt')) return { body: 'User-agent: *\nDisallow: /wp/wp-admin/' };
    if (url.endsWith('product-sitemap.xml')) return { body: YAMAHA_SITEMAP };
    if (url.includes('exciter')) return { body: yamahaPage('Exciter 155 VVA Phiên bản Tiêu chuẩn 2026', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/06B-1024x860.png') };
    if (url.includes('mt-03')) return { body: yamahaPage('MT-03 2025', 'https://yamaha-motor.com.vn/wp/wp-content/uploads/mt03.png') };
    if (url.includes('sirius')) return { status: 404 };
    return { status: 404 };
  }, log, clock);
  const hosts = new Map<string, HostClient>();
  const client = (o: string) => hosts.get(o) ?? hosts.set(o, new HostClient(o, { fetch, clock, spacingMs: 2000 })).get(o)!;
  const products = await crawlBrand(src('Yamaha'), client);
  assert.deepEqual(products.map((p) => p.title), ['Exciter 155 VVA Phiên bản Tiêu chuẩn 2026', 'MT-03 2025']);
  // robots + sitemap + 3 product pages (dedupe; /xe/ and /tin-tuc/ filtered out)
  assert.equal(log.length, 5);
  assert.equal(matchOfficial('Yamaha', 'Exciter 155 VVA', products)?.imageUrl, 'https://yamaha-motor.com.vn/wp/wp-content/uploads/2026/07/06B-1024x860.png');
});

test('crawlBrand (Honda listing): listing titles, 360° ¾ frame used only if HEAD says it exists', async () => {
  const clock = fakeClock();
  const log: { url: string; method: string; t: number; ua: string }[] = [];
  const fetch = fakeFetch((url, method) => {
    if (url.endsWith('/robots.txt')) return url.includes('cdn.') ? { status: 403 } : { body: 'User-agent: *\nDisallow:' };
    if (url === 'https://www.honda.com.vn/xe-may/san-pham') return { body: HONDA_LISTING };
    if (url.endsWith('/vision')) return { body: hondaPage('111') };
    if (url.endsWith('/air-blade-160125')) return { body: hondaPage('222') };
    if (url.includes('/xe-may/san-pham/')) return { body: '<html>no images</html>' };
    if (method === 'HEAD') return url.includes('/111/1.png') ? { headers: { 'content-type': 'image/png' } } : { status: 403 };
    return { status: 404 };
  }, log, clock);
  const hosts = new Map<string, HostClient>();
  const client = (o: string) => hosts.get(o) ?? hosts.set(o, new HostClient(o, { fetch, clock, spacingMs: 2000 })).get(o)!;
  const products = await crawlBrand(src('Honda'), client);
  const byTitle = Object.fromEntries(products.map((p) => [p.title, p.imageUrl]));
  assert.equal(byTitle['Vision'], 'https://cdn.honda.com.vn/motorbike-versions/Image360/December2025/111/1.png');
  assert.equal(byTitle['Air Blade 160/125'], 'https://cdn.honda.com.vn/motorbike-versions/Image360/December2025/222/0.png');
  assert.equal(byTitle['WINNER R'], null);
  assert.ok(!log.some((l) => l.url.startsWith('https://evil.example')));
  // A 403 HEAD on the CDN is "no such frame", it must not pause the CDN host.
  assert.equal(hosts.get('https://cdn.honda.com.vn')!.pausedUntil, 0);
});

test('crawlBrand: blocked site aborts with OfficialBlockedError (index kept by caller)', async () => {
  const clock = fakeClock();
  const fetch = fakeFetch((url) => (url.endsWith('robots.txt') ? { body: '' } : { status: 403 }), [], clock);
  const client = (o: string) => new HostClient(o, { fetch, clock, spacingMs: 2000 });
  const s: OfficialSource = { ...src('Yamaha') };
  await assert.rejects(crawlBrand(s, client), OfficialBlockedError);
});
