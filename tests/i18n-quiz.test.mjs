import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { captureStyleTemplates, mountArchivedComponent } from '../src/runtime.js';
import { buildArchive } from '../src/archive.js';
import { extractConversationData } from '../src/extractor.js';
import { applyI18nAttributes, resolveLocale, t } from '../src/i18n.js';

const rootDir = path.resolve(import.meta.dirname, '..');

function buildQuizFixture({ messageId, labels, footerText, useGenericSvgs = false }) {
  const svgs = useGenericSvgs
    ? {
        prev: '<svg viewBox="0 0 24 24"><path d="M1 1L2 2"/></svg>',
        next: '<svg viewBox="0 0 24 24"><path d="M3 3L4 4"/></svg>',
        hint: '<svg viewBox="0 0 24 24"><path d="M5 5L6 6"/></svg>',
        copy: '<svg viewBox="0 0 24 24"><path d="M7 7L8 8"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M9 9L10 10"/></svg>',
      }
    : {
        prev: '<svg viewBox="0 0 24 24"><path d="M15.707 4.293a1 1 0 0 1 0 1.414L9.414 12l6.293 6.293"/></svg>',
        next: '<svg viewBox="0 0 24 24"><path d="M8.293 4.293a1 1 0 0 1 1.414 0L16 10.586"/></svg>',
        hint: '<svg viewBox="0 0 24 24"><path d="M12 3c3.585 0 6.5 2.915 6.5 6.5"/></svg>',
        copy: '<svg viewBox="0 0 24 24"><path d="M7 5a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M12 3v12m0-12 4 4m-4-4-4 4"/></svg>',
      };
  return `
    <div data-dil-message-id="${messageId}">
      <div data-d-has-border="" class="quiz-card">
        <div class="quiz-header">
          <div class="quiz-nav">
            <button type="button" aria-label="${labels.prev}">${svgs.prev}</button>
            <span data-d-component="text">1/2</span>
            <button type="button" aria-label="${labels.next}">${svgs.next}</button>
          </div>
          <div class="quiz-actions">
            <button type="button" aria-label="${labels.hint}" aria-expanded="false">${svgs.hint}</button>
            <button type="button" aria-label="${labels.copy}">${svgs.copy}</button>
            <button type="button" aria-label="${labels.share}">${svgs.share}</button>
          </div>
        </div>
        <div class="quiz-body">
          <div class="MarkdownContent-abc"><p>Sample question?</p></div>
          <div class="quiz-options">
            <div class="option-wrap">
              <div role="group">
                <div class="circle"><span data-d-component="text">A</span></div>
                <div class="option-body"><div class="MarkdownContent-abc"><p>Option A</p></div></div>
              </div>
            </div>
            <div class="option-wrap">
              <div role="group">
                <div class="circle"><span data-d-component="text">B</span></div>
                <div class="option-body"><div class="MarkdownContent-abc"><p>Option B</p></div></div>
              </div>
            </div>
          </div>
        </div>
        <div class="quiz-footer">
          <button type="button"><span>${footerText}</span></button>
        </div>
      </div>
    </div>
  `;
}

function makeQuizRecord(messageId) {
  return {
    messageId,
    code: 'DIL.render(__dil.jsx(LearningQuiz, { __resolutionId: "quiz-1", title: "SQL Basics" }));',
    constants: {},
    appData: {
      opGenui: {
        componentResults: {
          'quiz-1': {
            componentName: 'LearningQuiz',
            state: {
              title: 'SQL Basics',
              copy_quiz_text: 'SQL Basics Quiz Text',
              questions: [
                {
                  question: 'Which clause filters rows?',
                  hint: 'Think about row-level filtering before aggregation.',
                  correct_values: ['A'],
                  options: [
                    { value: 'A', label: 'WHERE', feedback: 'WHERE filters individual rows.' },
                    { value: 'B', label: 'ORDER BY', feedback: 'ORDER BY sorts the result.' },
                  ],
                },
                {
                  question: 'Which clause sorts rows?',
                  hint: 'It specifies ascending or descending order.',
                  correct_values: ['B'],
                  options: [
                    { value: 'A', label: 'GROUP BY', feedback: 'GROUP BY aggregates rows.' },
                    { value: 'B', label: 'ORDER BY', feedback: 'ORDER BY sorts the output.' },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  };
}

function setupDom() {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  global.window = dom.window;
  global.document = dom.window.document;
  global.DOMParser = dom.window.DOMParser;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  return { dom, root: dom.window.document.getElementById('root') };
}

test('captureStyleTemplates captures English, Chinese, and French LearningQuiz fixtures and rejects non-quiz cards', () => {
  const enHtml = buildQuizFixture({
    messageId: 'msg-en',
    labels: { prev: 'Previous question', next: 'Next question', hint: 'Hint', copy: 'Copy quiz', share: 'Share' },
    footerText: 'Check answer',
  });
  const zhHtml = buildQuizFixture({
    messageId: 'msg-zh',
    labels: { prev: '上一题', next: '下一题', hint: '提示', copy: '复制测验', share: '分享' },
    footerText: '检查答案',
  });
  const frHtml = buildQuizFixture({
    messageId: 'msg-fr',
    labels: { prev: 'Question précédente', next: 'Question suivante', hint: 'Indice', copy: 'Copier le quiz', share: 'Partager' },
    footerText: 'Vérifier',
    useGenericSvgs: true,
  });
  const nonQuizHtml = `
    <div data-dil-message-id="msg-regular">
      <div><p>Regular assistant response with ratio 1/2 in prose.</p></div>
    </div>
    <div data-dil-message-id="msg-code">
      <div data-d-component="code-block">
        <button aria-label="Copy"><svg></svg></button>
        <button aria-label="Enable word wrap"><svg></svg></button>
        <pre><code>1/2</code></pre>
      </div>
    </div>
    <div data-dil-message-id="msg-card">
      <div data-d-component="card">
        <button aria-label="Action 1"><svg></svg></button>
        <button aria-label="Action 2"><svg></svg></button>
        <div role="group"><div class="MarkdownContent-abc"><p>Card item without progress</p></div></div>
      </div>
    </div>
  `;

  const dom = new JSDOM(`<!doctype html><body>${enHtml}${zhHtml}${frHtml}${nonQuizHtml}</body>`);
  const templates = captureStyleTemplates(dom.window.document);

  assert.ok(templates.quizTemplates['msg-en'], 'English quiz template should be captured');
  assert.ok(templates.quizTemplates['msg-zh'], 'Chinese quiz template should be captured');
  assert.ok(templates.quizTemplates['msg-fr'], 'French quiz template should be captured');
  assert.equal(templates.quizTemplates['msg-regular'], undefined, 'Regular message must not match');
  assert.equal(templates.quizTemplates['msg-code'], undefined, 'Code block must not match');
  assert.equal(templates.quizTemplates['msg-card'], undefined, 'Non-quiz card must not match');
  dom.window.close();
});

test('mounted English LearningQuiz binds previous, next, hint, copy, share, and advance actions in English', async () => {
  const enHtml = buildQuizFixture({
    messageId: 'msg-en',
    labels: { prev: 'Previous question', next: 'Next question', hint: 'Hint', copy: 'Copy quiz', share: 'Share' },
    footerText: 'Check answer',
  });
  const sourceDom = new JSDOM(`<!doctype html><body>${enHtml}</body>`);
  const templates = captureStyleTemplates(sourceDom.window.document);
  const { dom, root } = setupDom();

  const copied = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async value => copied.push(value) },
  });

  let app;
  await act(async () => {
    app = mountArchivedComponent(root, makeQuizRecord('msg-en'), templates, { locale: 'en' });
  });

  const quiz = () => root.querySelector('[data-offline-learning-quiz]');
  assert.ok(quiz().querySelector('[data-offline-quiz-action="previous"]'));
  assert.ok(quiz().querySelector('[data-offline-quiz-action="next"]'));
  assert.ok(quiz().querySelector('[data-offline-quiz-action="hint"]'));
  assert.ok(quiz().querySelector('[data-offline-quiz-action="copy"]'));
  assert.ok(quiz().querySelector('[data-offline-quiz-action="share"]'));
  assert.ok(quiz().querySelector('[data-offline-quiz-action="advance"]'));

  assert.equal(quiz().querySelector('[data-offline-quiz-action="advance"]').textContent.trim(), 'Check answer');
  assert.equal(quiz().querySelector('[data-offline-quiz-action="previous"]').disabled, true);
  assert.equal(quiz().querySelector('[data-offline-quiz-action="next"]').disabled, false);

  // Hint toggles inline hint text
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="hint"]').click(); });
  assert.ok(quiz().querySelector('[data-offline-quiz-hint]').textContent.includes('row-level filtering'));

  // Copy & share trigger local copy and set English tooltip
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="copy"]').click(); });
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="share"]').click(); });
  assert.deepEqual(copied, ['SQL Basics Quiz Text', 'SQL Basics Quiz Text']);
  assert.equal(quiz().querySelector('[data-offline-quiz-action="copy"]').getAttribute('title'), 'Quiz copied');

  // Next / Previous navigation
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="next"]').click(); });
  assert.ok(quiz().textContent.includes('2/2'));
  assert.ok(quiz().textContent.includes('Which clause sorts rows?'));
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="previous"]').click(); });
  assert.ok(quiz().textContent.includes('1/2'));

  // Complete both questions and verify English score & restart label
  await act(async () => { quiz().querySelector('[data-quiz-value="A"]').click(); });
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="advance"]').click(); });
  assert.equal(quiz().querySelector('[data-offline-quiz-action="advance"]').textContent.trim(), 'Next');
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="advance"]').click(); });
  await act(async () => { quiz().querySelector('[data-quiz-value="B"]').click(); });
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="advance"]').click(); });
  await act(async () => { quiz().querySelector('[data-offline-quiz-action="advance"]').click(); });

  assert.ok(quiz().textContent.includes('Quiz complete: 2 / 2 correct'));
  assert.equal(quiz().querySelector('[data-offline-quiz-action="restart"]').textContent.trim(), 'Restart quiz');
  assert.ok(!/[\u4e00-\u9fff]/.test(quiz().textContent), 'English quiz must not contain Chinese text');

  await act(async () => app.unmount());
  sourceDom.window.close();
  dom.window.close();
});

test('mounted French LearningQuiz with generic SVGs still binds all controls structurally and falls back to English', async () => {
  const frHtml = buildQuizFixture({
    messageId: 'msg-fr',
    labels: { prev: 'Question précédente', next: 'Question suivante', hint: 'Indice', copy: 'Copier le quiz', share: 'Partager' },
    footerText: 'Vérifier',
    useGenericSvgs: true,
  });
  const sourceDom = new JSDOM(`<!doctype html><body>${frHtml}</body>`);
  const templates = captureStyleTemplates(sourceDom.window.document);
  const { dom, root } = setupDom();

  let app;
  await act(async () => {
    app = mountArchivedComponent(root, makeQuizRecord('msg-fr'), templates, { locale: 'fr-FR' });
  });

  const quiz = root.querySelector('[data-offline-learning-quiz]');
  for (const action of ['previous', 'next', 'hint', 'copy', 'share', 'advance']) {
    assert.ok(quiz.querySelector(`[data-offline-quiz-action="${action}"]`), `Missing ${action} binding`);
  }
  assert.equal(quiz.querySelector('[data-offline-quiz-action="advance"]').textContent.trim(), 'Check answer');

  await act(async () => app.unmount());
  sourceDom.window.close();
  dom.window.close();
});

test('dist build copies _locales/en and _locales/zh_CN and emits a valid MV3 manifest with <=4 char badges', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(rootDir, 'dist/manifest.json'), 'utf8'));
  const enMessages = JSON.parse(await fs.readFile(path.join(rootDir, 'dist/_locales/en/messages.json'), 'utf8'));
  const zhMessages = JSON.parse(await fs.readFile(path.join(rootDir, 'dist/_locales/zh_CN/messages.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.description, '__MSG_extDescription__');
  assert.equal(manifest.action.default_title, '__MSG_actionTitle__');

  assert.ok(enMessages.extDescription?.message);
  assert.ok(zhMessages.extDescription?.message);
  assert.ok(enMessages.badgeOpenChat.message.length <= 4, 'English badge must be <= 4 chars');
  assert.ok(zhMessages.badgeOpenChat.message.length <= 4, 'Chinese badge must be <= 4 chars');
  assert.deepEqual(Object.keys(enMessages).sort(), Object.keys(zhMessages).sort());
});

test('export.html applies data-i18n attributes and lang in both en and zh-CN', async () => {
  const html = await fs.readFile(path.join(rootDir, 'extension/export.html'), 'utf8');
  const enMessages = JSON.parse(await fs.readFile(path.join(rootDir, 'extension/_locales/en/messages.json'), 'utf8'));
  const zhMessages = JSON.parse(await fs.readFile(path.join(rootDir, 'extension/_locales/zh_CN/messages.json'), 'utf8'));

  const enDom = new JSDOM(html);
  applyI18nAttributes(enDom.window.document, key => enMessages[key]?.message || '', 'en');
  assert.equal(enDom.window.document.documentElement.lang, 'en');
  assert.equal(enDom.window.document.getElementById('title').textContent, enMessages.exportHeadingWorking.message);
  assert.equal(enDom.window.document.getElementById('cancel').textContent, enMessages.exportButtonCancel.message);
  assert.ok(!/[\u4e00-\u9fff]/.test(enDom.window.document.body.textContent), 'English export.html must not contain Chinese text');
  enDom.window.close();

  const zhDom = new JSDOM(html);
  applyI18nAttributes(zhDom.window.document, key => zhMessages[key]?.message || '', 'zh-CN');
  assert.equal(zhDom.window.document.documentElement.lang, 'zh-CN');
  assert.equal(zhDom.window.document.getElementById('title').textContent, zhMessages.exportHeadingWorking.message);
  assert.equal(zhDom.window.document.getElementById('cancel').textContent, zhMessages.exportButtonCancel.message);
  zhDom.window.close();
});

test('buildArchive emits consistent single-locale warnings and chrome for en and zh-CN with zero mixed-language warnings', async () => {
  const hasCjk = str => /[\u4e00-\u9fff]/.test(str);
  const makeSnapshot = (locale) => {
    const dom = new JSDOM(
      `<html lang="${locale}"><body><script type="application/json">${JSON.stringify({
        conversation_id: 'c1',
        title: 'Test Thread',
        messages: [{ id: 'u1', author: { role: 'user' }, content: { parts: ['Hello'] } }],
        page_info: { has_previous_page: true },
      })}</script></body></html>`,
      { url: 'https://chatgpt.com/c/c1' },
    );
    const extracted = extractConversationData(dom.window.document, { locale });
    return {
      dom,
      snapshot: {
        document: dom.window.document,
        locale,
        title: 'Test Thread',
        url: 'https://chatgpt.com/c/c1',
        htmlAttrs: { lang: locale, 'data-theme': 'light' },
        styles: [],
        assets: [{ url: 'https://cdn.example/missing.png', kind: 'image' }],
        templates: {},
        messages: [
          { id: 'u1', role: 'user', html: '<p>Hello</p>' },
          { id: 'a1', role: 'assistant', html: '<p>Reply</p><img src="https://cdn.example/missing.png"><svg><use href="https://cdn.example/sprite.svg#icon"></use></svg>' },
        ],
        warnings: [...extracted.warnings],
      },
    };
  };

  // English archive
  const enCase = makeSnapshot('en');
  const enResult = await buildArchive(enCase.snapshot, {
    runtimeSource: '',
    locale: 'en',
    fetchAsset: async () => { throw new Error('404'); },
  });
  assert.equal(enResult.report.locale, 'en');
  assert.ok(enResult.report.warnings.length >= 4, 'Should include pagination, missing image, missing SVG, and no-interactive warnings');
  for (const warning of enResult.report.warnings) {
    assert.ok(!hasCjk(warning), `English warning must not contain Chinese: ${warning}`);
  }
  const enOutput = new JSDOM(enResult.html).window.document;
  const enArchiveData = JSON.parse(enOutput.getElementById('archive-data').textContent);
  assert.equal(enArchiveData.locale, 'en');
  assert.ok(enOutput.querySelector('.archive-report summary').textContent.includes('Export report'));
  assert.ok(!hasCjk(enOutput.querySelector('.archive-header').textContent));
  assert.ok(!hasCjk(enOutput.querySelector('.archive-report').textContent));
  enCase.dom.window.close();

  // Simplified Chinese archive
  const zhCase = makeSnapshot('zh-CN');
  const zhResult = await buildArchive(zhCase.snapshot, {
    runtimeSource: '',
    locale: 'zh-CN',
    fetchAsset: async () => { throw new Error('404'); },
  });
  assert.equal(zhResult.report.locale, 'zh-CN');
  assert.ok(zhResult.report.warnings.length >= 4, 'Should include pagination, missing image, missing SVG, and no-interactive warnings');
  for (const warning of zhResult.report.warnings) {
    assert.ok(hasCjk(warning), `Chinese warning must be localized to Chinese: ${warning}`);
  }
  const zhOutput = new JSDOM(zhResult.html).window.document;
  const zhArchiveData = JSON.parse(zhOutput.getElementById('archive-data').textContent);
  assert.equal(zhArchiveData.locale, 'zh-CN');
  assert.ok(zhOutput.querySelector('.archive-report summary').textContent.includes('导出报告'));
  zhCase.dom.window.close();
});

test('resolveLocale falls back cleanly to en for unsupported locales and normalizes zh variants', () => {
  assert.equal(resolveLocale({ uiLanguage: 'zh_CN' }), 'zh-CN');
  assert.equal(resolveLocale({ uiLanguage: 'zh-Hans' }), 'zh-CN');
  assert.equal(resolveLocale({ uiLanguage: 'en-GB' }), 'en');
  assert.equal(resolveLocale({ uiLanguage: 'ja' }), 'en');
  assert.equal(resolveLocale({ uiLanguage: 'fr-FR' }), 'en');
  assert.equal(resolveLocale({ uiLanguage: 'de-DE' }), 'en');
  assert.equal(t('fr', 'quiz.checkAnswer'), 'Check answer');
  assert.equal(t('zh-CN', 'quiz.checkAnswer'), '检查答案');
});
