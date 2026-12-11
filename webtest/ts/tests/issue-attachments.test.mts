import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('issue attachments tray, preview modal (image, html, markdown, text), and URL helpers work end-to-end', async (t) => {
  const app = await loadApp();
  t.after(app.close);

  app.router.get('/api/att/config.json', '{"hello":1}');
  app.router.get('/api/att/missing.txt', { error: 'Not found' }, 404);

  let removedIndex = -1;
  let insertedItem = null;
  app.evaluate(`
    window.__clipboardWrites = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (txt) => { window.__clipboardWrites.push(txt); }
      }
    });
    const host = document.createElement('ul');
    host.id = 'testAttTray';
    document.body.appendChild(host);
  `);

  const items = [
    { id: 'a1', kind: 'image', name: 'screen.png', size: 2048, url: '/img/screen.png', downloadUrl: '/dl/screen.png' },
    { id: 'a2', kind: 'html', name: 'proto.html', size: 512, text: '<!doctype html><html><body><button>Go</button></body></html>', downloadUrl: '/dl/proto.html' },
    { id: 'a3', kind: 'markdown', name: 'spec.md', size: 128, text: '# Spec\\n\\n\`\`\`html filename=card.html\\n<div><button>Hi</button></div>\\n\`\`\`' },
    { id: 'a4', kind: 'file', name: 'config.json', size: 42, textUrl: '/api/att/config.json' },
  ];

  // Validate helpers + render tray
  const meta = app.evaluate<{
    ext: string;
    labelHtml: string;
    labelMd: string;
    labelFile: string;
    previewJson: boolean;
    url: string;
    accepted: number;
    error: string;
  }>(`(() => {
    const fEmpty = new File([], 'empty.txt');
    const fHtml = new File(['<h1>Hi</h1>'], 'mock.html', { type: 'text/html' });
    const fMd = new File(['# Doc'], 'doc.md', { type: 'text/markdown' });
    const v1 = validateReqAttachmentAddition([], [fEmpty, fHtml, fMd]);
    return {
      ext: reqAttachmentExt('A/B/spec.MD'),
      labelHtml: reqAttachmentKindLabel('html'),
      labelMd: reqAttachmentKindLabel('markdown'),
      labelFile: reqAttachmentKindLabel('file'),
      previewJson: isTextPreviewableAttachment('data.json', 'file'),
      url: issueAttachmentURL('iss-1', 'att-1', { dl: '1' }),
      accepted: v1.accepted.length,
      error: v1.error,
    };
  })()`);
  assert.equal(meta.ext, 'md');
  assert.equal(meta.labelHtml, 'HTML 原型');
  assert.equal(meta.labelMd, 'Markdown');
  assert.equal(meta.labelFile, '附件');
  assert.equal(meta.previewJson, true);
  assert.equal(meta.url, '/api/issues/iss-1/attachments/att-1?dl=1');

  app.evaluate(`
    window.__trayEvents = { removed: [], inserted: [] };
    renderReqAttachmentTray(document.getElementById('testAttTray'), ${JSON.stringify(items)}, {
      onRemove: (idx) => { window.__trayEvents.removed.push(idx); },
      onInsertMarkdown: (it) => { window.__trayEvents.inserted.push(it.id); },
    });
  `);

  const tray = app.document.getElementById('testAttTray')!;
  assert.equal(tray.querySelectorAll('li').length, 4);

  // 1. Preview image and close with Escape
  await tray.querySelector<HTMLElement>('[data-preview-att="0"]')!.click();
  const modal = app.document.getElementById('reqAssetPreviewModal')!;
  assert.equal(modal.classList.contains('open'), true);
  assert.match(modal.querySelector<HTMLImageElement>('#reqAssetPreviewBody img')!.src, /\/img\/screen\.png/);
  app.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(modal.classList.contains('open'), false);

  // 2. Preview HTML prototype: switch viewport, toggle source, copy HTML
  await tray.querySelector<HTMLElement>('[data-preview-att="1"]')!.click();
  const tabletBtn = modal.querySelector<HTMLElement>('[data-vp="tablet"]')!;
  tabletBtn.click();
  assert.match(modal.querySelector('.req-proto-stage')!.className, /is-tablet/);
  const htmlModeBtn = [...modal.querySelectorAll<HTMLElement>('#reqAssetPreviewTools button')].find(b => b.textContent!.includes('源码'))!;
  await htmlModeBtn.click();
  assert.match(modal.querySelector('.req-asset-code code')!.textContent ?? '', /<button>Go<\/button>/);
  const copyHtmlBtn = [...modal.querySelectorAll<HTMLElement>('#reqAssetPreviewTools button')].find(b => b.textContent!.includes('复制 HTML'))!;
  await copyHtmlBtn.click();
  assert.equal(app.evaluate('window.__clipboardWrites.length'), 1);

  // 3. Preview Markdown: renders enhanced HTML block, toggles source, copies Markdown
  await tray.querySelector<HTMLElement>('[data-preview-att="2"]')!.click();
  await settle();
  const mdModeBtn = [...modal.querySelectorAll<HTMLElement>('#reqAssetPreviewTools button')].find(b => b.textContent!.includes('源码'))!;
  assert.ok(mdModeBtn);
  mdModeBtn.click();
  assert.match(modal.querySelector('.req-asset-code code')!.textContent ?? '', /# Spec/);
  mdModeBtn.click();
  const copyMdBtn = [...modal.querySelectorAll<HTMLElement>('#reqAssetPreviewTools button')].find(b => b.textContent!.includes('复制 Markdown'))!;
  await copyMdBtn.click();
  assert.equal(app.evaluate('window.__clipboardWrites.length'), 2);

  // 4. Preview plain text via fetch(textUrl) and test error path
  await tray.querySelector<HTMLElement>('[data-preview-att="3"]')!.click();
  await settle();
  assert.match(modal.querySelector('.req-asset-code code')!.textContent ?? '', /"hello":1/);
  await app.evaluate(`openReqAssetPreview({ kind: 'file', name: 'missing.txt', textUrl: '/api/att/missing.txt' })`);
  await settle();
  assert.match(modal.querySelector('.req-asset-error')!.textContent ?? '', /无法读取附件内容/);
  modal.querySelector<HTMLElement>('[data-close-asset-preview]')!.click();

  // 5. Insert markdown & remove callbacks + clear tray
  tray.querySelector<HTMLElement>('[data-insert-md="2"]')!.click();
  tray.querySelector<HTMLElement>('[data-remove-att="1"]')!.click();
  assert.deepEqual(JSON.parse(app.evaluate<string>('JSON.stringify(window.__trayEvents)')), { removed: [1], inserted: ['a3'] });
  app.evaluate(`renderReqAttachmentTray(document.getElementById('testAttTray'), [])`);
  assert.equal(tray.hidden, true);
});

test('HTML prototype composer and Markdown HTML block enhancer handle preview, creation, and expansion', async (t) => {
  const app = await loadApp();
  t.after(app.close);

  app.evaluate(`
    window.__createdProtos = [];
    openHtmlPrototypeComposer((file) => window.__createdProtos.push({ name: file.name, type: file.type, size: file.size }));
  `);
  await settle();

  const protoModal = app.document.getElementById('reqHtmlProtoModal')!;
  assert.equal(protoModal.classList.contains('open'), true);

  // Empty code warns and blocks submit
  protoModal.querySelector<HTMLElement>('#reqHtmlProtoConfirm')!.click();
  assert.match(app.document.body.textContent ?? '', /请先输入 HTML 原型代码/);

  // Toggle live preview on and off
  const togglePreview = protoModal.querySelector<HTMLElement>('#reqHtmlProtoTogglePreview')!;
  togglePreview.click();
  assert.equal(protoModal.querySelector<HTMLElement>('#reqHtmlProtoPreviewWrap')!.hidden, false);
  assert.match(protoModal.querySelector<HTMLIFrameElement>('#reqHtmlProtoFrame')!.src, /\/chatbot\/preview\.html/);
  togglePreview.click();
  assert.equal(protoModal.querySelector<HTMLElement>('#reqHtmlProtoPreviewWrap')!.hidden, true);

  // Confirm with valid code and extensionless filename adds .html suffix
  protoModal.querySelector<HTMLInputElement>('#reqHtmlProtoName')!.value = 'checkout/mock';
  protoModal.querySelector<HTMLTextAreaElement>('#reqHtmlProtoCode')!.value = '<main><button>Pay</button></main>';
  protoModal.querySelector<HTMLElement>('#reqHtmlProtoConfirm')!.click();
  assert.deepEqual(JSON.parse(app.evaluate<string>('JSON.stringify(window.__createdProtos)')), [{ name: 'checkout_mock.html', type: 'text/html;charset=utf-8', size: 33 }]);

  // Enhance Markdown HTML blocks with and without headers
  app.evaluate(`
    const container = document.createElement('div');
    container.id = 'mdProtoBlocks';
    container.innerHTML = \`
      <div class="md-code-block" data-lang="html filename=demo.html">
        <pre><code>&lt;button&gt;Save&lt;/button&gt;</code></pre>
      </div>
      <div class="md-code-block" data-lang="htm">
        <div class="md-code-header"><span class="md-code-lang">htm</span></div>
        <pre><code>plain snippet</code></pre>
      </div>
      <div class="md-code-block" data-lang="js">
        <pre><code>console.log(1)</code></pre>
      </div>
    \`;
    document.body.appendChild(container);
    enhanceMarkdownHtmlBlocks(container);
    enhanceMarkdownHtmlBlocks(container);
  `);

  const blocks = app.document.querySelectorAll<HTMLElement>('#mdProtoBlocks .md-code-block');
  assert.equal(blocks[0].dataset.htmlEnhanced, '1');
  assert.equal(blocks[2].dataset.htmlEnhanced, undefined);
  // First block auto-opens preview; second stays in source until toggled.
  const firstToggle = blocks[0].querySelectorAll<HTMLElement>('.md-html-btn')[0];
  firstToggle.click();
  assert.equal(blocks[0].querySelector<HTMLElement>('.md-html-preview-wrap')!.hidden, true);
  const expandBtn = blocks[0].querySelectorAll<HTMLElement>('.md-html-btn')[1];
  expandBtn.click();
  assert.equal(app.document.getElementById('reqAssetPreviewModal')!.classList.contains('open'), true);
});
