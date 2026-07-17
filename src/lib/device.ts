/**
 * 设备指纹工具
 * 组合硬件特征（Canvas / WebGL / 屏幕 / CPU / 内存 / 时区 / 语言等）
 * 生成稳定的 hardware_id，难以伪造
 * 同时保留一个 localStorage UUID 作为 device_id（运行时标识）
 */

const DEVICE_ID_KEY = 'chat_device_id';
const HARDWARE_ID_KEY = 'chat_hw_id';

/** 简易字符串哈希（FNV-1a 32 位 → 转 hex） */
function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    // FNV prime
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 采集 Canvas 指纹 */
function getCanvasFingerprint(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-canvas';
    ctx.textBaseline = 'top';
    ctx.font = "14px 'Arial'";
    ctx.fillStyle = '#f60';
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('ChatHardwareId·安全指纹', 2, 15);
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)';
    ctx.fillText('ChatHardwareId·安全指纹', 4, 17);
    return canvas.toDataURL();
  } catch {
    return 'canvas-error';
  }
}

/** 采集 WebGL 指纹 */
function getWebGLFingerprint(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (!gl) return 'no-webgl';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    const renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return `${vendor}~${renderer}`;
  } catch {
    return 'webgl-error';
  }
}

/** 采集浏览器/硬件多维特征 */
function collectHardwareSignals(): string {
  const nav = navigator;
  const scr = screen;
  const signals: string[] = [];

  // 基础环境
  signals.push(nav.userAgent || '');
  signals.push(nav.platform || '');
  signals.push(nav.language || '');
  signals.push((nav.languages || []).join(','));
  signals.push(String(nav.hardwareConcurrency || 0));
  // deviceMemory 在部分浏览器可用
  signals.push(String((nav as Navigator & { deviceMemory?: number }).deviceMemory || 0));
  signals.push(String(nav.maxTouchPoints || 0));
  signals.push(nav.vendor || '');

  // 屏幕
  signals.push(`${scr.width}x${scr.height}x${scr.colorDepth}x${scr.pixelDepth || 0}`);
  signals.push(String(window.devicePixelRatio || 1));

  // 时区
  try {
    signals.push(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
  } catch {
    signals.push('tz-error');
  }
  signals.push(String(new Date().getTimezoneOffset()));

  // Canvas / WebGL
  signals.push(getCanvasFingerprint());
  signals.push(getWebGLFingerprint());

  return signals.join('|');
}

/** 生成硬件指纹 ID（缓存到 localStorage，避免每次重算） */
export function getHardwareId(): string {
  if (typeof window === 'undefined') return '';

  // 先尝试从 localStorage 读
  try {
    const cached = localStorage.getItem(HARDWARE_ID_KEY);
    if (cached) return cached;
  } catch {
    // localStorage 不可用
  }

  // 采集并哈希
  const signals = collectHardwareSignals();
  const hash = fnv1aHash(signals);

  // 缓存
  try {
    localStorage.setItem(HARDWARE_ID_KEY, hash);
  } catch {
    // ignore
  }
  return hash;
}

/** 获取运行时设备 UUID（localStorage 持久） */
export function getDeviceId(): string {
  if (typeof window === 'undefined') return '';

  let deviceId = '';
  try {
    deviceId = localStorage.getItem(DEVICE_ID_KEY) || '';
    if (!deviceId) {
      deviceId = crypto.randomUUID();
      localStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
  } catch {
    // localStorage 不可用，使用临时值
    deviceId = 'tmp-' + Math.random().toString(36).slice(2);
  }
  return deviceId;
}

/** 组合设备信息，传给服务端 */
export interface DeviceFingerprint {
  deviceId: string;
  hardwareId: string;
}

export function getDeviceFingerprint(): DeviceFingerprint {
  return {
    deviceId: getDeviceId(),
    hardwareId: getHardwareId(),
  };
}

