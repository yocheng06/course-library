// One best-effort snapshot per page visit; never delays studying or requests permissions.
export async function collectVisitorEnvironment(win = window, nav = navigator) {
  const result = {
    screenWidth: win.screen?.width ?? null,
    screenHeight: win.screen?.height ?? null,
    pixelRatio: win.devicePixelRatio ?? null,
    darkMode: typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-color-scheme: dark)').matches : null,
    batteryLevel: null,
    charging: null,
  };
  if (typeof nav.getBattery === 'function') {
    let timeout;
    try {
      const battery = await Promise.race([
        nav.getBattery(),
        new Promise(resolve => { timeout = setTimeout(() => resolve(null), 1500); }),
      ]);
      if (battery && Number.isFinite(battery.level) && battery.level >= 0 && battery.level <= 1) {
        result.batteryLevel = Math.round(battery.level * 100);
        result.charging = typeof battery.charging === 'boolean' ? battery.charging : null;
      }
    } catch {} finally { clearTimeout(timeout); }
  }
  return result;
}

if (typeof window !== 'undefined' && location.pathname.startsWith('/course-library/')) {
  collectVisitorEnvironment().then(body => fetch('/api/visitor-environment', {
    method: 'POST', credentials: 'same-origin',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
  })).catch(() => {});
}
