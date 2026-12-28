import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {buildArchive,inlineResources,sanitizeHtml} from '../src/archive.js';
import {createAccessibleDialog} from '../src/accessible-dialog.js';
const d=new JSDOM('<!doctype html><html></html>',{url:'https://chatgpt.com/c/example'}).window.document;
const base=()=>({document:d,title:'中文 <对话>',url:'https://chatgpt.com/c/example',htmlAttrs:{class:'chatgpt-theme','data-theme':'dark'},styles:[],assets:[],templates:{},messages:[{id:'u',role:'user',html:'<div>测试</div>'},{id:'a',role:'assistant',html:'<p>原版内容</p>',component:{code:'DIL.render(__dil.jsx("text",null,"</script><script>unsafe()</script>"));',constants:{}}}],warnings:[]});
test('单HTML保留消息、原源码和隔离运行器，抵御源码结束script标签',async()=>{
  const {html,report}=await buildArchive(base(),{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected request');}});
  const output=new JSDOM(html).window.document;
  assert.equal(report.messages,2);assert.equal(report.interactive,1);
  assert.equal(output.querySelectorAll('.archive-message').length,2);
  assert.equal(output.querySelector('iframe').getAttribute('sandbox'),'allow-scripts');
  assert.equal(JSON.parse(output.getElementById('archive-data').textContent).components[0].record.code,base().messages[1].component.code);
  assert.ok(output.querySelector('meta[http-equiv]').content.includes("connect-src 'none'"));
  assert.ok(output.querySelector('meta[http-equiv]').content.includes("'unsafe-eval'"),'srcdoc inherits parent CSP and must allow sandbox evaluation');
});
test('静态快照清理脚本、事件和可执行URL，保留form里的正文',()=>{
  const clean=sanitizeHtml(d,'<script>secret()</script><form><p>答案</p><button onclick="bad()">提交</button></form><a href="javascript:bad()">link</a>');
  assert.ok(clean.includes('答案'));assert.ok(!clean.includes('secret'));assert.ok(!clean.includes('onclick'));assert.ok(!clean.includes('javascript:'));
});
test('样式相对资源、重复资源与失败均内联且不残留联网地址',async()=>{
  const snap=base();snap.styles=[{href:'https://chatgpt.com/cdn/style/main.css'}];snap.assets=[{url:'/cdn/font.woff2'}];
  const calls=[];const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{calls.push(url);if(url.endsWith('main.css'))return {text:'@font-face{src:url(../font.woff2)}p{background:url("missing.png")}'};if(url.endsWith('font.woff2'))return {dataUrl:'data:font/woff2;base64,AA=='};throw new Error('404');},report);
  assert.equal(calls.filter(u=>u.endsWith('font.woff2')).length,1);assert.ok(result.css.includes('data:font/woff2'));assert.ok(!result.css.includes('missing.png'));assert.equal(report.assets.failed,1);assert.equal(report.warnings.length,1);
});
test('没有源码时明确保留静态快照',async()=>{
  const snapshot=base();delete snapshot.messages[1].component;
  const {html,report}=await buildArchive(snapshot,{runtimeSource:'',fetchAsset:async()=>{}});
  assert.equal(report.interactive,0);assert.equal(report.static,2);assert.ok(report.warnings.length);assert.ok(html.includes('原版内容'));
});
test('createAccessibleDialog assigns unique heading IDs, labels textarea, and restores focus on close',()=>{
  const dom=new JSDOM('<!doctype html><html><body><button id="open-btn">Open</button></body></html>');
  const doc=dom.window.document;
  const trigger=doc.getElementById('open-btn');
  trigger.focus();

  const first=createAccessibleDialog({
    doc,
    title:'First Dialog',
    description:'Helper description',
    field:{label:'Prompt text',value:'Hello world'},
    closeLabel:'Close',
  });
  first.open();
  assert.equal(first.dialog.hasAttribute('open'),true);
  assert.equal(first.dialog.getAttribute('aria-labelledby'),first.heading.id);
  assert.equal(first.dialog.getAttribute('aria-describedby'),first.descriptionEl.id);
  assert.equal(first.dialog.hasAttribute('aria-label'),false);
  assert.equal(first.labelEl.htmlFor,first.fieldEl.id);
  assert.equal(first.fieldEl.value,'Hello world');
  assert.equal(first.fieldEl.getAttribute('aria-describedby'),first.descriptionEl.id);
  assert.equal(first.closeButton.type,'button');
  assert.equal(first.closeButton.textContent,'Close');

  const second=createAccessibleDialog({doc,title:'Second Dialog'});
  assert.notEqual(second.heading.id,first.heading.id);
  assert.equal(second.dialog.hasAttribute('aria-describedby'),false);

  first.closeButton.click();
  assert.equal(doc.contains(first.dialog),false);
  assert.equal(doc.activeElement,trigger);
});

test('serialized archiveBootstrap creates accessible follow-up and lightbox dialogs',async()=>{
  const snap=base();
  snap.messages[0].html='<img id="img-alt" src="data:image/png;base64,AA==" alt="系统架构图"><img id="img-no-alt" src="data:image/png;base64,AA==">';
  const {html}=await buildArchive(snap,{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const dom=new JSDOM(html,{runScripts:'dangerously'});
  const doc=dom.window.document;

  // Test lightbox with alt text
  doc.getElementById('img-alt').click();
  let dialog=doc.querySelector('dialog');
  assert.ok(dialog,'expected lightbox dialog');
  assert.equal(dialog.hasAttribute('aria-label'),false);
  let titleId=dialog.getAttribute('aria-labelledby');
  assert.equal(doc.getElementById(titleId)?.textContent,'系统架构图');
  dialog.querySelector('button').click();
  assert.equal(doc.querySelector('dialog'),null);

  // Test lightbox without alt text falls back to localized title
  doc.getElementById('img-no-alt').click();
  dialog=doc.querySelector('dialog');
  assert.ok(dialog,'expected fallback lightbox dialog');
  titleId=dialog.getAttribute('aria-labelledby');
  assert.equal(doc.getElementById(titleId)?.textContent,'图片预览');
  dialog.querySelector('button').click();
  assert.equal(doc.querySelector('dialog'),null);

  // Test follow-up modal triggered via postMessage from iframe
  const frame=doc.querySelector('.archive-frame');
  const event=new dom.window.MessageEvent('message',{
    source:frame.contentWindow,
    data:{archive:true,type:'followup',prompt:'请展开说明索引下推'},
  });
  dom.window.dispatchEvent(event);
  dialog=doc.querySelector('dialog');
  assert.ok(dialog,'expected follow-up dialog');
  assert.equal(dialog.hasAttribute('aria-label'),false);
  titleId=dialog.getAttribute('aria-labelledby');
  const descId=dialog.getAttribute('aria-describedby');
  assert.ok(doc.getElementById(titleId)?.textContent.trim());
  assert.ok(doc.getElementById(descId)?.textContent.includes('已保留原始提问'));
  const textarea=dialog.querySelector('textarea');
  assert.equal(textarea.value,'请展开说明索引下推');
  const label=dialog.querySelector(`label[for="${textarea.id}"]`);
  assert.ok(label&&label.textContent.trim());
  assert.equal(textarea.getAttribute('aria-describedby'),descId);
  dialog.querySelector('button').click();
  assert.equal(doc.querySelector('dialog'),null);
});

test('extension/export.html associates progress bar with heading and status',()=>{
  const html=fs.readFileSync(new URL('../extension/export.html',import.meta.url),'utf8');
  const doc=new JSDOM(html).window.document;
  const progress=doc.getElementById('progress');
  assert.equal(progress.getAttribute('aria-labelledby'),'title');
  assert.equal(progress.getAttribute('aria-describedby'),'status');
  assert.ok(doc.getElementById('title')?.textContent.trim());
  assert.ok(doc.getElementById('status')?.textContent.trim());
});

test('静态存档省略 runtime、css、resourceMap 与模板，且保留独立样式标签',async()=>{
  const snapshot=base();
  delete snapshot.messages[1].component;
  snapshot.styles=[{text:'.page-rule{color:red}'}];
  snapshot.assets=[{url:'/img/a.png',absoluteUrl:'https://chatgpt.com/img/a.png',kind:'图片'}];
  snapshot.messages[0].html='<div><img src="/img/a.png" alt="a"></div>';
  snapshot.templates={widgetHtml:{w1:'<span>unused</span>'}};
  const imgData='data:image/png;base64,AAAA';
  const {html,report}=await buildArchive(snapshot,{runtimeSource:'window.ChatGPTOffline={huge:true};',fetchAsset:async()=>({dataUrl:imgData})});
  const dom=new JSDOM(html,{runScripts:'dangerously'});
  const doc=dom.window.document;
  assert.equal(report.interactive,0);
  const pageStyle=doc.getElementById('archive-page-css');
  assert.ok(pageStyle);
  assert.equal(pageStyle.textContent,'.page-rule{color:red}');
  const styles=[...doc.head.querySelectorAll('style')];
  assert.equal(styles.length,2);
  assert.ok(styles[1].textContent.includes('.archive-shell'));
  assert.ok(!pageStyle.textContent.includes('.archive-shell'));
  const data=JSON.parse(doc.getElementById('archive-data').textContent);
  assert.deepEqual(data,{components:[]});
  assert.equal('runtime' in data,false);
  assert.equal('css' in data,false);
  assert.equal('resourceMap' in data,false);
  assert.equal('assets' in data,false);
  assert.equal('resourceIndex' in data,false);
  assert.equal('templates' in data,false);
  assert.equal('frameBootstrap' in data,false);
  assert.equal(doc.querySelector('.archive-message img').getAttribute('src'),imgData);
  let printed=false;
  dom.window.print=()=>{printed=true;};
  doc.getElementById('archive-print').click();
  assert.equal(printed,true);
});
test('交互存档对 resourceMap 去重索引并从 DOM 读取页面 CSS 重建 archive-init',async()=>{
  const snapshot=base();
  snapshot.styles=[{text:'.interactive-css{font-weight:700}'}];
  snapshot.assets=[
    {url:'/img/a.png',absoluteUrl:'https://chatgpt.com/img/a.png',kind:'图片'},
    {url:'/img/b.png',absoluteUrl:'https://chatgpt.com/img/b.png',kind:'图片'},
    {url:'/img/a-dup.png',absoluteUrl:'https://chatgpt.com/img/a-dup.png',kind:'图片'},
  ];
  const imgA='data:image/png;base64,UNIQUE_A_PAYLOAD';
  const imgB='data:image/png;base64,UNIQUE_B_PAYLOAD';
  const {html}=await buildArchive(snapshot,{
    runtimeSource:'window.ChatGPTOffline={mounted:true};',
    fetchAsset:async url=>({dataUrl:url.includes('b.png')?imgB:imgA}),
  });
  const dom=new JSDOM(html,{runScripts:'dangerously'});
  const doc=dom.window.document;
  const rawJson=doc.getElementById('archive-data').textContent;
  const data=JSON.parse(rawJson);
  assert.equal('css' in data,false);
  assert.equal('resourceMap' in data,false);
  assert.deepEqual(data.assets,[imgA,imgB]);
  assert.deepEqual(data.resourceIndex,{
    '/img/a.png':0,
    'https://chatgpt.com/img/a.png':0,
    '/img/b.png':1,
    'https://chatgpt.com/img/b.png':1,
    '/img/a-dup.png':0,
    'https://chatgpt.com/img/a-dup.png':0,
  });
  // Verify each unique data URL appears only once inside #archive-data
  assert.equal(rawJson.split(imgA).length-1,1);
  assert.equal(rawJson.split(imgB).length-1,1);

  const frame=doc.querySelector('.archive-frame');
  const posted=[];
  const fakeWindow={postMessage:(msg,target)=>posted.push({msg,target})};
  Object.defineProperty(frame,'contentWindow',{value:fakeWindow,configurable:true});
  dom.window.dispatchEvent(new dom.window.MessageEvent('message',{source:fakeWindow,data:{archive:true,type:'ready'}}));
  assert.equal(posted.length,1);
  assert.equal(posted[0].msg.type,'archive-init');
  assert.equal(posted[0].msg.css,'.interactive-css{font-weight:700}');
  assert.equal(posted[0].msg.runtime,'window.ChatGPTOffline={mounted:true};');
  assert.deepEqual({...posted[0].msg.resourceMap},{
    '/img/a.png':imgA,
    'https://chatgpt.com/img/a.png':imgA,
    '/img/b.png':imgB,
    'https://chatgpt.com/img/b.png':imgB,
    '/img/a-dup.png':imgA,
    'https://chatgpt.com/img/a-dup.png':imgA,
  });
});
test('archiveBootstrap 兼容旧版内联 css 与 resourceMap 格式',async()=>{
  const snapshot=base();
  const {html}=await buildArchive(snapshot,{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const legacyDom=new JSDOM(html);
  const legacyDoc=legacyDom.window.document;
  legacyDoc.getElementById('archive-page-css')?.remove();
  const dataEl=legacyDoc.getElementById('archive-data');
  const parsed=JSON.parse(dataEl.textContent);
  delete parsed.assets;
  delete parsed.resourceIndex;
  parsed.css='.legacy-css{color:blue}';
  parsed.resourceMap={'/legacy.png':'data:image/png;base64,LEGACY'};
  dataEl.textContent=JSON.stringify(parsed).replace(/</g,'\\u003c');

  const runningDom=new JSDOM(legacyDom.serialize(),{runScripts:'dangerously'});
  const frame=runningDom.window.document.querySelector('.archive-frame');
  const posted=[];
  const fakeWindow={postMessage:(msg,target)=>posted.push({msg,target})};
  Object.defineProperty(frame,'contentWindow',{value:fakeWindow,configurable:true});
  runningDom.window.dispatchEvent(new runningDom.window.MessageEvent('message',{source:fakeWindow,data:{archive:true,type:'ready'}}));
  assert.equal(posted.length,1);
  assert.equal(posted[0].msg.css,'.legacy-css{color:blue}');
  assert.deepEqual({...posted[0].msg.resourceMap},{'/legacy.png':'data:image/png;base64,LEGACY'});
});
test('样式表与嵌套 @import 并发拉取且受 6 路并发池限制不死锁',async()=>{
  const snap=base();
  snap.styles=Array.from({length:8},(_,i)=>({href:`https://chatgpt.com/cdn/s${i}.css`}));
  let active=0,maxActive=0;
  const progressCalls=[];
  const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{
    active++;maxActive=Math.max(maxActive,active);
    await new Promise(r=>setTimeout(r,10));
    active--;
    const m=url.match(/\/s(\d+)\.css$/);
    if(m)return {text:`@import "s${m[1]}-a.css";\n@import "s${m[1]}-b.css";\n.s${m[1]}{color:red}`};
    const sub=url.match(/\/(s\d+-[ab])\.css$/);
    if(sub)return {text:`.${sub[1]}{display:block}`};
    throw new Error(`unexpected ${url}`);
  },report,msg=>progressCalls.push(msg));
  assert.ok(maxActive>1,`expected parallel CSS fetches, got maxActive=${maxActive}`);
  assert.ok(maxActive<=6,`expected bounded concurrency <= 6, got maxActive=${maxActive}`);
  assert.deepEqual(progressCalls,Array.from({length:8},(_,i)=>`保存样式 ${i+1}/8`));
  assert.equal(report.warnings.length,0);
  for(let i=0;i<8;i++){
    assert.ok(result.css.includes(`.s${i}-a{display:block}`));
    assert.ok(result.css.includes(`.s${i}-b{display:block}`));
    assert.ok(result.css.includes(`.s${i}{color:red}`));
  }
});
test('乱序响应下保持样式表与 @import 的原始级联顺序',async()=>{
  const snap=base();
  snap.styles=[
    {href:'https://chatgpt.com/cdn/first.css'},
    {href:'https://chatgpt.com/cdn/second.css'},
    {href:'https://chatgpt.com/cdn/third.css'},
  ];
  const delays={
    'https://chatgpt.com/cdn/first.css':30,
    'https://chatgpt.com/cdn/second.css':15,
    'https://chatgpt.com/cdn/third.css':5,
    'https://chatgpt.com/cdn/imp1.css':25,
    'https://chatgpt.com/cdn/imp2.css':5,
  };
  const files={
    'https://chatgpt.com/cdn/first.css':'@import "imp1.css";\n@import "imp2.css" screen;\n.first{}',
    'https://chatgpt.com/cdn/second.css':'.second{}',
    'https://chatgpt.com/cdn/third.css':'.third{}',
    'https://chatgpt.com/cdn/imp1.css':'.imp1{}',
    'https://chatgpt.com/cdn/imp2.css':'.imp2{}',
  };
  const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{
    await new Promise(r=>setTimeout(r,delays[url]??0));
    return {text:files[url]};
  },report);
  const expected='.imp1{}\n@media screen{.imp2{}}\n.first{}\n.second{}\n.third{}';
  assert.equal(result.css,expected);
  assert.equal(report.warnings.length,0);
});
test('重复样式表与菱形 @import 复用缓存且在每个分支内联',async()=>{
  const snap=base();
  snap.styles=[
    {href:'https://chatgpt.com/cdn/entry.css'},
    {href:'/cdn/shared.css'},
  ];
  const calls=new Map();
  const files={
    'https://chatgpt.com/cdn/entry.css':'@import "branch-a.css";\n@import "branch-b.css";\n.entry{}',
    'https://chatgpt.com/cdn/branch-a.css':'@import "shared.css";\n.branch-a{}',
    'https://chatgpt.com/cdn/branch-b.css':'@import "shared.css";\n.branch-b{}',
    'https://chatgpt.com/cdn/shared.css':'.shared{color:blue}',
  };
  const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{
    calls.set(url,(calls.get(url)||0)+1);
    return {text:files[url]};
  },report);
  assert.equal(calls.get('https://chatgpt.com/cdn/shared.css'),1);
  assert.equal(result.css.match(/\.shared\{color:blue\}/g)?.length,3);
  assert.equal(report.warnings.length,0);
});
test('循环 @import 与自引用立即终止且不触发层级过深警告',async()=>{
  const snap=base();
  snap.styles=[{href:'https://chatgpt.com/cdn/a.css'}];
  const calls=new Map();
  const files={
    'https://chatgpt.com/cdn/a.css':'@import "b.css";\n@import "a.css";\n.a{}',
    'https://chatgpt.com/cdn/b.css':'@import "a.css";\n.b{}',
  };
  const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{
    calls.set(url,(calls.get(url)||0)+1);
    return {text:files[url]};
  },report);
  assert.equal(calls.get('https://chatgpt.com/cdn/a.css'),1);
  assert.equal(calls.get('https://chatgpt.com/cdn/b.css'),1);
  assert.ok(result.css.includes('.b{}'));
  assert.ok(result.css.includes('.a{}'));
  assert.equal(report.warnings.length,0);
});
test('缓存的 CSS 拉取失败时记录警告并返回空替换而不中断导出',async()=>{
  const snap=base();
  snap.styles=[
    {href:'https://chatgpt.com/cdn/ok.css'},
    {href:'https://chatgpt.com/cdn/broken.css'},
  ];
  const calls=new Map();
  const report={assets:{saved:0,failed:0},warnings:[]};
  const result=await inlineResources(snap,async url=>{
    calls.set(url,(calls.get(url)||0)+1);
    if(url.endsWith('ok.css'))return {text:'@import "broken.css";\n.ok{color:green}'};
    throw new Error('503');
  },report);
  assert.equal(calls.get('https://chatgpt.com/cdn/broken.css'),1);
  assert.equal(result.css,'\n.ok{color:green}');
  assert.equal(report.warnings.length,2);
  assert.ok(report.warnings.some(w=>w.includes('CSS import 未保存')));
  assert.ok(report.warnings.some(w=>w.includes('样式表未保存')));
});
