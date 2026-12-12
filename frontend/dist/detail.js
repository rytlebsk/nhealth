import { api } from './api.js';
import { clampPage, loadStored } from './model.js';
import { connectFavorite } from './favorite.js';
import { escape, safeImage, readerUrl, tagLinks, tagUrl, icon, copyText, toast } from './ui.js';
import { languageInfo, languageFlag } from './language.js';
import { t, pageTitle } from './i18n.js';
export async function initDetail() {
  const comic=await api.getComic(new URLSearchParams(location.search).get('comic'));
  const page=Math.max(1,clampPage(loadStored(`moye:progress:${comic.id}`,1),comic.page_count));
  document.title=pageTitle(comic.title);
  document.querySelector('main').innerHTML=`<nav class="breadcrumbs" aria-label="${t('detail.breadcrumb')}"><a href="./">${t('catalog.all')}</a>${icon('chevronRight')}<span>${escape(comic.title)}</span></nav><article class="detail-layout"><figure class="detail-cover"><a class="detail-cover-link" href="${readerUrl(comic.id,page)}" aria-label="${page>1?t('detail.continue',{page}):t('detail.start')}"><img src="${safeImage(comic.cover.src)}" alt="${escape(comic.cover.alt||t('catalog.coverAlt',{title:comic.title}))}" width="720" height="880"></a></figure><div class="detail-info"><h1>${escape(comic.title)}</h1><button type="button" class="detail-id" aria-label="${escape(t('detail.copyId',{id:comic.id}))}" title="${escape(t('detail.copyId',{id:comic.id}))}">#${escape(comic.id)}</button><p class="detail-author">${escape(comic.author)}</p><div class="detail-facts">${(info=>info?`<a class="lang-link" href="${escape(tagUrl({id:String(info.tagId),name:info.label}))}" title="${escape(t('detail.langLink',{lang:info.label}))}">${languageFlag(comic.language)}${info.label}</a>`:'')(languageInfo(comic.language))}<span>${escape(comic.chapter||t('detail.oneShot'))}</span><span>${t('detail.pageCount',{count:comic.page_count})}</span></div><p class="detail-chapter">${escape(comic.chapterTitle)}</p><p class="synopsis">${escape(comic.description)}</p><div class="detail-actions"><a class="primary-button start-reading" href="${readerUrl(comic.id,page)}">${icon('bookOpen')}${page>1?t('detail.continue',{page}):t('detail.start')}</a><button class="favorite-detail" id="detail-favorite" aria-label="${t('favorite.add')}" aria-pressed="false" disabled>${icon('heart')}<span data-favorite-label>${t('favorite.add')}</span></button></div>${page>1?`<a class="quiet-button restart-reading" href="${readerUrl(comic.id,1)}">${t('detail.restart')}</a>`:''}<section class="detail-tags" id="tags"><div class="tag-heading">${icon('tag')}<h2>${t('detail.tags')}</h2></div>${tagLinks(comic.tags)}</section></div></article>`;
  // 點 #id 複製 id（搜尋框打 id 可以直接開這一頁）
  document.querySelector('.detail-id').addEventListener('click',async()=>{
    try{await copyText(String(comic.id));toast(t('detail.idCopied',{id:comic.id}));}
    catch{toast(t('detail.idCopyFailed',{id:comic.id}));}
  });
  connectFavorite(document.querySelector('#detail-favorite'),comic.id);
  if(location.hash==='#tags')document.querySelector('#tags').scrollIntoView({block:'center'});
}
