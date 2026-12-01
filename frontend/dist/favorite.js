import { api } from './api.js';
import { toApiError } from './errors.js';
import { toast, showSettings } from './ui.js';
import { t } from './i18n.js';
export async function connectFavorite(button, id) {
  // needsUser：後端回 USER_REQUIRED，點擊改為開啟閱讀設定
  let favorite=false, busy=true, needsUser=false;
  button.disabled=true;
  const render=()=>{button.setAttribute('aria-pressed',String(favorite));button.setAttribute('aria-label',t(favorite?'favorite.remove':'favorite.add'));const label=button.querySelector('[data-favorite-label]');if(label)label.textContent=t(favorite?'favorite.added':'favorite.add');};
  const askForUser=()=>{toast(t('favorite.needUser'));showSettings();};
  // 收藏初始狀態讀取成功前不允許修改；USER_REQUIRED 例外，讓使用者能點擊前往設定
  async function load(){
    busy=true;button.disabled=true;
    try{favorite=await api.getFavorite(id);needsUser=false;render();busy=false;button.disabled=false;}
    catch(raw){const error=toApiError(raw);if(error.code==='USER_REQUIRED'){needsUser=true;busy=false;button.disabled=false;return;}toast(t('favorite.loadFailed',{message:error.message}));}
  }
  button.addEventListener('click',async()=>{
    if(busy)return;
    if(needsUser){askForUser();return;}
    busy=true;button.disabled=true;
    let reload=false;
    try{await api.setFavorite(id,!favorite);favorite=!favorite;render();toast(t(favorite?'favorite.addedToast':'favorite.removedToast'));}
    catch(raw){
      const error=toApiError(raw);
      if(error.code==='USER_REQUIRED'){needsUser=true;askForUser();}
      else toast(error.message);
      reload=error.status===409; // 狀態衝突：重新讀取伺服器上的收藏狀態
    }
    busy=false;button.disabled=false;
    if(reload)load();
  });
  await load();
}
