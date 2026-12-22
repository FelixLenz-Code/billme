// UI zoom for scaled displays (Windows "Skalierung" 125–200 %, GNOME/KDE
// fractional scaling). Electron already renders at the OS scale factor, so on
// a 1920×1080 screen at 150 % only 1280×720 logical pixels are left – less
// than the layout needs. 'auto' zooms the page out just enough to fit; the user
// can also pick a fixed zoom. The choice is stored per computer (it depends on
// the screen) in `display.json` in Electron's userData folder.

import fs from 'fs';
import path from 'path';
import { screen, type BrowserWindow, type Rectangle } from 'electron';

export type ZoomPreference = 'auto' | number;

export type ZoomState = {
  preference: ZoomPreference;
  factor: number;
  autoFactor: number;
};

// Logical size (CSS px) the layout is designed for, title bar included.
export const LAYOUT_WIDTH = 1200;
export const LAYOUT_HEIGHT = 700;
// Below this text gets hard to read; the window scrolls instead.
export const MIN_AUTO_ZOOM = 0.67;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;

const DISPLAY_CONFIG_FILE = 'display.json';

/** Zoom factor that fits the layout into a work area (in logical pixels). */
export const computeAutoZoom = (workArea: { width: number; height: number }): number => {
  if (!(workArea.width > 0) || !(workArea.height > 0)) return 1;
  const fit = Math.min(1, workArea.width / LAYOUT_WIDTH, workArea.height / LAYOUT_HEIGHT);
  // Round down to 5 % steps so the text renders crisp and stable.
  const stepped = Math.floor(fit * 20 + 1e-9) / 20;
  return Math.max(MIN_AUTO_ZOOM, Math.min(1, stepped));
};

export const normalizeZoomPreference = (value: unknown): ZoomPreference => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  }
  return 'auto';
};

/** Initial window bounds: 1280×800 or smaller, centered in the work area. */
export const computeInitialBounds = (workArea: Rectangle) => {
  const width = Math.min(1280, workArea.width);
  const height = Math.min(800, workArea.height);
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
    minWidth: Math.min(800, workArea.width),
    minHeight: Math.min(560, workArea.height),
    // Nearly the whole screen anyway: start maximized instead.
    maximize: width >= workArea.width * 0.95 || height >= workArea.height * 0.95,
  };
};

export const createDisplayZoom = (getConfigDir: () => string | null) => {
  let preference: ZoomPreference | null = null;

  const configPath = () => {
    const dir = getConfigDir();
    return dir ? path.join(dir, DISPLAY_CONFIG_FILE) : null;
  };

  const getPreference = (): ZoomPreference => {
    if (preference !== null) return preference;
    preference = 'auto';
    const file = configPath();
    if (file) {
      try {
        preference = normalizeZoomPreference(JSON.parse(fs.readFileSync(file, 'utf8'))?.zoom);
      } catch {
        // missing or unreadable: auto
      }
    }
    return preference;
  };

  // Space the layout can use: the work area of the window's screen, or the
  // window itself if it is larger. On Wayland apps do not learn their window
  // position, so Electron may report another monitor's work area; a maximized
  // window still shows the real size.
  const availableSize = (win: BrowserWindow) => {
    const [width = 0, height = 0] = win.getContentSize();
    // Maximized: the window is exactly the usable screen area.
    if (win.isMaximized() && width > 0 && height > 0) return { width, height };
    const workArea = screen.getDisplayMatching(win.getBounds()).workArea;
    return { width: Math.max(workArea.width, width), height: Math.max(workArea.height, height) };
  };

  const stateFor = (win: BrowserWindow | null): ZoomState => {
    const pref = getPreference();
    const autoFactor = win && !win.isDestroyed() ? computeAutoZoom(availableSize(win)) : 1;
    return { preference: pref, autoFactor, factor: pref === 'auto' ? autoFactor : pref };
  };

  const apply = (win: BrowserWindow | null) => {
    if (!win || win.isDestroyed()) return;
    const { factor } = stateFor(win);
    if (Math.abs(win.webContents.getZoomFactor() - factor) > 0.001) {
      win.webContents.setZoomFactor(factor);
    }
  };

  const setPreference = (win: BrowserWindow | null, value: ZoomPreference): ZoomState => {
    preference = normalizeZoomPreference(value);
    const file = configPath();
    if (file) {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ zoom: preference }, null, 2));
      fs.renameSync(tmp, file);
    }
    apply(win);
    return stateFor(win);
  };

  /** Keeps the zoom right after loads, moves to another screen and scaling changes. */
  const attach = (win: BrowserWindow) => {
    const reapply = () => apply(win);
    win.webContents.on('did-finish-load', reapply);
    let movedTimer: NodeJS.Timeout | null = null;
    const reapplySoon = () => {
      // Many 'move'/'resize' events fire while dragging; act once it settles.
      if (movedTimer) clearTimeout(movedTimer);
      movedTimer = setTimeout(reapply, 300);
    };
    win.on('moved', reapply); // macOS/Windows only
    win.on('move', reapplySoon);
    win.on('resize', reapplySoon);
    win.on('maximize', reapply);
    win.on('unmaximize', reapply);
    const onMetrics = () => reapply();
    screen.on('display-metrics-changed', onMetrics);
    screen.on('display-added', onMetrics);
    screen.on('display-removed', onMetrics);
    win.on('closed', () => {
      if (movedTimer) clearTimeout(movedTimer);
      screen.off('display-metrics-changed', onMetrics);
      screen.off('display-added', onMetrics);
      screen.off('display-removed', onMetrics);
    });
  };

  return { getState: stateFor, setPreference, apply, attach };
};

export type DisplayZoom = ReturnType<typeof createDisplayZoom>;
