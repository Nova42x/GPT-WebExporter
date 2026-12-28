import {createCssUrlRegex, decodeDataUrlText, inlineSvgUses} from './svg-assets.js';
import {createAccessibleDialog} from './accessible-dialog.js';
import {assetKindLabel,getArchiveBootstrapMessages,resolveLocale,t} from './i18n.js';
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const jsonForHtml = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function sanitizeHtml(document, html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script,iframe,object,embed,base,link,meta').forEach(e => e.remove());
  template.content.querySelectorAll('form').forEach(e=>e.replaceWith(...e.childNodes));
  template.content.querySelectorAll('*').forEach(e => {
    for (const a of [...e.attributes]) {
      if (/^on/i.test(a.name) || /^(?:srcdoc|nonce|integrity)$/i.test(a.name) || /^(?:javascript|vbscript):/i.test(a.value.trim())) e.removeAttribute(a.name);
    }
    if (e.tagName === 'A') { e.setAttribute('target','_blank'); e.setAttribute('rel','noopener noreferrer'); }
  });
  return template.innerHTML;
}

// CSS URLs are acquired once per original absolute URL. Nothing is fetched by the archive.
export async function inlineResources(snapshot, fetchAsset, report, progress = () => {}, locale) {
  const activeLocale = resolveLocale({locale: locale || snapshot.locale, htmlLang: snapshot.htmlAttrs?.lang});
  const cache = new Map();
  const cssCache = new Map();
  let running=0;const queue=[];
  const limited=async task=>{while(running>=6)await new Promise(resolve=>queue.push(resolve));running++;try{return await task();}finally{running--;queue.shift()?.();}};
  const fetchCss = url => {
    if (!cssCache.has(url)) cssCache.set(url, limited(() => fetchAsset(url)));
    return cssCache.get(url);
  };
  const acquire = (url, base, purpose) => {
    if (!url || /^(?:data:|#)/i.test(url)) return Promise.resolve(url);
    let absolute; try { absolute = new URL(url, base).href; } catch { return Promise.resolve(''); }
    if (!/^(?:https?:|blob:)/.test(absolute)) return Promise.resolve('');
    if (!cache.has(absolute)) cache.set(absolute, (async () => {
      try {
        const result = await limited(()=>fetchAsset(absolute));
        if (!result?.dataUrl) throw new Error(t(activeLocale,'archive.errorEmptyResponse'));
        report.assets.saved++;
        return result.dataUrl;
      } catch (error) {
        report.assets.failed++;
        report.warnings.push(t(activeLocale,'archive.warningAssetNotSaved',{purpose,url:absolute.split('?')[0],message:error.message}));
        return ''; // Never leave an authenticated or expiring URL in an offline file.
      }
    })());
    return cache.get(absolute);
  };
  async function rewriteCss(text, base, depth = 0, ancestors = new Set()) {
    if (depth > 8) { report.warnings.push(t(activeLocale,'archive.warningCssImportDepth')); return ''; }
    const imports = [...text.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?([^;]*);/gi)];
    if (imports.length) {
      const resolved = await Promise.all(imports.map(async match => {
        try {
          const url = new URL(match[1], base).href;
          if (ancestors.has(url)) return '';
          const response = await fetchCss(url);
          const nextAncestors = new Set(ancestors);
          nextAncestors.add(url);
          const imported = await rewriteCss(response.text ?? decodeDataUrlText(response.dataUrl), url, depth + 1, nextAncestors);
          return match[2].trim() ? `@media ${match[2].trim()}{${imported}}` : imported;
        } catch (error) {
          report.warnings.push(t(activeLocale,'archive.warningCssImportNotSaved',{url:match[1],message:error.message}));
          return '';
        }
      }));
      let rebuilt = '', cursor = 0;
      for (let i = 0; i < imports.length; i++) {
        const match = imports[i];
        rebuilt += text.slice(cursor, match.index) + resolved[i];
        cursor = match.index + match[0].length;
      }
      text = rebuilt + text.slice(cursor);
    }
    const refs = [...text.matchAll(createCssUrlRegex())];
    const replacements = await Promise.all(refs.map(async m => [m[0], await acquire(m[1] ?? m[2] ?? m[3], base, assetKindLabel(activeLocale,'styleResource'))]));
    const map = new Map(replacements);
    return text.replace(createCssUrlRegex(), m => `url("${map.get(m) || ''}")`);
  }
  let completedStyles = 0;
  const css = (await Promise.all(snapshot.styles.map(async (sheet, i) => {
    try {
      const href = sheet.href ? (snapshot.url ? new URL(sheet.href, snapshot.url).href : new URL(sheet.href).href) : sheet.href;
      const text = sheet.text ?? (await fetchCss(href)).text;
      if (typeof text !== 'string') throw new Error(t(activeLocale,'archive.errorStylesheetNotText'));
      return await rewriteCss(text, href || snapshot.url, 0, href ? new Set([href]) : new Set());
    } catch (error) {
      report.warnings.push(t(activeLocale,'archive.warningStylesheetNotSaved',{target:sheet.href || i,message:error.message}));
      return null;
    } finally {
      completedStyles++;
      progress(t(activeLocale,'archive.progressSavingStyle',{current:completedStyles,total:snapshot.styles.length}));
    }
  }))).filter(item => item !== null);
  // Resources in current visible DOM also cover CSS backgrounds and attachments.
  const replacements = await Promise.all(snapshot.assets.map(async item => ({...item, dataUrl: await acquire(item.url, snapshot.url, assetKindLabel(activeLocale, item.kind || 'image'))})));
  const resourceMap = Object.fromEntries(replacements.map(item => [item.url, item.dataUrl]));
  for (const item of replacements) {
    if (item.absoluteUrl) resourceMap[item.absoluteUrl] = item.dataUrl;
  }
  return {css:css.join('\n'),resourceMap};
}

function packResourceMap(resourceMap) {
  const assets = [];
  const assetIds = new Map();
  const resourceIndex = Object.create(null);
  for (const [key, value] of Object.entries(resourceMap || {})) {
    if (typeof value !== 'string') continue;
    let id = assetIds.get(value);
    if (id === undefined) {
      id = assets.length;
      assets.push(value);
      assetIds.set(value, id);
    }
    resourceIndex[key] = id;
  }
  return {assets, resourceIndex};
}


const ARCHIVE_CSS = `
html,body{margin:0;min-height:100%;height:auto;overflow-x:hidden;overflow-y:auto;background:var(--color-background-execution-output,var(--color-token-main-surface-primary,#fcfcfc));color:var(--color-text,var(--color-text-primary,#0d0d0d));font-family:var(--font-sans-default,ui-sans-serif),system-ui,sans-serif}
.archive-shell{max-width:var(--archive-width,800px);margin:0 auto;padding:24px 24px 80px}
.archive-header{padding:12px 0 24px;border-bottom:1px solid var(--color-border,#444);margin-bottom:32px}
.archive-header h1{font-size:22px;margin:0 0 8px}.archive-header p,.archive-report{font-size:13px;color:var(--color-text-secondary,#b4b4b4);line-height:1.7}
.archive-message{margin:24px 0 40px;min-width:0}.archive-role{font-size:12px;opacity:.65;margin:0 0 12px}.archive-user{padding:0;background:none;max-width:100%;margin-left:auto}
.archive-frame{display:block;border:0;width:100%;min-height:300px;color-scheme:normal;background:transparent;overflow:hidden}.archive-frame[hidden]{display:none}.archive-message img{max-width:100%;height:auto}
.archive-image-trigger{display:inline-block;padding:0;border:0;background:transparent;color:inherit;max-width:100%;cursor:zoom-in;line-height:0;border-radius:4px}.archive-image-trigger:focus-visible{outline:2px solid var(--color-text,var(--color-text-primary,#0d0d0d));outline-offset:2px}
.archive-report{border-top:1px solid var(--color-border,#444);padding-top:16px}.archive-static-warning{font-size:12px;color:#d99b30;margin-bottom:10px}
.archive-toolbar{display:flex;gap:8px;margin-top:12px}.archive-toolbar button{background:transparent;color:inherit;border:1px solid var(--color-border,#666);border-radius:8px;padding:5px 10px;cursor:pointer}
.archive-dialog{--archive-dialog-bg:var(--color-background-execution-output,var(--color-token-main-surface-primary,#fcfcfc));--archive-dialog-fg:var(--color-text,var(--color-text-primary,#0d0d0d));--archive-dialog-muted:var(--color-text-secondary,#555);--archive-dialog-border:var(--color-border,#d4d4d4);--archive-dialog-surface:var(--color-token-main-surface-secondary,#f4f4f4);--archive-dialog-btn-hover:rgba(0,0,0,.06);box-sizing:border-box;width:min(560px,90vw);max-width:94vw;max-height:94vh;padding:20px;border-radius:12px;border:1px solid var(--archive-dialog-border);background:var(--archive-dialog-bg);color:var(--archive-dialog-fg);font-family:inherit;box-shadow:0 16px 48px rgba(0,0,0,.28)}
[data-theme="dark"] .archive-dialog,.dark .archive-dialog{--archive-dialog-bg:var(--color-background-execution-output,var(--color-token-main-surface-primary,#212121));--archive-dialog-fg:var(--color-text,var(--color-text-primary,#ececec));--archive-dialog-muted:var(--color-text-secondary,#b4b4b4);--archive-dialog-border:var(--color-border,#444);--archive-dialog-surface:var(--color-token-main-surface-secondary,#2f2f2f);--archive-dialog-btn-hover:rgba(255,255,255,.08);color-scheme:dark}
.archive-dialog::backdrop{background:rgba(0,0,0,.55);backdrop-filter:blur(2px)}
[data-theme="dark"] .archive-dialog::backdrop,.dark .archive-dialog::backdrop{background:rgba(0,0,0,.72)}
.archive-dialog p{margin:0 0 12px;font-size:14px;line-height:1.5;color:var(--archive-dialog-fg)}
.archive-dialog textarea{box-sizing:border-box;width:100%;min-height:180px;padding:10px 12px;border-radius:8px;border:1px solid var(--archive-dialog-border);background:var(--archive-dialog-surface);color:var(--archive-dialog-fg);font-family:inherit;font-size:14px;line-height:1.6;resize:vertical}
.archive-dialog textarea:focus{outline:2px solid var(--archive-dialog-border);outline-offset:1px}
.archive-dialog-status{margin:8px 0 0;font-size:13px;line-height:1.4;color:var(--archive-dialog-muted)}
.archive-dialog-status:empty{display:none}
.archive-dialog-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px}
.archive-dialog button,.archive-dialog a{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 14px;border-radius:8px;border:1px solid var(--archive-dialog-border);background:var(--archive-dialog-surface);color:var(--archive-dialog-fg);font-family:inherit;font-size:13px;line-height:1.4;text-decoration:none;cursor:pointer}
.archive-dialog button:hover,.archive-dialog a:hover{background:var(--archive-dialog-btn-hover)}
.archive-dialog button[data-primary]{background:var(--archive-dialog-fg);color:var(--archive-dialog-bg);border-color:var(--archive-dialog-fg)}
.archive-dialog button[data-primary]:hover{opacity:.88}
.archive-dialog-actions .archive-dialog-close{margin-left:auto}
.archive-dialog--lightbox{width:fit-content;padding:16px}
.archive-dialog--lightbox img{display:block;margin:0 auto;max-width:88vw;max-height:76vh;object-fit:contain;border-radius:6px}
.archive-dialog--lightbox .archive-dialog-actions{justify-content:center;margin-top:12px}
.archive-dialog--lightbox .archive-dialog-close{margin-left:0}
@media(max-width:600px){.archive-shell{padding:16px 12px 48px}.archive-user{max-width:95%}}@media print{.archive-toolbar{display:none}}
`;

function frameBootstrap() {
  const root = document.getElementById('root');
  let initialized = false;
  const send = (type, extra = {}) => parent.postMessage({archive:true,type,...extra}, '*');
  const observeSize = () => send('height', {height:Math.ceil(Math.max(root.scrollHeight,root.getBoundingClientRect().height))+8});
  window.addEventListener('message', async event => {
    if(event.source===parent&&event.data?.type==='archive-measure'){observeSize();setTimeout(observeSize,100);return;}
    if(event.source===parent&&event.data?.type==='archive-theme'){document.documentElement.setAttribute('data-theme',event.data.theme);document.documentElement.classList.toggle('dark',event.data.theme==='dark');return;}
    if (event.source !== parent || event.data?.type !== 'archive-init' || initialized) return;
    initialized = true;
    const {record, runtime, css, templates, htmlAttrs, resourceMap, locale, messages} = event.data;
    try {
      Object.entries(htmlAttrs || {}).forEach(([k,v]) => document.documentElement.setAttribute(k,v));
      if (locale && !document.documentElement.getAttribute('lang')) document.documentElement.setAttribute('lang', locale);
      const style = document.createElement('style');
      style.textContent = css + '\nhtml,body{margin:0!important;padding:0!important;min-height:0!important;height:auto!important;background:transparent!important;overflow:hidden!important}#root{min-width:0;min-height:0!important;height:auto!important;max-height:none!important}';
      document.head.appendChild(style);
      const script = document.createElement('script'); script.textContent = runtime; document.body.appendChild(script);
      new ResizeObserver(observeSize).observe(root);
      new MutationObserver(observeSize).observe(root,{childList:true,subtree:true,characterData:true});
      let failed=false;
      await window.ChatGPTOffline.mountArchivedComponent(root, record, {...templates, resourceMap, locale},{locale,onAction:payload=>{if(payload.type==='open-link'){send('open-link',{url:payload.url});return true;}if(payload.type==='followup'){send('followup',{prompt:payload.prompt});return true;}return false;},onError:error=>{failed=true;send('error',{message:error.message});},onReady:details=>{
        if(details.unsupported?.length){failed=true;send('error',{message:(messages?.unsupportedComponents||'Unsupported components: ')+details.unsupported.join(', ')});}
      }});
      if(!failed){send('mounted'); observeSize();}
    } catch(error) { send('error',{message:error.message}); }
  });
  send('ready');
}

function archiveBootstrap(createAccessibleDialog) {
  const data = JSON.parse(document.getElementById('archive-data').textContent);
  const messages = data.messages || {};
  const components = Array.isArray(data.components) ? data.components : [];
  const css = typeof data.css === 'string' ? data.css : (document.getElementById('archive-page-css')?.textContent || '');
  const resourceMap = data.resourceMap || (Array.isArray(data.assets) && data.resourceIndex
    ? Object.fromEntries(Object.entries(data.resourceIndex).map(([key, index]) => [key, data.assets[index] ?? '']))
    : {});
  const frames = Array.from(document.querySelectorAll('.archive-frame'));
  const citationURLs=record=>{
    const urls=new Set(),queue=[record.appData,record.contentReferences];
    while(queue.length){const value=queue.pop();if(!value||typeof value!=='object')continue;for(const [key,child]of Object.entries(value)){if(['url','href','source_url','sourceUrl'].includes(key)&&typeof child==='string'&&/^https?:\/\//i.test(child))urls.add(child);else if(child&&typeof child==='object')queue.push(child);}}
    return urls;
  };
  const allowedLinks=components.map(item=>citationURLs(item.record));
  const sourceUrl=typeof data.sourceUrl==='string'&&/^https?:\/\//i.test(data.sourceUrl.trim())?data.sourceUrl.trim():'';
  const enableBackdropClose=dialog=>{
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      const inside=rect.width>0&&rect.height>0&&event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom;
      if(!inside)dialog.close();
    });
  };
  window.addEventListener('message', event => {
    const index = frames.findIndex(f => f.contentWindow === event.source);
    if (index < 0 || event.data?.archive !== true) return;
    const frame = frames[index], item = components[index];
    if (event.data.type === 'ready') {
      event.source.postMessage({type:'archive-init',record:item.record,runtime:data.runtime,css,templates:data.templates,htmlAttrs:data.htmlAttrs,resourceMap,locale:data.locale,messages}, '*');
    } else if (event.data.type === 'height' && Number.isFinite(event.data.height)) {
      frame.style.height = Math.min(1000000,Math.max(100,event.data.height))+'px';
    } else if (event.data.type === 'mounted') {
      frame.parentElement.querySelector('.archive-fallback').hidden = true;
      frame.hidden = false;
      event.source.postMessage({type:'archive-measure'},'*');
    } else if (event.data.type === 'error') {
      const fallback = frame.parentElement.querySelector('.archive-fallback');
      fallback.hidden=false; frame.hidden=true;
      const note=document.createElement('p'); note.className='archive-static-warning'; note.textContent=(messages.fallbackErrorPrefix||'Interactive component failed to start; showing the saved native snapshot: ')+event.data.message; fallback.prepend(note);
    } else if(event.data.type==='open-link'&&allowedLinks[index].has(event.data.url)){
      window.open(event.data.url,'_blank','noopener,noreferrer');
    } else if(event.data.type==='followup'){
      const status=document.createElement('p');status.className='archive-dialog-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const actions=document.createElement('div');actions.className='archive-dialog-actions';
      const copy=document.createElement('button');copy.type='button';copy.setAttribute('data-primary','');copy.textContent=messages.copyPrompt||'Copy prompt';
      const modal=createAccessibleDialog({
        doc:document,
        title:messages.followupTitle||'Original follow-up prompt',
        description:messages.followupPrompt||'The original follow-up prompt has been preserved. Copy it and return to the original conversation to continue.',
        field:{label:messages.followupFieldLabel||'Follow-up prompt',value:String(event.data.prompt||'')},
        content:[status,actions],
        closeLabel:messages.close||'Close',
        removeOnClose:true,
      });
      modal.dialog.className='archive-dialog';
      modal.closeButton.className='archive-dialog-close';modal.closeButton.removeAttribute('style');
      let statusTimer;
      const showStatus=text=>{status.textContent=text;clearTimeout(statusTimer);statusTimer=setTimeout(()=>{status.textContent='';},3000);};
      copy.onclick=async()=>{
        const prompt=modal.fieldEl;const text=prompt.value;let copied=false;
        try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);copied=true;}}catch{}
        if(!copied){prompt.focus();prompt.select();try{copied=!!document.execCommand?.('copy');}catch{}}
        if(copied){showStatus(messages.copied||'Copied');}else{prompt.focus();prompt.select();showStatus(messages.copyFailedManual||'Copy failed. Press Ctrl+C / Cmd+C to copy manually.');}
      };
      actions.append(copy);
      if(sourceUrl){
        const open=document.createElement('a');open.href=sourceUrl;open.target='_blank';open.rel='noopener noreferrer';open.textContent=messages.openOriginal||'Open original conversation';
        actions.append(open);
      }
      actions.append(modal.closeButton);
      enableBackdropClose(modal.dialog);
      modal.dialog.addEventListener('close',()=>clearTimeout(statusTimer));
      modal.open();
    }
  });
  document.getElementById('archive-print')?.addEventListener('click',()=>window.print());
  document.addEventListener('click',event=>{
    const trigger=event.target.closest?.('.archive-message button.archive-image-trigger');
    const image=trigger?.querySelector('img')||event.target.closest?.('.archive-message img');
    if(!/^data:/i.test(image?.src||''))return;
    const title=(image.alt||'').trim()||messages.imagePreview||'Image preview';
    const full=document.createElement('img');full.src=image.src;full.alt=image.alt||title;
    const actions=document.createElement('div');actions.className='archive-dialog-actions';
    const modal=createAccessibleDialog({
      doc:document,
      title,
      content:[full,actions],
      closeLabel:messages.close||'Close',
      removeOnClose:true,
    });
    modal.dialog.className='archive-dialog archive-dialog--lightbox';
    modal.heading.style.maxHeight='3em';modal.heading.style.overflow='hidden';
    modal.closeButton.className='archive-dialog-close';modal.closeButton.removeAttribute('style');
    actions.append(modal.closeButton);
    enableBackdropClose(modal.dialog);
    modal.open();
  });
  document.getElementById('archive-theme')?.addEventListener('click',()=>{
    const theme=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';
    document.documentElement.setAttribute('data-theme',theme);document.documentElement.classList.toggle('dark',theme==='dark');
    // Original CSS variables can be tied to original theme classes; mirror them in frames.
    frames.forEach(f=>f.contentWindow?.postMessage({type:'archive-theme',theme},'*'));
  });
  if (frames.length && data.frameBootstrap) {
    const bootstrap=data.frameBootstrap;
    const csp="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
    const srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"></head><body><div id="root"></div><script>'+bootstrap+'<\/script></body></html>';
    frames.forEach(frame=>{frame.srcdoc=srcdoc;});
  }
}

export async function buildArchive(snapshot, {runtimeSource, fetchAsset, onProgress = () => {}, locale: requestedLocale}) {
  const locale = resolveLocale({locale: requestedLocale || snapshot.locale, htmlLang: snapshot.htmlAttrs?.lang});
  const report = {version:1,locale,exportedAt:new Date().toISOString(),messages:snapshot.messages.length,interactive:0,static:0,assets:{saved:0,failed:0},warnings:[...(snapshot.warnings||[])]};
  const {css,resourceMap} = await inlineResources(snapshot,fetchAsset,report,onProgress,locale);
  const components=[];
  const spriteCache=new Map();
  const rewriteHtml = (html, {wrapImages = false} = {}) => {
    const document = snapshot.document;
    if (!document) throw new Error(t(locale,'archive.errorMissingDocument'));
    const template=document.createElement('template');template.innerHTML=sanitizeHtml(document,html);
    template.content.querySelectorAll('[src],[poster],image').forEach(e=>{
      for(const name of ['src','poster','href','xlink:href']) {
        if(!e.hasAttribute(name))continue;
        const url=e.getAttribute(name); if(url?.startsWith('#')||url?.startsWith('data:'))continue;
        e.setAttribute(name,resourceMap[url]||resourceMap[new URL(url,snapshot.url).href]||'');
      }
      e.removeAttribute('srcset');e.removeAttribute('loading');
    });
    if (wrapImages) {
      for (const img of [...template.content.querySelectorAll('img')]) {
        const src = img.getAttribute('src') || '';
        if (!/^data:/i.test(src) || img.closest('a,button')) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'archive-image-trigger';
        if (!(img.getAttribute('alt') || '').trim()) button.setAttribute('aria-label', t(locale, 'archive.viewFullImage'));
        img.before(button);
        button.append(img);
      }
    }
    const flattened=inlineSvgUses(document,template.innerHTML,resourceMap,snapshot.url,spriteCache,locale);
    report.warnings.push(...flattened.warnings);
    return flattened.html;
  };
  const messages=snapshot.messages.map(message=>{
    const fallback=rewriteHtml(message.html,{wrapImages:true});
    const role=message.role==='user'?t(locale,'archive.roleUser'):'ChatGPT';
    const record=message.component;
    if(record?.code && runtimeSource){
      const index=components.length; components.push({record});report.interactive++;
      return `<section class="archive-message" data-message-id="${escapeHtml(message.id)}"><p class="archive-role">${escapeHtml(role)}</p><div class="archive-fallback">${fallback}</div><iframe hidden class="archive-frame" data-archive-index="${index}" title="${escapeHtml(t(locale,'archive.frameTitle',{role,index:index+1}))}" sandbox="allow-scripts" scrolling="no"></iframe></section>`;
    }
    report.static++;
    return `<section class="archive-message ${message.role==='user'?'archive-user':''}" data-message-id="${escapeHtml(message.id)}"><p class="archive-role">${escapeHtml(role)}</p>${fallback}</section>`;
  }).join('\n');
  if(!report.interactive)report.warnings.push(t(locale,'archive.warningNoInteractiveSource'));
  const sourceUrl=typeof snapshot.url==='string'&&/^https?:\/\//i.test(snapshot.url.trim())?snapshot.url.trim():'';
  const htmlAttrsObj={...(snapshot.htmlAttrs||{}),lang:snapshot.htmlAttrs?.lang||locale};
  const bootstrapMessages=getArchiveBootstrapMessages(locale);
  let data;
  if(components.length){
    const templates={...(snapshot.templates||{}),locale};
    for(const key of ['widgetHtml','codeBlocks','math','quizTemplates']){
      if(templates[key])templates[key]=Object.fromEntries(Object.entries(templates[key]).map(([id,html])=>[id,rewriteHtml(html)]));
    }
    const {assets,resourceIndex}=packResourceMap(resourceMap);
    data={locale,messages:bootstrapMessages,runtime:runtimeSource,assets,resourceIndex,templates,htmlAttrs:htmlAttrsObj,...(sourceUrl?{sourceUrl}:{}),components,frameBootstrap:`(${frameBootstrap.toString()})();`};
  }else{
    data={locale,messages:bootstrapMessages,...(sourceUrl?{sourceUrl}:{}),components:[]};
  }
  const attrs=Object.entries(htmlAttrsObj).filter(([key])=>['class','lang','dir','data-theme','style'].includes(key)).map(([key,value])=>`${key}="${escapeHtml(value)}"`).join(' ');
  const reportSummary=report.warnings.length?t(locale,'archive.reportSummaryWithWarnings',{count:report.warnings.length}):t(locale,'archive.reportSummary');
  const html=`<!doctype html><html ${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-src 'self' about:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>${escapeHtml(snapshot.title)}</title><style id="archive-page-css">${css.replace(/<\/style/gi,'<\\/style')}</style><style>${ARCHIVE_CSS}</style></head><body><main class="archive-shell" style="--archive-width:${Number(snapshot.width)||800}px"><header class="archive-header"><h1>${escapeHtml(snapshot.title)}</h1><p>${escapeHtml(t(locale,'archive.metaSummary',{messages:report.messages,interactive:report.interactive}))}</p>${sourceUrl?`<p><a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t(locale,'archive.openOriginal'))}</a></p>`:""}<div class="archive-toolbar"><button id="archive-print">${escapeHtml(t(locale,'archive.print'))}</button></div></header>${messages}<details class="archive-report"><summary>${escapeHtml(reportSummary)}</summary><p>${escapeHtml(t(locale,'archive.reportDetails',{saved:report.assets.saved,failed:report.assets.failed}))}</p><ul>${report.warnings.map(w=>`<li>${escapeHtml(w)}</li>`).join('')}</ul></details></main><script id="archive-report" type="application/json">${jsonForHtml(report)}</script><script id="archive-data" type="application/json">${jsonForHtml(data)}</script><script>(${archiveBootstrap.toString()})(${createAccessibleDialog.toString()});</script></body></html>`;
  return {html,report};
}
