const MESSAGES = {
  en: {
    'common.close': 'Close',
    'error.exportCancelled': 'Export cancelled',
    'error.assetTooLarge': 'Single resource exceeds 50 MB',

    'asset.image': 'Image',
    'asset.media': 'Media',
    'asset.illustration': 'Illustration',
    'asset.svgIcon': 'SVG icon',
    'asset.styleResource': 'Style resource',

    'collector.errorNavigatedAway': 'Navigated away from the conversation during export. Please reopen the target conversation and export again.',
    'collector.progressRefreshSource': 'Refreshing source data for the current conversation',
    'collector.errorMissingSource': 'Returned page did not contain source data for the current conversation',
    'collector.warningRefreshFailed': 'Failed to refresh page source data: {message}. Replies without source data will keep their static snapshot.',
    'collector.progressCheckingHistory': 'Checking message history ({count} found)',
    'collector.warningHistoryTimeout': 'History loading reached the time limit; please verify the exported message count.',
    'collector.warningConversationTooLong': 'Conversation length exceeded the collection limit; please verify the last messages.',
    'collector.progressExtracting': 'Extracting interactive source code and state',
    'collector.warningStaleConversationData': 'The page still held initialization data from another conversation; it was discarded and only the current conversation was saved.',
    'collector.errorNoMessages': 'No messages were found in the current conversation. Please open a complete ChatGPT conversation, wait for replies to finish, and try again.',
    'collector.warningStreaming': 'A reply is still streaming; the archive only includes content available at export time.',
    'collector.errorProxyOrigin': 'Page asset proxy only allows same-origin or blob resources',

    'captureScope.warningUnmatchedMessages': 'Skipped {count} residual page message(s) that did not match the current conversation.',

    'transport.warningPayloadTooLarge': 'A conversation data page exceeded 50 MB and was not added to the source cache.',
    'transport.warningInvalidJson': 'A conversation data page was not valid JSON and its contents were not executed.',
    'transport.warningNoResponse': 'Source request observer did not respond; using data embedded in the page.',

    'extractor.warningNonLiteralEnqueue': 'A hydration enqueue argument was not a literal string; it was not executed.',
    'extractor.errorExpectedReference': 'expected a reference table or reference',
    'extractor.warningParseRecord': 'Could not parse a hydration record: {message}',
    'extractor.warningUnresolvedRef': 'Unresolved hydration reference {index}.',
    'extractor.warningUnresolvedPromise': 'Hydration promise {id} has not resolved.',
    'extractor.warningRejectedPromise': 'Hydration promise {id} was rejected.',
    'extractor.warningUnsupportedType': 'Unsupported hydration type {type} was preserved as data.',
    'extractor.warningUnsupportedKey': 'Hydration object used an unsupported key encoding.',
    'extractor.warningMissingCurrentNode': 'The current branch node was missing from the conversation mapping.',
    'extractor.warningUnloadedAncestor': 'The conversation branch has an unloaded ancestor.',
    'extractor.warningInvalidRootsOnly': 'rootsOnly must be an array of captured plain JSON roots.',
    'extractor.warningDifferentConversationId': 'Captured conversation data with a different conversation ID was ignored.',
    'extractor.warningNoHydrationData': 'No conversation hydration data was found; rendered DOM remains available.',
    'extractor.warningPaginated': 'Conversation hydration is paginated; additional messages must be loaded before export.',
    'extractor.defaultTitle': 'ChatGPT conversation',
    'extractor.warningIgnoredSources': 'Conversation sources with a different or missing conversation ID were ignored.',
    'extractor.warningIncompleteProgram': 'A newer incomplete program for message {id} did not replace its complete captured component.',

    'svg.errorNotSvgDataUrl': 'SVG sprite resource is not an SVG data URL',
    'svg.errorNoSymbolFragment': 'SVG use has no symbol fragment',
    'svg.errorSpriteNotSaved': 'SVG sprite was not saved',
    'svg.errorSpriteParseFailed': 'SVG sprite XML could not be parsed',
    'svg.errorSymbolMissing': 'SVG symbol {id} is missing',
    'svg.warningNotSaved': 'SVG icon was not saved: {href} ({message})',
    'svg.errorCyclicReference': 'SVG sprite contains a cyclic use reference',

    'archive.errorEmptyResponse': 'Empty resource response',
    'archive.warningAssetNotSaved': '{purpose} was not saved: {url} ({message})',
    'archive.warningCssImportDepth': 'CSS @import nesting was too deep; recursion stopped.',
    'archive.warningCssImportNotSaved': 'CSS @import was not saved: {url} ({message})',
    'archive.progressSavingStyle': 'Saving stylesheet {current}/{total}',
    'archive.errorStylesheetNotText': 'Stylesheet is not text',
    'archive.warningStylesheetNotSaved': 'Stylesheet was not saved: {target} ({message})',
    'archive.errorMissingDocument': 'Archive builder requires a DOM document to sanitize static snapshots',
    'archive.roleUser': 'You',
    'archive.frameTitle': '{role} interactive reply {index}',
    'archive.warningNoInteractiveSource': 'No recoverable DIL source code was found; saved native static content.',
    'archive.metaSummary': 'Offline archive · {messages} messages · {interactive} interactive replies',
    'archive.openOriginal': 'Open original conversation',
    'archive.print': 'Print',
    'archive.reportSummary': 'Export report',
    'archive.reportSummaryWithWarnings': 'Export report ({count} notices)',
    'archive.reportDetails': 'Saved {saved} resources, {failed} failed. Currently selected conversation branch; ungenerated follow-up replies are not included in the archive.',
    'archive.unsupportedComponents': 'Unsupported components: ',
    'archive.fallbackErrorPrefix': 'Interactive component failed to start; showing the saved native snapshot: ',
    'archive.followupTitle': 'Original follow-up prompt',
    'archive.followupPrompt': 'The original follow-up prompt has been preserved. Copy it and return to the original conversation to continue.',
    'archive.followupFieldLabel': 'Follow-up prompt',
    'archive.copyPrompt': 'Copy prompt',
    'archive.copied': 'Copied',
    'archive.copyFailedManual': 'Copy failed. Press Ctrl+C / Cmd+C to copy manually.',
    'archive.imagePreview': 'Image preview',
    'archive.viewFullImage': 'View full image',

    'codeBlock.enableWrap': 'Enable word wrap',
    'codeBlock.disableWrap': 'Disable word wrap',
    'codeBlock.copied': 'Copied',
    'codeBlock.copyFallback': 'Code selected — press Ctrl+C to copy',

    'runtime.followupNotice': 'This action requires generating a new reply. The original prompt has been preserved so you can copy it and continue in the original conversation.',
    'runtime.citationInRecord': 'Citation preserved in the original record',
    'runtime.citationSource': 'Source',
    'runtime.citationDialogLabel': 'Citation source',
    'runtime.errorNoRender': 'Component source did not call DIL.render',
    'runtime.errorRenderFailed': 'Interactive component failed to load: {message}',

    'quiz.defaultTitle': 'Quiz',
    'quiz.completedScore': 'Quiz complete: {score} / {total} correct',
    'quiz.correctAnswerItem': 'Correct answer: {label}. {feedback}',
    'quiz.yourAnswerItem': 'Your answer: {label}. {feedback}',
    'quiz.restart': 'Restart quiz',
    'quiz.next': 'Next',
    'quiz.previous': 'Previous',
    'quiz.checkAnswer': 'Check answer',
    'quiz.copied': 'Quiz copied',
    'quiz.copyFailed': 'Copy failed; full question data is preserved in the exported file',
    'quiz.continuePractice': 'Continue practicing',
    'quiz.correct': 'Correct',
    'quiz.reviewExplanation': 'Review the explanation to see the correct answer',
    'quiz.preservedExplanation': 'Preserved answer explanation from the original conversation',
    'quiz.hint': 'Hint',
  },
  'zh-CN': {
    'common.close': '关闭',
    'error.exportCancelled': '导出已取消',
    'error.assetTooLarge': '单项资源超过 50 MB',

    'asset.image': '图片',
    'asset.media': '媒体',
    'asset.illustration': '图示',
    'asset.svgIcon': 'SVG 图标',
    'asset.styleResource': '样式资源',

    'collector.errorNavigatedAway': '导出期间切换了对话，请在目标对话重新导出。',
    'collector.progressRefreshSource': '刷新当前对话的源码数据',
    'collector.errorMissingSource': '返回的页面未包含当前对话源码',
    'collector.warningRefreshFailed': '当前页面源码刷新失败：{message}。缺少源码的回答将保留静态快照。',
    'collector.progressCheckingHistory': '检查历史消息，已找到 {count} 条',
    'collector.warningHistoryTimeout': '历史消息加载达到时间上限，请核对导出消息数。',
    'collector.warningConversationTooLong': '对话长度超过采集范围，请核对末尾消息。',
    'collector.progressExtracting': '提取原版交互源码和状态',
    'collector.warningStaleConversationData': '页面保留了其他对话的初始化数据，已丢弃该数据，仅保存当前对话内容。',
    'collector.errorNoMessages': '没有找到当前对话消息。请打开完整的 ChatGPT 对话页面，等待回复完成后重试。',
    'collector.warningStreaming': '当前有回复尚未生成完毕；存档只包含导出时已有的内容。',
    'collector.errorProxyOrigin': '页面资源代理只允许当前站点或 blob 资源',

    'captureScope.warningUnmatchedMessages': '未能匹配当前会话的 {count} 条页面残留消息，未导出。',

    'transport.warningPayloadTooLarge': '一页对话数据超过 50 MB，未加入源码缓存。',
    'transport.warningInvalidJson': '一页对话数据不是标准 JSON，未执行其内容。',
    'transport.warningNoResponse': '源码请求观察器没有响应；已使用页面内嵌数据。',

    'extractor.warningNonLiteralEnqueue': '一处水合入队参数不是字符串字面量，未执行其内容。',
    'extractor.errorExpectedReference': '预期为引用表或引用索引',
    'extractor.warningParseRecord': '无法解析一条水合记录：{message}',
    'extractor.warningUnresolvedRef': '未解析的水合引用 {index}。',
    'extractor.warningUnresolvedPromise': '水合 Promise {id} 尚未完成。',
    'extractor.warningRejectedPromise': '水合 Promise {id} 已被拒绝。',
    'extractor.warningUnsupportedType': '不支持的水合类型 {type} 已保留为普通数据。',
    'extractor.warningUnsupportedKey': '水合对象使用了不支持的键编码。',
    'extractor.warningMissingCurrentNode': '对话映射中缺少当前分支节点。',
    'extractor.warningUnloadedAncestor': '当前对话分支存在尚未加载的祖先消息。',
    'extractor.warningInvalidRootsOnly': 'rootsOnly 必须是已采集的纯 JSON 根节点数组。',
    'extractor.warningDifferentConversationId': '已忽略会话 ID 不同的采集数据。',
    'extractor.warningNoHydrationData': '未找到对话水合数据；已保留当前渲染的静态 DOM。',
    'extractor.warningPaginated': '对话水合数据已分页；导出前需要加载更多历史消息。',
    'extractor.defaultTitle': 'ChatGPT 对话',
    'extractor.warningIgnoredSources': '已忽略会话 ID 不同或缺失的对话数据源。',
    'extractor.warningIncompleteProgram': '消息 {id} 的较新不完整程序未覆盖已采集的完整组件。',

    'svg.errorNotSvgDataUrl': 'SVG 雪碧图资源不是有效的 SVG Data URL',
    'svg.errorNoSymbolFragment': 'SVG use 缺少符号片段标识',
    'svg.errorSpriteNotSaved': '未保存 SVG 雪碧图',
    'svg.errorSpriteParseFailed': '无法解析 SVG 雪碧图 XML',
    'svg.errorSymbolMissing': '缺少 SVG 符号 {id}',
    'svg.warningNotSaved': 'SVG 图标未保存：{href}（{message}）',
    'svg.errorCyclicReference': 'SVG 雪碧图存在循环引用',

    'archive.errorEmptyResponse': '资源响应为空',
    'archive.warningAssetNotSaved': '{purpose}未保存：{url}（{message}）',
    'archive.warningCssImportDepth': 'CSS import 层级过深，已停止递归',
    'archive.warningCssImportNotSaved': 'CSS import 未保存：{url}（{message}）',
    'archive.progressSavingStyle': '保存样式 {current}/{total}',
    'archive.errorStylesheetNotText': '样式表不是文本',
    'archive.warningStylesheetNotSaved': '样式表未保存：{target}（{message}）',
    'archive.errorMissingDocument': '打包器需要 DOM document 以清理静态快照',
    'archive.roleUser': '你',
    'archive.frameTitle': '{role} 的交互回答 {index}',
    'archive.warningNoInteractiveSource': '未发现可恢复的 DIL 源码；已保存原版静态内容。',
    'archive.metaSummary': '离线存档 · {messages} 条消息 · {interactive} 个交互回答',
    'archive.openOriginal': '打开原对话',
    'archive.print': '打印',
    'archive.reportSummary': '导出报告',
    'archive.reportSummaryWithWarnings': '导出报告（{count} 项提示）',
    'archive.reportDetails': '保存资源 {saved} 项，失败 {failed} 项。当前选中对话分支；未生成的后续回复不在存档内。',
    'archive.unsupportedComponents': '尚未支持的组件：',
    'archive.fallbackErrorPrefix': '交互组件启动失败，显示保存时的原版快照：',
    'archive.followupTitle': '原始后续提问',
    'archive.followupPrompt': '已保留原始提问，可复制后返回原对话继续。',
    'archive.followupFieldLabel': '后续提问内容',
    'archive.copyPrompt': '复制提问',
    'archive.copied': '已复制',
    'archive.copyFailedManual': '复制失败，请按 Ctrl+C / Cmd+C 手动复制',
    'archive.imagePreview': '图片预览',
    'archive.viewFullImage': '查看大图',

    'codeBlock.enableWrap': '启用自动换行',
    'codeBlock.disableWrap': '禁用自动换行',
    'codeBlock.copied': '已复制',
    'codeBlock.copyFallback': '已选中代码，请按 Ctrl+C 复制',

    'runtime.followupNotice': '此操作需要生成新回复。已保留原始提问，可复制后返回原对话继续。',
    'runtime.citationInRecord': '引用保留在原始记录中',
    'runtime.citationSource': '来源',
    'runtime.citationDialogLabel': '引用来源',
    'runtime.errorNoRender': '组件源码没有调用 DIL.render',
    'runtime.errorRenderFailed': '交互组件加载失败：{message}',

    'quiz.defaultTitle': '练习',
    'quiz.completedScore': '练习已完成：答对 {score} / {total} 题',
    'quiz.correctAnswerItem': '正确答案：{label}。{feedback}',
    'quiz.yourAnswerItem': '你的回答：{label}。{feedback}',
    'quiz.restart': '重新练习',
    'quiz.next': '下一步',
    'quiz.previous': '上一步',
    'quiz.checkAnswer': '检查答案',
    'quiz.copied': '已复制测验',
    'quiz.copyFailed': '复制失败，可查看导出文件中的完整题目数据',
    'quiz.continuePractice': '继续练习',
    'quiz.correct': '回答正确',
    'quiz.reviewExplanation': '请对照解析查看正确答案',
    'quiz.preservedExplanation': '已保留原对话的答题解析',
    'quiz.hint': '提示',
  },
};

const ASSET_KIND_MAP = {
  image: 'asset.image',
  '图片': 'asset.image',
  media: 'asset.media',
  '媒体': 'asset.media',
  illustration: 'asset.illustration',
  '图示': 'asset.illustration',
  svgIcon: 'asset.svgIcon',
  'SVG 图标': 'asset.svgIcon',
  styleResource: 'asset.styleResource',
  '样式资源': 'asset.styleResource',
};

export const SUPPORTED_LOCALES = Object.keys(MESSAGES);

export function normalizeLocale(input) {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().replace(/_/g, '-').toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'zh' || cleaned.startsWith('zh-')) return 'zh-CN';
  const exact = SUPPORTED_LOCALES.find(code => code.toLowerCase() === cleaned);
  if (exact) return exact;
  const base = cleaned.split('-')[0];
  const byBase = SUPPORTED_LOCALES.find(code => code.toLowerCase() === base || code.toLowerCase().startsWith(base + '-'));
  return byBase || 'en';
}

export function resolveLocale(sources = {}) {
  if (typeof sources === 'string') return normalizeLocale(sources) || 'en';
  const { locale, uiLanguage, navigatorLanguage, htmlLang } = sources || {};
  const chromeUiLang = uiLanguage ?? (typeof chrome !== 'undefined' && typeof chrome.i18n?.getUILanguage === 'function' ? chrome.i18n.getUILanguage() : undefined);
  const browserNavLang = navigatorLanguage ?? (typeof window !== 'undefined' ? window.navigator?.language : undefined);
  const candidates = [locale, chromeUiLang, browserNavLang, htmlLang, globalThis.navigator?.language];
  for (const candidate of candidates) {
    const normalized = normalizeLocale(candidate);
    if (normalized) return normalized;
  }
  return 'en';
}

export function t(locale, key, params = {}) {
  const lang = normalizeLocale(locale) || 'en';
  const template = MESSAGES[lang]?.[key] ?? MESSAGES.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
}

export function assetKindLabel(locale, kind) {
  const key = ASSET_KIND_MAP[kind];
  return key ? t(locale, key) : (kind || t(locale, 'asset.image'));
}

export function getArchiveBootstrapMessages(locale) {
  return {
    unsupportedComponents: t(locale, 'archive.unsupportedComponents'),
    fallbackErrorPrefix: t(locale, 'archive.fallbackErrorPrefix'),
    followupTitle: t(locale, 'archive.followupTitle'),
    followupPrompt: t(locale, 'archive.followupPrompt'),
    followupFieldLabel: t(locale, 'archive.followupFieldLabel'),
    copyPrompt: t(locale, 'archive.copyPrompt'),
    copied: t(locale, 'archive.copied'),
    copyFailedManual: t(locale, 'archive.copyFailedManual'),
    openOriginal: t(locale, 'archive.openOriginal'),
    imagePreview: t(locale, 'archive.imagePreview'),
    close: t(locale, 'common.close'),
  };
}

export function applyI18nAttributes(document, getMessage, locale) {
  if (locale && document.documentElement) document.documentElement.lang = locale;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n');
    const translated = getMessage?.(key);
    if (translated) node.textContent = translated;
  }
}
