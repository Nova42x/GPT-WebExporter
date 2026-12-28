import {buildArchive} from './archive.js';
import {installTransportBridge,getTransportBridgeMessages} from './transport-bridge.js';
import {applyI18nAttributes,resolveLocale} from './i18n.js';
const locale=resolveLocale();
const msg=(key,substitutions)=>chrome.i18n?.getMessage?.(key,substitutions)||'';
applyI18nAttributes(document,msg,locale);
const status=document.getElementById('status');
const tabId=Number(new URL(location.href).searchParams.get('tab'));
const job=crypto.randomUUID();
let blobUrl,filename,sourceOrigin,cancelled=false;
const check=()=>{if(cancelled)throw new Error(msg('errorExportCancelled')||'Export cancelled');};
const progress=text=>{check();status.textContent=text;};
chrome.runtime.onMessage.addListener(message=>{if(message.type==='archive-progress'&&message.job===job)status.textContent=message.text;});
document.getElementById('cancel').addEventListener('click',()=>{cancelled=true;chrome.tabs.sendMessage(tabId,{type:'archive-cancel'}).catch(()=>{});status.textContent=msg('exportStatusCancelled')||'Cancelled';});
const download=()=>chrome.downloads.download({url:blobUrl,filename,saveAs:false});
document.getElementById('download').addEventListener('click',download);
window.addEventListener('pagehide',()=>{if(blobUrl)URL.revokeObjectURL(blobUrl);});

async function fetchAsset(url){
  check();
  if(url.startsWith('data:'))return {dataUrl:url};
  if(url.startsWith('blob:')||new URL(url).origin===sourceOrigin){
    const response=await chrome.tabs.sendMessage(tabId,{type:'archive-fetch-page-asset',url,locale});
    if(!response.ok)throw new Error(response.error);return response;
  }
  const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const blob=await response.blob();if(blob.size>50*1024*1024)throw new Error(msg('errorAssetTooLarge')||'Single resource exceeds 50 MB');
  const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
  return {dataUrl,text:/css|text|javascript|json/.test(blob.type)?await blob.text():undefined};
}

try{
  if(!Number.isInteger(tabId))throw new Error(msg('errorMissingTab')||'Missing conversation tab');
  const sourceTab=await chrome.tabs.get(tabId);
  const sourceUrl=new URL(sourceTab.url);
  sourceOrigin=sourceUrl.origin;
  const conversationId=sourceUrl.pathname.match(/\/c\/([^/?]+)/)?.[1];
  if(conversationId)await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:installTransportBridge,args:[{job,conversationId,messages:getTransportBridgeMessages(locale)}]});
  await chrome.scripting.executeScript({target:{tabId},files:['collector.js']});
  const response=await chrome.tabs.sendMessage(tabId,{type:'archive-collect-v2',job,locale});
  if(!response?.ok)throw new Error(response?.error||msg('errorNoPageResponse')||'Page did not respond');
  check();
  const hasInteractive=response.snapshot.messages?.some(message=>message.component?.code);
  const runtimeSource=hasInteractive?await (await fetch(chrome.runtime.getURL('runtime.js'))).text():'';
  const snapshot={...response.snapshot,document,locale};
  const {html,report}=await buildArchive(snapshot,{runtimeSource,fetchAsset,onProgress:progress,locale});
  check();blobUrl=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
  filename=(snapshot.title||msg('exportDefaultFilename')||'ChatGPT-conversation').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,110)+'.html';
  const downloadId=await download();
  await chrome.runtime.sendMessage({type:'archive-finished',job,sourceTabId:tabId,report,filename,downloadId}).catch(()=>{});
  document.getElementById('title').textContent=msg('exportHeadingDone')||'Offline HTML ready';
  status.textContent=msg('exportStatusDownloadStarted')||"Download started. You can open it from your browser's downloads list.";
  const sizeMb=(new Blob([html]).size/1024/1024).toFixed(1);
  document.getElementById('summary').textContent=msg('exportSummary',[String(report.messages),String(report.interactive),sizeMb])||`${report.messages} messages · ${report.interactive} interactive replies · ${sizeMb} MB`;
  document.getElementById('report').textContent=JSON.stringify(report,null,2);
  document.getElementById('result').hidden=false;
}catch(error){
  await chrome.runtime.sendMessage({type:'archive-job-error',job,sourceTabId:tabId,error:error.message,cancelled}).catch(()=>{});
  document.getElementById('title').textContent=cancelled?(msg('exportHeadingCancelled')||'Export cancelled'):(msg('exportHeadingFailed')||'Export failed');
  const element=document.getElementById('error');element.hidden=false;element.textContent=error.message;
  status.textContent='';
}finally{
  await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:job=>{if(globalThis.__chatgptOfflineBridge?.job===job)globalThis.__chatgptOfflineBridge.stop();},args:[job]}).catch(()=>{});
  document.getElementById('progress').hidden=true;document.getElementById('cancel').hidden=true;
}
