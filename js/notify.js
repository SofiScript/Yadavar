// اعلان‌ها: یادآوری درون‌برنامه‌ای، Notification API و Web Push اختیاری.
import { store } from './store.js';

const SEEN_KEY = 'yadam.pwa.seen.v1';
let dueHandler = null;
let actionHandler = null;
let timer = null;
let swRegistration = null;
let messageBound = false;

function readSeen() {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (_) { return {}; }
}
function writeSeen(seen) {
  const cutoff = Date.now() - 7 * 86400000;
  for (const k of Object.keys(seen)) if (seen[k] < cutoff) delete seen[k];
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (_) { /* ignore */ }
}

export function setDueHandler(fn) { dueHandler = fn; }
export function setNotificationActionHandler(fn) { actionHandler = fn; }

export function notificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true;
}

export async function requestNotificationPermission() {
  if (typeof Notification === 'undefined') {
    throw new Error('این مرورگر از اعلان پشتیبانی نمی‌کند. یادآورها در برنامه کار می‌کنند.');
  }
  if (!isSecureContext && location.hostname !== 'localhost') {
    throw new Error('اعلان وب به اتصال امن (HTTPS) نیاز دارد.');
  }
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error('اجازهٔ اعلان داده نشد. از تنظیمات مرورگر می‌توانی اجازه بدهی.');
  return p;
}

export async function showSystemNotification(title, options = {}) {
  if (notificationPermission() !== 'granted') return false;
  try {
    const reg = swRegistration || (navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null);
    if (reg && reg.showNotification) {
      await reg.showNotification(title, {
        icon: './icons/icon-192.png', badge: './icons/badge-96.png', dir: 'rtl', lang: 'fa',
        ...options,
      });
      return true;
    }
    new Notification(title, options);
    return true;
  } catch (err) {
    console.warn('نمایش اعلان ناموفق بود', err);
    return false;
  }
}

export async function sendTestNotification() {
  await requestNotificationPermission();
  return showSystemNotification('یادآور', { body: 'اعلان‌ها فعال است؛ یادآورهایت سر وقت خبرت می‌کنند.', tag: 'yadam-test' });
}

/** بررسی یادآورهای سررسیده؛ در صورت رسیدن زمان، رویداد درون‌برنامه یا اعلان سیستم. */
export function checkDue(now = Date.now()) {
  const seen = readSeen();
  const due = [];
  for (const item of store.upcoming(now)) {
    if (item.dueAt > now) continue;
    // موارد خیلی قدیمی فقط در فهرست «عقب‌افتاده» می‌مانند و هر بار پنجره باز نمی‌کنند.
    if (item.dueAt < now - 2 * 3600000) continue;
    const key = `${item.key}@${item.dueAt}`;
    if (seen[key]) continue;
    seen[key] = now;
    due.push(item);
  }
  if (!due.length) return;
  writeSeen(seen);
  for (const item of due) {
    const body = `${store.formatDue(item.dueAt)}${item.repeat && item.kind === 'series' ? ' • ' + item.repeat : ''}`;
    if (document.visibilityState === 'visible') {
      if (dueHandler) dueHandler(item);
    } else {
      showSystemNotification(item.title, {
        body, tag: item.key, data: { url: './', reminderId: item.reminderId || item.id || null, tag: item.key },
      });
    }
  }
}

export function startScheduler() {
  if (timer) clearInterval(timer);
  timer = setInterval(() => checkDue(), 15000);
  setTimeout(() => checkDue(), 1200);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setTimeout(() => checkDue(), 300);
  });
}

export function setSwRegistration(reg) {
  swRegistration = reg;
  if (messageBound || !navigator.serviceWorker) return;
  messageBound = true;
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data || {};
    if (data.type === 'show-due') { checkDue(); return; }
    if (data.type === 'notification-action') {
      if (actionHandler) actionHandler(data.action, data.tag || '', data.reminderId ?? null, data.dueAt ?? null);
      return;
    }
    if (data.type === 'push-resubscribe') syncPush();
  });
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    setSwRegistration(reg);
    return reg;
  } catch (err) {
    console.warn('ثبت سرویس‌ورکر ناموفق بود', err);
    return null;
  }
}

// ---------- Web Push اختیاری ----------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function normalizeServerUrl(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u.replace(/\/+$/, '');
}

export async function fetchServerConfig(serverUrl) {
  const base = normalizeServerUrl(serverUrl);
  if (!base) throw new Error('نشانی سرور اعلان را وارد کن.');
  let res;
  try {
    res = await fetch(`${base}/api/config`, { headers: { Accept: 'application/json' } });
  } catch (_) {
    throw new Error('به سرور اعلان دسترسی پیدا نشد. اتصال اینترنت یا نشانی سرور را بررسی کن.');
  }
  if (!res.ok) throw new Error(`سرور اعلان پاسخ نداد (کد ${res.status}).`);
  let data;
  try { data = await res.json(); } catch (_) { throw new Error('پاسخ سرور اعلان معتبر نیست.'); }
  const key = data.publicKey || data.vapidPublicKey || '';
  if (!key) throw new Error('کلید عمومی سرور اعلان پیدا نشد.');
  return { ...data, base, publicKey: key };
}

export async function pushStatus() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { supported: false, subscribed: false };
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return { supported: true, subscribed: !!sub, endpoint: sub?.endpoint || '' };
  } catch (_) {
    return { supported: false, subscribed: false };
  }
}

export async function subscribePush(serverUrl) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('این مرورگر از اعلان سروری (Web Push) پشتیبانی نمی‌کند.');
  }
  if (!window.isSecureContext) throw new Error('اعلان سروری به اتصال امن (HTTPS) نیاز دارد.');
  if (typeof Notification === 'undefined') throw new Error('این مرورگر از اعلان پشتیبانی نمی‌کند.');
  const cfg = await fetchServerConfig(serverUrl);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('اجازهٔ اعلان داده نشد. برای اعلان سروری، اجازهٔ اعلان لازم است.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const keyBytes = urlBase64ToUint8Array(cfg.publicKey);
  const existingKey = sub?.options?.applicationServerKey
    ? new Uint8Array(sub.options.applicationServerKey) : null;
  const sameKey = existingKey && existingKey.length === keyBytes.length && existingKey.every((b, i) => b === keyBytes[i]);
  if (sub && !sameKey) {
    try { await sub.unsubscribe(); } catch (_) { /* ignore */ }
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
  }
  const ok = await syncPushWith(cfg.base, sub);
  if (!ok) throw new Error('سرور اعلان درخواست را نپذیرفت. دوباره امتحان کن.');
  store.updateSettings({ serverUrl: cfg.base, pushEnabled: true });
  return sub;
}

async function syncPushWith(base, sub) {
  try {
    const res = await fetch(`${base}/api/sync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        timeline: store.pushTimeline(),
        tzOffsetMinutes: new Date().getTimezoneOffset(),
      }),
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

export async function syncPush() {
  if (!store.settings.pushEnabled || !store.settings.serverUrl) return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    return syncPushWith(normalizeServerUrl(store.settings.serverUrl), sub);
  } catch (_) {
    return false;
  }
}

export async function unsubscribePush() {
  const base = normalizeServerUrl(store.settings.serverUrl);
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      if (base) {
        try {
          await fetch(`${base}/api/unsubscribe`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
        } catch (_) { /* آفلاین هم باشد لغو محلی انجام می‌شود */ }
      }
      await sub.unsubscribe();
    }
  } catch (err) {
    console.warn('لغو اشتراک اعلان ناموفق بود', err);
  }
  store.updateSettings({ pushEnabled: false });
}
