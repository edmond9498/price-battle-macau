/**
 * Google Identity Services (Google OAuth 白名單登入) 整合模組
 */

export function waitForGoogleIdentity(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) {
      resolve(window.google.accounts.id);
      return;
    }

    const start = Date.now();
    const timer = setInterval(() => {
      if (window.google?.accounts?.id) {
        clearInterval(timer);
        resolve(window.google.accounts.id);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Google 登入元件載入逾時，請確認網絡連線後重試'));
      }
    }, 150);
  });
}

export async function renderGoogleSignInButton(containerEl, clientId, onCredential, onError) {
  if (!containerEl) return;
  containerEl.innerHTML = '';

  if (!clientId) {
    containerEl.innerHTML =
      '<div class="auth-hint">請先於上方填妥並儲存 Google OAuth Client ID，系統即會顯示 Google 登入按鈕。</div>';
    return;
  }

  try {
    const gsi = await waitForGoogleIdentity();
    gsi.initialize({
      client_id: clientId,
      callback: (response) => {
        if (response?.credential) {
          onCredential(response.credential);
        } else {
          onError?.(new Error('未能取得 Google 驗證憑證'));
        }
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });

    gsi.renderButton(containerEl, {
      type: 'standard',
      theme: 'filled_blue',
      size: 'large',
      text: 'signin_with',
      shape: 'pill',
      width: Math.min(320, Math.max(240, containerEl.clientWidth || 280)),
      locale: 'zh_TW',
    });
  } catch (err) {
    containerEl.innerHTML = `<div class="auth-hint auth-hint--error">${err.message}</div>`;
    onError?.(err);
  }
}

export function signOutGoogle() {
  try {
    if (window.google?.accounts?.id) {
      window.google.accounts.id.disableAutoSelect();
    }
  } catch {
    // Ignore
  }
}
