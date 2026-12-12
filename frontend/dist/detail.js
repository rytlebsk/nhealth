import { api } from './api.js';
import { resumePage, loadStored } from './model.js';
import { connectFavorite } from './favorite.js';
import { escape, safeImage, readerUrl, tagLinks, tagUrl, icon, onRestore, copyText, toast } from './ui.js';
import { languageInfo, languageFlag } from './language.js';
import { t, pageTitle } from './i18n.js';
// 「開始／繼續閱讀」按鈕、封面連結與「從頭開始」連結：依本機進度更新。初始化和從 bfcache 解凍時共用
function renderProgress(comic) {
  const page=resumePage(loadStored(`moye:progress:${comic.id}`,1),comic.page_count);
  const start=document.querySelector('.start-reading'),cover=document.querySelector('.detail-cover-link'),label=page>1?t('detail.continue',{page}):t('detail.start');
  start.href=cover.href=readerUrl(comic.id,page);
  start.innerHTML=`${icon('bookOpen')}${label}`;
  cover.setAttribute('aria-label',label); // 點封面和按鈕一樣：開始／繼續閱讀
  let restart=document.querySelector('.restart-reading');
  if(page>1&&!restart){restart=document.createElement('a');restart.className='quiet-button restart-reading';restart.href=readerUrl(comic.id,1);restart.textContent=t('detail.restart');document.querySelector('.detail-actions').after(restart);}
  else if(page===1)restart?.remove();
}
export async function initDetail() {
  const comic=await api.getComic(new URLSearchParams(location.search).get('comic'));
  document.title=pageTitle(comic.title);
  document.querySelector('main').innerHTML=`<nav class="breadcrumbs" aria-label="${t('detail.breadcrumb')}"><a href="./">${t('catalog.all')}</a>${icon('chevronRight')}<span>${escape(comic.title)}</span></nav><article class="detail-layout"><figure class="detail-cover"><a class="detail-cover-link"><img src="${safeImage(comic.cover.src)}" alt="${escape(comic.cover.alt||t('catalog.coverAlt',{title:comic.title}))}" width="720" height="880"></a></figure><div class="detail-info"><h1>${escape(comic.title)}</h1><button type="button" class="detail-id" aria-label="${escape(t('detail.copyId',{id:comic.id}))}" title="${escape(t('detail.copyId',{id:comic.id}))}">#${escape(comic.id)}</button><p class="detail-author">${escape(comic.author)}</p><div class="detail-facts">${(info=>info?`<a class="lang-link" href="${escape(tagUrl({id:String(info.tagId),name:info.label}))}" title="${escape(t('detail.langLink',{lang:info.label}))}">${languageFlag(comic.language)}${info.label}</a>`:'')(languageInfo(comic.language))}<span>${escape(comic.chapter||t('detail.oneShot'))}</span><span>${t('detail.pageCount',{count:comic.page_count})}</span></div><p class="detail-chapter">${escape(comic.chapterTitle)}</p><p class="synopsis">${escape(comic.description)}</p><div class="detail-actions"><a class="primary-button start-reading"></a><button class="favorite-detail" id="detail-favorite" aria-label="${t('favorite.add')}" aria-pressed="false" disabled>${icon('heart')}<span data-favorite-label>${t('favorite.add')}</span></button></div><section class="detail-tags" id="tags"><div class="tag-heading">${icon('tag')}<h2>${t('detail.tags')}</h2></div>${tagLinks(comic.tags)}</section></div></article>`;
  renderProgress(comic);
  // 點 #id 複製 id（搜尋框打 id 可以直接開這一頁）
  document.querySelector('.detail-id').addEventListener('click',async()=>{
    try{await copyText(String(comic.id));toast(t('detail.idCopied',{id:comic.id}));}
    catch{toast(t('detail.idCopyFailed',{id:comic.id}));}
  });
  const favorite=connectFavorite(document.querySelector('#detail-favorite'),comic.id);
  // 從閱讀頁按上一頁回來：進度和收藏可能在閱讀頁改過
  onRestore(()=>{renderProgress(comic);favorite.refresh();});
  if(location.hash==='#tags')document.querySelector('#tags').scrollIntoView({block:'center'});
}
