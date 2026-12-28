import {extractConversationData,mergeConversationSources} from './extractor.js';
import {captureStyleTemplates} from './components.js';
import {sanitizeHtml} from './archive.js';
import {readTransportBridge} from './transport-bridge.js';
import {displayedMessageRoots,restrictToCurrentMessages} from './capture-scope.js';
import {captureControlState} from './control-state.js';
import {resolveLocale,t} from './i18n.js';

const delay = ms => new Promise(resolve => setTimeout(resolve,ms));

function messageRoots(document) {
  return displayedMessageRoots(document);
}

function messageRole(root) {
  return root.querySelector('[data-conversation-role]')?.getAttribute('data-conversation-role') || root.getAttribute('data-message-author-role') || root.querySelector('[data-message-author-role]')?.getAttribute('data-message-author-role') || (/assistant/.test(root.getAttribute('data-turn')||root.getAttribute('data-content-search-unit-key')||'')?'assistant':'user');
}

function messageId(root) {
  return root.getAttribute('data-message-id') || root.getAttribute('data-chatgpt-search-message-ids')?.split(/\s+/)[0] || root.querySelector('[data-message-id]')?.getAttribute('data-message-id') || root.getAttribute('data-content-search-unit-key');
}

function findScrollport(root, document) {
  for(let p=root?.parentElement;p;p=p.parentElement){
    if(p.scrollHeight>p.clientHeight+100 && /auto|scroll/.test(document.defaultView.getComputedStyle(p).overflowY))return p;
  }
  return document.scrollingElement;
}

export function indexComponentsById(components) {
  const componentsById=new Map();
  const index=(id,component)=>{if(id&&!componentsById.has(id))componentsById.set(id,component);};
  for(const component of components||[]){
    index(component.messageId,component);
    if(Array.isArray(component.messageIds))for(const id of component.messageIds)index(id,component);
    if(Array.isArray(component.sourceMessageIds))for(const id of component.sourceMessageIds)index(id,component);
  }
  return componentsById;
}

export async function collectSnapshot(document, {loadHistory=false,onProgress=()=>{},signal,job,locale:requestedLocale}={}) {
  const locale=resolveLocale({locale:requestedLocale,htmlLang:document.documentElement?.getAttribute('lang')});
  const initialPath=document.location?.pathname;
  const assertActive=()=>{if(signal?.aborted)throw new Error(t(locale,'error.exportCancelled'));if(document.location?.pathname!==initialPath)throw new Error(t(locale,'collector.errorNavigatedAway'));};
  const warnings=[];
  const cached=new Map();
  const remember=()=>{
    const roots=messageRoots(document);
    roots.forEach(root=>{
      const id=messageId(root);const role=messageRole(root);
      if(id&&['user','assistant'].includes(role)){
        const copy=root.cloneNode(true);
        if(role==='user')copy.querySelectorAll('button').forEach(e=>{if(/复制消息|编辑消息|Copy message|Edit message/.test(e.getAttribute('aria-label')||''))e.remove();});
        cached.set(id,{id,role,orderKey:root.getAttribute('data-content-search-unit-key')||root.getAttribute('data-chatgpt-search-unit-key')||'',html:sanitizeHtml(document,copy.outerHTML)});
      }
    });
    return roots;
  };
  const initialRoots=remember();
  const currentId=document.location?.pathname?.match(/\/c\/([^/?]+)/)?.[1];
  const refreshSource=async()=>{
    onProgress(t(locale,'collector.progressRefreshSource'));
    const response=await fetch(document.location.href,{credentials:'same-origin',signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const freshDocument=new DOMParser().parseFromString(await response.text(),'text/html');
    const fresh=extractConversationData(freshDocument,{conversationId:currentId,locale});
    if(fresh.conversationId!==currentId)throw new Error(t(locale,'collector.errorMissingSource'));
    return fresh;
  };
  let initialSource=extractConversationData(document,currentId?{conversationId:currentId,locale}:{locale});
  let refreshed=false;
  if(typeof chrome!=='undefined'&&currentId&&(initialSource.conversationId!==currentId||[...cached.values()].some(m=>m.role==='assistant'&&!initialSource.messages.some(s=>s.id===m.id)))){
    try{initialSource=await refreshSource();refreshed=true;}catch(error){warnings.push(t(locale,'collector.warningRefreshFailed',{message:error.message}));}
  }
  const initialIds=new Set([...cached.values()].map(m=>m.id));
  const allLoaded=initialSource.messages.length>0&&!initialSource.pageInfo?.has_previous_page&&!initialSource.pageInfo?.has_next_page&&initialSource.messages.every(m=>initialIds.has(m.id));
  const scrollport=findScrollport((refreshed?messageRoots(document):initialRoots)[0],document);
  const originalTop=scrollport?.scrollTop;
  if(loadHistory&&scrollport&&!allLoaded){
    try {
      let stable=0;
      for(let step=0;step<100;step++){
        assertActive();onProgress(t(locale,'collector.progressCheckingHistory',{count:cached.size}));
        const count=cached.size,height=scrollport.scrollHeight;
        scrollport.scrollTop=Math.max(0,scrollport.scrollTop-Math.max(400,scrollport.clientHeight*.9));
        await delay(220); remember();
        if(scrollport.scrollTop===0&&count===cached.size&&height===scrollport.scrollHeight)stable++;else stable=0;
        if(stable>=5)break;
        if(step===99)warnings.push(t(locale,'collector.warningHistoryTimeout'));
      }
      // Forward pass also captures virtualized turns that unmount while scrolling up.
      for(let step=0;step<150;step++){
        assertActive();remember();
        if(scrollport.scrollTop+scrollport.clientHeight>=scrollport.scrollHeight-3)break;
        scrollport.scrollTop+=Math.max(400,scrollport.clientHeight*.85);await delay(120);
        if(step===149)warnings.push(t(locale,'collector.warningConversationTooLong'));
      }
      remember();
    } finally {scrollport.scrollTop=originalTop;}
  }
  assertActive();onProgress(t(locale,'collector.progressExtracting'));
  let source=allLoaded||refreshed?initialSource:extractConversationData(document,currentId?{conversationId:currentId,locale}:{locale});
  if(job&&document.defaultView){
    const observed=await readTransportBridge(document.defaultView,job,locale);
    warnings.push(...(observed.warnings||[]));
    const pages=(observed.payloads||[]).map(payload=>{
      const match=payload.url.match(/\/message\/([^/]+)\/dil\/view_state$/);
      if(match&&payload.data&&typeof payload.data==='object'&&!Array.isArray(payload.data))return {conversationId:currentId,messages:[],components:[{messageId:match[1],viewState:payload.data.view_state??payload.data}],warnings:[]};
      return extractConversationData(document,{rootsOnly:[payload.data],conversationId:currentId,locale});
    }).filter(page=>page.rawMessageCount||page.components?.length);
    if(pages.length)source=mergeConversationSources([source,...pages],{conversationId:currentId,renderedIds:[...cached.keys()],locale});
  }
  const missingIds=[...cached.values()].filter(m=>m.role==='assistant'&&!source.messages.some(s=>s.id===m.id));
  if(typeof chrome!=='undefined'&&currentId&&!refreshed&&(source.conversationId!==currentId||missingIds.length)){
    try{
      source=mergeConversationSources([source,await refreshSource()],{conversationId:currentId,renderedIds:[...cached.keys()],locale});
    }catch(error){warnings.push(t(locale,'collector.warningRefreshFailed',{message:error.message}));}
  }
  if(currentId&&source.conversationId&&source.conversationId!==currentId){
    warnings.push(t(locale,'collector.warningStaleConversationData'));
    source={messages:[],components:[],warnings:[]};
  }
  warnings.push(...(source.warnings||[]));
  const components=source.components||[];
  const sourceMessages=source.messages||[];
  // DOM is the selected branch authority. Source records add ordering and interactions.
  const order=new Map(sourceMessages.map((m,i)=>[m.id||m.messageId,i]));
  assertActive();
  const messages=restrictToCurrentMessages([...cached.values()],source,currentId,warnings,locale);
  if(messages.every(m=>order.has(m.id)))messages.sort((a,b)=>order.get(a.id)-order.get(b.id));
  const currentRoots=messageRoots(document);
  const rootsById=new Map();
  for(const root of currentRoots){
    const id=messageId(root);
    if(id&&!rootsById.has(id))rootsById.set(id,root);
  }
  const componentsById=indexComponentsById(components);
  for(const message of messages){
    if(message.role!=='assistant')continue;
    message.component=componentsById.get(message.id);
    const root=rootsById.get(message.id);
    if(message.component&&root)message.component=captureControlState(message.component,root);
  }
  if(!messages.length)throw new Error(t(locale,'collector.errorNoMessages'));
  const streaming=document.querySelector('[data-talvt-turn-state="streaming"],[data-is-streaming="true"],button[data-testid="stop-button"]');
  if(streaming)warnings.push(t(locale,'collector.warningStreaming'));
  const styles=[];
  for(const element of document.querySelectorAll('style,link[rel="stylesheet"]')){
    if(element.tagName==='LINK'){styles.push({href:element.href});continue;}
    let text=element.textContent;
    if(!text&&element.sheet){try{text=[...element.sheet.cssRules].map(rule=>rule.cssText).join('\n');}catch{}}
    if(text)styles.push({text});
  }
  for(const sheet of document.adoptedStyleSheets||[]){try{styles.push({text:[...sheet.cssRules].map(r=>r.cssText).join('\n')});}catch{}}
  const assets=new Map();
  // Templates must have the same boundary as exported messages. Otherwise even
  // unused code/quiz templates from a hidden old chat leak into archive-data.
  const contentScope=document.createElement('div');contentScope.innerHTML=messages.map(m=>m.html).join('\n');
  const add=(url,kind)=>{
    if(!url||url.startsWith('#'))return;
    let absoluteUrl;try{absoluteUrl=new URL(url,document.baseURI).href;}catch{return;}
    assets.set(url,{url,absoluteUrl,kind});
  };
  for(const root of [contentScope]){
    root.querySelectorAll('img').forEach(e=>{add(e.getAttribute('src'),'image');if(e.currentSrc)add(e.currentSrc,'image');});
    root.querySelectorAll('video,audio,source').forEach(e=>add(e.src,'media'));
    root.querySelectorAll('image').forEach(e=>add(e.getAttribute('href')||e.getAttribute('xlink:href'),'illustration'));
    root.querySelectorAll('use').forEach(e=>{const href=e.getAttribute('href')||e.getAttribute('xlink:href');if(href&&!href.startsWith('#'))add(href.split('#')[0],'svgIcon');});
  }
  const htmlAttrs={};
  for(const key of ['class','lang','dir','data-theme','style']){const value=document.documentElement.getAttribute(key);if(value!==null)htmlAttrs[key]=value;}
  const selectedIds=new Set(messages.map(m=>m.id));
  const selectedRoots=currentRoots.filter(root=>selectedIds.has(messageId(root)));
  const renderer=selectedRoots.map(root=>root.querySelector('[data-d-inline-reveal]')).find(Boolean);
  const effectiveTheme=renderer?.closest('[data-theme]')?.getAttribute('data-theme');
  if(effectiveTheme)htmlAttrs['data-theme']=effectiveTheme;
  // Capture inherited variables from the actual answer surface, which may have
  // a different theme from the surrounding ChatGPT app shell.
  if(renderer&&document.defaultView){
    const computed=document.defaultView.getComputedStyle(renderer);
    const vars=Array.from(computed).filter(k=>k.startsWith('--')).map(k=>`${k}:${computed.getPropertyValue(k)};`).join('');
    htmlAttrs.style=(htmlAttrs.style||'')+';'+vars;
  }
  const width=selectedRoots.find(e=>messageRole(e)==='assistant')?.getBoundingClientRect().width;
  const snapshot={version:1,locale,title:source.title||document.title,url:document.location?.href||document.baseURI,width:width>200&&width<1600?width:800,htmlAttrs,messages,styles,assets:[...assets.values()],templates:captureStyleTemplates(document,contentScope),warnings};
  return snapshot;
}

if(typeof chrome!=='undefined'&&chrome.runtime?.onMessage&&globalThis.__chatgptOfflineCollectorProtocol!==2){
  globalThis.__chatgptOfflineCollectorProtocol=2;
  let controller;
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(sender.id!==chrome.runtime.id)return;
    if(message.type==='archive-cancel'){controller?.abort();respond({ok:true});return;}
    if(message.type==='archive-collect-v2'){
      controller=new AbortController();
      collectSnapshot(document,{loadHistory:false,job:message.job,locale:message.locale,signal:controller.signal,onProgress:text=>chrome.runtime.sendMessage({type:'archive-progress',job:message.job,text}).catch(()=>{})})
        .then(snapshot=>respond({ok:true,snapshot}),error=>respond({ok:false,error:error.message}));
      return true;
    }
    if(message.type==='archive-fetch-page-asset'){
      const locale=resolveLocale({locale:message.locale,htmlLang:document.documentElement?.getAttribute('lang')});
      (async()=>{
        const url=new URL(message.url,document.baseURI);
        if(url.origin!==document.location.origin&&!url.href.startsWith('blob:'))throw new Error(t(locale,'collector.errorProxyOrigin'));
        const response=await fetch(url,{credentials:'same-origin'});if(!response.ok)throw new Error(`HTTP ${response.status}`);
        const blob=await response.blob();if(blob.size>50*1024*1024)throw new Error(t(locale,'error.assetTooLarge'));
        const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
        const text=/css|text|javascript|json/.test(blob.type)?await blob.text():undefined;
        return {dataUrl,text};
      })().then(result=>respond({ok:true,...result}),error=>respond({ok:false,error:error.message}));return true;
    }
  });
}
