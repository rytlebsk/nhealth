import { api } from './api.js';
import { toApiError } from './errors.js';
import { toast } from './ui.js';
import { t } from './i18n.js';
export async function connectFavorite(button, id) {
  let favorite=false, busy=true;
  button.disabled=true;
  const render=()=>{button.setAttribute('aria-pressed',String(favorite));button.setAttribute('aria-label',t(favorite?'favorite.remove':'favorite.add'));const label=button.querySelector('[data-favorite-label]');if(label)label.textContent=t(favorite?'favorite.added':'favorite.add');};
  // 收藏初始狀態讀取成功前不允許修改
  async function load(){
    busy=true;button.disabled=true;
    try{favorite=await api.getFavorite(id);render();busy=false;button.disabled=false;}
    catch(raw){toast(t('favorite.loadFailed',{message:toApiError(raw).message}));}
  }
  button.addEventListener('click',async()=>{
    if(busy)return;
    busy=true;button.disabled=true;
    let reload=false;
    try{await api.setFavorite(id,!favorite);favorite=!favorite;render();toast(t(favorite?'favorite.addedToast':'favorite.removedToast'));}
    catch(raw){
      const error=toApiError(raw);
      toast(error.message);
      reload=error.status===409; // 狀態衝突：重新讀取伺服器上的收藏狀態
    }
    busy=false;button.disabled=false;
    if(reload)load();
  });
  await load();
}
