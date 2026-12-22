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
  // Ctrl + / Ctrl − / Ctrl 0 and Ctrl + mouse wheel change the zoom.
  shortcuts: boolean;
  // Two-finger pinch on the touchpad magnifies the view like a picture.
  pinch: boolean;
};

// Largest magnification of the pinch zoom.
export const MAX_PINCH_ZOOM = 5;

// Steps for Ctrl + / Ctrl −.
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

/** Next zoom step in a direction, starting from any factor. */
export const nextZoomStep = (current: number, direction: 1 | -1): number => {
  if (direction > 0) return ZOOM_STEPS.find((s) => s > current + 0.001) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < current - 0.001) ?? MIN_ZOOM;
};

/** Zoom shortcut of a key press: 1 = in, -1 = out, 0 = reset; null = none. */
export const zoomShortcutOf = (input: {
  type: string;
  key: string;
  control?: boolean;
  meta?: boolean;
  alt?: boolean;
}): 1 | -1 | 0 | null => {
  if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return null;
  if (input.key === '+' || input.key === '=') return 1;
  if (input.key === '-' || input.key === '_') return -1;
  if (input.key === '0') return 0;
  return null;
};

// Logical size (CSS px) the layout is designed for, title bar included.
export const LAYOUT_WIDTH = 1200;
export const LAYOUT_HEIGHT = 700;
// Below this text gets hard to read; the window scrolls instead.
export const MIN_AUTO_ZOOM = 0.67;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;

const DISPLAY_CONFIG_FILE = 'display.json';
const WHEEL_STEP_MS = 150;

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
  let shortcuts = true;
  let pinch = true;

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
        const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
        preference = normalizeZoomPreference(stored?.zoom);
        shortcuts = stored?.shortcuts !== false;
        pinch = stored?.pinch !== false;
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
    return { preference: pref, autoFactor, factor: pref === 'auto' ? autoFactor : pref, shortcuts, pinch };
  };

  // Pinch zoom (visual viewport): Electron turns it off by default (limits 1–1).
  const applyPinch = (win: BrowserWindow | null) => {
    if (!win || win.isDestroyed()) return;
    getPreference();
    void win.webContents.setVisualZoomLevelLimits(1, pinch ? MAX_PINCH_ZOOM : 1).catch(() => undefined);
  };

  const apply = (win: BrowserWindow | null) => {
    if (!win || win.isDestroyed()) return;
    const { factor } = stateFor(win);
    if (Math.abs(win.webContents.getZoomFactor() - factor) > 0.001) {
      win.webContents.setZoomFactor(factor);
    }
  };

  const save = () => {
    const file = configPath();
    if (!file) return;
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ zoom: getPreference(), shortcuts, pinch }, null, 2));
    fs.renameSync(tmp, file);
  };

  const setPreference = (win: BrowserWindow | null, value: ZoomPreference): ZoomState => {
    getPreference(); // loads the stored shortcut setting first
    preference = normalizeZoomPreference(value);
    save();
    apply(win);
    return stateFor(win);
  };

  const setShortcuts = (win: BrowserWindow | null, enabled: boolean): ZoomState => {
    getPreference();
    shortcuts = enabled;
    save();
    return stateFor(win);
  };

  const setPinch = (win: BrowserWindow | null, enabled: boolean): ZoomState => {
    getPreference();
    pinch = enabled;
    save();
    applyPinch(win);
    return stateFor(win);
  };

  // Zoom in/out by one step from the factor in effect; 0 = back to automatic.
  const zoomStep = (win: BrowserWindow, direction: 1 | -1 | 0) => {
    if (direction === 0) {
      setPreference(win, 'auto');
      return;
    }
    setPreference(win, nextZoomStep(stateFor(win).factor, direction));
  };

  /** Keeps the zoom right after loads, moves to another screen and scaling changes. */
  const attach = (win: BrowserWindow) => {
    const reapply = () => apply(win);
    win.webContents.on('did-finish-load', reapply);
    win.webContents.on('did-finish-load', () => applyPinch(win));

    // App zoom by keyboard and Ctrl + mouse wheel (if switched on).
    win.webContents.on('before-input-event', (event, input) => {
      const direction = zoomShortcutOf(input);
      if (direction === null) return;
      getPreference();
      if (!shortcuts) return;
      event.preventDefault();
      zoomStep(win, direction);
    });
    // Ctrl + mouse wheel that the page did not handle itself (the template
    // editor and the document preview zoom only the page). A touchpad pinch
    // does not arrive here: it magnifies the view (pinch zoom, see applyPinch).
    // One wheel notch can arrive as several events, a touchpad sends many:
    // at most one step per WHEEL_STEP_MS.
    let lastWheelStep = 0;
    win.webContents.on('zoom-changed', (_event, zoomDirection) => {
      getPreference();
      if (!shortcuts) return;
      const now = Date.now();
      if (now - lastWheelStep < WHEEL_STEP_MS) return;
      lastWheelStep = now;
      zoomStep(win, zoomDirection === 'in' ? 1 : -1);
    });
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

  return { getState: stateFor, setPreference, setShortcuts, setPinch, apply, attach };
};

export type DisplayZoom = ReturnType<typeof createDisplayZoom>;
