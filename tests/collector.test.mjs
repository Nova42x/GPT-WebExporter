import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
import {collectSnapshot,createCollectorMessageHandler} from '../src/collector.js';
import {extractConversationData} from '../src/extractor.js';
const msg=(id,role,text,extra={})=>({id,author:{role},content:{content_type:'text',parts:[text]},metadata:extra});
const turn=(id,role,text)=>`<div data-content-search-unit-key="${id}:${role}" data-message-id="${id}"><h4 data-conversation-role="${role}"></h4>${text}</div>`;
function page(body,messages=[msg('u','user','current question'),msg('a','assistant','current answer')],options={}){return new JSDOM(`<title>Current</title>${body}<script type="application/json">${JSON.stringify({conversation_id:'current',title:'Current',messages,...options}).replace(/</g,'\\u003c')}</script>`,{url:'https://chatgpt.com/c/current',virtualConsole:new VirtualConsole()});}

test('only active main messages are exported; hidden panels and sidebar templates cannot leak',async()=>{
 const dom=page(`<aside>${turn('s','user','SIDEBAR SECRET')}<pre>SIDEBAR CODE</pre></aside><main hidden>${turn('h','assistant','HIDDEN SECRET')}<pre>HIDDEN CODE</pre></main><main>${turn('u','user','current question')}${turn('a','assistant','current answer')}<div style="display:none">${turn('x','assistant','CSS HIDDEN SECRET')}<pre>CSS HIDDEN CODE</pre></div></main>`);
 const snapshot=await collectSnapshot(dom.window.document);assert.deepEqual(snapshot.messages.map(m=>m.id),['u','a']);assert.ok(!JSON.stringify(snapshot).includes('SECRET'));assert.equal(Object.keys(snapshot.templates.codeBlocks).length,0);dom.window.close();
});
test('stale visible turns from SPA navigation are rejected, without relabeling an old user ID',async()=>{
 const dom=page(`<main>${turn('old-u','user','PREVIOUS VOICE SECRET')}${turn('old-a','assistant','OLD VOICE ANSWER <pre>OLD SECRET CODE</pre>')}${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`);
 const snapshot=await collectSnapshot(dom.window.document);assert.deepEqual(snapshot.messages.map(m=>m.id),['u','a']);assert.ok(!JSON.stringify(snapshot).includes('SECRET'));assert.equal(snapshot.warnings.length,1);dom.window.close();
});
test('paginated metadata never justifies including unrelated message IDs',async()=>{
 const dom=page(`<main>${turn('old-u','user','PREVIOUS SECRET')}${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,undefined,{page_info:{has_previous_page:true}});
 const snapshot=await collectSnapshot(dom.window.document);assert.deepEqual(snapshot.messages.map(m=>m.id),['u','a']);dom.window.close();
});
test('export does not scroll to expand historical context by default',async()=>{
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,undefined,{page_info:{has_previous_page:true}});
 Object.defineProperty(dom.window.document.documentElement,'scrollTop',{get:()=>0,set:()=>{throw new Error('must not scroll')}});
 const snapshot=await collectSnapshot(dom.window.document);assert.equal(snapshot.messages.length,2);dom.window.close();
});
test('unmatched assistant code is never attached by array order',async()=>{
 const dom=page(`<main>${turn('a','assistant','current answer')}</main>`,[msg('different','assistant','other code',{model_dil_v2:{code:'DIL.render(__dil.jsx("text",null,"SECRET"));'}})]);
 await assert.rejects(collectSnapshot(dom.window.document),/没有找到当前对话消息/);dom.window.close();
});
test('actual visualization page exports exactly its two displayed messages with exact source IDs',{skip:!fs.existsSync(new URL('../fixtures/visualization-live.html',import.meta.url))},async()=>{
 const dom=new JSDOM(fs.readFileSync(new URL('../fixtures/visualization-live.html',import.meta.url),'utf8'),{virtualConsole:new VirtualConsole()});const source=extractConversationData(dom.window.document);dom.reconfigure({url:`https://chatgpt.com/c/${source.conversationId}`});
 const snapshot=await collectSnapshot(dom.window.document);assert.equal(snapshot.messages.length,2);assert.equal(snapshot.title,source.title);assert.deepEqual(snapshot.messages.map(m=>m.id),source.messages.map(m=>m.id));assert.equal(snapshot.messages[1].component.messageId,snapshot.messages[1].id);dom.window.close();
});

function setupScrollport(dom,{initialTop=1200,clientHeight=500,scrollHeight=1700,onScroll}={}) {
 const scroller=dom.window.document.querySelector('main');
 scroller.style.overflowY='auto';
 let top=initialTop,height=scrollHeight;
 Object.defineProperty(scroller,'clientHeight',{configurable:true,get:()=>clientHeight});
 Object.defineProperty(scroller,'scrollHeight',{configurable:true,get:()=>height,set:v=>{height=v;}});
 Object.defineProperty(scroller,'scrollTop',{configurable:true,get:()=>top,set:v=>{top=v;onScroll?.(v,{getHeight:()=>height,setHeight:h=>{height=h;}});}});
 return {scroller,getTop:()=>top};
}

test('loadHistory: true loads paginated history, reports progress, restores scrollTop, and records notice',async()=>{
 const allMessages=[msg('old-u','user','older question'),msg('old-a','assistant','older answer'),msg('u','user','current question'),msg('a','assistant','current answer')];
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,allMessages,{page_info:{has_previous_page:true}});
 let revealed=false;
 const {getTop}=setupScrollport(dom,{
  initialTop:1200,clientHeight:500,scrollHeight:1700,
  onScroll:(value,{setHeight})=>{
   if(value===0&&!revealed){
    revealed=true;
    const main=dom.window.document.querySelector('main');
    main.insertAdjacentHTML('afterbegin',turn('old-u','user','older question')+turn('old-a','assistant','older answer'));
    setHeight(2400);
   }
  }
 });
 const events=[];
 const snapshot=await collectSnapshot(dom.window.document,{loadHistory:true,stepDelay:0,onProgress:(text,meta)=>events.push({text,phase:meta?.phase})});
 assert.deepEqual(snapshot.messages.map(m=>m.id),['old-u','old-a','u','a']);
 assert.equal(getTop(),1200);
 assert.ok(events.some(e=>e.phase==='history'&&/已找到/.test(e.text)));
 assert.equal(events.at(-1).phase,'extract');
 assert.ok(snapshot.warnings.some(w=>w.includes('已自动滚动加载历史消息')));
 dom.window.close();
});

test('loadHistory: true skips scrolling with zero delay when conversation is already fully loaded',async()=>{
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`);
 const main=dom.window.document.querySelector('main');
 main.style.overflowY='auto';
 Object.defineProperty(main,'clientHeight',{configurable:true,get:()=>500});
 Object.defineProperty(main,'scrollHeight',{configurable:true,get:()=>1200});
 Object.defineProperty(main,'scrollTop',{configurable:true,get:()=>300,set:()=>{throw new Error('must not scroll when allLoaded');}});
 const events=[];
 const snapshot=await collectSnapshot(dom.window.document,{loadHistory:true,stepDelay:0,onProgress:(text,meta)=>events.push({text,phase:meta?.phase})});
 assert.deepEqual(snapshot.messages.map(m=>m.id),['u','a']);
 assert.ok(!events.some(e=>e.phase==='history'));
 assert.equal(snapshot.warnings.length,0);
 dom.window.close();
});

test('early stop via finishSignal exits scroll loops, restores scrollTop, and records early stop in warnings',async()=>{
 const allMessages=[msg('old-u','user','older question'),msg('u','user','current question'),msg('a','assistant','current answer')];
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,allMessages,{page_info:{has_previous_page:true}});
 const finishController=new AbortController();
 const scrollWrites=[];
 const {getTop}=setupScrollport(dom,{
  initialTop:2000,clientHeight:500,scrollHeight:2500,
  onScroll:(value)=>{
   scrollWrites.push(value);
   if(scrollWrites.length===2){
    dom.window.document.querySelector('main').insertAdjacentHTML('afterbegin',turn('old-u','user','older question'));
    finishController.abort();
   }
  }
 });
 const snapshot=await collectSnapshot(dom.window.document,{loadHistory:true,stepDelay:0,finishSignal:finishController.signal});
 assert.equal(scrollWrites.length,3);
 assert.equal(scrollWrites.at(-1),2000);
 assert.equal(getTop(),2000);
 assert.deepEqual(snapshot.messages.map(m=>m.id),['old-u','u','a']);
 assert.ok(snapshot.warnings.some(w=>w.includes('已提前停止历史消息加载')));
 dom.window.close();
});

test('cancel via signal aborts history loading and still restores scrollTop',async()=>{
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,undefined,{page_info:{has_previous_page:true}});
 const controller=new AbortController();
 let scrollSteps=0;
 const {getTop}=setupScrollport(dom,{
  initialTop:1500,clientHeight:500,scrollHeight:2000,
  onScroll:()=>{scrollSteps++;if(scrollSteps===1)controller.abort();}
 });
 await assert.rejects(collectSnapshot(dom.window.document,{loadHistory:true,stepDelay:0,signal:controller.signal}),/导出已取消/);
 assert.equal(getTop(),1500);
 dom.window.close();
});

test('upward scroll step limit records a warning and restores scrollTop',async()=>{
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,undefined,{page_info:{has_previous_page:true}});
 const {getTop}=setupScrollport(dom,{
  initialTop:900,clientHeight:500,scrollHeight:1400,
  onScroll:(_value,{getHeight,setHeight})=>{setHeight(getHeight()+10);}
 });
 const snapshot=await collectSnapshot(dom.window.document,{loadHistory:true,stepDelay:0});
 assert.equal(getTop(),900);
 assert.ok(snapshot.warnings.some(w=>w.includes('步数上限')));
 dom.window.close();
});

test('message handler reads message.loadHistory and supports archive-finish-now and archive-cancel',async()=>{
 const allMessages=[msg('old-u','user','older question'),msg('u','user','current question'),msg('a','assistant','current answer')];
 const dom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,allMessages,{page_info:{has_previous_page:true}});
 const progressEvents=[];
 const runtime={id:'ext-id',sendMessage:async msg=>{progressEvents.push(msg);}};
 const handler=createCollectorMessageHandler(dom.window.document,runtime);
 let steps=0;
 const {getTop}=setupScrollport(dom,{
  initialTop:1800,clientHeight:500,scrollHeight:2300,
  onScroll:()=>{
   steps++;
   if(steps===1){
    dom.window.document.querySelector('main').insertAdjacentHTML('afterbegin',turn('old-u','user','older question'));
    handler({type:'archive-finish-now',job:'job-1'},{id:'ext-id'},()=>{});
   }
  }
 });
 const earlyResult=await new Promise(resolve=>{
  const keepOpen=handler({type:'archive-collect-v2',job:'job-1',loadHistory:true,stepDelay:0},{id:'ext-id'},resolve);
  assert.equal(keepOpen,true);
 });
 assert.equal(earlyResult.ok,true);
 assert.equal(getTop(),1800);
 assert.deepEqual(earlyResult.snapshot.messages.map(m=>m.id),['old-u','u','a']);
 assert.ok(earlyResult.snapshot.warnings.some(w=>w.includes('已提前停止历史消息加载')));
 assert.ok(progressEvents.some(e=>e.type==='archive-progress'&&e.job==='job-1'&&e.phase==='history'));

 const cancelDom=page(`<main>${turn('u','user','current question')}${turn('a','assistant','current answer')}</main>`,undefined,{page_info:{has_previous_page:true}});
 const cancelHandler=createCollectorMessageHandler(cancelDom.window.document,runtime);
 const {getTop:getCancelTop}=setupScrollport(cancelDom,{
  initialTop:700,clientHeight:500,scrollHeight:1200,
  onScroll:()=>{cancelHandler({type:'archive-cancel',job:'job-2'},{id:'ext-id'},()=>{});}
 });
 const cancelResult=await new Promise(resolve=>{
  cancelHandler({type:'archive-collect-v2',job:'job-2',loadHistory:true,stepDelay:0},{id:'ext-id'},resolve);
 });
 assert.equal(cancelResult.ok,false);
 assert.match(cancelResult.error,/导出已取消/);
 assert.equal(getCancelTop(),700);
 dom.window.close();
 cancelDom.window.close();
});
