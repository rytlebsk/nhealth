import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../dist/i18n.js';
setLocale('zh-Hant');
import { clampPage, validateComic, validateImage, loadStored, saveStored } from '../dist/model.js';
import { demoComic, api } from '../dist/api.js';
import { languageFlag, languageInfo, LANGUAGES, CHINESE_FLAGS } from '../dist/language.js';
test('navigation clamps at cover and last page and rejects malformed page values', () => {
  assert.equal(clampPage(-1,8),0);assert.equal(clampPage(9,8),8);
  assert.equal(clampPage('3',8),3);assert.equal(clampPage('invalid',8),1);
  assert.equal(clampPage(Infinity,8),1);assert.equal(clampPage(2.8,8),2);
});
test('validates comic metadata page_count and rejects unsafe image protocols', () => {
  const meta={id:'a',title:'A',tags:['x'],cover:demoComic.cover,page_count:8};
  assert.deepEqual(validateComic(meta),{...meta,tags:[{id:'x',type:'',name:'x',label:'x'}],chapterTitle:undefined});
  for(const page_count of [0,-1,2.5,'3',null,undefined]) assert.throws(()=>validateComic({...meta,page_count}));
  assert.throws(()=>validateComic({...meta,tags:[{}]}));assert.throws(()=>validateComic({...meta,cover:{src:'javascript:alert(1)'}}));
  assert.equal(validateImage(demoComic.pages[0]),demoComic.pages[0]);
  for(const image of [null,{src:'javascript:alert(1)'},{src:'java\nscript:alert(1)'},{src:'file:///etc/passwd'},{src:''}]) assert.throws(()=>validateImage(image));
});
test('blocked browser storage does not crash reader and reports failed favorite persistence', async () => {
  globalThis.localStorage = {getItem(){throw new Error('Blocked')},setItem(){throw new Error('Blocked')}};
  assert.equal(loadStored('x',5),5);assert.equal(saveStored('x',5),false);
  await assert.rejects(api.setFavorite(demoComic.id,true),/無法儲存收藏/);
});
test('mock favorites persist both add and removal, and tag search filters results', async () => {
  const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  await api.setFavorite(demoComic.id,true);assert.equal(await api.getFavorite(demoComic.id),true);
  await api.setFavorite(demoComic.id,false);assert.equal(await api.getFavorite(demoComic.id),false);
  const results=(await api.searchTag('奇幻')).items;assert.ok(results.some(comic=>comic.id===demoComic.id));assert.ok(results.every(comic=>comic.tags.includes('奇幻')));assert.equal((await api.searchTag('不存在')).items.length,0);
  const meta=await api.getComic(demoComic.id);assert.equal(meta.page_count,demoComic.pages.length);assert.equal(meta.pages,undefined);assert.deepEqual(meta.cover,demoComic.cover);
  assert.deepEqual(await api.getPage(demoComic.id,3),demoComic.pages[2]);
  await assert.rejects(api.getPage(demoComic.id,demoComic.pages.length+1));await assert.rejects(api.getPage(demoComic.id,0),/頁碼/);
  assert.equal(api.saveProgress,undefined);
});
test('real API uses documented routes, encoded ids/tags, HTTP methods and handles errors', async () => {
  globalThis.MOYE_CONFIG={mock:false,apiBase:'/api'};
  const meta={id:'a/b',title:'A',tags:[],cover:demoComic.cover,page_count:3};
  const calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,...options});return{ok:true,status:200,json:async()=>url.includes('/pages/')?demoComic.pages[0]:meta};};
  const {api:remote}=await import('../dist/api.js?remote-tests');
  await remote.getComic('a/b');assert.equal(calls.at(-1).url,'/api/comics/a%2Fb');
  const before=calls.length;await assert.rejects(remote.getComic(null),/找不到/);assert.equal(calls.length,before);
  await remote.getPage('a/b',2);assert.equal(calls.at(-1).url,'/api/comics/a%2Fb/pages/2');
  await remote.listComics();assert.equal(calls.at(-1).url,'/api/comics?page=1&per_page=25');
  await remote.listFavorites();assert.equal(calls.at(-1).url,'/api/me/favorites');
  await remote.searchTag('雨 & 天');assert.equal(calls.at(-1).url,'/api/comics?tag=%E9%9B%A8%20%26%20%E5%A4%A9&page=1&per_page=25');
  await remote.setFavorite('one',true);assert.equal(calls.at(-1).method,'PUT');
  await remote.setFavorite('one',false);assert.equal(calls.at(-1).method,'DELETE');
  assert.equal(calls.at(-1).credentials,'include');assert.ok(calls.every(call=>!call.url.includes('progress')));
  globalThis.fetch=async()=>({ok:false,status:401});await assert.rejects(remote.getComic('a/b'),/請登入/);
  globalThis.fetch=async()=>({ok:true,status:204});assert.equal(await remote.setFavorite('one',false),null);
});
test('catalog selection resolves the correct comic and favorites are independent across titles',async()=>{
  const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  const {items}=await api.listComics();assert.equal(items.length,6);assert.equal(new Set(items.map(item=>item.id)).size,6);
  for(const item of items){const detail=await api.getComic(item.id);assert.equal(detail.title,item.title);assert.ok(detail.page_count>0);}
  await assert.rejects(api.getComic('missing-title'),/找不到/);
  await api.setFavorite(items[1].id,true);await api.setFavorite(items[2].id,true);
  assert.deepEqual((await api.listFavorites()).items.map(item=>item.id),[items[1].id,items[2].id]);
  await api.setFavorite(items[1].id,false);assert.deepEqual((await api.listFavorites()).items.map(item=>item.id),[items[2].id]);
});
test('favorite API calls rely on the login session and never send a user name', async () => {
  const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  storage.set('moye:settings',JSON.stringify({user:'old name'})); // 舊版存過的名稱不再使用
  globalThis.MOYE_CONFIG={mock:false,apiBase:'/api',userName:'old config'};
  const calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,...options});return{ok:true,status:200,json:async()=>({favorite:true,items:[]})};};
  const {api:remote}=await import('../dist/api.js?user-tests');
  await remote.listFavorites();assert.equal(calls.at(-1).url,'/api/me/favorites');
  await remote.getFavorite('one');assert.equal(calls.at(-1).url,'/api/comics/one/favorite');
  await remote.setFavorite('one',true);assert.equal(calls.at(-1).url,'/api/comics/one/favorite');assert.equal(calls.at(-1).method,'PUT');
  await remote.setFavorite('one',false);assert.equal(calls.at(-1).method,'DELETE');
  await remote.listComics();assert.equal(calls.at(-1).url,'/api/comics?page=1&per_page=25');
});
test('backend Tag objects are shown by name, numeric ids become strings, chapter_title maps to chapterTitle', () => {
  const raw={id:4303123,title:'A',cover:demoComic.cover,page_count:3,chapter_title:'第一話',tags:[{id:1,t_type:'tag',name:'full color',url:'/tag/full-color/',count:10},{id:2,t_type:'artist',name:'aoi',url:'/artist/aoi/',count:3},'日常',{id:3,t_type:'circle',name:'new type',url:'/circle/x/',count:1},{id:4,t_type:'language',name:'chinese',url:'/language/chinese/',count:9},{id:5,t_type:'group',name:'blue',url:'/group/blue/',count:2},{id:6,t_type:'artist',name:'mika',url:'/artist/mika/',count:1}]};
  const comic=validateComic(raw);
  assert.equal(comic.id,'4303123');// 有類型的標籤排前面：artist → group → … → language，未知類型其後，一般標籤最後；同類維持原順序
  assert.deepEqual(comic.tags.map(tag=>tag.label),['artist:aoi','artist:mika','group:blue','language:chinese','circle:new type','full color','日常']);
  assert.deepEqual(comic.tags[0],{id:'2',type:'artist',name:'aoi',label:'artist:aoi'});assert.deepEqual(comic.tags.at(-2),{id:'1',type:'',name:'full color',label:'full color'});assert.equal(comic.chapterTitle,'第一話');
  assert.throws(()=>validateComic({...raw,tags:[{id:1,name:5}]}));assert.throws(()=>validateComic({...raw,tags:[{name:'no id'}]}));assert.throws(()=>validateComic({...raw,id:-1}));assert.throws(()=>validateComic({...raw,id:1.5}));
});
test('six languages map to flags; unknown or malformed languages show nothing', () => {
  assert.equal(Object.keys(LANGUAGES).length,6);
  for(const language of Object.keys(LANGUAGES)) assert.match(languageFlag(language),/class="lang-flag"[^>]*aria-label="[^"]+"/);
  assert.equal(languageInfo(' Chinese ').label,'中文');
  for(const language of ['unkown','unknown','',null,undefined,42,'"><img>']) assert.equal(languageFlag(language),'');
});
test('chinese flag follows the chineseFlag setting (cn default, tw, qing, beiyang)', () => {
  const storage=new Map();globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  assert.equal(languageInfo('chinese').flag,CHINESE_FLAGS.cn.html);
  storage.set('moye:settings',JSON.stringify({chineseFlag:'tw'}));
  assert.equal(languageInfo('chinese').flag,'🇹🇼');assert.match(languageFlag('chinese'),/data-language="chinese"[^>]*>🇹🇼</);
  assert.equal(languageInfo('japanese').flag,'🇯🇵');
  storage.set('moye:settings',JSON.stringify({chineseFlag:'qing'}));assert.match(languageFlag('chinese'),/<img class="flag-img" src="assets\/dragon_flag\.png"/);
  storage.set('moye:settings',JSON.stringify({chineseFlag:'beiyang'}));assert.match(languageFlag('chinese'),/<svg class="flag-svg"[\s\S]*北洋五色旗/);
  assert.equal(Object.keys(CHINESE_FLAGS).length,4);
  for(const bad of ['xx','__proto__','toString']){storage.set('moye:settings',JSON.stringify({chineseFlag:bad}));assert.equal(languageInfo('chinese').flag,CHINESE_FLAGS.cn.html);}
});
test('each language maps to the source language tag id used by the backend', async () => {
  const { LANGUAGES, languageInfo } = await import('../dist/language.js');
  assert.deepEqual(Object.fromEntries(Object.entries(LANGUAGES).map(([key, v]) => [key, v.tagId])), { japanese: 6346, english: 12227, chinese: 29963, ukrainian: 145695, hebrew: 160067, arabic: 141693 });
  assert.equal(languageInfo('Chinese').tagId, 29963); assert.equal(languageInfo('unknown'), null);
});
