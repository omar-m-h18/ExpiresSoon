#!/usr/bin/env node
/**
 * Post-build prerender for Netlify per-path HTML.
 *
 * Vite emits a single SPA shell at dist/public/index.html. This script:
 *  - keeps / (index.html) with canonical https://expiressoon.netlify.app/
 *    and injects static landing copy inside <div id="root"> so raw-HTML
 *    crawlers see buyer copy without executing JS. src/main.tsx uses
 *    createRoot().render(), which replaces root children on mount, so no
 *    React source change or hydration is required.
 *  - writes /demo (demo/index.html) from the same shell with canonical
 *    https://expiressoon.netlify.app/demo, an empty #root, and no landing
 *    copy (dashboard app shell only).
 *
 * The <noscript> landing block from the source shell is stripped from both
 * outputs: on / the injected #root copy supersedes it (otherwise no-JS
 * visitors would see the landing twice), and on /demo it would otherwise
 * leak landing copy onto the dashboard route.
 *
 * Idempotent: canonical/og:url replacement and whole-root replacement work
 * on an already-prerendered file. Fails loudly (non-zero exit) if required
 * markers are missing or post-checks fail. No dependencies.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_URL = 'https://expiressoon.netlify.app/';
const DEMO_URL = 'https://expiressoon.netlify.app/demo';

const CANONICAL_SENTENCE =
  'ExpiresSoon helps UAE small businesses and their HR, PRO and admin staff track licence, visa, insurance, subscription, warranty and document expiry dates — free browser demo, no accounts, no outbound reminders.';

// NOTE: intentionally no nested <div> in the landing block so the
// whole-root replacement regex stays simple and idempotent.
const LANDING_HTML = `<!-- prerender:landing:start -->
<main>
<h1>ExpiresSoon — track licence, visa &amp; document expiry dates</h1>
<p>${CANONICAL_SENTENCE}</p>
<ul>
<li>Dashboard with status counts, a needs-attention queue and an expiring-this-week spotlight</li>
<li>Search by title or category, with status filters</li>
<li>Anonymous demo room — no accounts, no signup</li>
<li>Each item tracks title, category, expiration date and notes; status is computed on every request</li>
<li>Explicit limits: no team sharing and no outbound reminders or emails</li>
</ul>
<p>Status: demo / not under active development — early-access interest form only.</p>
<p><a href="/demo">Open the live demo</a> · <a href="https://github.com/omar-m-h18/ExpiresSoon">Source code on GitHub</a></p>
</main>
<!-- prerender:landing:end -->`;

function fail(message) {
  throw new Error(`[prerender] ${message}`);
}

/** Replace one attribute value inside the first tag matching tagRe. */
function replaceTagAttr(html, tagRe, attr, value, label) {
  const tagMatch = html.match(tagRe);
  if (!tagMatch) fail(`Missing marker: ${label} tag not found`);
  const tag = tagMatch[0];
  const attrRe = new RegExp(`\\b${attr}=["'][^"']*["']`, 'i');
  if (!attrRe.test(tag)) fail(`Missing marker: ${label} tag has no ${attr} attribute (${tag})`);
  const newTag = tag.replace(attrRe, `${attr}="${value}"`);
  return html.replace(tag, newTag);
}

function getTagAttr(html, tagRe, attr, label) {
  const tagMatch = html.match(tagRe);
  if (!tagMatch) fail(`Missing marker: ${label} tag not found`);
  const m = tagMatch[0].match(new RegExp(`\\b${attr}=["']([^"']*)["']`, 'i'));
  if (!m) fail(`Missing marker: ${label} tag has no ${attr} attribute (${tagMatch[0]})`);
  return m[1];
}

const CANONICAL_TAG_RE = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i;
const OG_URL_TAG_RE = /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i;
const ROOT_RE = /<div\b[^>]*\bid=["']root["'][^>]*>[\s\S]*?<\/div>/i;
const NOSCRIPT_RE = /<noscript\b[^>]*>[\s\S]*?<\/noscript>/i;

function setCanonicalAndOgUrl(html, url) {
  let out = replaceTagAttr(html, CANONICAL_TAG_RE, 'href', url, 'canonical <link rel="canonical">');
  out = replaceTagAttr(out, OG_URL_TAG_RE, 'content', url, 'og:url <meta property="og:url">');
  return out;
}

function setRootContent(html, inner) {
  if (!ROOT_RE.test(html)) fail('Missing marker: <div id="root"> not found');
  return html.replace(ROOT_RE, (match) => {
    const open = match.match(/<div\b[^>]*\bid=["']root["'][^>]*>/i)[0];
    return `${open}${inner}</div>`;
  });
}

/**
 * Strip the source <noscript> landing block if present. Optional (not a
 * required marker) so re-running on an already-prerendered file succeeds.
 */
function stripNoscript(html) {
  return html.replace(NOSCRIPT_RE, '');
}

function verify(html, expectedUrl, { expectLanding }) {
  const canonical = getTagAttr(html, CANONICAL_TAG_RE, 'href', 'canonical');
  if (canonical !== expectedUrl) {
    fail(`Canonical mismatch: expected ${expectedUrl}, found ${canonical}`);
  }
  const ogUrl = getTagAttr(html, OG_URL_TAG_RE, 'content', 'og:url');
  if (ogUrl !== expectedUrl) {
    fail(`og:url mismatch: expected ${expectedUrl}, found ${ogUrl}`);
  }
  const hasLanding = html.includes('prerender:landing:start');
  if (expectLanding && !hasLanding) fail('Landing prerender block missing from / output');
  if (!expectLanding && hasLanding) fail('Landing prerender block unexpectedly present in /demo output');
  if (expectLanding && !/<h1\b/i.test(html)) fail('Missing <h1> in / output');
  if (expectLanding && !html.includes(CANONICAL_SENTENCE)) {
    fail('Canonical sentence missing from / output');
  }
}

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const distPublic = path.resolve(here, '..', 'dist', 'public');
  const indexPath = path.join(distPublic, 'index.html');
  const demoDir = path.join(distPublic, 'demo');
  const demoPath = path.join(demoDir, 'index.html');

  let template;
  try {
    template = await readFile(indexPath, 'utf8');
  } catch (err) {
    fail(`Cannot read built shell at ${indexPath} (run after \`vite build\`): ${err.message}`);
  }

  // Fail loudly before writing anything if the shell shape changed.
  getTagAttr(template, CANONICAL_TAG_RE, 'href', 'canonical');
  getTagAttr(template, OG_URL_TAG_RE, 'content', 'og:url');
  if (!ROOT_RE.test(template)) fail('Missing marker: <div id="root"> not found in built shell');

  const rootHtml = verifyAndReturn(
    setRootContent(setCanonicalAndOgUrl(stripNoscript(template), ROOT_URL), LANDING_HTML),
    ROOT_URL,
    { expectLanding: true },
  );

  const demoHtml = verifyAndReturn(
    setRootContent(setCanonicalAndOgUrl(stripNoscript(template), DEMO_URL), ''),
    DEMO_URL,
    { expectLanding: false },
  );

  await writeFile(indexPath, rootHtml, 'utf8');
  await mkdir(demoDir, { recursive: true });
  await writeFile(demoPath, demoHtml, 'utf8');

  console.log(`[prerender] Wrote ${indexPath} (canonical ${ROOT_URL}, landing injected)`);
  console.log(`[prerender] Wrote ${demoPath} (canonical ${DEMO_URL}, empty #root)`);
}

function verifyAndReturn(html, expectedUrl, opts) {
  verify(html, expectedUrl, opts);
  return html;
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
