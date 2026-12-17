// Browser smoke test for the built site.
//
//   npm run build && npm test             serves dist/ with a minimal static server
//   BASE_URL=https://host/path/ npm test  tests an already deployed copy
//   SCREENSHOT_DIR=dir npm test           also writes desktop and phone screenshots to dir
//
// The three languages with a film of their own (English, Simplified Chinese, Japanese) in depth, at
// desktop, laptop, tablet and phone widths: metadata, console errors, failed requests, horizontal
// overflow, the download entry points, the one-minute film (its real length and size, autoplay,
// play/pause/replay, seeking to the end, the keyboard, poster, fallback, reduced motion, byte
// ranges and media types of every file; its narration: muted by itself, the sound button, the
// first time from the beginning, a mute that holds, nothing audible starting by itself, refused or
// interrupted play()), the watch page (the browser's own controls with sound, seeking, the MP4
// downloads), the scroll story and finale, the language menu, the details page with checksum copy,
// the agent setup under the panel and on the details page (the skill link, the request to copy by
// mouse or keyboard, the clipboard fallback, phones, without JavaScript), the page without
// JavaScript. All 16 website languages: home, details and watch in the language and its direction
// (Arabic right to left), metadata and Open Graph card, the menu and footer linking every page to the
// same page in each language, no overflow and a one-line header from 1440 to 320 px, the hero's film
// (the one its subtitles go with) with its subtitles and audible narration, the watch page's band
// master with its subtitles and sound, and its captioned MP4s and subtitle file as downloads
// (attachment, name, ranges, media type; saved by the browser, on phones too). Then which
// subtitles a page starts with: a website-language switch always brings that language's own
// (over an old choice, Off or ?cc=), a choice holds within its website language, ?cc= in the
// address; switches between films on real, delayed media (time, pause, speed, seeks); 404, sitemap
// and robots.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
// The site's own Pages Function for /media/ (byte ranges, downloads): the local server runs it too.
import { onRequest as mediaFunction } from '../functions/media/[[path]].js';

const config = JSON.parse(await readFile(new URL('../site.config.json', import.meta.url), 'utf8'));
const SITE = (process.env.SITE_URL || config.siteUrl).replace(/\/?$/, '/');
const RELEASE = config.release;
const SHOTS = process.env.SCREENSHOT_DIR;

// `name` and `short` are how the language menu names each language; `ui` is how each locale says
// the app's own interface language, which stays Simplified Chinese.
const LOCALES = [
  {
    key: 'en',
    path: '',
    lang: 'en',
    og: 'en_US',
    name: 'English',
    short: 'EN',
    title: /A screen for your agents/,
    caption: 'Simulated demo, not a recording of an agent at work. Running with physical displays switched off is not yet verified on real hardware.',
    minute: 'one minute',
    narration: 'English narration',
    narrationNote: 'English narration. ',
    pageCaption: 'en',
    ui: 'Simplified Chinese',
    request: 'Use yomado to set up a virtual screen named Codex for this Blender task, move only this task’s windows onto it, and restore them when you’re done.',
  },
  {
    key: 'zh-cn',
    path: 'zh-cn/',
    lang: 'zh-CN',
    og: 'zh_CN',
    name: '简体中文',
    short: '简体',
    title: /给 Agent\s*一块屏幕/,
    caption: '模拟演示，并非 Agent 实际工作的录像。实体屏关闭后的运行尚待实机验证。',
    minute: '1 分钟',
    narration: '中文旁白',
    narrationNote: '中文旁白。',
    pageCaption: 'zh-CN',
    ui: '简体中文',
    request: '用 yomado 为这次 Blender 任务准备一块叫 Codex 的虚拟屏，只移入本任务的窗口，完成后恢复。',
  },
  {
    key: 'ja',
    path: 'ja/',
    lang: 'ja',
    og: 'ja_JP',
    name: '日本語',
    short: '日本語',
    title: /エージェントに、\s*専用の画面を。/,
    caption: 'シミュレーションによるデモで、エージェントが実際に作業した録画ではありません。実際のディスプレイを消した状態での動作は、実機ではまだ検証していません。',
    minute: '1 分',
    narration: '英語ナレーション',
    narrationNote: '英語ナレーション付き。',
    pageCaption: 'ja',
    ui: '簡体字中国語',
    request: 'yomado で、今回の Blender の作業用に Codex という仮想画面を用意して、この作業のウィンドウだけを移し、終わったら元に戻してください。',
  },
];
const ROUTES = ['', 'details/', 'watch/'];
// The guides exist in three languages (src/lib/guides.ts).
const GUIDE_LOCALES = ['en', 'zh-cn', 'ja'];
const GUIDE_ROUTES = ['compare/', 'guides/codex-blender/', 'guides/mac-virtual-display/'];
// The yomado skill's public folder in the app's repository.
const SKILL_URL = 'https://github.com/chekusu/yomado/tree/main/skills/yomado';
const CLIPBOARD = ['clipboard-read', 'clipboard-write'];
// The film's files, per locale: wide and tall, MP4 and WebM, and the posters.
const FILM_SECONDS = [55, 65];
// The films carry a version in their names (src/lib/film-media.json); posters don't.
const { version: V, captions: CV } = JSON.parse(await readFile(new URL('../src/lib/film-media.json', import.meta.url), 'utf8'));
// Subtitles: 16 languages, their text and their timing per narration (captions/).
const captionIndex = JSON.parse(await readFile(new URL('../captions/index.json', import.meta.url), 'utf8'));
const captionTiming = JSON.parse(await readFile(new URL('../captions/timing.json', import.meta.url), 'utf8'));
const captionText = {};
for (const tag of captionIndex.order) captionText[tag] = JSON.parse(await readFile(new URL(`../captions/${tag}.json`, import.meta.url), 'utf8'));
// All 16 website languages, the subtitle languages (captions/index.json): each one's Open Graph
// locale, its name in the menu (in full and short), its home page's headline, the note under the
// hero film that names its narration (the English one, except for both Chinese), and what the
// details page calls a pre-release and a stable release.
const SITE_TABLE = {
  en: ['en_US', 'English', 'EN', /A screen for your agents/, 'English narration.', ['pre-release', 'stable release']],
  'zh-cn': ['zh_CN', '简体中文', '简体', /给 Agent\s*一块屏幕/, '中文旁白。', ['预发布', '正式版']],
  'zh-tw': ['zh_TW', '繁體中文', '繁體', /給 Agent\s*一塊螢幕/, '中文旁白。', ['預先發行版', '正式版']],
  ja: ['ja_JP', '日本語', '日本語', /エージェントに、\s*専用の画面を。/, '英語ナレーション付き。', ['プレリリース', '正式版']],
  ko: ['ko_KR', '한국어', '한국어', /에이전트에게, 전용 화면을/, '영어 내레이션.', ['프리릴리스', '정식 버전']],
  es: ['es_ES', 'Español', 'ES', /Una pantalla para tus agentes/, 'Narración en inglés.', ['versión preliminar', 'versión estable']],
  fr: ['fr_FR', 'Français', 'FR', /Un écran pour vos agents/, 'Narration en anglais.', ['préversion', 'version stable']],
  de: ['de_DE', 'Deutsch', 'DE', /Ein Bildschirm für deine Agenten/, 'Englische Sprecherstimme.', ['Vorabversion', 'stabile Version']],
  it: ['it_IT', 'Italiano', 'IT', /Uno schermo per i tuoi agenti/, 'Narrazione in inglese.', ['pre-release', 'versione stabile']],
  'pt-br': ['pt_BR', 'Português (Brasil)', 'PT', /Uma tela para os seus agentes/, 'Narração em inglês.', ['pré-lançamento', 'versão estável']],
  nl: ['nl_NL', 'Nederlands', 'NL', /Een scherm voor je agents/, 'Engelse voice-over.', ['pre-release', 'stabiele versie']],
  pl: ['pl_PL', 'Polski', 'PL', /Ekran dla twoich agentów/, 'Narracja po angielsku.', ['wersja przedpremierowa', 'wersja stabilna']],
  tr: ['tr_TR', 'Türkçe', 'TR', /Ajanlarınız için bir ekran/, 'İngilizce anlatım.', ['ön sürüm', 'kararlı sürüm']],
  ar: ['ar_AR', 'العربية', 'عربي', /شاشة لوكلائك/, 'تعليق صوتي بالإنجليزية.', ['إصدار أولي', 'إصدار مستقر']],
  hi: ['hi_IN', 'हिन्दी', 'हिन्दी', /आपके एजेंट्स के लिए एक स्क्रीन/, 'अंग्रेज़ी वॉइसओवर।', ['प्री-रिलीज़', 'स्टेबल रिलीज़']],
  id: ['id_ID', 'Bahasa Indonesia', 'ID', /Layar untuk agen Anda/, 'Narasi bahasa Inggris.', ['pra-rilis', 'rilis stabil']],
};
const SITE_LOCALES = captionIndex.order.map((tag) => {
  const key = tag.toLowerCase();
  const [og, name, short, title, narrationNote, [prerelease, stable]] = SITE_TABLE[key];
  const { dir, visual, family } = captionIndex.locales[tag];
  return { key, tag, lang: tag, path: key === 'en' ? '' : `${key}/`, dir, visual, family, og, name, short, title, narrationNote, prerelease, stable };
});
const siteLocale = (key) => SITE_LOCALES.find((l) => l.key === key);
/** The subtitle a language shows at a moment of its film (null between cues). */
const cueAt = (tag, t) => {
  const { family, cues } = captionText[tag];
  const cue = captionTiming.families[family].cues.find((c) => t >= c.start && t < c.end);
  return cue ? cues[cue.key] : null;
};
const bandSrc = (visual, layout) => new RegExp(`/film-${visual}-${layout}-band-${CV}\\.(mp4|webm)$`);
const filmFiles = (key) => [
  ...['wide', 'tall'].flatMap((layout) => [`film-${key}-${layout}-${V}.mp4`, `film-${key}-${layout}-${V}.webm`, `film-${key}-${layout}-poster.webp`]),
];
const filmSrc = (key, layout) => new RegExp(`/film-${key}-${layout}-${V}\\.(mp4|webm)$`);
const MEDIA_TYPE = { mp4: 'video/mp4', webm: 'video/webm', webp: 'image/webp' };
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'laptop', width: 945, height: 800 },
  { name: 'tablet', width: 834, height: 1112 },
  { name: 'mobile', width: 390, height: 844 },
  { name: 'small', width: 320, height: 640 },
];
// hreflang alternates every page should list: one per website language plus x-default (English).
const alternatesFor = (route) => [...SITE_LOCALES.map((l) => `${l.lang} ${SITE}${l.path}${route}`), `x-default ${SITE}${route}`].sort();

let server;
let base = process.env.BASE_URL;
if (!base) {
  // Serve dist/ the way a static host would (byte ranges included), under SITE_BASE if the build used one.
  const prefix = (process.env.SITE_BASE ?? '/').replace(/^\/?/, '/').replace(/\/?$/, '/');
  const dist = fileURLToPath(new URL(`../${process.env.SITE_OUT_DIR ?? 'dist'}/`, import.meta.url));
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.vtt': 'text/vtt; charset=utf-8',
    '.srt': 'application/x-subrip',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml',
  };
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith(prefix)) return res.writeHead(404).end();
    let file = join(dist, decodeURIComponent(url.pathname.slice(prefix.length)));
    if (!file.startsWith(dist)) return res.writeHead(403).end();
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      const headers = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': String(body.length) };
      // Media goes through the site's own Pages Function, as on Cloudflare: byte ranges, downloads.
      if (url.pathname.startsWith(`${prefix}media/`)) {
        const request = new Request(`http://x${req.url}`, { method: req.method, headers: req.headers.range ? { Range: req.headers.range } : {} });
        const answer = await mediaFunction({ request, next: async () => new Response(body, { status: 200, headers }) });
        res.writeHead(answer.status, Object.fromEntries(answer.headers));
        return res.end(Buffer.from(await answer.arrayBuffer()));
      }
      res.writeHead(200, headers);
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': types['.html'] }).end(await readFile(join(dist, '404.html')));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}${prefix}`;
}
if (!base.endsWith('/')) base += '/';

const results = [];
// SMOKE_PROGRESS=1 logs each check as it starts and ends; SMOKE_ONLY=<regex> runs only matching checks
// (for diagnosing one check; a full run uses neither).
const progress = process.env.SMOKE_PROGRESS === '1';
const only = process.env.SMOKE_ONLY ? new RegExp(process.env.SMOKE_ONLY) : null;
async function check(name, fn) {
  if (only && !only.test(name)) return;
  const started = Date.now();
  if (progress) console.error(`▶ ${name}`);
  try {
    await fn();
    results.push(['ok', name]);
    if (progress) console.error(`  ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  } catch (error) {
    if (progress) console.error(`  FAIL (${((Date.now() - started) / 1000).toFixed(1)} s): ${String(error.message).split('\n')[0]}`);
    const detail = 'actual' in error ? ` (actual ${JSON.stringify(error.actual)}, expected ${JSON.stringify(error.expected)})` : '';
    results.push(['FAIL', name, String(error.message).split('\n')[0] + detail]);
  }
}

const browser = await chromium.launch();

/**
 * Play a video from a moment (seconds, or seconds before the end when negative) and wait at most
 * 15 s for playback to begin: a play() that never settles fails the check instead of hanging the run.
 */
const playFrom = (video, at) =>
  video.evaluate(async (v, at) => {
    if (at !== undefined && at !== null) v.currentTime = at < 0 ? v.duration + at : at;
    await Promise.race([v.play(), new Promise((_, reject) => setTimeout(() => reject(new Error('play() did not start within 15 s')), 15000))]);
  }, at ?? null);

/** Chromium counts the audio it decodes: more than none means the chosen file has sound and it plays. */
async function audioDecoded(page, selector) {
  for (let i = 0; i < 80; i++) {
    if ((await page.locator(selector).evaluate((v) => v.webkitAudioDecodedByteCount ?? 0)) > 0) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

/** Hold back a film's files for a while, as a slow network would, so a switch is still loading. */
const slowFilm = (page, re, ms = 1800) =>
  page.route(re, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue().catch(() => {});
  });

/** Pretend the tab was hidden or shown again (a headless page is always visible). */
const setTabHidden = (page, hidden) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

async function open(path, options = {}) {
  const { route, ...contextOptions } = options;
  // An English browser unless a test says otherwise: the bare home page follows the browser's language.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', ...contextOptions });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('requestfailed', (r) => {
    // A video element cancels its own range requests while it buffers or switches source, and the
    // poster of a film it switched away from while that was still loading.
    const reason = r.failure()?.errorText ?? '';
    if ((r.resourceType() === 'media' || /\/media\/film-[^/]*-poster[^/]*\.webp$/.test(r.url())) && /ABORTED/.test(reason)) return;
    errors.push(`failed ${r.url()} ${reason}`);
  });
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/does-not-exist/') && errors.push(`${r.status()} ${r.url()}`));
  if (route) await page.route(route.match, route.handler);
  // 'load', not 'networkidle': the film autoplays and streams for a minute, so the network never
  // goes quiet. Fonts are awaited below; checks that need every image call loadAllImages().
  await page.goto(base + path, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
}

// Load and decode every image (lazy ones included) so checks and full-page captures see them.
async function loadAllImages(page) {
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager';
    await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  });
}

// Scroll so a fraction p (0–1) of the story's pinned travel has passed.
async function scrollStory(page, p) {
  await page.evaluate((p) => {
    const story = document.querySelector('[data-story]');
    const sticky = story.firstElementChild;
    const top = story.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(sticky).top);
    scrollTo(0, top + (story.offsetHeight - sticky.offsetHeight) * p);
  }, p);
}

const box = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, o: Number(getComputedStyle(el).opacity) };
    });
const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;

/** The subtitle choice this browser keeps: the website language it was made on, and the choice. */
const savedCaption = (page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem('yomado.captions');
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  });
/** A media file's download address, as the pages write it. */
const downloadPath = (path) => `${new URL(base).pathname}media/${path}?download=1`;
/**
 * A download address answers as an attachment under the file's name, with the file's media type,
 * also for a byte range; the same file without ?download still plays inline. Returns its size.
 */
async function assertDownload(page, href, name, type) {
  const url = new URL(href, base).href;
  const whole = await page.request.fetch(url, { method: 'HEAD' });
  assert.equal(whole.status(), 200, href);
  assert.equal(whole.headers()['content-type'].split(';')[0], type, `${href} type`);
  assert.equal(whole.headers()['content-disposition'], `attachment; filename="${name}"`, `${href} disposition`);
  const range = await page.request.get(url, { headers: { Range: 'bytes=0-1' } });
  assert.equal(range.status(), 206, `${href} range`);
  assert.equal(range.headers()['content-disposition'], `attachment; filename="${name}"`, `${href} range disposition`);
  const size = Number(/^bytes 0-1\/(\d+)$/.exec(range.headers()['content-range'] ?? '')?.[1]);
  assert.ok(size > 1000, `${href} content-range ${range.headers()['content-range']}`);
  const plain = await page.request.get(url.replace(/\?download=1$/, ''), { headers: { Range: 'bytes=0-1' } });
  assert.equal(plain.status(), 206, `${href} without ?download`);
  assert.equal(plain.headers()['content-disposition'], undefined, `${href} without ?download plays inline`);
  return size;
}

for (const locale of LOCALES) {
  await check(`${locale.lang}: metadata and structured data`, async () => {
    const { context, page, errors } = await open(locale.path);
    assert.equal(await page.getAttribute('html', 'lang'), locale.lang);
    assert.match(await page.title(), /yomado/);
    assert.match(await page.locator('h1').innerText(), locale.title);
    assert.equal(await page.locator('h1').count(), 1);
    assert.ok((await page.getAttribute('meta[name=description]', 'content')).length > 60, 'description');
    assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), SITE + locale.path);
    const alternates = await page.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${e.href}`));
    assert.deepEqual(alternates.sort(), alternatesFor(''));
    assert.equal(await page.getAttribute('meta[property="og:url"]', 'content'), SITE + locale.path);
    assert.equal(await page.getAttribute('meta[property="og:locale"]', 'content'), locale.og);
    const ogAlternates = await page.$$eval('meta[property="og:locale:alternate"]', (els) => els.map((e) => e.content));
    assert.deepEqual(ogAlternates.sort(), SITE_LOCALES.filter((l) => l.key !== locale.key).map((l) => l.og).sort());
    assert.equal(await page.getAttribute('meta[property="og:image"]', 'content'), `${SITE}og/${locale.key}.png`);
    assert.equal(await page.getAttribute('meta[name="twitter:card"]', 'content'), 'summary_large_image');
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
    assert.equal(ld.softwareVersion, RELEASE.version);
    assert.equal(ld.downloadUrl, RELEASE.url);
    for (const asset of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', `og/${locale.key}.png`]) {
      const response = await page.request.get(base + asset);
      assert.equal(response.status(), 200, asset);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: every download link is the configured release archive`, async () => {
    const { context, page } = await open(locale.path);
    const kinds = await page.$$eval('a[data-download]', (els) => els.map((e) => [e.dataset.download, e.href]));
    assert.deepEqual(
      kinds.map(([kind]) => kind),
      ['header', 'hero', 'finale'],
    );
    for (const [, href] of kinds) assert.equal(href, RELEASE.url);
    const zips = await page.$$eval('a[href$=".zip"]', (els) => els.map((e) => e.href));
    assert.deepEqual([...new Set(zips)], [RELEASE.url], 'no other archives, in particular no source zip');
    const repo = await page.$$eval(`a[href="${config.appRepository}"]`, (els) => els.length);
    assert.ok(repo >= 2, 'GitHub links');
    const details = await page.$$eval('a[href$="details/"]', (els) => els.map((e) => e.href));
    assert.ok(details.length >= 2 && details.every((href) => href === `${base}${locale.path}details/`), 'details links');
    await context.close();
  });

  for (const viewport of VIEWPORTS) {
    await check(`${locale.lang} @${viewport.width}: no overflow, download and film in the first screen`, async () => {
      const { context, page, errors } = await open(locale.path, { viewport, reducedMotion: 'reduce' });
      await loadAllImages(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
      const hero = page.locator('a[data-download="hero"]');
      assert.ok(await hero.isVisible(), 'hero download visible');
      const at = await hero.boundingBox();
      assert.ok(at.y + at.height <= viewport.height, `hero download at ${Math.round(at.y)}px`);
      assert.ok(await page.locator('a[data-download="header"]').isVisible(), 'header download visible');
      const film = await box(page, '[data-film] video');
      assert.ok(film.y < viewport.height, 'the film starts in the first screen');
      const broken = await page.$$eval('img', (imgs) => imgs.filter((i) => i.offsetParent && (!i.complete || i.naturalWidth === 0)).map((i) => i.src));
      assert.deepEqual(broken, []);
      assert.equal(await page.$$eval('img:not([alt])', (imgs) => imgs.length), 0);
      assert.deepEqual(errors, []);
      if (SHOTS) {
        await mkdir(SHOTS, { recursive: true });
        await page.screenshot({ path: join(SHOTS, `${locale.key}-${viewport.name}-fold.png`) });
        if (viewport.name === 'desktop' || viewport.name === 'mobile') {
          await page.screenshot({ path: join(SHOTS, `${locale.key}-${viewport.name}-full.png`), fullPage: true });
        }
      }
      await context.close();
    });
  }

  await check(`${locale.lang}: the one-minute film plays muted inline, seeks, pauses, ends and replays`, async () => {
    const { context, page, errors } = await open(locale.path);
    const video = page.locator('[data-film] video');
    const toggle = page.locator('[data-film-toggle]');
    const attrs = await video.evaluate((v) => ({ muted: v.muted, inline: v.playsInline, controls: v.controls, poster: v.poster, label: v.getAttribute('aria-label') }));
    assert.ok(attrs.muted && attrs.inline, 'muted and playsinline');
    assert.equal(attrs.controls, false, 'our button replaces the native controls');
    assert.match(attrs.poster, new RegExp(`/film-${locale.key}-wide-poster\\.webp$`));
    assert.ok(attrs.label.includes(locale.minute) && !/16/.test(attrs.label), 'described as the one-minute film');
    assert.ok(attrs.label.includes(locale.narration) && !/no sound|无声|音声なし/.test(attrs.label), 'described with its narration');
    const caption = page.locator('[data-film] figcaption');
    assert.ok((await caption.innerText()).startsWith(locale.narrationNote + locale.caption), 'the narration, then the caption');
    assert.equal(await caption.locator('[data-watch-link]').getAttribute('href'), `${new URL(base).pathname}${locale.path}watch/`);
    // Media events arrive asynchronously, so wait for the button to catch up rather than racing it.
    const state = (s) => page.waitForFunction((s) => document.querySelector('[data-film-toggle]').dataset.state === s, s, { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1, null, { timeout: 15000 });
    await state('playing');
    assert.equal(await toggle.getAttribute('aria-label'), await toggle.getAttribute('data-label-pause'));
    const meta = await video.evaluate((v) => ({ src: v.currentSrc, duration: v.duration, w: v.videoWidth, h: v.videoHeight }));
    assert.match(meta.src, filmSrc(locale.key, 'wide'));
    assert.ok(meta.duration >= FILM_SECONDS[0] && meta.duration <= FILM_SECONDS[1], `duration ${meta.duration}`);
    assert.deepEqual([meta.w, meta.h], [1920, 1080]);
    await toggle.click();
    await state('paused');
    assert.equal(await video.evaluate((v) => v.paused), true);
    assert.equal(await toggle.getAttribute('aria-label'), await toggle.getAttribute('data-label-play'));
    // Into the middle: it plays on from there.
    await playFrom(video, 30);
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 30.6, null, { timeout: 15000 });
    await playFrom(video, -0.3);
    await state('ended');
    assert.equal(await video.evaluate((v) => v instanceof HTMLMediaElement && v.ended), true);
    assert.equal(await toggle.getAttribute('aria-label'), await toggle.getAttribute('data-label-replay'));
    await toggle.click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return !v.paused && v.currentTime < 3;
    });
    // Every file of this locale's film is served with its own media type and answers byte ranges,
    // from the start and from the middle (Safari needs them; every browser needs them to seek).
    for (const file of filmFiles(locale.key)) {
      const response = await page.request.get(`${base}media/${file}`);
      assert.equal(response.status(), 200, file);
      assert.equal(response.headers()['content-type'], MEDIA_TYPE[file.split('.').pop()], file);
      if (!/\.(mp4|webm)$/.test(file)) continue;
      const size = (await response.body()).length;
      const head = await page.request.get(`${base}media/${file}`, { headers: { Range: 'bytes=0-1' } });
      assert.equal(head.status(), 206, `${file} range`);
      assert.equal(head.headers()['content-range'], `bytes 0-1/${size}`, `${file} content-range`);
      const mid = Math.floor(size / 2);
      const middle = await page.request.get(`${base}media/${file}`, { headers: { Range: `bytes=${mid}-${mid + 99}` } });
      assert.equal(middle.status(), 206, `${file} middle range`);
      assert.equal((await middle.body()).length, 100, `${file} middle range length`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: phones get the portrait film and poster`, async () => {
    const { context, page } = await open(locale.path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const video = page.locator('[data-film] video');
    assert.match(await video.evaluate((v) => v.poster), new RegExp(`/film-${locale.key}-tall-poster\\.webp$`));
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 0.5, null, { timeout: 15000 });
    const meta = await video.evaluate((v) => ({ src: v.currentSrc, duration: v.duration, w: v.videoWidth, h: v.videoHeight }));
    assert.match(meta.src, filmSrc(locale.key, 'tall'));
    assert.ok(meta.duration >= FILM_SECONDS[0] && meta.duration <= FILM_SECONDS[1], `duration ${meta.duration}`);
    assert.deepEqual([meta.w, meta.h], [1080, 1350]);
    const frame = await box(page, '[data-film] video');
    assert.ok(Math.abs(frame.w / frame.h - 0.8) < 0.02, `portrait frame ${frame.w}×${frame.h}`);
    await context.close();
  });

  await check(`${locale.lang}: reduced motion keeps the film still until asked, from the keyboard too`, async () => {
    const { context, page } = await open(locale.path, { reducedMotion: 'reduce' });
    await page.waitForTimeout(2500);
    const video = page.locator('[data-film] video');
    assert.equal(await video.evaluate((v) => v.paused && v.currentTime === 0), true, 'no autoplay');
    const toggle = page.locator('[data-film-toggle]');
    assert.equal(await toggle.getAttribute('aria-label'), await toggle.getAttribute('data-label-play'));
    // Tab to the button, then Enter plays and Space pauses; the focus ring shows.
    let focused = false;
    for (let i = 0; i < 30 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await toggle.evaluate((el) => document.activeElement === el);
    }
    assert.ok(focused, 'the play button is reachable with Tab');
    assert.notEqual(await toggle.evaluate((el) => getComputedStyle(el).outlineStyle), 'none', 'focus ring');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 0.3, null, { timeout: 15000 });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('[data-film] video').paused, null, { timeout: 5000 });
    await context.close();
  });

  await check(`${locale.lang}: without a playable source the poster stays and the button goes`, async () => {
    const { context, page } = await open(locale.path, {
      reducedMotion: 'reduce',
      route: {
        match: /\/media\/film-[a-z0-9-]+\.(mp4|webm)$/,
        handler: (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: 'not a video' }),
      },
    });
    await page.locator('[data-film-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-film-toggle]').hidden, null, { timeout: 10000 });
    assert.equal(await page.locator('[data-film-sound]').evaluate((b) => b.hidden), true, 'the sound button goes too');
    assert.equal(await page.locator('[data-film] .controls button:visible').count(), 0, 'nothing left in sight');
    assert.match(await page.locator('[data-film] video').evaluate((v) => v.poster), /poster\.webp$/);
    await context.close();
  });

  await check(`${locale.lang}: the film starts muted; the sound button plays its narration from the start, and mutes it`, async () => {
    const { context, page, errors } = await open(locale.path);
    const video = page.locator('[data-film] video');
    const sound = page.locator('[data-film-sound]');
    const toggle = page.locator('[data-film-toggle]');
    const soundIs = (state) => page.waitForFunction((state) => document.querySelector('[data-film-sound]').dataset.state === state, state, { timeout: 10000 });
    // Muted while it plays by itself, with a visible, named way to hear it.
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 2.5, null, { timeout: 20000 });
    assert.equal(await video.evaluate((v) => v.muted), true, 'starts muted');
    assert.ok(await sound.isVisible(), 'the sound button shows');
    const labelOn = await sound.getAttribute('aria-label');
    const textOn = (await sound.innerText()).trim();
    assert.ok(labelOn && textOn && labelOn !== (await sound.getAttribute('data-label-off')), 'named for turning the sound on');
    assert.ok(labelOn.includes(textOn) || textOn.includes(labelOn) || locale.key === 'en', 'the visible text is in its name');
    if (locale.key === 'ja') assert.ok((await sound.innerText()).includes('英語ナレーション'), 'names the English narration');
    // On: with its sound, from the beginning, and the browser decodes it.
    await sound.click();
    await soundIs('on');
    const on = await video.evaluate((v) => ({ muted: v.muted, volume: v.volume, t: v.currentTime, paused: v.paused, src: v.currentSrc }));
    assert.ok(!on.muted && on.volume > 0 && !on.paused, 'plays with its sound');
    assert.ok(on.t < 1.5, `starts again from the beginning (at ${on.t.toFixed(2)} s)`);
    assert.match(on.src, filmSrc(locale.key, 'wide'));
    assert.equal(await sound.getAttribute('aria-label'), await sound.getAttribute('data-label-off'));
    assert.ok(await audioDecoded(page, '[data-film] video'), 'its audio is decoded');
    // Off from the keyboard; the mute holds when the film leaves and comes back, pauses, plays and replays.
    await sound.focus();
    await page.keyboard.press('Enter');
    await soundIs('muted');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.querySelector('[data-film] video').paused, null, { timeout: 5000 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForFunction(() => !document.querySelector('[data-film] video').paused, null, { timeout: 10000 });
    assert.equal(await video.evaluate((v) => v.muted), true, 'back in view, still muted');
    await toggle.click();
    await page.waitForFunction(() => document.querySelector('[data-film] video').paused);
    await toggle.click();
    await page.waitForFunction(() => !document.querySelector('[data-film] video').paused);
    assert.equal(await video.evaluate((v) => v.muted), true, 'play keeps the mute');
    await playFrom(video, -0.3);
    await page.waitForFunction(() => document.querySelector('[data-film] video').ended, null, { timeout: 10000 });
    await toggle.click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return !v.paused && v.currentTime < 3;
    });
    assert.equal(await video.evaluate((v) => v.muted), true, 'replay keeps the mute');
    // On again later, after seeking: it carries on from there; only the first time starts over.
    await playFrom(video, 20);
    await sound.click();
    await soundIs('on');
    assert.ok((await video.evaluate((v) => v.currentTime)) > 19, 'the second time it carries on');
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: on phones the portrait film plays its narration, and under reduced motion only when asked`, async () => {
    const { context, page, errors } = await open(locale.path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const video = page.locator('[data-film] video');
    await page.waitForTimeout(1500);
    assert.equal(await video.evaluate((v) => v.paused && v.currentTime === 0), true, 'nothing starts by itself');
    await page.locator('[data-film-sound]').tap();
    await page.waitForFunction(
      () => {
        const v = document.querySelector('[data-film] video');
        return !v.paused && !v.muted && v.currentTime > 0.3;
      },
      null,
      { timeout: 15000 },
    );
    assert.match(await video.evaluate((v) => v.currentSrc), filmSrc(locale.key, 'tall'));
    assert.ok(await audioDecoded(page, '[data-film] video'), 'its audio is decoded');
    const inside = await page.evaluate(() => {
      const f = document.querySelector('[data-film] .frame').getBoundingClientRect();
      return [...document.querySelectorAll('[data-film] .controls button')].every((b) => {
        const r = b.getBoundingClientRect();
        return r.left >= f.left && r.right <= f.right && r.bottom <= f.bottom;
      });
    });
    assert.ok(inside, 'the buttons sit inside the portrait frame');
    if (SHOTS) await page.locator('[data-film] .frame').screenshot({ path: join(SHOTS, `${locale.key}-mobile-film-sound.png`) });
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: subtitles read under the film, in the page's language and in step`, async () => {
    const { context, page, errors } = await open(locale.path);
    const cc = page.locator('[data-film-cc]');
    assert.ok(await cc.isVisible(), 'the subtitle menu');
    const select = cc.locator('select');
    assert.equal(await select.inputValue(), locale.pageCaption);
    const values = await select.locator('option').evaluateAll((els) => els.map((e) => e.value));
    assert.deepEqual([...values].sort(), ['off', ...captionIndex.order].sort(), 'off and 16 languages');
    assert.equal(await select.locator('optgroup').count(), 2, 'grouped by the narration they follow');
    await page.waitForFunction(() => document.querySelector('[data-film-subtitle]').textContent.trim().length > 0, null, { timeout: 20000 });
    const at = await page.evaluate(() => {
      const f = document.querySelector('[data-film] .frame').getBoundingClientRect();
      const s = document.querySelector('[data-film-subtitle]');
      return { frameBottom: f.bottom, top: s.getBoundingClientRect().top, t: document.querySelector('[data-film] video').currentTime, text: s.textContent, lang: s.lang };
    });
    assert.ok(at.top >= at.frameBottom - 0.5, 'under the picture, not over it');
    assert.ok([cueAt(locale.pageCaption, at.t - 0.25), cueAt(locale.pageCaption, at.t), cueAt(locale.pageCaption, at.t + 0.25)].includes(at.text), `"${at.text}" at ${at.t.toFixed(2)} s`);
    assert.equal(at.lang, locale.pageCaption);
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      await page.locator('[data-film]').screenshot({ path: join(SHOTS, `${locale.key}-desktop-subtitles.png`) });
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: the watch page plays the whole film with the browser's controls`, async () => {
    const { context, page, errors } = await open(`${locale.path}watch/`);
    assert.equal(await page.getAttribute('html', 'lang'), locale.lang);
    assert.equal(await page.locator('h1').count(), 1);
    assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), `${SITE}${locale.path}watch/`);
    const alternates = await page.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${e.href}`));
    assert.deepEqual(alternates.sort(), alternatesFor('watch/'));
    const video = page.locator('[data-watch-video]');
    const before = await video.evaluate((v) => ({ controls: v.controls, paused: v.paused, poster: v.poster, preload: v.preload }));
    assert.ok(before.controls && before.paused, 'the browser’s own controls; nothing plays by itself');
    assert.match(before.poster, new RegExp(`/film-${locale.key}-wide-band-poster-${CV}\\.webp$`));
    // Click the film, as a person would; the click is the user gesture that lets it play with sound.
    await video.click();
    await page.waitForTimeout(600);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 0.5, null, { timeout: 15000 });
    const meta = await video.evaluate((v) => ({ src: v.currentSrc, duration: v.duration, w: v.videoWidth, h: v.videoHeight }));
    assert.match(meta.src, bandSrc(locale.key, 'wide'));
    assert.ok(meta.duration >= FILM_SECONDS[0] && meta.duration <= FILM_SECONDS[1], `duration ${meta.duration}`);
    assert.deepEqual([meta.w, meta.h], [1920, 1080]);
    assert.deepEqual(await video.evaluate((v) => [...v.textTracks].filter((t) => t.mode === 'showing').map((t) => t.language)), [locale.pageCaption], 'its own subtitles');
    assert.deepEqual(await video.evaluate((v) => [v.muted, v.volume > 0]), [false, true], 'plays with its sound');
    assert.ok(await audioDecoded(page, '[data-watch-video]'), 'its audio is decoded');
    assert.ok((await page.locator('.player figcaption').innerText()).includes(locale.narration), 'says which narration');
    await video.evaluate((v) => (v.currentTime = 44));
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 44.5, null, { timeout: 15000 });
    await video.evaluate((v) => (v.currentTime = v.duration - 0.4));
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').ended, null, { timeout: 15000 });
    for (const layout of ['wide', 'tall']) {
      const link = page.locator(`[data-mp4="${layout}"]`);
      assert.equal(await link.getAttribute('href'), downloadPath(`captioned/yomado-film-${locale.pageCaption}-${layout}-${CV}.mp4`));
      assert.match(await link.innerText(), layout === 'wide' ? /1920 × 1080/ : /1080 × 1350/);
      await assertDownload(page, await link.getAttribute('href'), `yomado-film-${locale.pageCaption}-${layout}-${CV}.mp4`, 'video/mp4');
    }
    assert.equal(await page.getAttribute('a[data-download="watch"]', 'href'), RELEASE.url);
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: on phones the watch page plays the portrait film`, async () => {
    const { context, page, errors } = await open(`${locale.path}watch/`, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
    const video = page.locator('[data-watch-video]');
    assert.match(await video.evaluate((v) => v.poster), new RegExp(`/film-${locale.key}-tall-band-poster-${CV}\\.webp$`));
    // A tap may only reveal the controls; it still counts as the gesture that allows play.
    await video.tap();
    await page.waitForTimeout(600);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 0.5, null, { timeout: 15000 });
    assert.match(await video.evaluate((v) => v.currentSrc), bandSrc(locale.key, 'tall'));
    assert.equal(await video.evaluate((v) => v.muted), false, 'with its sound');
    assert.ok(await audioDecoded(page, '[data-watch-video]'), 'its audio is decoded');
    const frame = await box(page, '[data-watch-video]');
    assert.ok(Math.abs(frame.w / frame.h - 0.8) < 0.02, `portrait frame ${frame.w}×${frame.h}`);
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `${locale.key}-mobile-watch.png`) });
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: the story scrubs with scroll, act by act`, async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const { context, page, errors } = await open(locale.path, { reducedMotion });
      const active = () => page.$eval('[data-act].is-active', (el) => Number(el.dataset.act));
      await scrollStory(page, 0.02);
      await page.waitForTimeout(800);
      assert.equal(await active(), 0);
      if (reducedMotion === 'no-preference') {
        const start = await box(page, '#story-scene [data-part="blender"]');
        assert.ok(inside(start, await box(page, '#story-scene .screen')), 'the app starts on your display');
      }
      await scrollStory(page, 0.5);
      await page.waitForTimeout(1200);
      assert.equal(await active(), 1);
      const moved = await box(page, '#story-scene [data-part="blender"]');
      assert.ok(inside(moved, await box(page, '#story-scene [data-part="codex"]')), 'the app ends up on the Codex screen');
      assert.ok(inside(await box(page, '#story-scene .notes'), await box(page, '#story-scene .screen')), 'your windows stay');
      await scrollStory(page, 0.99);
      await page.waitForTimeout(1200);
      assert.equal(await active(), 2);
      const grok = await box(page, '#story-scene [data-part="grok"]');
      assert.ok(grok.o > 0.95, 'GrokBot is open');
      assert.ok(inside(await box(page, '#story-scene [data-part="chrome"]'), grok), 'GrokBot has its own app');
      const chips = await page.$$eval('#story-scene [data-chip] img', (imgs) => imgs.map((i) => new URL(i.currentSrc || i.src).pathname.split('/').pop()));
      assert.ok(chips.length === 3 && chips.every((f) => /^(blender|md|chrome)-\d+\.png$/.test(f)), `the apps' own icons: ${chips}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  await check(`${locale.lang}: the finale turns to night and forms the mark`, async () => {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const { context, page } = await open(locale.path, { reducedMotion });
      // Bring the finale to the top: the header then sits over the dark end of the dusk band.
      await page.evaluate(() => document.querySelector('#download').scrollIntoView({ block: 'start' }));
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#finale-scene [data-part="mark"]')).opacity) > 0.99, null, { timeout: 8000 });
      await page.waitForFunction(() => document.querySelector('[data-header]').dataset.tone === 'night');
      assert.ok(await page.locator('a[data-download="finale"]').isVisible());
      if (SHOTS && reducedMotion === 'no-preference') {
        await page.waitForTimeout(800);
        await page.screenshot({ path: join(SHOTS, `${locale.key}-desktop-finale.png`) });
      }
      await context.close();
    }
  });

  await check(`${locale.lang}: the language menu reaches every language, page and place`, async () => {
    for (const route of ROUTES) {
      // A place on each page: the download on home, the checksum on details, the film's page itself.
      const hash = { '': '#download', 'details/': '#verify', 'watch/': '#main' }[route];
      // The other two languages with a film of their own, and two of the others (one right to left).
      for (const target of SITE_LOCALES.filter((l) => l.key !== locale.key && ['en', 'zh-cn', 'ja', 'zh-tw', 'ar'].includes(l.key))) {
        const { context, page, errors } = await open(`${locale.path}${route}${hash}`);
        const menu = page.locator('header [data-lang-menu]');
        assert.ok((await menu.locator('summary').innerText()).includes(locale.short), 'the bar shows the current language');
        await menu.locator('summary').click();
        const items = await menu.locator('a[data-lang-switch]').evaluateAll((els) => els.map((e) => [e.textContent.trim(), e.getAttribute('hreflang'), e.getAttribute('aria-current')]));
        assert.deepEqual(items, SITE_LOCALES.map((l) => [l.name, l.lang, l.key === locale.key ? 'page' : null]), 'all 16, by their own names, the current one marked');
        const footer = await page.$$eval('footer [data-lang-switch]', (els) => els.map((e) => [e.textContent.trim(), e.getAttribute('aria-current')]));
        assert.deepEqual(footer, SITE_LOCALES.map((l) => [l.name, l.key === locale.key ? 'page' : null]), 'the footer lists all 16 too');
        await menu.locator(`a[hreflang="${target.lang}"]`).click();
        const query = target.key === 'en' && !route ? '?lang=en' : '';
        await page.waitForURL((url) => url.href === `${base}${target.path}${route}${query}${hash}`);
        assert.equal(await page.getAttribute('html', 'lang'), target.lang);
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
    // Escape and a click elsewhere close the menu; Escape gives focus back to it.
    const { context, page } = await open(locale.path);
    const menu = page.locator('header [data-lang-menu]');
    await menu.locator('summary').click();
    await page.keyboard.press('Escape');
    assert.equal(await menu.evaluate((d) => d.open), false, 'Escape closes');
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY');
    await menu.locator('summary').click();
    await page.locator('h1').click();
    assert.equal(await menu.evaluate((d) => d.open), false, 'a click elsewhere closes');
    await context.close();
  });

  await check(`${locale.lang}: details page, metadata and checksum copy`, async () => {
    const path = `${locale.path}details/`;
    const { context, page, errors } = await open(path);
    assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), SITE + path);
    const alternates = await page.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${e.href}`));
    assert.deepEqual(alternates.sort(), alternatesFor('details/'));
    assert.ok((await page.locator('h1').innerText()).includes(RELEASE.version));
    assert.ok((await page.locator('.specs').innerText()).includes(locale.ui), 'says the app interface is Simplified Chinese');
    const downloads = await page.$$eval('a[data-download]', (els) => els.map((e) => e.href));
    assert.deepEqual(downloads, [RELEASE.url, RELEASE.url]);
    assert.equal((await page.locator('#sha256').innerText()).trim(), RELEASE.sha256);
    assert.equal(await page.locator('section[aria-labelledby="install"] .steps li').count(), 3);
    assert.ok((await page.locator('main').innerText()).includes(RELEASE.fileName));
    assert.equal(await page.locator(`a[href="${RELEASE.checksumsUrl}"]`).count(), 1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
    assert.deepEqual(errors, []);
    await context.close();

    const origin = new URL(base).origin;
    const granted = await open(path, { permissions: ['clipboard-read', 'clipboard-write'] });
    await granted.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const button = granted.page.locator('button[data-copy="#sha256"]');
    await button.click();
    assert.equal(await granted.page.evaluate(() => navigator.clipboard.readText()), RELEASE.sha256);
    assert.equal((await button.innerText()).trim(), await button.getAttribute('data-copied'));
    await granted.context.close();

    const denied = await open(path, { viewport: { width: 320, height: 640 } });
    const narrow = await denied.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(narrow <= 0, `horizontal overflow at 320px: ${narrow}px`);
    await denied.page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });
    });
    const fallback = denied.page.locator('button[data-copy="#sha256"]');
    await fallback.click();
    assert.equal(await denied.page.evaluate(() => window.getSelection().toString().trim()), RELEASE.sha256);
    assert.equal((await fallback.innerText()).trim(), await fallback.getAttribute('data-fallback'));
    if (SHOTS) {
      await denied.page.setViewportSize({ width: 390, height: 844 });
      await denied.page.screenshot({ path: join(SHOTS, `${locale.key}-details-mobile.png`), fullPage: true });
    }
    await denied.context.close();
  });

  await check(`${locale.lang}: under the panel, the skill and a request to copy`, async () => {
    const origin = new URL(base).origin;
    const { context, page, errors } = await open(locale.path, { permissions: CLIPBOARD });
    await context.grantPermissions(CLIPBOARD, { origin });
    const block = page.locator('.panel #agent-setup');
    await block.scrollIntoViewIfNeeded();
    assert.ok(await block.isVisible(), 'one short message under the panel');
    assert.equal(await page.locator('[role="img"] #agent-setup, [role="img"] #agent-request').count(), 0, 'outside the panel illustration');
    assert.equal((await page.locator('#agent-request').innerText()).trim(), locale.request);
    const links = await block.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    assert.deepEqual(links, [SKILL_URL, `${new URL(base).pathname}${locale.path}details/#agent-setup`]);
    // The keyboard reaches the button; Enter copies the request exactly as shown and says so.
    const button = block.locator('button[data-copy="#agent-request"]');
    assert.ok((await button.getAttribute('aria-label'))?.length > 3, 'a descriptive name');
    await button.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const b = document.querySelector('[data-copy="#agent-request"]');
      return b.textContent.trim() === b.dataset.copied;
    });
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), locale.request);
    assert.equal((await block.locator('[data-copy-status]').textContent()).trim(), await button.getAttribute('data-copied'));
    // A second copy works the same.
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await button.click();
    let copied = '';
    for (let i = 0; i < 30 && copied !== locale.request; i++) {
      await page.waitForTimeout(100);
      copied = await page.evaluate(() => navigator.clipboard.readText());
    }
    assert.equal(copied, locale.request, 'copies again');
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      await block.screenshot({ path: join(SHOTS, `${locale.key}-desktop-agent.png`) });
    }
    assert.deepEqual(errors, []);
    await context.close();

    // Phones: the request wraps inside its box and nothing leaves the screen.
    for (const width of [320, 390]) {
      const phone = await open(locale.path, { viewport: { width, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
      const area = phone.page.locator('.panel #agent-setup');
      await area.scrollIntoViewIfNeeded();
      const m = await area.evaluate((el) => {
        const box = el.querySelector('.copy-text').getBoundingClientRect();
        const button = el.querySelector('button').getBoundingClientRect();
        const text = el.querySelector('#agent-request');
        return {
          left: Math.min(box.left, button.left),
          right: Math.max(box.right, button.right),
          room: document.documentElement.clientWidth,
          text: text.scrollWidth - text.clientWidth,
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      assert.ok(m.left >= 0 && m.right <= m.room, `@${width}: the request box leaves the screen (${Math.round(m.left)}–${Math.round(m.right)})`);
      assert.ok(m.text <= 0 && m.page <= 0, `@${width}: overflow ${m.text}/${m.page}px`);
      if (SHOTS && width === 390) await area.screenshot({ path: join(SHOTS, `${locale.key}-mobile-agent.png`) });
      await phone.context.close();
    }

    // Where the clipboard is refused, the request is selected for ⌘C instead.
    const denied = await open(locale.path);
    await denied.page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });
    });
    const fallback = denied.page.locator('button[data-copy="#agent-request"]');
    await fallback.scrollIntoViewIfNeeded();
    await fallback.click();
    assert.equal(await denied.page.evaluate(() => window.getSelection().toString().trim()), locale.request);
    assert.equal((await fallback.innerText()).trim(), await fallback.getAttribute('data-fallback'));
    await denied.context.close();
  });

  await check(`${locale.lang}: details explain how to install the skill, and both copy buttons work`, async () => {
    const origin = new URL(base).origin;
    const { context, page, errors } = await open(`${locale.path}details/`, { permissions: CLIPBOARD });
    await context.grantPermissions(CLIPBOARD, { origin });
    const section = page.locator('#agent-setup');
    assert.equal(await section.evaluate((el) => el.previousElementSibling?.getAttribute('aria-labelledby')), 'install', 'right after the install steps');
    const text = await section.innerText();
    for (const words of ['$CODEX_HOME/skills', '~/.codex/skills', 'SKILL.md', 'Codex']) assert.ok(text.includes(words), `mentions ${words}`);
    assert.equal(await section.locator(`a[href="${SKILL_URL}"]`).count(), 1, 'links the skill folder');
    assert.equal((await section.locator('#agent-request').innerText()).trim(), locale.request);
    // Each button copies its own text, one after the other.
    await section.locator('button[data-copy="#agent-request"]').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), locale.request);
    await page.locator('button[data-copy="#sha256"]').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), RELEASE.sha256);
    assert.deepEqual(errors, []);
    await context.close();
    // The language menu keeps the reader at this section.
    const target = SITE_LOCALES.find((l) => l.key !== locale.key);
    const there = await open(`${locale.path}details/#agent-setup`);
    await there.page.locator('header [data-lang-menu] summary').click();
    await there.page.locator(`header [data-lang-menu] a[hreflang="${target.lang}"]`).click();
    await there.page.waitForURL((url) => url.href === `${base}${target.path}details/#agent-setup`);
    await there.context.close();
  });

  await check(`${locale.lang}: without JavaScript the request still reads, with no dead copy button`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false, locale: 'en-US' });
    const page = await context.newPage();
    for (const route of ['', 'details/']) {
      await page.goto(`${base}${locale.path}${route}`, { waitUntil: 'load' });
      const request = page.locator('#agent-request');
      assert.ok(await request.isVisible(), `${route || 'home'}: the request is shown`);
      assert.equal((await request.innerText()).trim(), locale.request);
      const shown = await page.locator('button[data-copy]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length);
      assert.equal(shown, 0, `${route || 'home'}: copy buttons wait for JavaScript`);
      assert.ok(await page.locator(`a[href="${SKILL_URL}"]`).first().isVisible(), 'the skill link');
    }
    await context.close();
  });

  await check(`${locale.lang}: without JavaScript the story and film still read`, async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false, locale: 'en-US' });
    const page = await context.newPage();
    await page.goto(base + locale.path, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('[data-film] video').evaluate((v) => v.hasAttribute('controls')), true, 'native controls');
    assert.equal(await page.locator('[data-film] video').evaluate((v) => v.muted || v.hasAttribute('muted')), false, 'started by hand, it plays with its sound');
    assert.equal(await page.locator('[data-film] .controls button:visible').count(), 0, 'no buttons without their script');
    assert.ok((await page.locator('[data-film] figcaption').innerText()).startsWith(locale.narrationNote + locale.caption), 'the narration, then the caption');
    assert.equal(await page.locator('[data-film] video track').count(), 0, 'no subtitle tracks over the full-size film');
    for (const act of await page.locator('[data-act]').all()) assert.ok(await act.isVisible(), 'every act is shown');
    assert.ok(await page.locator('.story .still img').isVisible(), 'a still stands in for the scene');
    assert.ok(await page.locator('a[data-download="finale"]').isVisible());
    await context.close();
  });
}

// All 16 website languages: every page in the language, its film and subtitles, its downloads.
for (const locale of SITE_LOCALES) {
  await check(`${locale.lang}: home, details and watch in the language (${locale.dir}), with metadata and links to the same page in each language`, async () => {
    for (const route of ROUTES) {
      const { context, page, errors } = await open(`${locale.path}${route}`, { reducedMotion: 'reduce' });
      assert.equal(await page.getAttribute('html', 'lang'), locale.lang);
      assert.equal(await page.getAttribute('html', 'dir'), locale.dir);
      assert.match(await page.title(), /yomado/);
      assert.equal(await page.locator('h1').count(), 1);
      if (!route) assert.match(await page.locator('h1').innerText(), locale.title);
      assert.ok((await page.getAttribute('meta[name=description]', 'content')).length > 40, 'description');
      assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), `${SITE}${locale.path}${route}`);
      const alternates = await page.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${e.href}`));
      assert.deepEqual(alternates.sort(), alternatesFor(route), 'hreflang for all 16 and x-default');
      assert.equal(await page.getAttribute('meta[property="og:locale"]', 'content'), locale.og);
      assert.equal(await page.getAttribute('meta[property="og:image"]', 'content'), `${SITE}og/${locale.key}.png`);
      assert.equal((await page.request.get(`${base}og/${locale.key}.png`)).status(), 200, 'its Open Graph card');
      assert.ok((await page.getAttribute('meta[property="og:image:alt"]', 'content')).length > 5, 'og:image:alt');
      assert.equal(JSON.parse(await page.locator('script[type="application/ld+json"]').innerText()).softwareVersion, RELEASE.version);
      // The menu and the footer lead to this same page in every language (the English home with ?lang=en).
      for (const where of ['header [data-lang-menu]', 'footer']) {
        const links = await page.$$eval(`${where} a[data-lang-switch]`, (els) => els.map((e) => [e.getAttribute('hreflang'), new URL(e.href).pathname + new URL(e.href).search]));
        const expected = SITE_LOCALES.map((l) => [l.lang, `${new URL(base).pathname}${l.path}${route}${l.key === 'en' && !route ? '?lang=en' : ''}`]);
        assert.deepEqual(links, expected, `${where} keeps the page`);
      }
      assert.ok((await page.locator('header [data-lang-menu] summary').innerText()).includes(locale.short), 'the bar names the language');
      for (const href of await page.$$eval('a[data-download]', (els) => els.map((e) => e.href))) assert.equal(href, RELEASE.url);
      // The release is what the configuration says it is: no page calls a stable release a pre-release.
      const [status, other] = RELEASE.prerelease ? [locale.prerelease, locale.stable] : [locale.stable, locale.prerelease];
      assert.ok(!(await page.content()).includes(other), `never says "${other}"`);
      if (route === 'details/') {
        const version = await page.locator('.specs div').first().innerText();
        for (const fact of [RELEASE.version, RELEASE.build, status]) assert.ok(version.includes(fact), `the version line says ${fact}: ${version}`);
        assert.equal((await page.locator('#sha256').innerText()).trim(), RELEASE.sha256, 'the checksum');
        assert.equal(await page.locator(`.details a[href="${SKILL_URL}"]`).count() >= 1, true, 'the skill');
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  await check(`${locale.lang}: no overflow from 1440 to 320 px, and the download and film in the first screen`, async () => {
    for (const [route, viewports] of [
      ['', [VIEWPORTS[0], VIEWPORTS[3], VIEWPORTS[4]]],
      ['watch/', [VIEWPORTS[3], VIEWPORTS[4]]],
      ['details/', [VIEWPORTS[4]]],
    ]) {
      for (const viewport of viewports) {
        const { context, page, errors } = await open(`${locale.path}${route}`, { viewport, reducedMotion: 'reduce' });
        await loadAllImages(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `${route || 'home'} @${viewport.width}: horizontal overflow ${overflow}px`);
        if (!route) {
          const at = await page.locator('a[data-download="hero"]').boundingBox();
          assert.ok(at.y + at.height <= viewport.height, `@${viewport.width}: hero download at ${Math.round(at.y)}px`);
          assert.ok((await box(page, '[data-film] video')).y < viewport.height, `@${viewport.width}: the film starts in the first screen`);
        }
        if (route === 'watch/') {
          // The downloads: one per line on phones, inside the screen, big enough to tap.
          for (const file of await page.$$eval('.file-list a', (els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
            assert.ok(file.left >= 0 && file.right <= viewport.width && file.height >= 44, `@${viewport.width}: a download button ${JSON.stringify(file)}`);
          }
        }
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  });

  await check(`${locale.lang}: the hero plays the ${locale.visual} film muted with ${locale.tag} subtitles under it, and its narration when asked`, async () => {
    const { context, page, errors } = await open(locale.path);
    const video = page.locator('[data-film] video');
    assert.equal(await page.locator('[data-film-cc] select').inputValue(), locale.tag);
    assert.match(await video.evaluate((v) => v.poster), new RegExp(`/film-${locale.visual}-wide-poster\\.webp$`));
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1.5, null, { timeout: 20000 });
    assert.match(await video.evaluate((v) => v.currentSrc), filmSrc(locale.visual, 'wide'));
    assert.equal(await video.evaluate((v) => v.muted), true, 'starts muted');
    assert.ok((await page.locator('[data-film] figcaption').innerText()).startsWith(locale.narrationNote), 'names the narration that plays');
    await page.waitForFunction(() => document.querySelector('[data-film-subtitle]').textContent.trim().length > 0, null, { timeout: 20000 });
    const line = await page.evaluate(() => {
      const s = document.querySelector('[data-film-subtitle]');
      const f = document.querySelector('[data-film] .frame').getBoundingClientRect();
      return { text: s.textContent, lang: s.lang, dir: s.dir, under: s.getBoundingClientRect().top >= f.bottom - 0.5, t: document.querySelector('[data-film] video').currentTime };
    });
    assert.deepEqual([line.lang, line.dir, line.under], [locale.tag, locale.dir, true]);
    assert.ok([cueAt(locale.tag, line.t - 0.25), cueAt(locale.tag, line.t), cueAt(locale.tag, line.t + 0.25)].includes(line.text), `"${line.text}" at ${line.t.toFixed(2)} s`);
    // The sound button says what it does, its visible text within its name; on, the narration is heard.
    const sound = page.locator('[data-film-sound]');
    const name = (await sound.getAttribute('aria-label')).toLocaleLowerCase(locale.lang);
    const text = (await sound.innerText()).trim().toLocaleLowerCase(locale.lang);
    assert.ok(text && name.includes(text), `"${text}" in "${name}"`);
    await sound.click();
    await page.waitForFunction(() => !document.querySelector('[data-film] video').muted && !document.querySelector('[data-film] video').paused, null, { timeout: 10000 });
    assert.ok(await audioDecoded(page, '[data-film] video'), 'its narration is decoded');
    const controls = await page.evaluate(() => {
      const f = document.querySelector('[data-film] .frame').getBoundingClientRect();
      return [...document.querySelectorAll('[data-film] .controls > :not([hidden])')].every((b) => {
        const r = b.getBoundingClientRect();
        return r.left >= f.left && r.right <= f.right;
      });
    });
    assert.ok(controls, 'the buttons sit inside the frame');
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check(`${locale.lang}: the watch page plays the ${locale.visual} band master with sound and ${locale.tag} subtitles, and offers its MP4s as downloads`, async () => {
    const { context, page, errors } = await open(`${locale.path}watch/`);
    const video = page.locator('[data-watch-video]');
    assert.match(await video.evaluate((v) => v.poster), new RegExp(`/film-${locale.visual}-wide-band-poster-${CV}\\.webp$`));
    assert.equal(await page.locator('[data-watch-cc] select').inputValue(), locale.tag);
    assert.equal(await video.evaluate((v) => getComputedStyle(v).direction), 'ltr', 'the timeline runs left to right');
    await video.click();
    await page.waitForTimeout(600);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 0.5, null, { timeout: 15000 });
    assert.match(await video.evaluate((v) => v.currentSrc), bandSrc(locale.visual, 'wide'));
    assert.deepEqual(await video.evaluate((v) => [...v.textTracks].filter((t) => t.mode === 'showing').map((t) => t.language)), [locale.tag]);
    assert.deepEqual(await video.evaluate((v) => [v.muted, v.volume > 0]), [false, true], 'with its sound');
    assert.ok(await audioDecoded(page, '[data-watch-video]'), 'its audio is decoded');
    assert.ok((await page.locator('.player figcaption').innerText()).startsWith(locale.narrationNote), 'names the narration');
    assert.ok((await page.locator('[data-watch-files-label]').innerText()).includes(captionIndex.locales[locale.tag].name), 'the downloads say their subtitles');
    for (const layout of ['wide', 'tall']) {
      const link = page.locator(`[data-mp4="${layout}"]`);
      assert.equal(await link.getAttribute('href'), downloadPath(`captioned/yomado-film-${locale.tag}-${layout}-${CV}.mp4`));
      assert.equal(await link.getAttribute('download'), '');
      assert.match(await link.innerText(), layout === 'wide' ? /1920 × 1080/ : /1080 × 1350/);
      await assertDownload(page, await link.getAttribute('href'), `yomado-film-${locale.tag}-${layout}-${CV}.mp4`, 'video/mp4');
    }
    assert.equal(await page.getAttribute('[data-srt]', 'href'), downloadPath(`captions/yomado-film-${locale.tag}-${CV}.srt`));
    await assertDownload(page, await page.getAttribute('[data-srt]', 'href'), `yomado-film-${locale.tag}-${CV}.srt`, 'application/x-subrip');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

await check('subtitles of the other narration bring its film where it was: zh-CN, fr, zh-TW, then seek and replay', async () => {
  const { context, page, errors } = await open('zh-cn/');
  const video = page.locator('[data-film] video');
  const select = page.locator('[data-film-cc] select');
  const film = () => video.evaluate((v) => ({ src: v.currentSrc, t: v.currentTime, paused: v.paused, muted: v.muted }));
  const srcIs = (re) => page.waitForFunction((re) => new RegExp(re).test(document.querySelector('[data-film] video').currentSrc), re.source, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1, null, { timeout: 20000 });
  assert.equal(await select.inputValue(), 'zh-CN');
  assert.match((await film()).src, filmSrc('zh-cn', 'wide'));
  // Sound on, then French: the English film at the same moment, still playing, still with sound.
  await page.locator('[data-film-sound]').click();
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-film] video');
    return !v.muted && v.currentTime > 2.5;
  }, null, { timeout: 15000 });
  const before = await film();
  await select.selectOption('fr');
  await srcIs(filmSrc('en', 'wide'));
  await page.waitForFunction(() => !document.querySelector('[data-film] video').paused && document.querySelector('[data-film] video').currentTime > 0, null, { timeout: 15000 });
  const fr = await film();
  assert.ok(Math.abs(fr.t - before.t) < 1.5, `kept its place: ${before.t.toFixed(2)} → ${fr.t.toFixed(2)} s`);
  assert.equal(fr.muted, false, 'kept its sound');
  assert.equal(await page.locator('[data-film-narration]').textContent(), '英文旁白。');
  assert.equal(await page.locator('[data-film-subtitle]').getAttribute('lang'), 'fr');
  // Paused, then Traditional Chinese: the Chinese film, still paused at the same moment.
  await page.locator('[data-film-toggle]').click();
  await page.waitForFunction(() => document.querySelector('[data-film] video').paused);
  const paused = await film();
  await select.selectOption('zh-TW');
  await srcIs(filmSrc('zh-cn', 'wide'));
  await page.waitForFunction((t) => Math.abs(document.querySelector('[data-film] video').currentTime - t) < 0.3, paused.t, { timeout: 15000 });
  await page.waitForTimeout(500);
  const tw = await film();
  assert.ok(tw.paused, 'still paused');
  assert.equal(tw.muted, false, 'sound as it was');
  assert.equal(await page.locator('[data-film-narration]').textContent(), '中文旁白。');
  // Seek into GrokBot's cue; play to the end and replay.
  await video.evaluate((v) => (v.currentTime = 45));
  await page.waitForFunction((t) => document.querySelector('[data-film-subtitle]').textContent === t, cueAt('zh-TW', 45), { timeout: 10000 });
  await playFrom(video, -0.3);
  await page.waitForFunction(() => document.querySelector('[data-film] video').ended, null, { timeout: 10000 });
  await page.locator('[data-film-toggle]').click();
  await page.waitForFunction((t) => document.querySelector('[data-film-subtitle]').textContent === t, cueAt('zh-TW', 1.5), { timeout: 15000 });
  assert.ok((await film()).t < 4, 'from the beginning');
  // Kept for the next visit.
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'zh-TW');
  assert.deepEqual(errors, []);
  await context.close();
});

await check('a film switch still loading never brings the film back by itself after a pause, a hidden tab or leaving the view', async () => {
  for (const interrupt of ['pause', 'hidden', 'scroll']) {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1, null, { timeout: 20000 });
    await page.locator('[data-film-sound]').click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return !v.muted && v.currentTime > 2.5;
    }, null, { timeout: 15000 });
    await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/);
    const before = await video.evaluate((v) => v.currentTime);
    await page.locator('[data-film-cc] select').selectOption('fr');
    if (interrupt === 'pause') await page.locator('[data-film-toggle]').click();
    if (interrupt === 'hidden') await setTabHidden(page, true);
    if (interrupt === 'scroll') await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    // The new file arrives only after the interruption.
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return /film-en-wide-v2/.test(v.currentSrc) && v.readyState >= 1;
    }, null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    const after = await video.evaluate((v) => ({ paused: v.paused, t: v.currentTime, muted: v.muted }));
    assert.equal(after.paused, true, `${interrupt}: stays paused`);
    assert.ok(Math.abs(after.t - before) < 1, `${interrupt}: kept its place (${before.toFixed(2)} → ${after.t.toFixed(2)} s)`);
    assert.equal(after.muted, false, `${interrupt}: the sound choice stands`);
    assert.equal(await page.locator('[data-film-toggle]').getAttribute('data-state'), 'paused');
    // Coming back doesn't start it either: a film with its sound waits for the play button.
    if (interrupt === 'hidden') await setTabHidden(page, false);
    if (interrupt === 'scroll') await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(1200);
    assert.equal(await video.evaluate((v) => v.paused), true, `${interrupt}: no sound by itself on return`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check('overlapping film switches keep the first place; sound turned on while one loads starts the narration over', async () => {
  {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1, null, { timeout: 20000 });
    await page.locator('[data-film-sound]').click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return !v.muted && v.currentTime > 3;
    }, null, { timeout: 15000 });
    await slowFilm(page, /film-(en|zh-cn)-(wide|tall)-v2\.(mp4|webm)/, 1200);
    const before = await video.evaluate((v) => v.currentTime);
    const select = page.locator('[data-film-cc] select');
    await select.selectOption('fr');
    await page.waitForTimeout(250);
    await select.selectOption('zh-TW');
    await page.waitForTimeout(250);
    await select.selectOption('fr');
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return /film-en-wide-v2/.test(v.currentSrc) && !v.paused && v.readyState >= 2;
    }, null, { timeout: 20000 });
    const t1 = await video.evaluate((v) => v.currentTime);
    assert.ok(Math.abs(t1 - before) < 2, `kept the first place: ${before.toFixed(2)} → ${t1.toFixed(2)} s`);
    assert.equal(await video.evaluate((v) => v.muted), false, 'sound as it was');
    // Nothing late from the replaced switches moves it back.
    await page.waitForTimeout(2500);
    const t2 = await video.evaluate((v) => v.currentTime);
    assert.ok(t2 > t1 + 1.5, `plays on from there: ${t1.toFixed(2)} → ${t2.toFixed(2)} s`);
    assert.equal(await page.locator('[data-film-subtitle]').getAttribute('lang'), 'fr');
    assert.deepEqual(errors, []);
    await context.close();
  }
  {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 3, null, { timeout: 20000 });
    await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/);
    await page.locator('[data-film-cc] select').selectOption('fr');
    await page.locator('[data-film-sound]').click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-film] video');
      return /film-en-wide-v2/.test(v.currentSrc) && !v.paused && v.readyState >= 2;
    }, null, { timeout: 20000 });
    const after = await video.evaluate((v) => ({ t: v.currentTime, muted: v.muted }));
    assert.ok(after.t < 2.5, `the narration from the beginning (${after.t.toFixed(2)} s)`);
    assert.equal(after.muted, false);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check('on the watch page a seek made while a film loads wins, and a hidden tab keeps it paused', async () => {
  for (const interrupt of ['seek', 'hidden']) {
    const { context, page, errors } = await open('watch/');
    const video = page.locator('[data-watch-video]');
    await video.click();
    await page.waitForTimeout(500);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 2, null, { timeout: 15000 });
    await slowFilm(page, new RegExp(`film-zh-cn-(wide|tall)-band-${CV}\\.(mp4|webm)`));
    const before = await video.evaluate((v) => v.currentTime);
    await page.locator('[data-watch-cc] select').selectOption('zh-TW');
    await page.waitForTimeout(200);
    if (interrupt === 'seek') await video.evaluate((v) => (v.currentTime = 50));
    if (interrupt === 'hidden') await setTabHidden(page, true);
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-watch-video]');
      return /film-zh-cn-wide-band/.test(v.currentSrc) && v.readyState >= 1;
    }, null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    const after = await video.evaluate((v) => ({ t: v.currentTime, paused: v.paused }));
    if (interrupt === 'seek') {
      assert.ok(after.t > 49.5, `the seek wins (${after.t.toFixed(2)} s)`);
      assert.equal(after.paused, false, 'and it plays on from there');
    } else {
      assert.equal(after.paused, true, 'no playing in a hidden tab');
      assert.ok(Math.abs(after.t - before) < 1, `kept its place (${before.toFixed(2)} → ${after.t.toFixed(2)} s)`);
    }
    assert.equal(await video.evaluate((v) => [...v.textTracks].find((t) => t.mode === 'showing')?.language), 'zh-TW');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** The watch page's film once the switch to a film (by its source) has its metadata. */
const watchLanded = (page, re) =>
  page.waitForFunction(
    (re) => {
      const v = document.querySelector('[data-watch-video]');
      return new RegExp(re).test(v.currentSrc) && v.readyState >= 1;
    },
    re.source,
    { timeout: 20000 },
  );
const watchState = (page) =>
  page.locator('[data-watch-video]').evaluate((v) => ({ t: v.currentTime, paused: v.paused, muted: v.muted, rate: v.playbackRate, ready: v.readyState }));
/** The watch page with its film's metadata, paused at a moment. */
async function watchAt(path, at) {
  const opened = await open(path);
  const { page } = opened;
  await page.waitForFunction(() => document.querySelector('[data-watch-video]').readyState >= 1, null, { timeout: 15000 });
  await page.locator('[data-watch-video]').evaluate((v, at) => (v.currentTime = at), at);
  await page.waitForFunction((at) => {
    const v = document.querySelector('[data-watch-video]');
    return !v.seeking && Math.abs(v.currentTime - at) < 0.1;
  }, at, { timeout: 15000 });
  return opened;
}
const slowBands = (page) => slowFilm(page, new RegExp(`/media/film-[a-z-]+-(wide|tall)-band-${CV}\\.(mp4|webm)$`), 1100);

await check('on the watch page a seek made while a film loads stands, to the start too, through another switch and a pause', async () => {
  // Paused at 22 s, Chinese chosen, and a seek while its film loads: the seek stands, still paused.
  for (const to of [0, 37, 50]) {
    const { context, page, errors } = await watchAt('watch/?cc=en', 22);
    const video = page.locator('[data-watch-video]');
    await slowBands(page);
    await page.locator('[data-watch-cc] select').selectOption('zh-CN');
    await page.waitForTimeout(120);
    assert.equal(await video.evaluate((v) => v.readyState), 0, `${to}: the Chinese film is still loading`);
    await video.evaluate((v, to) => (v.currentTime = to), to);
    await watchLanded(page, bandSrc('zh-cn', 'wide'));
    await page.waitForTimeout(600);
    const after = await watchState(page);
    assert.ok(Math.abs(after.t - to) < 0.3, `the seek to ${to} s stands (${after.t.toFixed(2)} s)`);
    assert.equal(after.paused, true, `${to}: still paused`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Playing at 22 s: Chinese, a seek to the start while it loads, then French before it lands: the
  // English film from the start, playing.
  {
    const { context, page, errors } = await watchAt('watch/?cc=en', 22);
    const video = page.locator('[data-watch-video]');
    await video.click();
    await page.waitForTimeout(500);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 22.3, null, { timeout: 15000 });
    await slowBands(page);
    const select = page.locator('[data-watch-cc] select');
    await select.selectOption('zh-CN');
    await page.waitForTimeout(120);
    await video.evaluate((v) => (v.currentTime = 0));
    await select.selectOption('fr');
    await watchLanded(page, bandSrc('en', 'wide'));
    await page.waitForFunction(() => !document.querySelector('[data-watch-video]').paused, null, { timeout: 10000 });
    const after = await watchState(page);
    assert.ok(after.t < 2, `from the start (${after.t.toFixed(2)} s)`);
    assert.deepEqual(await video.evaluate((v) => [...v.textTracks].filter((t) => t.mode === 'showing').map((t) => t.language)), ['fr']);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Playing at 22 s: Chinese, then a seek to 37 s and a pause on the video while it loads: paused at 37 s.
  {
    const { context, page, errors } = await watchAt('watch/?cc=en', 22);
    const video = page.locator('[data-watch-video]');
    await video.click();
    await page.waitForTimeout(500);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 22.3, null, { timeout: 15000 });
    await slowBands(page);
    await page.locator('[data-watch-cc] select').selectOption('zh-CN');
    await page.waitForTimeout(120);
    await video.evaluate((el) => {
      const v = /** @type {HTMLVideoElement} */ (el);
      v.currentTime = 37;
      v.play().catch(() => {});
      v.pause();
    });
    await watchLanded(page, bandSrc('zh-cn', 'wide'));
    await page.waitForTimeout(1200);
    const after = await watchState(page);
    assert.ok(Math.abs(after.t - 37) < 0.3, `at the seek (${after.t.toFixed(2)} s)`);
    assert.equal(after.paused, true, 'the pause stands');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check('on the watch page the speed stays when another film loads, and a speed chosen meanwhile wins', async () => {
  const { context, page, errors } = await watchAt('watch/?cc=en', 18);
  const video = page.locator('[data-watch-video]');
  await video.evaluate((v) => {
    v.muted = true;
    v.playbackRate = 1.5;
  });
  await page.locator('[data-watch-cc] select').selectOption('zh-CN');
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-watch-video]');
    return /film-zh-cn-wide-band/.test(v.currentSrc) && v.readyState >= 2;
  }, null, { timeout: 20000 });
  const zh = await watchState(page);
  assert.ok(Math.abs(zh.t - 18) < 0.3, `kept its place (${zh.t.toFixed(2)} s)`);
  assert.deepEqual([zh.paused, zh.muted, zh.rate], [true, true, 1.5], 'paused, muted, at 1.5×');
  // A speed chosen while the next film loads is the newer choice.
  await slowBands(page);
  await page.locator('[data-watch-cc] select').selectOption('fr');
  await page.waitForTimeout(120);
  await video.evaluate((v) => (v.playbackRate = 2));
  await watchLanded(page, bandSrc('en', 'wide'));
  await page.waitForTimeout(600);
  const fr = await watchState(page);
  assert.ok(Math.abs(fr.t - 18) < 0.3, `kept its place (${fr.t.toFixed(2)} s)`);
  assert.deepEqual([fr.paused, fr.muted, fr.rate], [true, true, 2], 'paused, muted, at 2×');
  // And plays at that speed.
  await playFrom(video);
  await page.waitForTimeout(500);
  assert.equal(await video.evaluate((v) => v.playbackRate), 2);
  assert.deepEqual(errors, []);
  await context.close();
});

await check('switches overlapping other choices while loading: a paused start, the same film or off, a new mute, the native menu', async () => {
  const waitLanded = (page, sel, re) =>
    page.waitForFunction(
      ([sel, re]) => {
        const v = document.querySelector(sel);
        return new RegExp(re).test(v.currentSrc) && v.readyState >= 1;
      },
      [sel, re],
      { timeout: 20000 },
    );
  // Paused at a moment, then zh-CN, fr and zh-TW in a row: only Traditional Chinese lands, paused there.
  {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1.5, null, { timeout: 20000 });
    await page.locator('[data-film-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-film] video').paused);
    const before = await video.evaluate((v) => v.currentTime);
    await slowFilm(page, /film-(en|zh-cn)-(wide|tall)-v2\.(mp4|webm)/, 1200);
    await page.locator('[data-film-cc] select').selectOption('fr');
    await page.waitForTimeout(150);
    await page.locator('[data-film-cc] select').selectOption('zh-TW');
    await waitLanded(page, '[data-film] video', 'film-zh-cn-wide-v2');
    await page.waitForTimeout(1600);
    const after = await video.evaluate((v) => ({ paused: v.paused, t: v.currentTime }));
    assert.equal(after.paused, true, 'still paused');
    assert.ok(Math.abs(after.t - before) < 0.5, `kept its place (${before.toFixed(2)} → ${after.t.toFixed(2)} s)`);
    assert.deepEqual(await savedCaption(page), { site: 'zh-cn', cc: 'zh-TW' });
    assert.equal(await page.locator('[data-film-narration]').textContent(), '中文旁白。');
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Hero: French loading, then German (the same film), then off: off stands, on the English film, playing on.
  {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 2, null, { timeout: 20000 });
    await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/, 1500);
    const select = page.locator('[data-film-cc] select');
    await select.selectOption('fr');
    await select.selectOption('de');
    await select.selectOption('off');
    await waitLanded(page, '[data-film] video', 'film-en-wide-v2');
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('[data-film-subtitle]').isVisible(), false, 'off stands');
    assert.deepEqual(await savedCaption(page), { site: 'zh-cn', cc: 'off' });
    assert.equal(await page.locator('[data-film-narration]').textContent(), '英文旁白。');
    assert.equal(await video.evaluate((v) => v.paused), false, 'the muted film plays on');
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Hero: a mute made while a switch loads stays, after it lands and after the tab comes back.
  {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 1, null, { timeout: 20000 });
    await page.locator('[data-film-sound]').click();
    await page.waitForFunction(() => !document.querySelector('[data-film] video').muted && document.querySelector('[data-film] video').currentTime > 2, null, { timeout: 15000 });
    await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/, 1500);
    await page.locator('[data-film-cc] select').selectOption('fr');
    await page.locator('[data-film-sound]').click();
    await waitLanded(page, '[data-film] video', 'film-en-wide-v2');
    await page.waitForTimeout(1200);
    assert.equal(await video.evaluate((v) => v.muted), true, 'muted after it lands');
    await setTabHidden(page, true);
    await setTabHidden(page, false);
    await page.waitForTimeout(800);
    assert.equal(await video.evaluate((v) => v.muted), true, 'muted after the tab comes back');
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Hero: a muted film that leaves the view or the tab and comes back while a switch loads starts
  // by itself when it lands, as a muted film in view does, from where it was.
  for (const interrupt of ['scroll', 'hidden']) {
    const { context, page, errors } = await open('zh-cn/');
    const video = page.locator('[data-film] video');
    await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 2, null, { timeout: 20000 });
    await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/, 1500);
    const before = await video.evaluate((v) => v.currentTime);
    await page.locator('[data-film-cc] select').selectOption('fr');
    if (interrupt === 'scroll') await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    else await setTabHidden(page, true);
    await page.waitForTimeout(300);
    if (interrupt === 'scroll') await page.evaluate(() => scrollTo(0, 0));
    else await setTabHidden(page, false);
    await waitLanded(page, '[data-film] video', 'film-en-wide-v2');
    await page.waitForFunction(() => !document.querySelector('[data-film] video').paused, null, { timeout: 5000 });
    const after = await video.evaluate((v) => ({ t: v.currentTime, muted: v.muted }));
    assert.equal(after.muted, true, `${interrupt}: still muted`);
    assert.ok(Math.abs(after.t - before) < 1.5, `${interrupt}: from where it was (${before.toFixed(2)} → ${after.t.toFixed(2)} s)`);
    assert.equal(await page.locator('[data-film-toggle]').getAttribute('data-state'), 'playing');
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Watch: a pending Chinese film, then zh-CN (the same film), then off: the full-size Chinese film,
  // no track, downloads without subtitles; and a play and pause on the video while it loads.
  {
    const { context, page, errors } = await open('watch/');
    const video = page.locator('[data-watch-video]');
    await video.click();
    await page.waitForTimeout(500);
    if (await video.evaluate((v) => v.paused)) await playFrom(video);
    await page.waitForFunction(() => document.querySelector('[data-watch-video]').currentTime > 2, null, { timeout: 15000 });
    await slowFilm(page, /film-zh-cn-(wide|tall)-[^/]*\.(mp4|webm)$/, 1500);
    const select = page.locator('[data-watch-cc] select');
    await select.selectOption('zh-TW');
    await select.selectOption('zh-CN');
    await select.selectOption('off');
    await waitLanded(page, '[data-watch-video]', `film-zh-cn-wide-${V}`);
    await page.waitForTimeout(800);
    assert.ok((await video.evaluate((v) => [...v.textTracks].map((t) => t.mode))).every((m) => m !== 'showing'), 'no track shown');
    assert.match(await page.getAttribute('[data-mp4="wide"]', 'href'), new RegExp(`film-zh-cn-wide-${V}\\.mp4\\?download=1$`));
    assert.equal(await page.locator('[data-srt]').isVisible(), false);
    assert.equal(await page.locator('[data-watch-narration]').textContent(), 'Chinese narration.');
    // Play and pause on the video while the next one loads: the pause stands.
    await slowFilm(page, new RegExp(`film-zh-cn-(wide|tall)-band-${CV}\\.(mp4|webm)$`), 1500);
    const before = await video.evaluate((v) => v.currentTime);
    await select.selectOption('zh-CN');
    await video.evaluate((el) => {
      const v = /** @type {HTMLVideoElement} */ (el);
      v.play().catch(() => {});
      v.pause();
    });
    await waitLanded(page, '[data-watch-video]', `film-zh-cn-wide-band-${CV}`);
    await page.waitForTimeout(1200);
    const after = await video.evaluate((v) => ({ paused: v.paused, t: v.currentTime }));
    assert.equal(after.paused, true, 'the pause stands');
    assert.ok(Math.abs(after.t - before) < 1, `kept its place (${before.toFixed(2)} → ${after.t.toFixed(2)} s)`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Watch: subtitle files slow too, several choices in a row, then the browser's own menu.
  {
    const { context, page, errors } = await open('watch/');
    const video = page.locator('[data-watch-video]');
    await page.route(/captions\/yomado-film-.*\.vtt$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.continue().catch(() => {});
    });
    await slowFilm(page, /film-(en|zh-cn)-(wide|tall)-band-[^/]*\.(mp4|webm)$/, 800);
    const select = page.locator('[data-watch-cc] select');
    for (const tag of ['fr', 'de', 'it', 'zh-TW', 'fr']) {
      await select.selectOption(tag);
      await page.waitForTimeout(120);
    }
    await waitLanded(page, '[data-watch-video]', `film-en-wide-band-${CV}`);
    await page.waitForTimeout(2000);
    assert.deepEqual(await savedCaption(page), { site: 'en', cc: 'fr' }, 'the last choice is kept, never off');
    assert.deepEqual(await video.evaluate((v) => [...v.textTracks].filter((t) => t.mode === 'showing').map((t) => t.language)), ['fr']);
    assert.match(await page.getAttribute('[data-mp4="wide"]', 'href'), new RegExp(`yomado-film-fr-wide-${CV}\\.mp4\\?download=1$`));
    await video.evaluate((v) => {
      for (const t of v.textTracks) t.mode = t.language === 'de' ? 'showing' : 'disabled';
    });
    await page.waitForFunction(() => document.querySelector('[data-watch-cc] select').value === 'de', null, { timeout: 5000 });
    await page.waitForTimeout(500);
    assert.deepEqual(await savedCaption(page), { site: 'en', cc: 'de' });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check('ended, failed and reduced-motion switches on a phone stay coherent; replay starts over', async () => {
  const { context, page, errors } = await open('zh-cn/', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const video = page.locator('[data-film] video');
  await page.waitForTimeout(1200);
  assert.equal(await video.evaluate((v) => v.paused && v.currentTime === 0), true, 'nothing starts by itself');
  await page.locator('[data-film-toggle]').tap();
  await page.waitForFunction(() => !document.querySelector('[data-film] video').paused && document.querySelector('[data-film] video').readyState >= 1, null, { timeout: 15000 });
  await playFrom(video, -0.3);
  await page.waitForFunction(() => document.querySelector('[data-film] video').ended, null, { timeout: 10000 });
  // Ended, then another narration: the new film waits at its end.
  await slowFilm(page, /film-en-(wide|tall)-v2\.(mp4|webm)/, 1200);
  await page.locator('[data-film-cc] select').selectOption('fr');
  await page.waitForFunction(() => /film-en-tall-v2/.test(document.querySelector('[data-film] video').currentSrc) && document.querySelector('[data-film] video').readyState >= 1, null, { timeout: 20000 });
  await page.waitForTimeout(1000);
  assert.deepEqual(await video.evaluate((v) => [v.duration - v.currentTime < 0.1, v.paused]), [true, true], 'at its end, not playing');
  assert.equal(await page.locator('[data-film-toggle]').getAttribute('data-state'), 'ended');
  await page.locator('[data-film-toggle]').tap();
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-film] video');
    return !v.paused && v.currentTime > 0.2 && v.currentTime < 3;
  }, null, { timeout: 15000 });
  // A film that fails to load: nothing plays late; a working choice after it plays as asked.
  await page.locator('[data-film-toggle]').tap();
  await page.waitForFunction(() => document.querySelector('[data-film] video').paused);
  const before = await video.evaluate((v) => v.currentTime);
  await page.route(/film-zh-cn-(wide|tall)-v2\.(mp4|webm)/, (route) => route.abort());
  await page.locator('[data-film-cc] select').selectOption('zh-CN');
  await page.waitForTimeout(2000);
  assert.equal(await video.evaluate((v) => v.paused), true, 'nothing plays after the failure');
  await page.unroute(/film-zh-cn-(wide|tall)-v2\.(mp4|webm)/);
  await page.locator('[data-film-cc] select').selectOption('fr');
  await page.waitForFunction(() => /film-en-tall-v2/.test(document.querySelector('[data-film] video').currentSrc) && document.querySelector('[data-film] video').readyState >= 1, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  assert.equal(await page.locator('[data-film-toggle]').isVisible(), true, 'the buttons are back');
  assert.equal(await video.evaluate((v) => v.paused), true, 'still paused, as it was');
  assert.ok(before > 0, 'it had a place');
  // The failed requests were the test's own (the console names them only as failed loads);
  // nothing else went wrong.
  assert.deepEqual(errors.filter((e) => !/film-zh-cn-(wide|tall)-v2/.test(e) && e !== 'Failed to load resource: net::ERR_FAILED'), []);
  await context.close();
});

await check('a subtitle choice is kept for its website language: on its other pages and after a reload; off hides them', async () => {
  const { context, page, errors } = await open('');
  await page.locator('[data-film-cc] select').selectOption('de');
  assert.deepEqual(await savedCaption(page), { site: 'en', cc: 'de' });
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'de');
  await page.goto(`${base}watch/`, { waitUntil: 'load' });
  await page.waitForFunction(() => /film-en-wide-band/.test(document.querySelector('[data-watch-video]').currentSrc), null, { timeout: 15000 });
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'de', 'on the English watch page too');
  assert.match(await page.getAttribute('[data-mp4="wide"]', 'href'), new RegExp(`yomado-film-de-wide-${CV}\\.mp4\\?download=1$`));
  // The Japanese page, opened by its address, starts with Japanese and the Japanese film.
  await page.goto(`${base}ja/`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'ja');
  assert.equal(await page.locator('[data-film] source[src$="film-ja-wide-v2.mp4"]').count(), 1);
  assert.equal(await page.locator('[data-film-narration]').textContent(), '英語ナレーション付き。');
  await page.locator('[data-film-cc] select').selectOption('off');
  assert.equal(await page.locator('[data-film-subtitle]').isVisible(), false);
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'off');
  assert.equal(await page.locator('[data-film-subtitle]').isVisible(), false, 'off stays off');
  await page.goto(`${base}ja/watch/`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'off', 'and on its watch page');
  // One choice is kept: English, which no longer has it, starts with its own again.
  await page.goto(`${base}watch/`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'en');
  assert.deepEqual(errors, []);
  await context.close();
});

await check("each website language starts with its own subtitles; the browser's language picks the language only at the root", async () => {
  for (const [path, language, landed, expected] of [
    ['', 'fr-FR', 'fr/', 'fr'],
    ['', 'de-DE', 'de/', 'de'],
    ['', 'pt-PT', 'pt-br/', 'pt-BR'],
    ['', 'ar', 'ar/', 'ar'],
    ['', 'zh-HK', 'zh-tw/', 'zh-TW'],
    ['?lang=en', 'ja-JP', '?lang=en', 'en'],
    ['zh-cn/', 'zh-TW', 'zh-cn/', 'zh-CN'],
    ['ja/', 'fr-FR', 'ja/', 'ja'],
    ['watch/', 'ko-KR', 'watch/', 'en'],
    ['ko/watch/', 'en-US', 'ko/watch/', 'ko'],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: language });
    const page = await context.newPage();
    await page.goto(base + path, { waitUntil: 'commit' });
    await page.waitForURL(base + landed);
    await page.waitForLoadState('load');
    const select = landed.includes('watch/') ? '[data-watch-cc] select' : '[data-film-cc] select';
    assert.equal(await page.locator(select).inputValue(), expected, `${language} on /${path}`);
    await context.close();
  }
});

await check('the subtitle menu works from the keyboard; Arabic reads right to left; phones read under the portrait film', async () => {
  {
    const { context, page } = await open('', { reducedMotion: 'reduce' });
    let focused = false;
    for (let i = 0; i < 40 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(() => document.activeElement?.matches('[data-film-cc] select'));
    }
    assert.ok(focused, 'reached with Tab');
    assert.notEqual(await page.locator('[data-film-cc]').evaluate((el) => getComputedStyle(el).outlineStyle), 'none', 'focus ring');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('[data-film-cc] select').value !== 'en', null, { timeout: 5000 });
    await context.close();
  }
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const phone = viewport.width < 600;
    const { context, page, errors } = await open('', { viewport, isMobile: phone, hasTouch: phone });
    await page.locator('[data-film-cc] select').selectOption('ar');
    await page.waitForFunction(() => document.querySelector('[data-film-subtitle]').textContent.trim().length > 0, null, { timeout: 20000 });
    const m = await page.evaluate(() => {
      const f = document.querySelector('[data-film] .frame').getBoundingClientRect();
      const s = document.querySelector('[data-film-subtitle]');
      const r = s.getBoundingClientRect();
      return { dir: s.dir, lang: s.lang, under: r.top >= f.bottom - 0.5, inside: r.left >= 0 && r.right <= document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.deepEqual([m.dir, m.lang, m.under, m.inside, m.overflow <= 0], ['rtl', 'ar', true, true, true], JSON.stringify(m));
    if (phone) {
      const frame = await box(page, '[data-film] .frame');
      assert.ok(Math.abs(frame.w / frame.h - 0.8) < 0.02, 'the portrait film');
      assert.match(await page.locator('[data-film] video').evaluate((v) => v.currentSrc), filmSrc('en', 'tall'));
    }
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      await page.locator('[data-film]').screenshot({ path: join(SHOTS, `ar-${phone ? 'mobile' : 'desktop'}-subtitles.png`) });
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check("the watch page: subtitles in the band, its menu and the browser's own, downloads and full screen", async () => {
  const { context, page, errors } = await open('zh-cn/watch/');
  const video = page.locator('[data-watch-video]');
  const tracks = () => video.evaluate((v) => [...v.textTracks].map((t) => `${t.language}:${t.mode}`));
  const src = () => video.evaluate((v) => v.currentSrc);
  await page.waitForFunction(() => document.querySelector('[data-watch-video]').readyState >= 1, null, { timeout: 15000 });
  assert.match(await src(), bandSrc('zh-cn', 'wide'));
  assert.deepEqual(await tracks(), ['zh-CN:showing', 'zh-TW:disabled']);
  // The cue of a moment, placed in the band.
  await video.evaluate((v) => (v.currentTime = 33.4));
  await page.waitForFunction(() => [...document.querySelector('[data-watch-video]').textTracks].find((t) => t.mode === 'showing')?.activeCues?.length === 1, null, { timeout: 15000 });
  const cue = await video.evaluate((v) => {
    const c = [...v.textTracks].find((t) => t.mode === 'showing').activeCues[0];
    return { text: c.text, line: c.line, snap: c.snapToLines };
  });
  assert.deepEqual(cue, { text: cueAt('zh-CN', 33.4), line: 'auto', snap: true });
  const path = new URL(base).pathname;
  assert.equal(await page.getAttribute('[data-mp4="wide"]', 'href'), downloadPath(`captioned/yomado-film-zh-CN-wide-${CV}.mp4`));
  assert.equal(await page.getAttribute('[data-srt]', 'href'), downloadPath(`captions/yomado-film-zh-CN-${CV}.srt`));
  await assertDownload(page, await page.getAttribute('[data-srt]', 'href'), `yomado-film-zh-CN-${CV}.srt`, 'application/x-subrip');
  const vtt = await page.request.get(`${base}media/captions/yomado-film-zh-CN-${CV}.vtt`);
  assert.equal(vtt.status(), 200);
  assert.match(vtt.headers()['content-type'], /^text\/vtt/);
  assert.equal(vtt.headers()['content-disposition'], undefined, 'the track itself is no download');
  if (SHOTS) await page.locator('.player').screenshot({ path: join(SHOTS, 'zh-cn-watch-band.png') });
  // French: the English band master and its tracks, at the same moment, French downloads.
  await page.locator('[data-watch-cc] select').selectOption('fr');
  // Landed: over a real network the new film's metadata takes a moment.
  await watchLanded(page, bandSrc('en', 'wide'));
  await page.waitForFunction(() => [...document.querySelector('[data-watch-video]').textTracks].some((t) => t.language === 'fr' && t.mode === 'showing'), null, { timeout: 5000 });
  assert.equal((await tracks()).length, 13, 'the English film carries its 13 languages');
  assert.ok(Math.abs((await video.evaluate((v) => v.currentTime)) - 33.4) < 0.5, 'kept its place');
  assert.equal(await page.locator('[data-watch-narration]').textContent(), '英文旁白。');
  assert.match(await page.getAttribute('[data-mp4="tall"]', 'href'), new RegExp(`yomado-film-fr-tall-${CV}\\.mp4\\?download=1$`));
  // The browser's own menu: German there is followed and kept.
  await video.evaluate((v) => {
    for (const t of v.textTracks) t.mode = t.language === 'de' ? 'showing' : 'disabled';
  });
  await page.waitForFunction(() => document.querySelector('[data-watch-cc] select').value === 'de', null, { timeout: 5000 });
  assert.deepEqual(await savedCaption(page), { site: 'zh-cn', cc: 'de' });
  // Off: the film full size, no track, downloads without subtitles.
  await page.locator('[data-watch-cc] select').selectOption('off');
  await page.waitForFunction(() => /film-en-wide-v2/.test(document.querySelector('[data-watch-video]').currentSrc), null, { timeout: 15000 });
  assert.ok((await tracks()).every((t) => !t.endsWith(':showing')), 'no subtitles shown');
  assert.match(await page.getAttribute('[data-mp4="wide"]', 'href'), new RegExp(`film-en-wide-${V}\\.mp4\\?download=1$`));
  assert.equal(await page.locator('[data-srt]').isVisible(), false);
  // Full screen with subtitles: the browser's own controls keep the band and the track.
  await page.locator('[data-watch-cc] select').selectOption('en');
  await page.waitForFunction(() => /film-en-wide-band/.test(document.querySelector('[data-watch-video]').currentSrc), null, { timeout: 15000 });
  await video.click();
  const full = await video.evaluate(async (v) => {
    try {
      await v.requestFullscreen();
    } catch (e) {
      return String(e);
    }
    return document.fullscreenElement === v;
  });
  assert.equal(full, true, `full screen: ${full}`);
  await page.waitForTimeout(800);
  assert.ok((await tracks()).includes('en:showing'), 'subtitles in full screen');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'en-watch-fullscreen.png') });
  await page.evaluate(() => document.exitFullscreen());
  assert.deepEqual(errors, []);
  await context.close();
});

await check('without JavaScript every watch page plays its band master with its own subtitles and offers its downloads', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, javaScriptEnabled: false, locale: 'en-US' });
  const page = await context.newPage();
  for (const locale of SITE_LOCALES) {
    await page.goto(`${base}${locale.path}watch/`, { waitUntil: 'load' });
    assert.equal(await page.locator('[data-watch-video] track[default]').getAttribute('srclang'), locale.tag);
    assert.match(await page.locator('[data-watch-video] source').nth(2).getAttribute('src'), bandSrc(locale.visual, 'wide'));
    assert.equal(await page.locator('[data-watch-cc]').isVisible(), false, 'the menu needs JavaScript; the browser controls offer the tracks');
    assert.equal(await page.getAttribute('[data-mp4="tall"]', 'href'), downloadPath(`captioned/yomado-film-${locale.tag}-tall-${CV}.mp4`));
  }
  await context.close();
});

/** The watch page shows a website language's own: its subtitles, film, narration and downloads. */
async function expectWatchOf(page, key) {
  const l = siteLocale(key);
  await page.waitForURL((url) => url.pathname === `${new URL(base).pathname}${l.path}watch/` && !url.search);
  assert.equal(await page.getAttribute('html', 'lang'), l.lang);
  assert.equal(await page.getAttribute('html', 'dir'), l.dir);
  await page.waitForFunction(() => document.querySelector('[data-watch-video]').readyState >= 1, null, { timeout: 20000 });
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), l.tag, `${key}: its own subtitles`);
  assert.match(await page.locator('[data-watch-video]').evaluate((v) => v.currentSrc), bandSrc(l.visual, 'wide'), `${key}: the ${l.visual} film`);
  await page.waitForFunction((tag) => [...document.querySelector('[data-watch-video]').textTracks].some((t) => t.language === tag && t.mode === 'showing'), l.tag, { timeout: 5000 });
  assert.equal(await page.locator('[data-watch-narration]').textContent(), l.narrationNote, `${key}: its narration`);
  assert.equal(await page.getAttribute('[data-mp4="tall"]', 'href'), downloadPath(`captioned/yomado-film-${l.tag}-tall-${CV}.mp4`), `${key}: its downloads`);
}
/** The home page shows a website language's own: its subtitles under its film, and its narration. */
async function expectHeroOf(page, key) {
  const l = siteLocale(key);
  await page.waitForURL((url) => url.pathname === `${new URL(base).pathname}${l.path}` && (!url.search || url.search === '?lang=en'));
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), l.tag, `${key}: its own subtitles`);
  assert.equal(await page.locator(`[data-film] source[src$="film-${l.visual}-wide-${V}.mp4"]`).count(), 1, `${key}: the ${l.visual} film`);
  assert.equal(await page.locator('[data-film-narration]').textContent(), l.narrationNote, `${key}: its narration`);
  assert.equal(await page.locator('[data-film-subtitle]').isVisible(), true, `${key}: subtitles on`);
}

await check('switching the website language from Chinese to Korean, German or Arabic brings its subtitles, film and downloads over an old choice, Off or ?cc=, also after a reload', async () => {
  // The watch page: French, Off, or French asked for in the address, each time overruled by the switch.
  for (const [target, before, via] of [
    ['ko', 'fr', 'header'],
    ['de', 'off', 'footer'],
    ['ar', '?cc=fr', 'header'],
  ]) {
    const { context, page, errors } = await open(`zh-cn/watch/${before.startsWith('?') ? before : ''}`);
    const select = page.locator('[data-watch-cc] select');
    if (before.startsWith('?')) assert.equal(await select.inputValue(), 'fr', 'the address asks for French');
    else {
      await select.selectOption(before);
      await page.waitForTimeout(300);
      assert.deepEqual(await savedCaption(page), { site: 'zh-cn', cc: before });
    }
    if (via === 'header') {
      await page.locator('header [data-lang-menu] summary').click();
      await page.locator(`header [data-lang-menu] a[hreflang="${siteLocale(target).lang}"]`).click();
    } else await page.locator(`footer [data-lang-switch][hreflang="${siteLocale(target).lang}"]`).click();
    await expectWatchOf(page, target);
    assert.equal(await savedCaption(page), null, 'the old choice is gone');
    await page.reload({ waitUntil: 'load' });
    await expectWatchOf(page, target);
    assert.deepEqual(errors, []);
    await context.close();
  }
  // The home page: the same, from the hero's menu.
  for (const [target, before] of [
    ['de', 'fr'],
    ['ko', 'off'],
    ['ar', 'ja'],
  ]) {
    const { context, page, errors } = await open('zh-cn/', { reducedMotion: 'reduce' });
    await page.locator('[data-film-cc] select').selectOption(before);
    await page.locator('header [data-lang-menu] summary').click();
    await page.locator(`header [data-lang-menu] a[hreflang="${siteLocale(target).lang}"]`).click();
    await expectHeroOf(page, target);
    await page.reload({ waitUntil: 'load' });
    await expectHeroOf(page, target);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

await check('French chosen on the Chinese watch page gives way to Japanese picked in the footer', async () => {
  const { context, page, errors } = await open('zh-cn/watch/');
  await page.locator('[data-watch-cc] select').selectOption('fr');
  await watchLanded(page, bandSrc('en', 'wide'));
  await page.locator('footer [data-lang-switch][hreflang="ja"]').click();
  await expectWatchOf(page, 'ja');
  assert.equal(await page.evaluate(() => localStorage.getItem('yomado.lang')), 'ja', 'the website language is remembered');
  assert.deepEqual(errors, []);
  await context.close();
});

await check('a subtitle choice holds on its own website language, across its pages and reloads; other languages start with their own', async () => {
  const { context, page, errors } = await open('ko/watch/');
  await page.locator('[data-watch-cc] select').selectOption('off');
  await page.waitForTimeout(300);
  assert.deepEqual(await savedCaption(page), { site: 'ko', cc: 'off' });
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'off', 'off after a reload');
  await page.goto(`${base}ko/`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'off', 'and on its home page');
  assert.equal(await page.locator('[data-film-subtitle]').isVisible(), false);
  await page.locator('[data-film-cc] select').selectOption('fr');
  await page.goto(`${base}ko/watch/`, { waitUntil: 'load' });
  await watchLanded(page, bandSrc('en', 'wide'));
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'fr', 'French on its watch page');
  // Another language opened by its address: its own subtitles; the Korean choice waits for Korean.
  await page.goto(`${base}de/watch/`, { waitUntil: 'load' });
  await expectWatchOf(page, 'de');
  await page.goto(`${base}ko/watch/`, { waitUntil: 'load' });
  await watchLanded(page, bandSrc('en', 'wide'));
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'fr', 'back on Korean, its choice');
  assert.deepEqual(errors, []);
  await context.close();
});

await check('?cc= asks a page for subtitles; a choice made there replaces it; a choice kept by the previous site is dropped', async () => {
  const { context, page, errors } = await open('de/watch/?cc=fr');
  await watchLanded(page, bandSrc('en', 'wide'));
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'fr');
  assert.equal(await savedCaption(page), null, 'asking is not choosing');
  await page.locator('[data-watch-cc] select').selectOption('ja');
  await page.waitForFunction(() => !location.search.includes('cc='), null, { timeout: 5000 });
  assert.deepEqual(await savedCaption(page), { site: 'de', cc: 'ja' });
  await page.reload({ waitUntil: 'load' });
  await watchLanded(page, bandSrc('ja', 'wide'));
  assert.equal(await page.locator('[data-watch-cc] select').inputValue(), 'ja', 'the choice after a reload');
  // Traditional Chinese asked for on the German home page: the Chinese film and narration.
  await page.goto(`${base}de/?cc=zh-TW`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-film-cc] select').inputValue(), 'zh-TW');
  await page.waitForFunction(() => /film-zh-cn-(wide|tall)-v2/.test(document.querySelector('[data-film] video source').src), null, { timeout: 15000 });
  assert.equal(await page.locator('[data-film-narration]').textContent(), 'Chinesische Sprecherstimme.');
  // Off asked for on the Korean watch page: the film without subtitles, its downloads without them.
  await page.goto(`${base}ko/watch/?cc=off`, { waitUntil: 'load' });
  await watchLanded(page, filmSrc('en', 'wide'));
  assert.match(await page.getAttribute('[data-mp4="wide"]', 'href'), new RegExp(`film-en-wide-${V}\\.mp4\\?download=1$`));
  assert.equal(await page.locator('[data-srt]').isVisible(), false);
  await context.close();
  // A value kept by the previous version of the site (a bare tag, no language with it).
  const old = await open('', { reducedMotion: 'reduce' });
  await old.page.evaluate(() => localStorage.setItem('yomado.captions', 'fr'));
  await old.page.goto(`${base}es/watch/`, { waitUntil: 'load' });
  await expectWatchOf(old.page, 'es');
  assert.equal(await savedCaption(old.page), null, 'dropped');
  assert.deepEqual(errors, []);
  assert.deepEqual(old.errors, []);
  await old.context.close();
});

await check('on a German watch page, paused at 18 s at 1.5×, zh-TW brings the Chinese film there; with the films delayed a seek to the start stands; it plays with sound', async () => {
  const { context, page, errors } = await watchAt('de/watch/', 18);
  const video = page.locator('[data-watch-video]');
  await video.evaluate((v) => {
    v.muted = true;
    v.playbackRate = 1.5;
  });
  await page.locator('[data-watch-cc] select').selectOption('zh-TW');
  await page.waitForFunction(() => /film-zh-cn-wide-band/.test(document.querySelector('[data-watch-video]').currentSrc) && document.querySelector('[data-watch-video]').readyState >= 2, null, { timeout: 20000 });
  const tw = await watchState(page);
  assert.ok(Math.abs(tw.t - 18) < 0.3, `kept its place (${tw.t.toFixed(2)} s)`);
  assert.deepEqual([tw.paused, tw.muted, tw.rate], [true, true, 1.5], 'paused, muted, at 1.5×');
  assert.equal(await page.locator('[data-watch-narration]').textContent(), 'Chinesische Sprecherstimme.');
  // Back to German with the films held up, and a seek to the start while it loads: the start stands.
  await slowBands(page);
  await page.locator('[data-watch-cc] select').selectOption('de');
  await page.waitForTimeout(120);
  assert.equal(await video.evaluate((v) => v.readyState), 0, 'the English film is still loading');
  await video.evaluate((v) => (v.currentTime = 0));
  await watchLanded(page, bandSrc('en', 'wide'));
  await page.waitForTimeout(600);
  const de = await watchState(page);
  assert.ok(de.t < 0.3, `the seek to the start stands (${de.t.toFixed(2)} s)`);
  assert.deepEqual([de.paused, de.rate], [true, 1.5], 'still paused at 1.5×');
  // Played, with its sound: the English narration is decoded, at that speed.
  await video.evaluate((v) => (v.muted = false));
  await playFrom(video);
  assert.ok(await audioDecoded(page, '[data-watch-video]'), 'its audio is decoded');
  assert.equal(await video.evaluate((v) => v.playbackRate), 1.5);
  assert.deepEqual(errors, []);
  await context.close();
});

await check('on the Korean home page the hero switches to the Chinese film where it was, and plays its Chinese narration when asked', async () => {
  const { context, page, errors } = await open('ko/');
  const video = page.locator('[data-film] video');
  await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 2, null, { timeout: 20000 });
  const before = await video.evaluate((v) => v.currentTime);
  await page.locator('[data-film-cc] select').selectOption('zh-CN');
  await page.waitForFunction(() => /film-zh-cn-wide-v2/.test(document.querySelector('[data-film] video').currentSrc) && document.querySelector('[data-film] video').readyState >= 2, null, { timeout: 20000 });
  const t = await video.evaluate((v) => v.currentTime);
  assert.ok(Math.abs(t - before) < 2, `kept its place (${before.toFixed(2)} → ${t.toFixed(2)} s)`);
  assert.equal(await page.locator('[data-film-narration]').textContent(), '중국어 내레이션.');
  await page.locator('[data-film-sound]').click();
  await page.waitForFunction(() => !document.querySelector('[data-film] video').muted && !document.querySelector('[data-film] video').paused, null, { timeout: 10000 });
  assert.ok(await audioDecoded(page, '[data-film] video'), 'the Chinese narration is decoded');
  assert.deepEqual(errors, []);
  await context.close();
});

await check('the captioned films download as files, named, on desktop and phones: English, Chinese, Arabic, landscape and portrait', async () => {
  const sha = (buf) => createHash('sha256').update(buf).digest('hex');
  for (const [path, tag, phone] of [
    ['watch/', 'en', false],
    ['zh-cn/watch/', 'zh-CN', true],
    ['zh-tw/watch/', 'zh-TW', false],
    ['ar/watch/', 'ar', true],
  ]) {
    const context = await browser.newContext({
      acceptDownloads: true,
      locale: 'en-US',
      ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
    });
    const page = await context.newPage();
    await page.goto(base + path, { waitUntil: 'load' });
    for (const layout of ['wide', 'tall']) {
      const name = `yomado-film-${tag}-${layout}-${CV}.mp4`;
      const link = page.locator(`[data-mp4="${layout}"]`);
      await link.scrollIntoViewIfNeeded();
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), phone ? link.tap() : link.click()]);
      assert.equal(download.suggestedFilename(), name, `${path} ${layout}`);
      assert.equal(await download.failure(), null);
      const file = await readFile(await download.path());
      assert.equal(file.subarray(4, 8).toString('latin1'), 'ftyp', `${name} is an MP4`);
      const played = await page.request.get(`${base}media/captioned/${name}`);
      assert.equal(sha(file), sha(await played.body()), `${name}: the same file the address plays`);
    }
    assert.equal(page.url(), base + path, 'the page stays');
    // Opened by its address, the download saves the file too; the plain address plays in the browser.
    const direct = await context.newPage();
    const [saved] = await Promise.all([direct.waitForEvent('download', { timeout: 120000 }), direct.goto(`${base}media/captioned/yomado-film-${tag}-tall-${CV}.mp4?download=1`).catch(() => {})]);
    assert.equal(saved.suggestedFilename(), `yomado-film-${tag}-tall-${CV}.mp4`);
    const inline = await context.newPage();
    let started = false;
    inline.on('download', () => (started = true));
    await inline.goto(`${base}media/captioned/yomado-film-${tag}-tall-${CV}.mp4`, { waitUntil: 'load' });
    await inline.waitForTimeout(800);
    assert.equal(started, false, 'the plain address does not download');
    assert.equal(await inline.locator('video').count(), 1, 'it plays');
    await context.close();
  }
});

await check('Arabic reads right to left: the layout mirrors; versions, sizes, code and the video timeline keep their own order', async () => {
  const { context, page, errors } = await open('ar/', { reducedMotion: 'reduce' });
  assert.ok((await box(page, 'header .home')).x > (await box(page, 'header nav')).x, 'the brand on the right, the menu on the left');
  const frame = await box(page, '[data-film] .frame');
  const controls = await box(page, '[data-film] .controls');
  assert.ok(controls.x + controls.w < frame.x + frame.w / 2, 'the film controls at the start of the line, on the left');
  // Inside a text: "إصدار تجريبي · v0.3.3 · Apple Silicon" reads from the right in that order.
  const at = (selector, needles) =>
    page.locator(selector).first().evaluate((el, needles) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const out = {};
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const needle of needles) {
          const i = node.data.indexOf(needle);
          if (i < 0 || needle in out) continue;
          const r = document.createRange();
          r.setStart(node, i);
          r.setEnd(node, i + needle.length);
          out[needle] = r.getBoundingClientRect().x;
        }
      }
      return out;
    }, needles);
  const meta = await at('.hero .fine', ['إصدار', `v${RELEASE.version}`, 'Apple Silicon']);
  assert.ok(meta['إصدار'] > meta[`v${RELEASE.version}`] && meta[`v${RELEASE.version}`] > meta['Apple Silicon'], `in order from the right: ${JSON.stringify(meta)}`);
  await page.locator('header [data-lang-menu] summary').click();
  const item = await box(page, 'header [data-lang-menu] a[hreflang="ar"]');
  const mark = await box(page, 'header [data-lang-menu] a[hreflang="ar"] .check');
  assert.ok(mark.x < item.x + item.w / 2, 'the check mark at the end of the line, on the left');
  await page.goto(`${base}ar/watch/`, { waitUntil: 'load' });
  assert.equal(await page.locator('[data-watch-video]').evaluate((v) => getComputedStyle(v).direction), 'ltr', 'the video timeline runs left to right');
  const [wide, tall, srt] = await Promise.all(['[data-mp4="wide"]', '[data-mp4="tall"]', '[data-srt]'].map((s) => box(page, s)));
  assert.ok(wide.x > tall.x && tall.x > srt.x, 'the downloads from the right: landscape, portrait, subtitles');
  const size = await at('[data-mp4="wide"] [data-meta]', ['MP4', '1920 × 1080', 'ميغابايت']);
  assert.ok(size.MP4 > size['ميغابايت'] && size.MP4 < size['1920 × 1080'], `MP4 · 1920 × 1080 · 1:00 reads as one, before the size: ${JSON.stringify(size)}`);
  await page.goto(`${base}ar/details/`, { waitUntil: 'load' });
  const code = await page.locator('#agent-setup .steps code').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.direction, s.unicodeBidi, el.textContent];
  });
  assert.deepEqual(code, ['ltr', 'isolate', '$CODEX_HOME/skills'], 'code reads left to right');
  const path = await at('#agent-setup .steps', ['$CODEX_HOME', '/skills']);
  assert.ok(path['$CODEX_HOME'] < path['/skills'], 'inside it, left to right');
  assert.equal(await page.locator('pre').evaluate((el) => getComputedStyle(el).direction), 'ltr', 'the command too');
  assert.equal(await page.locator('#sha256').evaluate((el) => getComputedStyle(el).direction), 'ltr', 'and the checksum');
  const name = await at('.details .head .fine', [RELEASE.fileName, 'ميغابايت']);
  assert.ok(name[RELEASE.fileName] > name['ميغابايت'], 'the file name, then its size, from the right');
  assert.equal(await page.locator('.links .more').first().evaluate((el) => getComputedStyle(el, '::after').content), '"‹"', 'the arrows point the way it reads');
  if (SHOTS) {
    await mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, 'ar-details.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
  await context.close();
});

await check('with the narration on, the film never starts again by itself', async () => {
  const { context, page, errors } = await open('');
  const video = page.locator('[data-film] video');
  await page.waitForFunction(() => document.querySelector('[data-film] video').currentTime > 0.5, null, { timeout: 20000 });
  await page.locator('[data-film-sound]').click();
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-film] video');
    return !v.muted && !v.paused;
  });
  // Out of view and back: it waits for the play button.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForFunction(() => document.querySelector('[data-film] video').paused, null, { timeout: 5000 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(1500);
  assert.equal(await video.evaluate((v) => v.paused), true, 'no sound by itself on scrolling back');
  assert.equal(await page.locator('[data-film-toggle]').getAttribute('data-state'), 'paused');
  await page.locator('[data-film-toggle]').click();
  await page.waitForFunction(() => {
    const v = document.querySelector('[data-film] video');
    return !v.paused && !v.muted;
  });
  // Another tab and back: the same.
  await setTabHidden(page, true);
  await page.waitForFunction(() => document.querySelector('[data-film] video').paused);
  await setTabHidden(page, false);
  await page.waitForTimeout(1000);
  assert.equal(await video.evaluate((v) => v.paused), true, 'no sound by itself on returning to the tab');
  // Muted, it resumes by itself as before.
  await page.locator('[data-film-sound]').click();
  await setTabHidden(page, true);
  await setTabHidden(page, false);
  await page.waitForFunction(
    () => {
      const v = document.querySelector('[data-film] video');
      return !v.paused && v.muted;
    },
    null,
    { timeout: 5000 },
  );
  assert.deepEqual(errors, []);
  await context.close();
});

await check('a refused or interrupted play() never undoes a pause or a choice', async () => {
  // Started with its sound and paused at once: that play() ends in an AbortError, which changes nothing.
  {
    const { context, page } = await open('', { reducedMotion: 'reduce' });
    await page.locator('[data-film-sound]').click();
    await page.locator('[data-film-toggle]').click();
    await page.waitForTimeout(1500);
    assert.deepEqual(await page.locator('[data-film] video').evaluate((v) => [v.paused, v.muted]), [true, false], 'stays paused, the sound still chosen');
    assert.equal(await page.locator('[data-film-toggle]').getAttribute('data-state'), 'paused');
    await context.close();
  }
  // play() replaced to answer as a browser might: count the calls and check what the page does.
  const stub = (page, answer) =>
    page.evaluate((answer) => {
      const v = document.querySelector('[data-film] video');
      const real = HTMLMediaElement.prototype.play;
      window.__plays = 0;
      v.play = function () {
        window.__plays++;
        if (answer === 'abort') return Promise.reject(new DOMException('interrupted', 'AbortError'));
        if (answer === 'refuse-sound') return this.muted ? real.call(this) : Promise.reject(new DOMException('needs a gesture', 'NotAllowedError'));
        return new Promise((_, reject) => setTimeout(() => reject(new DOMException('too late', 'NotAllowedError')), 500));
      };
    }, answer);
  // Refused with sound: one retry, muted, and the sound button says so.
  {
    const { context, page } = await open('', { reducedMotion: 'reduce' });
    await stub(page, 'refuse-sound');
    await page.locator('[data-film-sound]').click();
    await page.waitForFunction(
      () => {
        const v = document.querySelector('[data-film] video');
        return !v.paused && v.muted;
      },
      null,
      { timeout: 10000 },
    );
    assert.equal(await page.evaluate(() => window.__plays), 2, 'a single muted retry');
    assert.equal(await page.locator('[data-film-sound]').getAttribute('data-state'), 'muted');
    await context.close();
  }
  // An AbortError: no retry, nothing muted, nothing played.
  {
    const { context, page } = await open('', { reducedMotion: 'reduce' });
    await stub(page, 'abort');
    await page.locator('[data-film-sound]').click();
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => window.__plays), 1, 'no retry');
    assert.deepEqual(await page.locator('[data-film] video').evaluate((v) => [v.paused, v.muted]), [true, false]);
    await context.close();
  }
  // Refused only after the tab was left: the late answer changes nothing.
  {
    const { context, page } = await open('', { reducedMotion: 'reduce' });
    await stub(page, 'late');
    await page.locator('[data-film-sound]').click();
    await setTabHidden(page, true);
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => window.__plays), 1, 'no retry');
    assert.deepEqual(await page.locator('[data-film] video').evaluate((v) => [v.paused, v.muted]), [true, false]);
    await context.close();
  }
});

// Classic scrollbars (desktop Chrome on Linux and Windows) take ~15 px from phone-width layouts.
const scrollbars = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
for (const locale of SITE_LOCALES) {
  await check(`${locale.lang}: header stays on one line with a classic scrollbar at 320–430 px`, async () => {
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      const context = await scrollbars.newContext({ viewport: { width, height }, locale: 'en-US' });
      const page = await context.newPage();
      await page.goto(base + locale.path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(() => {
        const header = document.querySelector('.site-header');
        const visible = (el) => el && el.offsetParent !== null;
        const height = (el) => el.getBoundingClientRect().height;
        // What sits in the bar itself; the language menu's own links stay out until it opens.
        const items = [header.querySelector('.home'), ...header.querySelectorAll('nav > a, nav > details > summary')].filter(visible);
        return {
          tallest: Math.max(...items.map(height)),
          overflow: Math.max(header.scrollWidth - header.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        };
      });
      assert.ok(m.tallest <= 36, `@${width}: a header item wraps (${Math.round(m.tallest)}px tall)`);
      assert.ok(m.overflow <= 0, `@${width}: ${m.overflow}px overflow`);
      await page.locator('header [data-lang-menu] summary').click();
      const menu = await page.locator('header [data-lang-menu] .menu').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, bottom: r.bottom, room: document.documentElement.clientWidth, height: innerHeight };
      });
      assert.ok(menu.left >= 0 && menu.right <= menu.room, `@${width}: the open menu leaves the screen (${Math.round(menu.left)}–${Math.round(menu.right)})`);
      assert.ok(menu.bottom <= menu.height, `@${width}: the open menu runs below the screen (${Math.round(menu.bottom)} > ${menu.height})`);
      // All 16 can be reached: the last one scrolls into the menu and is visible there.
      const last = page.locator('header [data-lang-menu] a[data-lang-switch]').last();
      await last.scrollIntoViewIfNeeded();
      assert.ok(await last.isVisible(), `@${width}: the last language can be reached`);
      await context.close();
    }
  });
}
await scrollbars.close();

// The guides: English, Simplified Chinese and Japanese only. Their alternates name those three;
// the language menus lead to the same guide there and to the home page in every other language.
for (const key of GUIDE_LOCALES) {
  const locale = siteLocale(key);
  await check(`${locale.lang}: the guides, with alternates in their three languages`, async () => {
    for (const route of GUIDE_ROUTES) {
      const { context, page, errors } = await open(`${locale.path}${route}`, { reducedMotion: 'reduce' });
      assert.equal(await page.getAttribute('html', 'lang'), locale.lang);
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(await page.getAttribute('link[rel=canonical]', 'href'), `${SITE}${locale.path}${route}`);
      const alternates = await page.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${e.href}`));
      const expected = [...GUIDE_LOCALES.map((k) => `${siteLocale(k).lang} ${SITE}${siteLocale(k).path}${route}`), `x-default ${SITE}${route}`];
      assert.deepEqual(alternates.sort(), expected.sort(), 'hreflang for the three and x-default');
      for (const where of ['header [data-lang-menu]', 'footer']) {
        const links = await page.$$eval(`${where} a[data-lang-switch]`, (els) => els.map((e) => [e.getAttribute('hreflang'), new URL(e.href).pathname + new URL(e.href).search]));
        const there = SITE_LOCALES.map((l) => {
          const r = GUIDE_LOCALES.includes(l.key) ? route : '';
          return [l.lang, `${new URL(base).pathname}${l.path}${r}${l.key === 'en' && !r ? '?lang=en' : ''}`];
        });
        assert.deepEqual(links, there, `${where} keeps the guide where it exists`);
      }
      // One JSON-LD block: the app, with the guide's questions exactly as shown.
      const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').innerText());
      assert.equal(ld.softwareVersion, RELEASE.version);
      const shown = await page.$$eval('#faq dt', (els) => els.map((e) => e.textContent.trim()));
      const marked = ld.subjectOf.find((s) => s['@type'] === 'FAQPage').mainEntity.map((q) => q.name);
      assert.ok(shown.length >= 3 && JSON.stringify(shown) === JSON.stringify(marked), 'FAQ structured data matches the page');
      for (const href of await page.$$eval('a[data-download]', (els) => els.map((e) => e.href))) assert.equal(href, RELEASE.url);
      assert.deepEqual(errors, []);
      await context.close();
    }
  });
}

await check('404 page, sitemap and robots.txt', async () => {
  const { context, page } = await open('does-not-exist/');
  assert.match(await page.locator('h1').innerText(), /dark/);
  assert.equal(await page.getAttribute('meta[name=robots]', 'content'), 'noindex, nofollow');
  const sitemap = await (await page.request.get(`${base}sitemap.xml`)).text();
  for (const loc of SITE_LOCALES.flatMap((l) => ROUTES.map((r) => `${SITE}${l.path}${r}`))) {
    assert.ok(sitemap.includes(`<loc>${loc}</loc>`), `sitemap ${loc}`);
  }
  for (const loc of GUIDE_LOCALES.flatMap((key) => GUIDE_ROUTES.map((r) => `${SITE}${siteLocale(key).path}${r}`))) {
    assert.ok(sitemap.includes(`<loc>${loc}</loc>`), `sitemap ${loc}`);
  }
  assert.equal((sitemap.match(/<loc>/g) ?? []).length, SITE_LOCALES.length * ROUTES.length + GUIDE_LOCALES.length * GUIDE_ROUTES.length, '48 pages and 9 guides');
  for (const l of SITE_LOCALES) assert.ok(sitemap.includes(`hreflang="${l.lang}"`), `sitemap hreflang ${l.lang}`);
  // Every other language's way home, in its own words, on the 404 page.
  const homes = await page.$$eval('.not-found a[hreflang]', (els) => els.map((e) => e.getAttribute('hreflang')));
  assert.deepEqual(homes, SITE_LOCALES.filter((l) => l.key !== 'en').map((l) => l.lang));
  // An unknown hash is dropped on a language switch rather than carried to the other page.
  const stray = await open('#no-such-section');
  await stray.page.locator('header [data-lang-menu] summary').click();
  await stray.page.locator('header [data-lang-menu] a[hreflang="ja"]').click();
  await stray.page.waitForURL((url) => url.href === `${base}ja/`);
  await stray.context.close();
  const robots = await (await page.request.get(`${base}robots.txt`)).text();
  assert.match(robots, /^User-agent: \*/);
  // The plain-text summary for AI assistants, linked from nowhere but found at its well-known address.
  for (const file of ['llms.txt', 'llms-full.txt']) {
    const response = await page.request.get(`${base}${file}`);
    assert.equal(response.status(), 200, file);
    assert.match(response.headers()['content-type'], /^text\/plain/, `${file} content type`);
    const text = await response.text();
    assert.ok(text.startsWith('# yomado\n') && text.includes(RELEASE.url), `${file} names the release`);
  }
  await context.close();
});

if (SHOTS) {
  await check('story screenshots', async () => {
    for (const locale of LOCALES) {
      for (const [name, viewport] of [
        ['desktop', { width: 1440, height: 900 }],
        ['mobile', { width: 390, height: 844 }],
      ]) {
        const { context, page } = await open(locale.path, { viewport });
        for (const [act, p] of [
          [1, 0.3],
          [2, 0.62],
          [3, 0.97],
        ]) {
          await scrollStory(page, p);
          await page.waitForTimeout(1200);
          await page.screenshot({ path: join(SHOTS, `${locale.key}-${name}-act${act}.png`) });
        }
        await context.close();
      }
    }
  });
}

await browser.close();
server?.close();

for (const [status, name, detail] of results) console.log(`${status === 'ok' ? '  ok ' : 'FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
const failed = results.filter(([status]) => status !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} checks passed against ${base}`);
process.exit(failed ? 1 : 0);
