/** True inside the Windows and Android apps. Their window opens the site with ?app=1, and we remember it on that device. */
export const isNativeApp = (() => {
  try {
    if (new URLSearchParams(window.location.search).get('app') === '1') localStorage.setItem('tl-native', '1');
    return localStorage.getItem('tl-native') === '1';
  } catch { return false; }
})();
