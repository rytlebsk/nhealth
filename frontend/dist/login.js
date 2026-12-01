import { api } from './api.js';
import { toApiError } from './errors.js';
import { credentialProblem, safeNext, USERNAME_MAX, PASSWORD_MIN } from './auth.js';
import { icon, escape, errorRef, holdRetry, brandName, settings, changeLocale } from './ui.js';
import { t, LOCALES, pageTitle } from './i18n.js';

// 兩種模式的文字（字典 login.loginTitle、login.registerTitle…）
const text = (mode, part) => t(`login.${mode}${part}`);

export async function initLogin() {
  const next = safeNext(new URLSearchParams(location.search).get('next'));
  // 已經登入就不必停在這裡
  try { await api.me(); location.replace(next); return; } catch { /* 沒登入或連不上：顯示表單 */ }

  const main = document.querySelector('main');
  main.innerHTML = `<section class="auth-card" aria-labelledby="auth-title">
    <div class="auth-top"><a class="brand auth-brand" href="./" aria-label="${t('app.name')}"><span class="brand-icon">${icon('book')}</span><span>${brandName()}</span></a>
      <select class="auth-locale" id="locale-select" aria-label="${t('login.language')}"><option value="auto">${t('settings.localeAuto')}</option>${Object.entries(LOCALES).map(([value, { name }]) => `<option value="${value}"${settings.locale === value ? ' selected' : ''}>${name}</option>`).join('')}</select></div>
    <h1 id="auth-title"></h1>
    <div class="segmented auth-tabs" role="group" aria-label="${t('login.tabs')}">
      <button type="button" data-mode="login">${t('login.tabLogin')}</button><button type="button" data-mode="register">${t('login.tabRegister')}</button>
    </div>
    <form id="auth-form" class="auth-form" novalidate>
      <div class="auth-field">
        <label for="username">${t('login.username')}</label>
        <input id="username" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="${USERNAME_MAX * 2}" required aria-describedby="username-error">
        <p class="field-error" id="username-error"></p>
      </div>
      <div class="auth-field">
        <label for="password">${t('login.password')}</label>
        <div class="password-box">
          <input id="password" name="password" type="password" required aria-describedby="password-hint password-error">
          <button type="button" class="password-toggle" data-toggle="password" aria-label="${t('login.showPassword')}" aria-pressed="false">${icon('eye')}</button>
        </div>
        <p class="field-hint" id="password-hint">${t('login.passwordHint', { min: PASSWORD_MIN })}</p>
        <p class="field-error" id="password-error"></p>
      </div>
      <div class="auth-field" id="confirm-field">
        <label for="confirm">${t('login.confirm')}</label>
        <input id="confirm" name="confirm" type="password" autocomplete="new-password" aria-describedby="confirm-error">
        <p class="field-error" id="confirm-error"></p>
      </div>
      <div class="form-error" id="form-error" role="alert"></div>
      <button class="primary-button auth-submit" type="submit"></button>
    </form>
    <p class="auth-switch"><span id="switch-text"></span> <button type="button" class="link-button" id="switch-mode"></button></p>
  </section>`;

  const form = main.querySelector('#auth-form');
  const submit = form.querySelector('[type=submit]');
  const field = name => form.elements.namedItem(name);
  let mode = location.hash === '#register' ? 'register' : 'login';

  function clearErrors() {
    form.querySelectorAll('.field-error').forEach(node => { node.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(node => node.removeAttribute('aria-invalid'));
    main.querySelector('#form-error').innerHTML = '';
  }
  function showFieldError(name, message) {
    main.querySelector(`#${name}-error`).textContent = message;
    field(name).setAttribute('aria-invalid', 'true');
    field(name).focus();
  }
  function setMode(value) {
    mode = value;
    main.querySelector('#auth-title').textContent = text(mode, 'Title');
    main.querySelector('#switch-text').textContent = text(mode, 'SwitchText');
    main.querySelector('#switch-mode').textContent = text(mode, 'SwitchLink');
    submit.textContent = text(mode, 'Submit');
    main.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    // 讓瀏覽器的密碼管理員知道現在是登入還是建立新密碼
    field('password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    main.querySelector('#confirm-field').hidden = mode !== 'register';
    main.querySelector('#password-hint').hidden = mode !== 'register';
    document.title = pageTitle(text(mode, 'Title'));
    history.replaceState(null, '', mode === 'register' ? '#register' : location.pathname + location.search);
    clearErrors();
  }

  main.addEventListener('click', event => {
    const tab = event.target.closest('[data-mode]');
    if (tab) setMode(tab.dataset.mode);
    if (event.target.closest('#switch-mode')) setMode(mode === 'login' ? 'register' : 'login');
    const toggle = event.target.closest('[data-toggle=password]');
    if (toggle) {
      const visible = field('password').type === 'password';
      field('password').type = visible ? 'text' : 'password';
      toggle.innerHTML = icon(visible ? 'eyeOff' : 'eye');
      toggle.setAttribute('aria-label', t(visible ? 'login.hidePassword' : 'login.showPassword'));
      toggle.setAttribute('aria-pressed', String(visible));
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    clearErrors();
    const values = { username: field('username').value.trim(), password: field('password').value, confirm: field('confirm').value };
    const problem = credentialProblem(values, mode);
    if (problem) { showFieldError(problem.field, problem.message); return; }

    submit.disabled = true;
    submit.textContent = text(mode, 'Busy');
    try {
      if (mode === 'register') await api.register(values.username, values.password);
      await api.login(values.username, values.password);
      location.replace(next);
    } catch (raw) {
      const error = toApiError(raw);
      submit.disabled = false;
      submit.textContent = text(mode, 'Submit');
      if (error.code === 'USERNAME_TAKEN') { showFieldError('username', t('login.taken')); return; }
      if (error.code === 'INVALID_CREDENTIALS') {
        field('password').value = '';
        showFieldError('password', t('login.wrong'));
        return;
      }
      main.querySelector('#form-error').innerHTML = `<p>${escape(error.message)}</p>${errorRef(error)}`;
      if (error.retryAfter) holdRetry(submit, error.retryAfter, text(mode, 'Submit'));
    }
  });

  main.querySelector('#locale-select').addEventListener('change', event => changeLocale(event.target.value));
  setMode(mode);
  field('username').focus();
}
