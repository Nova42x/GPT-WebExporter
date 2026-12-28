import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {buildArchive,inlineResources,sanitizeHtml} from '../src/archive.js';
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
function bootArchiveDom(html) {
  const dom = new JSDOM(html, {runScripts: 'dangerously', url: 'file:///tmp/archive.html'});
  const {window} = dom;
  const {document} = window;
  if (!window.HTMLDialogElement.prototype.showModal) {
    window.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
  }
  if (!window.HTMLDialogElement.prototype.close) {
    window.HTMLDialogElement.prototype.close = function() {
      this.open = false;
      this.dispatchEvent(new window.Event('close'));
    };
  }
  return dom;
}

test('生成共享 .archive-dialog 主题样式与有效 sourceUrl',async()=>{
  const {html}=await buildArchive(base(),{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const doc=new JSDOM(html).window.document;
  const css=doc.querySelector('style').textContent;
  assert.ok(css.includes('.archive-dialog{'));
  assert.ok(css.includes('[data-theme="dark"] .archive-dialog,.dark .archive-dialog'));
  assert.ok(css.includes('--color-background-execution-output'));
  assert.ok(css.includes('--color-token-main-surface-primary'));
  assert.ok(css.includes('--color-text-primary'));
  assert.ok(css.includes('--color-border'));
  assert.ok(css.includes('.archive-dialog::backdrop'));
  assert.ok(css.includes('.archive-dialog--lightbox'));
  const data=JSON.parse(doc.getElementById('archive-data').textContent);
  assert.equal(data.sourceUrl,'https://chatgpt.com/c/example');

  for(const badUrl of ['javascript:alert(1)','file:///etc/passwd','data:text/html,hi','']){
    const snap=base();snap.url=badUrl;
    const res=await buildArchive(snap,{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
    const parsed=JSON.parse(new JSDOM(res.html).window.document.getElementById('archive-data').textContent);
    assert.equal(parsed.sourceUrl,undefined,`invalid url ${badUrl} must not be serialized`);
  }
});

test('追问弹窗应用主题类、提供复制与原对话链接并支持剪贴板降级',async()=>{
  const {html}=await buildArchive(base(),{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const dom=bootArchiveDom(html);
  const {window}=dom,{document}=window;
  const frame=document.querySelector('.archive-frame');
  const openFollowup=prompt=>window.dispatchEvent(new window.MessageEvent('message',{source:frame.contentWindow,data:{archive:true,type:'followup',prompt}}));

  // 1. Primary clipboard API succeeds
  const written=[];
  Object.defineProperty(window.navigator,'clipboard',{configurable:true,value:{writeText:async text=>{written.push(text);}}});
  openFollowup('请继续解释索引覆盖');
  let dialog=document.querySelector('dialog.archive-dialog');
  assert.ok(dialog,'follow-up dialog should open with .archive-dialog');
  assert.equal(dialog.getAttribute('style'),null);
  assert.equal(dialog.querySelector('textarea').value,'请继续解释索引覆盖');
  const buttons=[...dialog.querySelectorAll('.archive-dialog-actions button')];
  assert.deepEqual(buttons.map(b=>b.textContent),['复制提问','关闭']);
  const link=dialog.querySelector('.archive-dialog-actions a');
  assert.ok(link);
  assert.equal(link.textContent,'打开原对话');
  assert.equal(link.href,'https://chatgpt.com/c/example');
  assert.equal(link.target,'_blank');
  assert.equal(link.rel,'noopener noreferrer');

  buttons[0].click();
  await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(written,['请继续解释索引覆盖']);
  assert.equal(dialog.querySelector('.archive-dialog-status').textContent,'已复制');
  assert.ok(document.body.contains(dialog),'dialog should remain open after copy');
  buttons[1].click();
  assert.equal(document.querySelector('dialog.archive-dialog'),null);

  // 2. Clipboard API fails -> falls back to textarea.select() + document.execCommand('copy')
  Object.defineProperty(window.navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('blocked');}}});
  let selected=false,execCmd=null;
  document.execCommand=cmd=>{execCmd=cmd;return true;};
  openFollowup('本地文件降级复制测试');
  dialog=document.querySelector('dialog.archive-dialog');
  const ta=dialog.querySelector('textarea');
  const origSelect=ta.select.bind(ta);
  ta.select=()=>{selected=true;origSelect();};
  dialog.querySelector('.archive-dialog-actions button').click();
  await new Promise(r=>setTimeout(r,0));
  assert.equal(selected,true);
  assert.equal(execCmd,'copy');
  assert.equal(dialog.querySelector('.archive-dialog-status').textContent,'已复制');
  dialog.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  assert.equal(document.querySelector('dialog.archive-dialog'),null,'backdrop click should close follow-up dialog');

  // 3. Both clipboard methods fail -> shows manual Ctrl+C / Cmd+C hint
  document.execCommand=()=>false;
  openFollowup('手动复制提示测试');
  dialog=document.querySelector('dialog.archive-dialog');
  dialog.querySelector('.archive-dialog-actions button').click();
  await new Promise(r=>setTimeout(r,0));
  assert.ok(dialog.querySelector('.archive-dialog-status').textContent.includes('Ctrl+C'));
  dialog.close();
  dom.window.close();
});

test('无效 sourceUrl 时追问弹窗不渲染原对话链接',async()=>{
  const snap=base();snap.url='javascript:alert(1)';
  const {html}=await buildArchive(snap,{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const dom=bootArchiveDom(html);
  const {window}=dom,{document}=window;
  const frame=document.querySelector('.archive-frame');
  window.dispatchEvent(new window.MessageEvent('message',{source:frame.contentWindow,data:{archive:true,type:'followup',prompt:'test'}}));
  const dialog=document.querySelector('dialog.archive-dialog');
  assert.ok(dialog);
  assert.equal(dialog.querySelector('a'),null);
  dialog.close();
  dom.window.close();
});

test('图片灯箱使用共享主题类且支持点击背景关闭',async()=>{
  const snap=base();
  snap.messages[0].html='<div><img src="data:image/png;base64,iVBORw0KGgo=" alt="示例图"></div>';
  const {html}=await buildArchive(snap,{runtimeSource:'window.ChatGPTOffline={};',fetchAsset:async()=>{throw new Error('unexpected');}});
  const dom=bootArchiveDom(html);
  const {window}=dom,{document}=window;
  const img=document.querySelector('.archive-message img');
  img.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  const dialog=document.querySelector('dialog.archive-dialog.archive-dialog--lightbox');
  assert.ok(dialog,'lightbox should open with .archive-dialog and .archive-dialog--lightbox');
  assert.equal(dialog.getAttribute('style'),null);
  const full=dialog.querySelector('img');
  assert.equal(full.src,'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(full.alt,'示例图');
  assert.equal(full.getAttribute('style'),null);
  const closeBtn=dialog.querySelector('.archive-dialog-actions button');
  assert.equal(closeBtn.textContent,'关闭');
  assert.equal(closeBtn.getAttribute('style'),null);
  dialog.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  assert.equal(document.querySelector('dialog.archive-dialog--lightbox'),null,'backdrop click should close lightbox');
  dom.window.close();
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
