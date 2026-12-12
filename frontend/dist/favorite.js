import { api } from './api.js';
import { toApiError } from './errors.js';
import { toast } from './ui.js';
import { t } from './i18n.js';
// 回傳 { refresh }：從 bfcache 解凍時重新讀取收藏狀態（可能在別頁改過）
export function connectFavorite(button, id) {
  // pending：有請求進行中（讀取或送出），這時不 refresh，避免蓋掉進行中的結果
  let favorite=false, busy=true, pending=false;
  button.disabled=true;
  const render=()=>{button.setAttribute('aria-pressed',String(favorite));button.setAttribute('aria-label',t(favorite?'favorite.remove':'favorite.add'));const label=button.querySelector('[data-favorite-label]');if(label)label.textContent=t(favorite?'favorite.added':'favorite.add');};
  // 收藏初始狀態讀取成功前不允許修改
  async function load(){
    busy=true;pending=true;button.disabled=true;
    try{favorite=await api.getFavorite(id);render();busy=false;button.disabled=false;}
    catch(raw){toast(t('favorite.loadFailed',{message:toApiError(raw).message}));}
    finally{pending=false;}
  }
  button.addEventListener('click',async()=>{
    if(busy)return;
    busy=true;pending=true;button.disabled=true;
    let reload=false;
    try{await api.setFavorite(id,!favorite);favorite=!favorite;render();toast(t(favorite?'favorite.addedToast':'favorite.removedToast'));}
    catch(raw){
      const error=toApiError(raw);
      toast(error.message);
      reload=error.status===409; // 狀態衝突：重新讀取伺服器上的收藏狀態
    }
    busy=false;pending=false;button.disabled=false;
    if(reload)load();
  });
  load();
  return { refresh(){ if(!pending)load(); } };
}
