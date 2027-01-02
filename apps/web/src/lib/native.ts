/** True inside the desktop/Android shells and when launched as an installed iPhone/iPad PWA. */
export const isNativeApp = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('app') === '1') localStorage.setItem('tl-native', '1');
    const nativeShell = localStorage.getItem('tl-native') === '1';
    const standaloneDisplay = window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return nativeShell || standaloneDisplay || iosStandalone;
  } catch {
    return false;
  }
})();
