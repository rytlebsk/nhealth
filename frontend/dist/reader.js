import { api } from './api.js';
import { clampPage, loadStored, saveStored } from './model.js';
import { connectFavorite } from './favorite.js';
import { toApiError } from './errors.js';
import { icon, comicUrl, openPanel, closePanel, tagLinks, applySettings, toast, holdRetry, errorRef, onRestore } from './ui.js';
import { t, pageTitle } from './i18n.js';
export async function initReader() {
  const comic=await api.getComic(new URLSearchParams(location.search).get('comic'));
  const hashPage=new URLSearchParams(location.hash.slice(1)).get('page');
  const total=comic.page_count;
  let page=Math.max(1,clampPage(hashPage??loadStored(`moye:progress:${comic.id}`,1),total));
  // 逐頁請求圖片資料，快取已請求的頁面；失敗的請求不快取，以便重試。
  const pageCache=new Map();let renderToken=0;
  function loadPage(number) {
    if(!pageCache.has(number))pageCache.set(number,api.getPage(comic.id,number).catch(error=>{pageCache.delete(number);throw error;}));
    return pageCache.get(number);
  }
  function prefetch(number) {
    if(number>total)return;
    loadPage(number).then(next=>{new Image().src=next.src;}).catch(()=>{});
  }
  const main=document.querySelector('main');
  main.innerHTML=`<figure class="reading-paper"><img id="comic-image" alt="" width="720" height="880"><figcaption id="page-caption" class="sr-only"></figcaption><div id="image-error" class="image-error" role="alert" hidden><span id="image-error-text">${t('reader.pageError')}</span><button data-reader="reload-image">${t('common.reload')}</button><div id="image-error-ref"></div></div></figure>`;
  // error 為 null 表示圖片檔（CDN）載入失敗；否則為 API 錯誤，不可重試的錯誤不顯示重新載入
  function showPageError(error) {
    const retry=document.querySelector('[data-reader="reload-image"]');
    document.querySelector('#image-error-text').textContent=error?error.message:t('reader.imageError');
    document.querySelector('#image-error-ref').innerHTML=error?errorRef(error):'';
    retry.hidden=Boolean(error&&!error.retryable);
    if(!retry.hidden)holdRetry(retry,error?.retryAfter);
    document.querySelector('#image-error').hidden=false;
  }
  const button=(action,name,symbol,extra='')=>`<button class="dock-button ${action==='next'?'next-button':''}" data-reader="${action}" aria-label="${name}" ${extra}>${icon(symbol)}${['previous','next'].includes(action)?'':`<span class="tooltip">${name}</span>`}</button>`; // 上一頁／下一頁的箭頭已足夠清楚，不顯示說明框
  document.body.insertAdjacentHTML('beforeend',`<aside class="dock-wrap" aria-label="${t('reader.dock')}"><nav class="dock"><button class="dock-position" data-reader="jump" aria-label="${t('reader.choosePage')}"><strong id="dock-page"></strong><span>/ ${total}</span></button><div class="dock-divider"></div>${button('previous',t('reader.previous'),'arrowUp')}${button('next',t('reader.next'),'arrowDown')}<div class="dock-divider"></div><a class="dock-button" href="${comicUrl(comic.id)}" aria-label="${t('reader.backToDetail')}">${icon('arrowLeft')}<span class="tooltip">${t('reader.backToDetail')}</span></a>${button('jump',t('reader.jump'),'grid')}${button('favorite',t('favorite.add'),'heart','id="reader-favorite" aria-pressed="false" disabled')}${button('tags',t('reader.tags'),'tag')}<button class="dock-button" data-ui="toggle-protect"></button><div class="dock-divider"></div><a class="dock-button" href="./" aria-label="${t('common.backHome')}">${icon('library')}<span class="tooltip">${t('common.backHome')}</span></a><button class="dock-button" data-ui="settings" aria-label="${t('settings.title')}">${icon('sliders')}<span class="tooltip">${t('settings.title')}</span></button></nav><button class="hand-switch" data-ui="switch-hand"></button></aside>`);
  applySettings();
  function render() {
    const image=document.querySelector('#comic-image'), paper=image.closest('.reading-paper'), error=document.querySelector('#image-error'), token=++renderToken, number=page;
    error.hidden=true;paper.classList.add('is-loading');
    loadPage(number).then(current=>{
      if(token!==renderToken)return;
      image.src=current.src;image.alt=current.alt||t('reader.imageAlt',{title:comic.title,page:number});paper.classList.remove('is-loading');
      prefetch(number+1);
    }).catch(raw=>{
      if(token!==renderToken)return;
      paper.classList.remove('is-loading');
      const failure=toApiError(raw), last=failure.details?.page_count;
      // 後端頁數比漫畫資料少：跳到後端回報的最後一頁
      if(failure.code==='PAGE_OUT_OF_RANGE'&&Number.isInteger(last)&&last>=1&&last<number){toast(t('reader.pageMissing',{page:number,last}));navigate(last);return;}
      showPageError(failure);
    });
    document.querySelector('#dock-page').textContent=page;
    document.querySelector('#page-caption').textContent=t('reader.caption',{title:comic.title,page,total});
    document.querySelector('#page-announcement').textContent=t('reader.announce',{page,total});
    document.querySelector('[data-reader="previous"]').disabled=page===1;
    document.querySelector('[data-reader="next"]').disabled=page===total;
    document.title=pageTitle(`${comic.title} · ${page}/${total}`);
  }
  function navigate(value) {
    page=Math.max(1,clampPage(value,total));
    const url=new URL(location.href);url.hash=`page=${page}`;history.replaceState(null,'',url);
    saveStored(`moye:progress:${comic.id}`,page);
    render();window.scrollTo({top:0,behavior:'instant'});
  }
  function jump() {
    openPanel(t('reader.jump'),`<form class="jump-form" id="jump-form"><label for="page-input">${t('reader.jumpTo')}</label><input id="page-input" type="number" inputmode="numeric" min="1" max="${total}" value="${page}" required><button class="primary-button" type="submit">${t('reader.jumpButton')}</button></form><div class="page-grid page-numbers">${Array.from({length:total},(_,i)=>`<button class="page-thumb ${i+1===page?'active':''}" data-page="${i+1}" aria-label="${t('reader.pageN',{page:i+1})}" ${i+1===page?'aria-current="page"':''}><span>${i+1}</span></button>`).join('')}</div>`);
  }
  document.addEventListener('click',event=>{
    const target=event.target.closest('[data-reader]');
    if(target&&!target.disabled){const action=target.dataset.reader;if(action==='next')navigate(page+1);if(action==='previous')navigate(page-1);if(action==='jump')jump();if(action==='reload-image'){pageCache.delete(page);render();}if(action==='tags')openPanel(t('reader.tagsTitle'),tagLinks(comic.tags));}
    const thumb=event.target.closest('[data-page]');if(thumb){navigate(thumb.dataset.page);closePanel();}
  });
  document.addEventListener('submit',event=>{if(event.target.id==='jump-form'){event.preventDefault();navigate(document.querySelector('#page-input').value);closePanel();}});
  document.addEventListener('keydown',event=>{
    if(document.querySelector('#panel').open||event.ctrlKey||event.metaKey||event.altKey||event.target.closest('input,textarea,select,[contenteditable=true]')||(event.key===' '&&event.target.closest('button,a')))return;
    const keys={ArrowDown:()=>navigate(page+1),ArrowRight:()=>navigate(page+1),' ':()=>navigate(page+1),ArrowUp:()=>navigate(page-1),ArrowLeft:()=>navigate(page-1),Home:()=>location.assign(comicUrl(comic.id)),End:()=>navigate(total),g:jump,f:()=>document.querySelector('#reader-favorite').click(),h:()=>document.querySelector('[data-ui="switch-hand"]').click(),b:()=>document.querySelector('.dock [data-ui="toggle-protect"]').click()};
    if(keys[event.key]){event.preventDefault();keys[event.key]();}
  });
  window.addEventListener('hashchange',()=>navigate(new URLSearchParams(location.hash.slice(1)).get('page')??1));
  document.querySelector('#comic-image').addEventListener('error',()=>showPageError(null));
  render();
  const favorite=connectFavorite(document.querySelector('#reader-favorite'),comic.id);
  onRestore(()=>favorite.refresh()); // 頁碼在網址 hash 上不會變舊，只要重抓收藏狀態
}
