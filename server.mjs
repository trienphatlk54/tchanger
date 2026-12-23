import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3180;
const isCloudOrContainer = Boolean(
  process.env.RENDER ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.RAILWAY_PROJECT_ID ||
  process.env.RAILWAY_PUBLIC_DOMAIN ||
  process.env.FLY_APP_NAME ||
  process.env.K_SERVICE ||
  fs.existsSync('/.dockerenv')
);
const rawHost = String(process.env.HOST || '').trim();
const HOST =
  isCloudOrContainer && (!rawHost || rawHost === '127.0.0.1' || rawHost === 'localhost')
    ? '0.0.0.0'
    : (rawHost || '127.0.0.1');
const TRUST_PROXY =
  process.env.TRUST_PROXY === '1' ||
  process.env.TRUST_PROXY === 'true' ||
  isCloudOrContainer;
const APP_USER = process.env.APP_USER || '';
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const _derivedSecretSeed = [APP_USER, APP_PASSWORD, process.env.VUBEL_API_KEY || '', process.env.PANDA_API_TOKEN || ''].filter(Boolean).join('|');
const SESSION_SECRET = process.env.SESSION_SECRET || (_derivedSecretSeed
  ? crypto.createHmac('sha256', 'trienchanger-session-v1').update(_derivedSecretSeed).digest('hex')
  : crypto.randomBytes(32).toString('hex'));
const PANDA_API_BASE = (process.env.PANDA_API_BASE || 'https://api.homeproxy.vn').replace(/\/+$/, '');
const PANDA_API_TOKEN = process.env.PANDA_API_TOKEN || '';
const PANDA_MERCHANT_ID = process.env.PANDA_MERCHANT_ID || '';
const VUBEL_API_BASE = (process.env.VUBEL_API_BASE || 'https://dodanhvu.net/v1').replace(/\/+$/, '');
const VUBEL_API_KEY = process.env.VUBEL_API_KEY || '';
const VUBEL_WEB_TOKEN = (process.env.VUBEL_WEB_TOKEN || '').trim();
const NGANMIU_KEY_1 = (process.env.NGANMIU_KEY_1 || '').trim();
const NGANMIU_KEY_2 = (process.env.NGANMIU_KEY_2 || '').trim();
const _rawEnvSheetUrl = String(process.env.VUBEL_SHEET_URL || '').trim();
const _isOldSheet = /1ivIv_PwOkEIxljvJ2qTSuUVnWf7_XNXV2mChmJWNhUU|1Fy38rFrx6T-9h_a7Jbz2P6Na63PJrKKuzSorWmL6KiY/.test(_rawEnvSheetUrl);
const VUBEL_SHEET_URL = (!_rawEnvSheetUrl || _isOldSheet)
  ? 'https://docs.google.com/spreadsheets/d/1US5tDCdrkLLzoPAPWfxqPu2stmLR2IsnC7arZT-8llo/edit?gid=0#gid=0'
  : _rawEnvSheetUrl;
const VUBEL_SHEET_TAB = (!_rawEnvSheetUrl || _isOldSheet)
  ? 'Trang tính1'
  : (process.env.VUBEL_SHEET_TAB || 'Trang tính1').trim();
const GOOGLE_SHEET_WEBHOOK_URL = (process.env.GOOGLE_SHEET_WEBHOOK_URL || '').trim();
const GOOGLE_SERVICE_ACCOUNT_JSON = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
const GOOGLE_SERVICE_ACCOUNT_FILE = (process.env.GOOGLE_SERVICE_ACCOUNT_FILE || '').trim();

const pandaRotateMeta = new Map();
const REG_SAVED_FILE = process.env.REG_SAVED_FILE
  ? path.resolve(process.env.REG_SAVED_FILE)
  : (fs.existsSync('/data') ? '/data/.reg-saved.json' : path.join(__dirname, '.reg-saved.json'));
const regActiveJobWatchers = new Set();
const restoreWatchTokens = new Map();
let autoRegLoopWorkerRunning = false;
function defaultAutoLoopState() {
  return {
    running: false,
    nextIdx: 0,
    okCount: 0,
    sessionOkCount: 0,
    targetCount: 0,
    failCount: 0,
    currentSlotKey: '',
    currentSlotLabel: '',
    phase: 'idle',
    statusText: '',
    provider: 'nganmiu',
    platform: 'mobile',
    allowBackSo: true,
    autoAddAddress: false,
    providersBySlot: {},
    backSoBySlot: {},
    logs: [],
  };
}
let regStore = {
  historyBySlot: {},
  selectedBySlot: {},
  settings: { addressText: '', vouchersBySlot: {} },
  activeJob: null,
  autoLoop: defaultAutoLoopState(),
  restoreWatchBySlot: {},
};
try {
  if (fs.existsSync(REG_SAVED_FILE)) {
    const raw = JSON.parse(fs.readFileSync(REG_SAVED_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      if (raw.historyBySlot && typeof raw.historyBySlot === 'object') {
        regStore.historyBySlot = raw.historyBySlot;
        regStore.selectedBySlot = raw.selectedBySlot || {};
        if (raw.restoreWatchBySlot && typeof raw.restoreWatchBySlot === 'object') {
          regStore.restoreWatchBySlot = raw.restoreWatchBySlot;
        }
        if (raw.autoLoop && typeof raw.autoLoop === 'object') {
          regStore.autoLoop = {
            ...defaultAutoLoopState(),
            ...raw.autoLoop,
            logs: Array.isArray(raw.autoLoop.logs) ? raw.autoLoop.logs.slice(0, 100) : [],
          };
        }
        if (raw.activeJob && typeof raw.activeJob === 'object' && raw.activeJob.jobId && raw.activeJob.slotKey) {
          const age = Date.now() - (Number(raw.activeJob.startedAt) || 0);
          if (age < 10 * 60 * 1000) regStore.activeJob = raw.activeJob;
        }
        if (raw.settings && typeof raw.settings === 'object') {
          const legacyKey = String(raw.settings.nganmiuKey || '').trim();
          const rawKeys = Array.isArray(raw.settings.nganmiuKeys)
            ? raw.settings.nganmiuKeys.map((k) => String(k || '').trim())
            : [];
          const nganmiuKeys = [
            rawKeys[0] || legacyKey || '',
            rawKeys[1] || '',
          ];
          const activeIdx = raw.settings.nganmiuActiveIdx === 1 && nganmiuKeys[1] ? 1 : 0;
          regStore.settings = {
            addressText: String(raw.settings.addressText || ''),
            vouchersBySlot: (raw.settings.vouchersBySlot && typeof raw.settings.vouchersBySlot === 'object')
              ? raw.settings.vouchersBySlot
              : {},
            nganmiuKeys,
            nganmiuActiveIdx: activeIdx,
            nganmiuSessionCount: Math.max(0, Number(raw.settings.nganmiuSessionCount) || 0),
            nganmiuKey: nganmiuKeys[activeIdx] || legacyKey || '',
            vubelWebToken: String(raw.settings.vubelWebToken || '').trim(),
            vubelApiKey: String(raw.settings.vubelApiKey || '').trim(),
            globalVoucher: String(raw.settings.globalVoucher || ''),
            sheetWebhookUrl: String(raw.settings.sheetWebhookUrl || '').trim(),
          };
        }
      } else {
        for (const [sk, rec] of Object.entries(raw)) {
          if (rec && rec.data) {
            const id = rec.id || `reg_${rec.updatedAt || Date.now()}`;
            regStore.historyBySlot[sk] = [{
              id,
              slotKey: sk,
              createdAt: rec.updatedAt || Date.now(),
              updatedAt: rec.updatedAt || Date.now(),
              data: rec.data,
              sheet: rec.sheet || null,
              sentUser: Boolean(rec.sentUser),
              sentPass: Boolean(rec.sentPass),
            }];
            regStore.selectedBySlot[sk] = id;
          }
        }
      }
    }
  }
} catch {}

function persistRegStore() {
  try {
    const dir = path.dirname(REG_SAVED_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(REG_SAVED_FILE, JSON.stringify(regStore, null, 2), 'utf8');
  } catch {}
}

function resolveRegApiTime(j = {}, data = {}, serverDate = '') {
  const raw = (data && (data.time_reg || data.timeCreated || data.createdAt || data.created_at || data.time || data.ctime))
    || (j && (j.time_reg || j.timeCreated || j.createdAt || j.created_at || j.timestamp || j.time))
    || '';
  if (raw) return raw;
  if (serverDate) {
    const parsed = new Date(serverDate);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function sanitizeDeviceInfo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const model = String(raw.model || '').trim().slice(0, 80);
  const serial = String(raw.serial || '').trim().slice(0, 80);
  const label = String(raw.label || '').trim().slice(0, 40);
  const deviceId = Number(raw.deviceId || 0) || 0;
  if (!model && !serial && !deviceId) return null;
  return {
    deviceId: deviceId || undefined,
    label: label || undefined,
    model: model || undefined,
    serial: serial || undefined,
    sentAt: Number(raw.sentAt) || Date.now(),
  };
}

function addRegHistoryItem(slotKey, data, sheet = null, jobId = '', apiMeta = {}) {
  if (!slotKey || !data) return null;
  const apiTime = resolveRegApiTime(apiMeta.j, data, apiMeta.serverDate);
  const enrichedData = {
    ...data,
    accountLine: data.accountLine || data.line || '',
    timeCreated: data.time_reg || data.timeCreated || apiTime,
  };
  const enrichedUser = String(enrichedData.username || '').trim().toLowerCase();
  let dup = null;
  for (const arr of Object.values(regStore.historyBySlot || {})) {
    if (!Array.isArray(arr)) continue;
    const m = arr.find((x) => {
      if (jobId && x.jobId && x.jobId === jobId) return true;
      const xd = x.data || {};
      const xu = String(xd.username || '').trim().toLowerCase();
      if (enrichedUser && xu && enrichedUser === xu) return true;
      return Boolean(
        (enrichedData.phone && xd.phone && enrichedData.phone === xd.phone && enrichedUser === xu) ||
        (enrichedData.accountLine && xd.accountLine && enrichedData.accountLine === xd.accountLine)
      );
    });
    if (m) {
      dup = m;
      break;
    }
  }
  const list = Array.isArray(regStore.historyBySlot[slotKey]) ? regStore.historyBySlot[slotKey] : [];
  const now = Date.now();
  if (dup) {
    dup.data = { ...enrichedData, ...(dup.data || {}), timeCreated: dup.data?.timeCreated || apiTime };
    if (!dup.apiCreatedAt) dup.apiCreatedAt = apiTime;
    if (sheet) dup.sheet = sheet;
    if (jobId) dup.jobId = jobId;
    dup.updatedAt = now;
    if (!regStore.selectedBySlot[slotKey]) regStore.selectedBySlot[slotKey] = dup.id;
    persistRegStore();
    return dup;
  }
  const id = `reg_${now}_${crypto.randomBytes(3).toString('hex')}`;
  const item = {
    id,
    slotKey,
    jobId: jobId || undefined,
    apiCreatedAt: apiTime,
    createdAt: now,
    updatedAt: now,
    data: enrichedData,
    sheet: sheet || null,
    sentUser: false,
    sentPass: false,
  };
  list.unshift(item);
  if (list.length > 1000) list.length = 1000;
  regStore.historyBySlot[slotKey] = list;
  if (!regStore.selectedBySlot[slotKey]) regStore.selectedBySlot[slotKey] = id;
  persistRegStore();
  return item;
}

function mergeRegHistoryFromClient(incomingHistory = {}, incomingSelected = {}) {
  let changed = false;
  if (incomingHistory && typeof incomingHistory === 'object') {
    for (const [sk, arr] of Object.entries(incomingHistory)) {
      if (!sk || !Array.isArray(arr) || !arr.length) continue;
      const curList = Array.isArray(regStore.historyBySlot[sk]) ? regStore.historyBySlot[sk] : [];
      const byId = new Map();
      const fp = (it) => {
        const d = it?.data || {};
        return d.accountLine || `${d.phone || ''}|${d.username || ''}|${it?.createdAt || 0}`;
      };
      const byFp = new Map();
      for (const it of curList) {
        if (!it?.id) continue;
        byId.set(it.id, it);
        byFp.set(fp(it), it);
      }
      for (const rawIt of arr) {
        if (!rawIt || !rawIt.data) continue;
        const itId = String(rawIt.id || `reg_${rawIt.createdAt || Date.now()}`);
        const existing = byId.get(itId) || byFp.get(fp(rawIt));
        if (!existing) {
          const clean = {
            id: itId,
            slotKey: sk,
            jobId: rawIt.jobId || undefined,
            apiCreatedAt: rawIt.apiCreatedAt || rawIt.data?.timeCreated || rawIt.data?.createdAt || undefined,
            createdAt: Number(rawIt.createdAt) || Date.now(),
            updatedAt: Number(rawIt.updatedAt) || Number(rawIt.createdAt) || Date.now(),
            data: rawIt.data,
            sheet: rawIt.sheet || null,
            sentUser: Boolean(rawIt.sentUser),
            sentPass: Boolean(rawIt.sentPass),
            doneAt: Number(rawIt.doneAt) || ((rawIt.sentUser && rawIt.sentPass) ? (Number(rawIt.updatedAt) || Number(rawIt.createdAt) || Date.now()) : undefined),
            deviceInfo: sanitizeDeviceInfo(rawIt.deviceInfo),
          };
          byId.set(clean.id, clean);
          byFp.set(fp(clean), clean);
          changed = true;
        } else {
          const inUpd = Number(rawIt.updatedAt) || 0;
          const curUpd = Number(existing.updatedAt) || 0;
          const prevSpc = existing.data?.spc_st || '';
          const inSpc = rawIt.data?.spc_st || '';
          const inDev = sanitizeDeviceInfo(rawIt.deviceInfo);
          if (inUpd > curUpd || (!prevSpc && inSpc) || (rawIt.sentUser && !existing.sentUser) || (rawIt.sentPass && !existing.sentPass) || (rawIt.doneAt && !existing.doneAt) || (inDev && !existing.deviceInfo)) {
            existing.data = inUpd >= curUpd
              ? { ...(existing.data || {}), ...rawIt.data }
              : { ...rawIt.data, ...(existing.data || {}) };
            existing.sentUser = Boolean(existing.sentUser || rawIt.sentUser);
            existing.sentPass = Boolean(existing.sentPass || rawIt.sentPass);
            if (!existing.doneAt && rawIt.doneAt) existing.doneAt = Number(rawIt.doneAt) || undefined;
            if (existing.sentUser && existing.sentPass && !existing.doneAt) {
              existing.doneAt = Number(existing.updatedAt) || Number(rawIt.updatedAt) || Date.now();
            }
            if (inDev && (!existing.deviceInfo || inUpd >= curUpd)) existing.deviceInfo = inDev;
            existing.updatedAt = Math.max(curUpd, inUpd, Date.now());
            changed = true;
          }
        }
      }
      const merged = Array.from(byId.values())
        .sort((a, b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0))
        .slice(0, 1000);
      regStore.historyBySlot[sk] = merged;
    }
  }
  if (incomingSelected && typeof incomingSelected === 'object') {
    for (const [sk, selId] of Object.entries(incomingSelected)) {
      if (sk && selId && !regStore.selectedBySlot[sk]) {
        regStore.selectedBySlot[sk] = String(selId);
        changed = true;
      }
    }
  }
  if (changed) persistRegStore();
}

function upstreamErrStatus(code) {
  const n = Number(code) || 502;
  return (n === 401 || n === 403 || n < 400) ? 502 : n;
}

function setActiveRegJob(info) {
  if (!info || !info.jobId || !info.slotKey) return null;
  regStore.activeJob = {
    slotKey: String(info.slotKey),
    jobId: String(info.jobId),
    provider: String(info.provider || ''),
    platform: String(info.platform || 'mobile'),
    status: String(info.status || 'pending'),
    step: String(info.step || ''),
    logLine: String(info.logLine || ''),
    startedAt: Number(info.startedAt) || Date.now(),
  };
  persistRegStore();
  return regStore.activeJob;
}

function clearActiveRegJob(jobId = '') {
  if (!regStore.activeJob) return;
  if (jobId && regStore.activeJob.jobId !== jobId) return;
  regStore.activeJob = null;
  persistRegStore();
}

async function getLiveActiveRegJob() {
  const cur = regStore.activeJob;
  if (!cur || !cur.jobId || !cur.slotKey) return null;
  if (Date.now() - (Number(cur.startedAt) || 0) > 10 * 60 * 1000) {
    clearActiveRegJob(cur.jobId);
    return null;
  }
  if (!regActiveJobWatchers.has(cur.jobId)) {
    try {
      const up = await vubelFetch(`/shopee/reg/status?jobId=${encodeURIComponent(cur.jobId)}`, 'GET');
      const j = up.json || {};
      if (!up.ok && !j.pending) {
        clearActiveRegJob(cur.jobId);
        return null;
      }
      if (!j.pending) {
        if (j.ok && j.data) {
          addRegHistoryItem(cur.slotKey, j.data, j.sheet || null, cur.jobId, { j, serverDate: up.serverDate });
        }
        clearActiveRegJob(cur.jobId);
        return null;
      }
      cur.status = j.status || cur.status;
      cur.step = j.step || cur.step;
      const msg = maskBrandText(j.message || j.step || j.status || '');
      if (msg) cur.logLine = msg;
      watchPendingRegJob(cur.jobId, cur.slotKey);
    } catch {
      watchPendingRegJob(cur.jobId, cur.slotKey);
    }
  }
  return regStore.activeJob;
}

function watchPendingRegJob(jobId, slotKey) {
  if (!jobId || !slotKey || regActiveJobWatchers.has(jobId)) return;
  regActiveJobWatchers.add(jobId);
  (async () => {
    try {
      for (let i = 0; i < 95; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const up = await vubelFetch(`/shopee/reg/status?jobId=${encodeURIComponent(jobId)}`, 'GET');
        const j = up.json || {};
        if (!up.ok && !j.pending) {
          clearActiveRegJob(jobId);
          break;
        }
        if (!j.pending) {
          if (j.ok && j.data) {
            addRegHistoryItem(slotKey, j.data, j.sheet || null, jobId, { j, serverDate: up.serverDate });
          } else if (regStore.activeJob?.jobId === jobId && regStore.activeJob?.provider === 'nganmiu') {
            const errMsg = maskBrandText(j.message || j.msg || j.error || '');
            await handleNganmiuRegFailure(errMsg);
          }
          clearActiveRegJob(jobId);
          break;
        }
        if (regStore.activeJob?.jobId === jobId) {
          regStore.activeJob.status = j.status || regStore.activeJob.status;
          regStore.activeJob.step = j.step || regStore.activeJob.step;
          const msg = maskBrandText(j.message || j.step || j.status || '');
          if (msg) regStore.activeJob.logLine = msg;
        }
      }
    } catch {}
    finally {
      regActiveJobWatchers.delete(jobId);
      if (regStore.activeJob?.jobId === jobId && Date.now() - (Number(regStore.activeJob.startedAt) || 0) > 10 * 60 * 1000) {
        clearActiveRegJob(jobId);
      }
    }
  })();
}

async function sleepInterruptible(ms, shouldStop) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (shouldStop && shouldStop()) return false;
    await new Promise((r) => setTimeout(r, Math.min(1000, Math.max(100, end - Date.now()))));
  }
  return true;
}

async function executeSingleRegAttempt({ slotKey, provider, platform = 'mobile', allowBackSo = true, tabId = '', onStatus = null }) {
  const startMsg = `Đang tạo account (${provider} · ${platform})…`;
  if (onStatus) onStatus('creating', startMsg);
  if (regStore.activeJob?.slotKey === slotKey) {
    regStore.activeJob.step = startMsg;
    regStore.activeJob.logLine = startMsg;
  }

  if (provider === 'nganmiu') {
    const pre = await beforeNganmiuRegAttempt();
    if (pre.switched && onStatus) {
      onStatus('creating', `Đổi sang Key Nganmiu #${pre.activeIdx + 1} (${pre.reason})`);
    }
  }

  const payload = {
    provider,
    platform: platform === 'mobile' ? 'mobile' : 'web',
    allowBackSo: allowBackSo !== false,
    asyncPoll: true,
    tabId: String(tabId || `tc_${slotKey}`).slice(0, 64),
  };
  const up = await vubelFetch('/shopee/reg', 'POST', payload);
  const j = up.json || {};
  if (!up.ok || j.ok === false) {
    const err = maskBrandText(j.message || j.msg || j.error || `Không khởi tạo được tạo account (${up.status})`);
    const nganmiuSwitch = provider === 'nganmiu' ? await handleNganmiuRegFailure(err) : null;
    return { ok: false, error: err, nganmiuSwitch };
  }
  if (!j.pending && j.data) {
    const savedItem = addRegHistoryItem(slotKey, j.data, j.sheet || null, j.jobId || '', { j, serverDate: up.serverDate });
    return { ok: true, data: savedItem?.data || j.data, sheet: j.sheet || null, item: savedItem };
  }
  if (!j.jobId) {
    return { ok: false, error: maskBrandText(j.message || 'Không nhận được jobId tạo account') };
  }

  setActiveRegJob({
    slotKey,
    jobId: j.jobId,
    provider,
    platform: payload.platform,
    status: j.status || 'pending',
    step: j.step || '',
    logLine: maskBrandText(j.message || j.step || startMsg),
    startedAt: Date.now(),
  });

  for (let i = 0; i < 95; i++) {
    await new Promise((r) => setTimeout(r, 2300));
    const stUp = await vubelFetch(`/shopee/reg/status?jobId=${encodeURIComponent(j.jobId)}`, 'GET');
    const sj = stUp.json || {};
    if (!stUp.ok && !sj.pending) {
      clearActiveRegJob(j.jobId);
      return { ok: false, error: maskBrandText(sj.message || sj.msg || sj.error || `Lỗi kiểm tra tiến trình (${stUp.status})`) };
    }
    if (sj.pending) {
      const msg = maskBrandText(sj.message || sj.step || sj.status || 'Đang xử lý…');
      if (onStatus) onStatus('creating', msg);
      if (regStore.activeJob?.jobId === j.jobId) {
        regStore.activeJob.status = sj.status || regStore.activeJob.status;
        regStore.activeJob.step = sj.step || regStore.activeJob.step;
        regStore.activeJob.logLine = msg;
      }
      continue;
    }
    clearActiveRegJob(j.jobId);
    if (sj.ok && sj.data) {
      const savedItem = addRegHistoryItem(slotKey, sj.data, sj.sheet || null, j.jobId, { j: sj, serverDate: stUp.serverDate });
      return { ok: true, data: savedItem?.data || sj.data, sheet: sj.sheet || null, item: savedItem };
    }
    const err = maskBrandText(sj.message || sj.msg || sj.error || 'Tạo account thất bại');
    const nganmiuSwitch = provider === 'nganmiu' ? await handleNganmiuRegFailure(err) : null;
    return { ok: false, error: err, nganmiuSwitch };
  }
  clearActiveRegJob(j.jobId);
  return { ok: false, error: 'Quá thời gian chờ phản hồi từ cổng OTP' };
}

function ensureAutoRegLoopWorker() {
  if (autoRegLoopWorkerRunning || !regStore.autoLoop?.running) return;
  autoRegLoopWorkerRunning = true;
  (async () => {
    try {
      while (regStore.autoLoop?.running) {
        while (regStore.activeJob && regStore.autoLoop?.running) {
          regStore.autoLoop.phase = 'waiting_active';
          regStore.autoLoop.statusText = `Chờ ${regStore.activeJob.slotKey} hoàn tất…`;
          await new Promise((r) => setTimeout(r, 1000));
        }
        if (!regStore.autoLoop?.running) break;
        const slotKey = 'pool';
        const slotLabel = 'Auto';
        regStore.autoLoop.currentSlotKey = '';
        regStore.autoLoop.currentSlotLabel = '';
        regStore.autoLoop.phase = 'creating';
        regStore.autoLoop.statusText = 'Đang tạo account…';
        persistRegStore();

        const provider = regStore.autoLoop.provider || 'nganmiu';
        const platform = regStore.autoLoop.platform === 'web' ? 'web' : 'mobile';
        const allowBackSo = regStore.autoLoop.allowBackSo !== false;
        setActiveRegJob({
          slotKey,
          jobId: `auto_${Date.now()}`,
          provider,
          platform,
          status: 'starting',
          step: 'Khởi tạo…',
          logLine: `Tạo Account mới (${provider} · ${platform})…`,
          startedAt: Date.now(),
        });

        let res;
        try {
          res = await executeSingleRegAttempt({
            slotKey,
            provider,
            platform,
            allowBackSo,
            tabId: 'tc_auto_pool',
            onStatus: (ph, msg) => {
              if (regStore.autoLoop) {
                regStore.autoLoop.phase = ph;
                regStore.autoLoop.statusText = msg;
              }
            },
          });
          if (res && !res.ok && res.nganmiuSwitch?.switched && res.nganmiuSwitch?.synced && regStore.autoLoop?.running) {
            regStore.autoLoop.logs.unshift({
              ts: Date.now(),
              slotKey,
              slotLabel,
              ok: false,
              detail: `${res.error} → Đã đổi Key Nganmiu #${res.nganmiuSwitch.activeIdx + 1}, đang thử lại…`,
            });
            persistRegStore();
            res = await executeSingleRegAttempt({
              slotKey,
              provider,
              platform,
              allowBackSo,
              tabId: 'tc_auto_pool',
              onStatus: (ph, msg) => {
                if (regStore.autoLoop) {
                  regStore.autoLoop.phase = ph;
                  regStore.autoLoop.statusText = msg;
                }
              },
            });
          }
        } catch (e) {
          res = { ok: false, error: e.message || 'Lỗi tạo account' };
        } finally {
          clearActiveRegJob();
        }

        if (res && res.ok) {
          regStore.autoLoop.okCount = (regStore.autoLoop.okCount || 0) + 1;
          regStore.autoLoop.sessionOkCount = (regStore.autoLoop.sessionOkCount || 0) + 1;
          const d = res.data || {};
          let accInfo = [d.phone, d.username].filter(Boolean).join(' · ') || 'Đã tạo acc';

          if (regStore.autoLoop.autoAddAddress) {
            regStore.autoLoop.phase = 'adding_address';
            regStore.autoLoop.statusText = 'Đang lấy SPC_ST & thêm địa chỉ…';
            try {
              const addrRes = await autoCreateShopeeAddress(d, res.item || null);
              if (addrRes.ok) {
                const spcTag = addrRes.spcSaved ? ' · ✔ SPC_ST(I)' : '';
                accInfo += `${spcTag} · ✔ ĐC: ${addrRes.name} (${addrRes.recipientPhone})`;
              } else {
                accInfo += ` · ⚠ ĐC lỗi: ${addrRes.error || 'Thất bại'}`;
              }
            } catch (ae) {
              accInfo += ` · ⚠ ĐC lỗi: ${ae.message || 'Thất bại'}`;
            }
          }

          regStore.autoLoop.logs.unshift({
            ts: Date.now(),
            slotKey,
            slotLabel,
            ok: true,
            detail: accInfo,
          });

          const tgt = Number(regStore.autoLoop.targetCount) || 0;
          if (tgt > 0 && regStore.autoLoop.sessionOkCount >= tgt) {
            regStore.autoLoop.running = false;
            regStore.autoLoop.statusText = `Đã đạt mục tiêu ${regStore.autoLoop.sessionOkCount}/${tgt} acc`;
            regStore.autoLoop.logs.unshift({
              ts: Date.now(),
              slotKey,
              slotLabel,
              ok: true,
              detail: `🎯 Đạt mục tiêu ${regStore.autoLoop.sessionOkCount}/${tgt} acc → Tự động dừng`,
            });
          }
        } else {
          regStore.autoLoop.failCount = (regStore.autoLoop.failCount || 0) + 1;
          let errDetail = res?.error || 'Tạo account thất bại';
          if (res?.nganmiuSwitch?.switched) {
            errDetail += res.nganmiuSwitch.synced
              ? ` · Đã đổi sang Key #${res.nganmiuSwitch.activeIdx + 1}`
              : ` · Đổi Key #${res.nganmiuSwitch.activeIdx + 1} thất bại (${res.nganmiuSwitch.syncError || 'thiếu VUBEL_WEB_TOKEN'})`;
          } else if (res?.nganmiuSwitch?.reason && provider === 'nganmiu') {
            errDetail += ` · ${res.nganmiuSwitch.reason}`;
          }
          regStore.autoLoop.logs.unshift({
            ts: Date.now(),
            slotKey,
            slotLabel,
            ok: false,
            detail: errDetail,
          });
        }
        if (regStore.autoLoop.logs.length > 100) regStore.autoLoop.logs.length = 100;
        persistRegStore();
        if (!regStore.autoLoop?.running) break;

        // Chờ 70s sau khi hoàn tất lượt trước rồi mới tiếp tục click tạo account máy kế tiếp
        regStore.autoLoop.phase = 'cooldown';
        for (let sec = 70; sec > 0; sec--) {
          if (!regStore.autoLoop?.running) break;
          regStore.autoLoop.statusText = `Chờ ${sec}s trước lượt kế tiếp…`;
          const kept = await sleepInterruptible(1000, () => !regStore.autoLoop?.running);
          if (!kept) break;
        }
      }
    } finally {
      autoRegLoopWorkerRunning = false;
      if (regStore.autoLoop) {
        regStore.autoLoop.phase = 'idle';
        regStore.autoLoop.currentSlotKey = '';
        regStore.autoLoop.currentSlotLabel = '';
        if (!regStore.autoLoop.running && !String(regStore.autoLoop.statusText || '').startsWith('Đã đạt mục tiêu')) {
          regStore.autoLoop.statusText = '';
        }
        persistRegStore();
      }
    }
  })();
}

function findRegItemAnywhere(slotKey, itemId) {
  const targetId = itemId || (slotKey && regStore.selectedBySlot[slotKey]) || '';
  if (!targetId) return null;
  if (slotKey && Array.isArray(regStore.historyBySlot[slotKey])) {
    const f = regStore.historyBySlot[slotKey].find((x) => x.id === targetId);
    if (f) return f;
  }
  for (const list of Object.values(regStore.historyBySlot || {})) {
    if (!Array.isArray(list)) continue;
    const f = list.find((x) => x.id === targetId);
    if (f) return f;
  }
  return null;
}

function mergeRegLoginData(slotKey, loginData, itemId = null) {
  if (!slotKey || !loginData) return null;
  const list = Array.isArray(regStore.historyBySlot[slotKey]) ? regStore.historyBySlot[slotKey] : [];
  let item = findRegItemAnywhere(slotKey, itemId) || list[0] || null;
  if (!item) {
    return addRegHistoryItem(slotKey, {
      username: loginData.account?.username || '',
      phone: loginData.account?.phone || '',
      spc_st: loginData.spc_st || '',
      cookie_vubel: loginData.cookie_vubel || '',
      cookie: loginData.cookie || '',
    });
  }
  const prevData = item.data || {};
  const nextData = {
    ...prevData,
    spc_st: loginData.spc_st || prevData.spc_st || '',
    cookie_vubel: loginData.cookie_vubel || prevData.cookie_vubel || '',
    cookie: loginData.cookie || prevData.cookie || '',
  };
  if (loginData.account?.username && !nextData.username) nextData.username = loginData.account.username;
  if (loginData.account?.phone && !nextData.phone) nextData.phone = loginData.account.phone;
  item.data = nextData;
  item.updatedAt = Date.now();
  persistRegStore();
  return item;
}

function buildShopeeAuthPayload(body = {}) {
  const slotKey = String(body.slotKey || '').trim();
  const itemId = String(body.itemId || '').trim();
  const savedItem = findRegItemAnywhere(slotKey, itemId);
  const sd = savedItem?.data || {};

  const cookieVubel = String(body.cookie_vubel || sd.cookie_vubel || '').trim();
  const spcSt = String(body.spc_st || sd.spc_st || '').trim();
  const spcF = String(body.spc_f || sd.spc_f || '').trim();
  const phone = String(body.phone || sd.phone || '').trim();
  const username = String(body.username || sd.username || '').trim();
  const email = String(body.email || sd.email || '').trim();
  const password = String(body.password || sd.password || '');
  const rawInput = String(body.input || '').trim();

  const payload = {};
  if (cookieVubel) payload.cookie_vubel = cookieVubel;
  if (spcSt) payload.spc_st = spcSt;
  if (spcF) {
    payload.spc_f = spcF;
    payload.fingerprint = spcF;
    payload.dfp = spcF;
  }
  if (rawInput) {
    payload.input = rawInput;
  } else if (!cookieVubel && spcSt) {
    payload.input = spcSt.startsWith('SPC_ST=') ? spcSt : `SPC_ST=${spcSt}`;
  } else if (!cookieVubel && !spcSt && sd.accountLine) {
    payload.input = String(sd.accountLine).trim();
  }
  if (phone) payload.phone = phone;
  else if (username) payload.username = username;
  else if (email) payload.email = email;
  if (password) payload.password = password;
  if (body.proxy && String(body.proxy).trim()) payload.proxy = String(body.proxy).trim();
  return payload;
}

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function maskBrandText(str) {
  if (!str || typeof str !== 'string') return str;
  return str
    .replace(/https?:\/\/(?:picloud|phonecloud)\.accshopee\.com/gi, '')
    .replace(/(?:picloud|phonecloud)\.accshopee\.com/gi, 'trienchanger')
    .replace(/picloud|phonecloud/gi, 'TrienChanger')
    .replace(/accshopee\.com/gi, 'hệ thống')
    .replace(/accshopee/gi, 'hệ thống')
    .replace(/api\.homeproxy\.vn/gi, 'rot-node')
    .replace(/homeproxy/gi, 'rot-node')
    .replace(/pandaproxys?/gi, 'rot-node')
    .replace(/https?:\/\/(?:www\.)?dodanhvu\.net[^\s]*/gi, 'reg-api')
    .replace(/dodanhvu\.net/gi, 'reg-api');
}

const STRIP_KEYS = new Set([
  'farmId', 'farmName', 'publicHost', 'renterId', 'renterName',
  'rentalId', 'recoverySerial', 'token',
]);

function maskJsonDeep(val, nodeKey = null) {
  if (typeof val === 'string') return maskBrandText(val);
  if (Array.isArray(val)) return val.map((item) => maskJsonDeep(item, nodeKey));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (STRIP_KEYS.has(k)) continue;
      if (nodeKey && k === 'ws' && typeof v === 'string' && v.startsWith('/ws/view/')) {
        out[k] = v.replace('/ws/view/', `/ws/${nodeKey}/v/`);
      } else if (nodeKey && k === 'wsCtrl' && typeof v === 'string' && v.startsWith('/ws/ctrl/')) {
        out[k] = v.replace('/ws/ctrl/', `/ws/${nodeKey}/c/`);
      } else {
        out[k] = maskJsonDeep(v, nodeKey);
      }
    }
    return out;
  }
  return val;
}

class UpstreamNode {
  constructor({ key, label, baseUrl, username, password, defaultDeviceId }) {
    this.key = key;
    this.label = label;
    const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
    this.baseUrl = /^https?:\/\//i.test(cleanBase) ? cleanBase : `https://${cleanBase}`;
    this.url = new URL(this.baseUrl);
    this.wsBase = `${this.url.protocol === 'https:' ? 'wss:' : 'ws:'}//${this.url.host}`;
    this.username = username;
    this.password = password;
    this.defaultDeviceId = Number(defaultDeviceId);
    this.cookies = new Map();
    this.loginPromise = null;
    this.lastLoginAt = 0;
    this.lastResolvedAt = 0;
    this.agent = new https.Agent({
      keepAlive: true,
      keepAliveMsecs: 15000,
      maxSockets: 48,
      maxFreeSockets: 12,
    });
  }

  getCookieHeader() {
    if (this.cookies.size === 0) return '';
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  ingestSetCookies(setCookieHeaders) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of list) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (val) this.cookies.set(name, val);
        else this.cookies.delete(name);
      }
    }
  }

  request(method, reqPath, headers = {}, body = null, attachCookie = true) {
    return new Promise((resolve, reject) => {
      const outHeaders = { ...headers };
      outHeaders.host = this.url.host;
      outHeaders.origin = this.baseUrl;
      outHeaders.referer = `${this.baseUrl}/device?id=${this.defaultDeviceId}`;
      delete outHeaders['accept-encoding'];
      delete outHeaders.connection;

      if (attachCookie) {
        const cookie = this.getCookieHeader();
        if (cookie) outHeaders.cookie = cookie;
      }

      const req = https.request(
        {
          protocol: this.url.protocol,
          hostname: this.url.hostname,
          port: this.url.port || 443,
          path: reqPath,
          method,
          headers: outHeaders,
          agent: this.agent,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode || 502,
              headers: res.headers,
              body: Buffer.concat(chunks),
            });
          });
        }
      );

      req.on('socket', (sock) => sock.setNoDelay(true));
      req.on('error', reject);
      req.setTimeout(25000, () => req.destroy(new Error('Upstream request timeout')));

      if (body && body.length > 0) req.write(body);
      req.end();
    });
  }

  async ensureLoggedIn(force = false) {
    if (!force && this.cookies.size > 0) return;
    if (this.loginPromise) return this.loginPromise;

    this.loginPromise = (async () => {
      if (!this.username || !this.password) {
        throw new Error(`Missing credentials for node ${this.key}`);
      }
      const payload = JSON.stringify({ username: this.username, password: this.password });
      const res = await this.request(
        'POST',
        '/api/login',
        {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        Buffer.from(payload),
        false
      );

      this.ingestSetCookies(res.headers['set-cookie']);
      let parsed = null;
      try { parsed = JSON.parse(res.body.toString('utf8')); } catch {}
      if (res.statusCode !== 200 || !parsed?.ok) {
        throw new Error(maskBrandText(parsed?.msg || `Upstream login failed (${res.statusCode})`));
      }
      this.lastLoginAt = Date.now();
      await this.resolveActiveDeviceId().catch(() => {});
      console.log(`[auth:${this.key}] Authenticated (${this.username}) -> device #${this.defaultDeviceId}`);
    })();

    try {
      await this.loginPromise;
    } finally {
      this.loginPromise = null;
    }
  }

  async resolveActiveDeviceId() {
    try {
      const res = await this.request('GET', '/api/devices', {}, null, true);
      if (res.statusCode !== 200) return this.defaultDeviceId;
      const parsed = JSON.parse(res.body.toString('utf8'));
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
      if (list.length > 0) {
        this.lastResolvedAt = Date.now();
        const ids = list.map((d) => Number(d.deviceId ?? d.id)).filter((n) => Number.isFinite(n) && n > 0);
        if (ids.length > 0 && !ids.includes(this.defaultDeviceId)) {
          const prev = this.defaultDeviceId;
          this.defaultDeviceId = ids[0];
          console.log(`[auth:${this.key}] Device #${prev} unavailable; auto-switched to active device #${this.defaultDeviceId}`);
        }
      }
    } catch {}
    return this.defaultDeviceId;
  }
}

const nodes = new Map();
if (process.env.ENABLE_NODE1 === 'true') {
  nodes.set(
    'n1',
    new UpstreamNode({
      key: 'n1',
      label: 'Máy 1',
      baseUrl: process.env.UPSTREAM_BASE || 'https://picloud.accshopee.com',
      username: process.env.UPSTREAM_USER || '',
      password: process.env.UPSTREAM_PASS || '',
      defaultDeviceId: process.env.DEFAULT_DEVICE_ID || 23,
    })
  );
}
if (process.env.UPSTREAM2_BASE) {
  nodes.set(
    'n2',
    new UpstreamNode({
      key: 'n2',
      label: 'Máy 2',
      baseUrl: process.env.UPSTREAM2_BASE,
      username: process.env.UPSTREAM2_USER || process.env.UPSTREAM_USER || '',
      password: process.env.UPSTREAM2_PASS || process.env.UPSTREAM_PASS || '',
      defaultDeviceId: process.env.DEFAULT_DEVICE2_ID || 19,
    })
  );
}
const upstream3Base = (process.env.UPSTREAM3_BASE || 'https://logacloud.accshopee.com').trim();
if (upstream3Base) {
  nodes.set(
    'n3',
    new UpstreamNode({
      key: 'n3',
      label: 'Máy 3',
      baseUrl: upstream3Base,
      username: process.env.UPSTREAM3_USER || process.env.UPSTREAM_USER || '',
      password: process.env.UPSTREAM3_PASS || process.env.UPSTREAM_PASS || '',
      defaultDeviceId: process.env.DEFAULT_DEVICE3_ID || 31,
    })
  );
}

function readRequestBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Local account authentication with timing-safe verification & rate limiting
const loginAttempts = new Map();

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function getClientIp(req) {
  if (TRUST_PROXY) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isHttpsRequest(req) {
  if (req.socket?.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.firstAt > 5 * 60 * 1000) return true;
  return rec.count < 10;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.firstAt > 5 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count += 1;
  }
}

function signAuthToken(username) {
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ u: username, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function getAuthSession(req) {
  const raw = req.headers.cookie || '';
  const m = raw.match(/(?:^|;\s*)cr_auth=([^;]+)/);
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || Number(data.exp) < Date.now()) return null;
    return { username: data.u || APP_USER || 'Admin' };
  } catch {
    return null;
  }
}

function verifyAuthCookie(req) {
  if (!APP_PASSWORD) return true;
  return Boolean(getAuthSession(req));
}

function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(buf);
}

function serveStatic(req, res, pathname) {
  let target = pathname === '/' || pathname === '/device' ? '/index.html' : pathname;
  if (target === '/login') target = '/login.html';
  if (target === '/settings') target = '/settings.html';

  if (APP_PASSWORD && !verifyAuthCookie(req)) {
    if (target === '/index.html' || target === '/login.html' || target === '/settings.html') {
      target = '/login.html';
    } else if (target !== '/app.css') {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Unauthorized');
      return;
    }
  }

  const safePath = path.normalize(target).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  const data = fs.readFileSync(fullPath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': ext === '.html' || ext === '.js' ? 'no-store' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
}

function mapNodeUpstreamPath(nodeKey, pathname) {
  const apiPrefix = `/api/nodes/${nodeKey}/`;
  if (pathname.startsWith(apiPrefix)) {
    const rest = pathname.slice(apiPrefix.length);
    if (rest === 'stream/open') return '/api/view/open';
    if (rest === 'models') return '/api/catalog/models';
    if (rest === 'ping') return '/api/ping';
    if (rest.startsWith('info/')) return '/api/device/' + rest.slice('info/'.length);
    if (rest.startsWith('device/')) return '/api/device/' + rest.slice('device/'.length);
    return '/api/' + rest;
  }
  const rtPrefix = `/rt/${nodeKey}/hub`;
  if (pathname === rtPrefix || pathname.startsWith(rtPrefix + '/')) {
    return '/hub/farm' + pathname.slice(rtPrefix.length);
  }
  const wsViewPrefix = `/ws/${nodeKey}/v/`;
  if (pathname.startsWith(wsViewPrefix)) {
    return '/ws/view/' + pathname.slice(wsViewPrefix.length);
  }
  const wsCtrlPrefix = `/ws/${nodeKey}/c/`;
  if (pathname.startsWith(wsCtrlPrefix)) {
    return '/ws/ctrl/' + pathname.slice(wsCtrlPrefix.length);
  }
  return pathname;
}

async function fetchUpstreamLogsBaseline(node, deviceId) {
  try {
    const r = await node.request('GET', `/api/device/${deviceId}/logs`, {}, null, true);
    if (r.statusCode !== 200) return { baselineTsMs: 0, lastCmdId: 0 };
    const j = JSON.parse(r.body.toString('utf8'));
    const items = Array.isArray(j?.items) ? j.items : [];
    let maxTs = 0;
    let maxCmd = 0;
    for (const it of items) {
      const t = Date.parse(String(it?.ts || ''));
      if (!Number.isNaN(t) && t > maxTs) maxTs = t;
      const c = Number(it?.cmdId) || 0;
      if (c > maxCmd) maxCmd = c;
    }
    return { baselineTsMs: maxTs, lastCmdId: maxCmd };
  } catch {
    return { baselineTsMs: 0, lastCmdId: 0 };
  }
}

async function sendUpstreamWifiCommand(node, deviceId) {
  const payload = JSON.stringify({ type: 'wifi', payload: '{}' });
  await node.ensureLoggedIn(false);
  let r = await node.request(
    'POST',
    `/api/device/${deviceId}/command`,
    { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    Buffer.from(payload),
    true
  );
  node.ingestSetCookies(r.headers['set-cookie']);
  if (r.statusCode === 401) {
    await node.ensureLoggedIn(true);
    r = await node.request(
      'POST',
      `/api/device/${deviceId}/command`,
      { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      Buffer.from(payload),
      true
    );
    node.ingestSetCookies(r.headers['set-cookie']);
  }
  return r.statusCode >= 200 && r.statusCode < 300;
}

function findMatchedRestoreProxyLog(items, w) {
  if (!Array.isArray(items) || !items.length || !w) return null;
  const fresh = items.filter((it) => {
    const t = Date.parse(String(it?.ts || ''));
    const byTs = w.baselineTsMs > 0 ? (!Number.isNaN(t) && t > w.baselineTsMs) : true;
    const cmdId = Number(it?.cmdId) || 0;
    const byCmd = w.commandId > 0
      ? cmdId >= w.commandId
      : (w.baselineCmdId > 0 ? cmdId > w.baselineCmdId : true);
    return byTs && byCmd;
  });
  if (!fresh.length) return null;
  const tail = fresh.slice(-3);
  for (let i = tail.length - 1; i >= 0; i--) {
    if (/kiểm tra ip thực tế của proxy/i.test(String(tail[i]?.text || ''))) {
      return tail[i];
    }
  }
  return null;
}

function startRestoreProxyWatcher(node, deviceId, commandId = 0, baseline = { baselineTsMs: 0, lastCmdId: 0 }) {
  if (!regStore.restoreWatchBySlot || typeof regStore.restoreWatchBySlot !== 'object') {
    regStore.restoreWatchBySlot = {};
  }
  const token = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  restoreWatchTokens.set(node.key, token);
  regStore.restoreWatchBySlot[node.key] = {
    slotKey: node.key,
    deviceId: Number(deviceId),
    commandId: Number(commandId) || 0,
    startedAt: Date.now(),
    baselineTsMs: Number(baseline?.baselineTsMs) || 0,
    baselineCmdId: Number(baseline?.lastCmdId) || 0,
    matchedAt: 0,
    matchedText: '',
    wifiSent: false,
    acknowledged: false,
    status: 'watching',
    token,
  };
  persistRegStore();
  watchRestoreLogsForNode(node, token);
}

function watchRestoreLogsForNode(node, expectedToken = '') {
  const w = regStore.restoreWatchBySlot?.[node.key];
  if (!w || w.status !== 'watching') return;
  const token = expectedToken || w.token || `${Date.now()}`;
  restoreWatchTokens.set(node.key, token);

  (async () => {
    try {
      for (let i = 0; i < 420; i++) {
        if (restoreWatchTokens.get(node.key) !== token) return;
        const cur = regStore.restoreWatchBySlot?.[node.key];
        if (!cur || cur.status !== 'watching') return;
        if (Date.now() - (Number(cur.startedAt) || 0) > 15 * 60 * 1000) {
          cur.status = 'idle';
          persistRegStore();
          return;
        }
        try {
          await node.ensureLoggedIn(false);
          let r = await node.request('GET', `/api/device/${cur.deviceId}/logs`, {}, null, true);
          node.ingestSetCookies(r.headers['set-cookie']);
          if (r.statusCode === 401) {
            await node.ensureLoggedIn(true);
            r = await node.request('GET', `/api/device/${cur.deviceId}/logs`, {}, null, true);
            node.ingestSetCookies(r.headers['set-cookie']);
          }
          if (r.statusCode === 200) {
            const j = JSON.parse(r.body.toString('utf8'));
            const hit = findMatchedRestoreProxyLog(j?.items, cur);
            if (hit && !cur.wifiSent) {
              cur.wifiSent = true;
              cur.matchedAt = Date.now();
              cur.matchedText = String(hit.text || '');
              await sendUpstreamWifiCommand(node, cur.deviceId).catch(() => {});
              cur.status = 'waiting_confirm';
              cur.acknowledged = false;
              persistRegStore();
              return;
            }
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 2200));
      }
    } catch {}
  })();
}

async function handleNodeProxy(node, req, res, reqUrl) {
  const fullPath = mapNodeUpstreamPath(node.key, reqUrl.pathname) + reqUrl.search;
  const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readRequestBody(req);

  let cmdType = '';
  let cmdDeviceId = 0;
  const cmdMatch = req.method === 'POST' && fullPath.match(/^\/api\/device\/(\d+)\/command(?:\?|$)/);
  if (cmdMatch && body) {
    try {
      const parsedReq = JSON.parse(body.toString('utf8'));
      cmdType = String(parsedReq?.type || '');
      cmdDeviceId = Number(cmdMatch[1]) || 0;
    } catch {}
  }

  const forwardHeaders = {};
  for (const [k, v] of Object.entries(req.headers)) {
    const lk = k.toLowerCase();
    if (['host', 'cookie', 'origin', 'referer', 'connection', 'content-length', 'accept-encoding'].includes(lk)) continue;
    forwardHeaders[lk] = v;
  }
  if (body && body.length > 0) forwardHeaders['content-length'] = String(body.length);

  await node.ensureLoggedIn(false);
  const restoreBaseline = (cmdType === 'restore' && cmdDeviceId > 0)
    ? await fetchUpstreamLogsBaseline(node, cmdDeviceId)
    : null;
  let up = await node.request(req.method, fullPath, forwardHeaders, body, true);
  node.ingestSetCookies(up.headers['set-cookie']);

  if (up.statusCode === 401) {
    await node.ensureLoggedIn(true);
    up = await node.request(req.method, fullPath, forwardHeaders, body, true);
    node.ingestSetCookies(up.headers['set-cookie']);
  }

  const outHeaders = { 'Cache-Control': 'no-store' };
  const ct = up.headers['content-type'];
  if (ct) outHeaders['Content-Type'] = ct;

  let responseBody = up.body;
  if (ct && ct.includes('application/json')) {
    try {
      const json = maskJsonDeep(JSON.parse(responseBody.toString('utf8')), node.key);
      if (cmdType === 'restore' && cmdDeviceId > 0 && up.statusCode === 200 && json?.ok) {
        startRestoreProxyWatcher(node, cmdDeviceId, json.commandId || 0, restoreBaseline || { baselineTsMs: 0, lastCmdId: 0 });
      }
      responseBody = Buffer.from(JSON.stringify(json));
    } catch {}
  }

  outHeaders['Content-Length'] = responseBody.length;
  res.writeHead(up.statusCode, outHeaders);
  res.end(responseBody);
}

function handleSseProxy(node, req, res, reqUrl) {
  const fullPath = mapNodeUpstreamPath(node.key, reqUrl.pathname) + reqUrl.search;
  const upReq = https.request(
    {
      protocol: node.url.protocol,
      hostname: node.url.hostname,
      port: node.url.port || 443,
      path: fullPath,
      method: 'GET',
      headers: {
        host: node.url.host,
        origin: node.baseUrl,
        accept: 'text/event-stream',
        cookie: node.getCookieHeader(),
      },
      agent: node.agent,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 200, {
        'Content-Type': upRes.headers['content-type'] || 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      upRes.pipe(res);
    }
  );
  upReq.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.on('close', () => upReq.destroy());
  upReq.end();
}

async function pandaFetch(apiPath) {
  if (!PANDA_API_TOKEN) throw new Error('Chưa cấu hình PANDA_API_TOKEN');
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${PANDA_API_TOKEN}`,
  };
  if (PANDA_MERCHANT_ID) headers['x-merchant-id'] = PANDA_MERCHANT_ID;
  const r = await fetch(`${PANDA_API_BASE}${apiPath}`, { headers });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, ok: r.ok, json, text, serverDate: r.headers.get('date') || '' };
}

function getVubelApiKey() {
  return String(regStore.settings?.vubelApiKey || VUBEL_API_KEY || '').trim();
}

async function vubelFetch(apiPath, method = 'GET', bodyObj = null) {
  const apiKey = getVubelApiKey();
  if (!apiKey) throw new Error('Chưa cấu hình VUBEL_API_KEY');
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
  };
  const opts = {
    method,
    headers,
    signal: AbortSignal.timeout(45000),
  };
  if (bodyObj !== null && method !== 'GET' && method !== 'HEAD') {
    opts.body = JSON.stringify(bodyObj);
  }
  const r = await fetch(`${VUBEL_API_BASE}${apiPath}`, opts);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, ok: r.ok, json, text, serverDate: r.headers.get('date') || '' };
}

const SERVER_VN_POPULAR_NAMES = [
  'Minh Anh', 'Gia Huy', 'Ngọc Hân', 'Tuấn Kiệt', 'Thanh Thảo', 'Hoàng Nam',
  'Khánh Linh', 'Đức Anh', 'Bảo Ngọc', 'Anh Quân', 'Thảo Vy', 'Quốc Bảo',
  'Phương Anh', 'Trung Kiên', 'Hải Yến', 'Tấn Phát', 'Thùy Linh', 'Nhật Minh',
  'Ngọc Ánh', 'Văn Hùng', 'Thị Hoa', 'Đình Phong', 'Mỹ Duyên', 'Hoài An',
  'Kim Ngân', 'Trọng Nghĩa', 'Thanh Tâm', 'Bích Ngọc', 'Xuân Trường', 'Hồng Nhung',
  'Quang Huy', 'Lan Anh', 'Thành Đạt', 'Bảo Trâm', 'Chí Công', 'Diệu Linh',
  'Hữu Phước', 'Thiên Ân', 'Mai Phương', 'Gia Hân', 'Phúc An', 'Kiều Trang',
  'Mạnh Hùng', 'Tuyết Nhi', 'Huy Hoàng', 'Khả Hân', 'Ngọc Diệp', 'Đức Thắng',
  'Quỳnh Chi', 'Anh Thư', 'Công Minh', 'Thanh Trúc', 'Tiến Đạt', 'Yến Nhi',
  'Sơn Tùng', 'Thảo Nguyên', 'Đăng Khoa', 'Ngọc Trâm', 'Việt Anh', 'Bảo Châu',
  'Minh Quân', 'Thanh Huyền', 'Tuấn Anh', 'Tú Anh', 'Hải Đăng', 'Hoàng Yến',
  'Minh Khang', 'Khánh Vy', 'Tài Lộc', 'Ngọc Mai', 'Hồng Hạnh', 'Xuân Mai',
  'Đức Trọng', 'Thu Hà', 'Quang Dũng', 'Ngọc Lan', 'Thế Vinh', 'Hà My',
  'Bá Thành', 'Diễm My', 'Gia Hưng', 'Ánh Tuyết', 'Thái Sơn', 'Kim Chi',
  'Trung Hiếu', 'Thùy Dương', 'Trí Dũng', 'Bích Trâm', 'Nam Khánh', 'Ngọc Bích',
  'Chí Bảo', 'Thu Thảo', 'Phú Quý', 'Minh Thư', 'Thanh Tùng', 'Hồng Ân',
  'Minh Nhật', 'Thanh Bình', 'Anh Khoa', 'Minh Tú', 'Thủy Tiên', 'Minh Triết',
  'Hoàng Bách', 'Bảo Long', 'Cẩm Tú', 'Kỳ Duyên', 'Phúc Thịnh', 'Tường Vy',
  'Quốc Khánh', 'Thanh Hằng', 'Ngọc Quyên', 'Đức Long', 'Gia Bảo', 'Hoàng Anh',
  'Thanh Phong', 'Thúy Nga', 'Hoàng Long', 'Duy Khang', 'Hạ Vy', 'Tâm Anh',
];
const _serverRecentNames = [];
const _serverRecentAddrs = [];
const SERVER_ADDR_LANDMARKS = [
  '(gần ngã tư)', '(đối diện Bách Hóa Xanh)', '(nhà cửa cuốn xám)',
  '(kế bên tiệm thuốc tây)', '(khúc gần chợ)', '(cạnh quán cà phê góc phố)',
  '(đối diện tiệm tạp hóa)', '(nhà cổng sắt xanh)', '(gần Circle K)',
  '(sát bên tiệm sửa xe)', '(đối diện WinMart+)', '(kế bên quán trà sữa)',
  '(nhà có cây xoài trước cổng)', '(gần trụ ATM)', '(đối diện trường tiểu học)',
  '(sau lưng quán phở)', '(nhà mái tôn xanh)', '(gần ngã ba đèn đỏ)',
  '(kế bên tiệm cắt tóc)', '(đối diện chung cư)', '(cạnh cửa hàng điện thoại)',
  '(gần bùng binh)', '(nhà tường vàng)', '(sát quán bún bò)',
  '(kế bên siêu thị mini)', '(gần trạm xe buýt)', '(nhà có giàn hoa giấy)',
  '(đối diện nhà văn hóa)', '(gần điểm giao dịch)', '(kế tiệm giặt ủi)',
];
const SERVER_ADDR_NOTES = [
  'tới đầu hẻm gọi ra lấy', 'gọi trước 5p', 'treo trước cổng',
  'gửi bảo vệ giúp', 'giao sau 17h', 'tới gọi mình ra nhận',
  'không nghe máy thì nhắn tin giúp', 'giao giờ hành chính', 'gửi chú bảo vệ đầu hẻm',
  'alô trước khi tới 10p', 'nhắn tin khi tới nơi', 'để ở kệ trước nhà giúp mình',
  'giao buổi chiều giúp mình', 'tới trước cổng bấm chuông', 'tới hẻm alo ra lấy liền',
];
function srvPickOne(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function srvRandInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }
function pickPopularVnNameServer() {
  const pool = SERVER_VN_POPULAR_NAMES.filter((n) => !_serverRecentNames.includes(n));
  const src = pool.length ? pool : SERVER_VN_POPULAR_NAMES;
  const picked = src[Math.floor(Math.random() * src.length)];
  _serverRecentNames.push(picked);
  if (_serverRecentNames.length > 12) _serverRecentNames.shift();
  return picked;
}
function generateVnPhone099Server() {
  const pfx = srvPickOne(['0998', '0997', '0996']);
  const tail = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
  return `${pfx}${tail}`;
}
function srvGenerateHouseOrAlleyPrefix(avoidRaw = '') {
  const letters = ['A', 'B', 'C', 'D'];
  for (let t = 0; t < 6; t++) {
    const mode = Math.random();
    let cand;
    if (mode < 0.25) cand = `${srvRandInt(12, 480)}/${srvRandInt(1, 38)}`;
    else if (mode < 0.45) cand = `${srvRandInt(10, 420)}${srvPickOne(letters)}`;
    else if (mode < 0.62) cand = `${srvRandInt(12, 260)}/${srvRandInt(2, 25)}${srvPickOne(letters)}`;
    else if (mode < 0.78) {
      cand = srvPickOne([`Hẻm ${srvRandInt(12, 280)}`, `Hẻm ${srvRandInt(15, 190)}/${srvRandInt(2, 18)}`, `Số ${srvRandInt(3, 68)} hẻm ${srvRandInt(12, 180)}`]);
    } else {
      cand = srvPickOne([`Đầu hẻm ${srvRandInt(12, 220)}`, `Cuối hẻm ${srvRandInt(15, 220)}`, `Nhà trọ hẻm ${srvRandInt(11, 160)}`, `Trong hẻm ${srvRandInt(14, 180)}`, `Nhà cuối hẻm ${srvRandInt(12, 160)}`]);
    }
    if (!avoidRaw || !avoidRaw.startsWith(cand)) return cand;
  }
  return `${srvRandInt(15, 390)}/${srvRandInt(2, 29)}`;
}
function srvVaryWardFormat(seg) {
  const s = String(seg || '').trim();
  const m = s.match(/^(?:Phường|phường|P\.?|p\.?)\s*(.+)$/);
  if (!m) return s;
  const wardName = m[1].trim();
  if (!wardName || /^\d+$/.test(wardName)) return s;
  return `${srvPickOne(['Phường ', 'P. ', 'P.', 'p. '])}${wardName}`;
}
function srvCookAddressFromBase(rawLine) {
  let clean = String(rawLine || '').trim();
  if (!clean) return '';
  clean = clean.replace(/\([^)]*\)/g, ' ');
  clean = clean.replace(/\s*[-–·]\s*(?:gọi|tới|treo|gửi|giao|alô|nhắn|để|không nghe)[^,]*$/i, '');
  clean = clean.replace(/\s*,\s*(?:gọi trước|tới đầu hẻm|treo trước|gửi bảo vệ|giao sau|giao giờ|tới gọi|nhắn |alô )[^,]*$/i, '');
  clean = clean.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim();
  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return '';
  const adminRe = /^(?:Phường|P\.|p\.|Xã|Thị trấn|TT\.|Quận|Q\.|q\.|Huyện|H\.|Thành phố|TP\.|Tỉnh|Thủ Đức|TP\.?\s*HCM|Hồ Chí Minh|Hà Nội|Đà Nẵng|Bình Dương|Đồng Nai|Cần Thơ|Hải Phòng)/i;
  let adminIdx = parts.findIndex((p, idx) => idx > 0 && adminRe.test(p));
  if (adminIdx === -1 && parts.length > 1) adminIdx = 1;
  const frontParts = adminIdx > 0 ? parts.slice(0, adminIdx) : [parts[0]];
  const adminParts = adminIdx > 0 ? parts.slice(adminIdx) : [];
  const leadingPrefixRe = /^\s*(?:(Số(?:\s+nhà)?|Đầu\s+hẻm|Cuối\s+hẻm|Nhà\s+(?:trọ\s+)?(?:cuối\s+)?hẻm|Trong\s+hẻm|Dãy\s+trọ\s+hẻm|Hẻm|Ngõ|Ngách|Kiệt|Lô)\s+)?(\d+(?:[\/.\-]\d+)*[A-Za-z]?)(?:\s*(?:hẻm|ngõ|ngách)\s+\d+(?:[\/.\-]\d+)*[A-Za-z]?)?\s*[-–]?\s*/i;
  const buildingRe = /^(?:Chung cư|CC|Khu\s+dân\s+cư|KDC|Khu\s+đô\s+thị|KĐT|Tòa|Block|Lô|Căn\s+hộ|Landmark|Vinhomes|Masteri)(?=\s|$)/i;
  let coreStreet = '', buildingName = '', baseNum = '', isAlley = false;
  for (const fp of frontParts) {
    if (!buildingName && buildingRe.test(fp) && frontParts.length > 1) { buildingName = fp; continue; }
    const m = fp.match(leadingPrefixRe);
    if (m && !baseNum) {
      const leadWord = m[1] || '';
      baseNum = m[2] || '';
      isAlley = /^(?:đầu\s+hẻm|cuối\s+hẻm|nhà\s+|trong\s+hẻm|dãy\s+trọ|hẻm|ngõ|ngách|kiệt)/i.test(leadWord);
    }
    const stripped = fp.replace(leadingPrefixRe, '').trim();
    const chosen = stripped || fp;
    coreStreet = coreStreet ? `${coreStreet}, ${chosen}` : chosen;
  }
  if (!coreStreet) coreStreet = buildingName || frontParts[0];
  const adminTail = adminParts.map((seg, i) => (i === 0 ? srvVaryWardFormat(seg) : seg)).join(', ');
  let numOrAlley;
  if (baseNum) {
    const curDepth = (baseNum.match(/\//g) || []).length;
    const extraCount = curDepth === 0 ? (Math.random() < 0.55 ? 2 : 1) : (curDepth === 1 ? (Math.random() < 0.8 ? 1 : 0) : 0);
    const subs = [];
    for (let i = 0; i < extraCount; i++) subs.push(String(Math.floor(Math.random() * 48) + 1));
    if (subs.length > 0 && !/[A-Za-z]$/.test(baseNum) && Math.random() < 0.2) subs[subs.length - 1] += srvPickOne(['A', 'B']);
    const combinedNum = subs.length ? `${baseNum}/${subs.join('/')}` : baseNum;
    if (isAlley) numOrAlley = `${srvPickOne(['Hẻm', 'hẻm', 'Đầu hẻm', 'Cuối hẻm', 'Nhà trọ hẻm', 'Trong hẻm'])} ${combinedNum}`;
    else {
      const r = Math.random();
      numOrAlley = r < 0.55 ? combinedNum : (r < 0.8 ? `Số ${combinedNum}` : `Hẻm ${combinedNum}`);
    }
  } else {
    numOrAlley = srvGenerateHouseOrAlleyPrefix(rawLine);
  }
  const landmark = srvPickOne(SERVER_ADDR_LANDMARKS);
  const note = srvPickOne(SERVER_ADDR_NOTES);
  const lmBare = landmark.replace(/^\(|\)$/g, '');
  const locPrimary = buildingName ? `${numOrAlley} ${coreStreet} (${buildingName})` : `${numOrAlley} ${coreStreet}`;
  const locFlipped = buildingName ? `${buildingName}, ${numOrAlley} ${coreStreet}` : `${coreStreet}, ${numOrAlley}`;
  const patterns = [
    () => adminTail ? `${locPrimary} ${landmark}, ${adminTail}, ${note}` : `${locPrimary} ${landmark}, ${note}`,
    () => adminTail ? `${locPrimary}, ${adminTail} ${landmark} - ${note}` : `${locPrimary} ${landmark} - ${note}`,
    () => adminTail ? `${locPrimary} (${note}; ${lmBare}), ${adminTail}` : `${locPrimary} (${note}; ${lmBare})`,
    () => adminTail ? `${locFlipped} ${landmark}, ${adminTail} (${note})` : `${locFlipped} ${landmark} (${note})`,
    () => adminTail ? `${locPrimary}, ${adminTail}, ${landmark} · ${note}` : `${locPrimary}, ${landmark} · ${note}`,
  ];
  return srvPickOne(patterns)();
}
function pickSavedAddressServer() {
  const raw = String(regStore.settings?.addressText || '').trim();
  const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) {
    return srvCookAddressFromBase('232 Tô Hiệu, Phường Phú Thạnh, Thành phố Hồ Chí Minh');
  }
  let baseLine = lines[0];
  if (lines.length > 1) {
    const pool = lines.filter((a) => !_serverRecentAddrs.includes(a));
    const src = pool.length ? pool : lines;
    baseLine = src[Math.floor(Math.random() * src.length)];
    _serverRecentAddrs.push(baseLine);
    if (_serverRecentAddrs.length > Math.min(8, lines.length - 1)) _serverRecentAddrs.shift();
  }
  return srvCookAddressFromBase(baseLine) || baseLine;
}
async function autoCreateShopeeAddress(d = {}, savedItem = null) {
  let spcSt = String(d.spc_st || '').trim();
  const rawCookie = String(d.cookie || '').trim();
  const rawVubelCookie = String(d.cookie_vubel || '').trim();
  const hasSpcStInCookie = /SPC_ST=[^;]+/i.test(rawCookie) || /SPC_ST=[^;]+/i.test(rawVubelCookie);
  if (!spcSt && hasSpcStInCookie) {
    const m = (rawCookie || rawVubelCookie).match(/SPC_ST=([^;\s]+)/i);
    if (m) spcSt = m[1];
  }

  let spcSaved = false;
  if (!spcSt) {
    const loginPayload = {};
    const rawLine = String(d.accountLine || d.line || '').trim();
    if (rawLine) {
      loginPayload.input = rawLine;
    } else {
      if (d.phone) loginPayload.phone = String(d.phone).trim();
      else if (d.username) loginPayload.username = String(d.username).trim();
      if (d.password) loginPayload.password = String(d.password);
      const spcFMatch = rawCookie.match(/SPC_F=([^;\s]+)/i);
      if (spcFMatch) loginPayload.spc_f = spcFMatch[1];
    }
    if (!loginPayload.input && !loginPayload.phone && !loginPayload.username) {
      return { ok: false, error: 'Thiếu chuỗi tài khoản để đăng nhập lấy SPC_ST' };
    }
    const loginUp = await vubelFetch('/shopee/login', 'POST', loginPayload);
    const lj = loginUp.json || {};
    if (!loginUp.ok || (lj.ok === false && !lj.need_verify)) {
      return {
        ok: false,
        error: maskBrandText(lj.message || lj.msg || lj.error || `Đăng nhập lấy SPC_ST thất bại (${loginUp.status})`),
      };
    }
    if (lj.need_verify || lj.status === 'verification_required') {
      return { ok: false, error: 'Cần xác minh đăng nhập (IVS) khi lấy SPC_ST' };
    }
    const ld = lj.data || {};
    spcSt = String(ld.spc_st || '').trim();
    if (!spcSt && ld.cookie) {
      const m = String(ld.cookie).match(/SPC_ST=([^;\s]+)/i);
      if (m) spcSt = m[1];
    }
    if (!spcSt) {
      return { ok: false, error: 'Đăng nhập thành công nhưng không lấy được cookie SPC_ST' };
    }
    d.spc_st = spcSt;
    if (ld.cookie) d.cookie = ld.cookie;
    if (savedItem && savedItem.data) {
      savedItem.data.spc_st = spcSt;
      if (ld.cookie) savedItem.data.cookie = ld.cookie;
      savedItem.updatedAt = Date.now();
      persistRegStore();
    }
    const spcSync = await syncSpcStToGoogleSheet({
      phone: d.phone || ld.account?.phone || '',
      username: d.username || ld.account?.username || '',
      password: d.password || '',
      accountLine: rawLine,
      timeCreated: d.timeCreated || '',
      spc_st: spcSt,
    }).catch(() => null);
    spcSaved = Boolean(spcSync?.saved);
  }

  const name = pickPopularVnNameServer();
  const recipientPhone = `+84${generateVnPhone099Server().slice(1)}`;
  const detail = pickSavedAddressServer();
  const body = {
    name,
    phone: recipientPhone,
    recipientPhone,
    detail,
    state: 'Thành phố Hồ Chí Minh',
    city: 'Phường Phú Thạnh',
    district: '',
    setDefault: true,
    spc_st: spcSt,
  };
  if (/SPC_ST=[^;]+/i.test(String(d.cookie || ''))) body.cookie = d.cookie;
  const up = await vubelFetch('/shopee/create-address', 'POST', body);
  const j = up.json || {};
  if (!up.ok || j.ok === false) {
    return {
      ok: false,
      spcSaved,
      name,
      recipientPhone,
      detail,
      error: maskBrandText(j.message || j.msg || j.error || `HTTP ${up.status}`),
    };
  }
  return { ok: true, spcSaved, name, recipientPhone, detail, data: j };
}

function getVubelWebToken() {
  return String(regStore.settings?.vubelWebToken || VUBEL_WEB_TOKEN || '').trim();
}

async function vubelWebFetch(apiPath, method = 'GET', bodyObj = null, tokenOverride = '') {
  const token = String(tokenOverride || getVubelWebToken()).trim();
  if (!token) throw new Error('Chưa cấu hình VUBEL_WEB_TOKEN');
  const origin = VUBEL_API_BASE.replace(/\/(api\/)?v1$/i, '');
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(45000),
  };
  if (bodyObj !== null && method !== 'GET' && method !== 'HEAD') {
    opts.body = JSON.stringify(bodyObj);
  }
  const r = await fetch(`${origin}/api${apiPath}`, opts);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, ok: r.ok, json, text };
}

const NGANMIU_MAX_SESSIONS = 10;

function ensureRegSettings() {
  if (!regStore.settings || typeof regStore.settings !== 'object') {
    regStore.settings = { addressText: '', vouchersBySlot: {} };
  }
  if (!Array.isArray(regStore.settings.nganmiuKeys)) {
    const legacy = String(regStore.settings.nganmiuKey || '').trim();
    regStore.settings.nganmiuKeys = [legacy || NGANMIU_KEY_1, NGANMIU_KEY_2];
  }
  regStore.settings.nganmiuKeys = [
    String(regStore.settings.nganmiuKeys[0] || NGANMIU_KEY_1 || '').trim(),
    String(regStore.settings.nganmiuKeys[1] || NGANMIU_KEY_2 || '').trim(),
  ];
  let idx = regStore.settings.nganmiuActiveIdx === 1 ? 1 : 0;
  if (!regStore.settings.nganmiuKeys[idx] && regStore.settings.nganmiuKeys[1 - idx]) {
    idx = 1 - idx;
  }
  regStore.settings.nganmiuActiveIdx = idx;
  regStore.settings.nganmiuSessionCount = Math.max(0, Number(regStore.settings.nganmiuSessionCount) || 0);
  regStore.settings.nganmiuKey = regStore.settings.nganmiuKeys[idx] || '';
  return regStore.settings;
}

function getNganmiuRotationState() {
  const st = ensureRegSettings();
  const keys = st.nganmiuKeys;
  const activeIdx = st.nganmiuActiveIdx === 1 ? 1 : 0;
  return {
    nganmiuKey: keys[activeIdx] || '',
    nganmiuKeys: keys,
    nganmiuActiveIdx: activeIdx,
    nganmiuSessionCount: st.nganmiuSessionCount || 0,
    nganmiuMaxSessions: NGANMIU_MAX_SESSIONS,
    hasVubelWebToken: Boolean(getVubelWebToken()),
    vubelApiKey: getVubelApiKey(),
  };
}

async function syncNganmiuKeyToVubel(key, tokenOverride = '') {
  const cleanKey = String(key || '').trim();
  const activeWebToken = String(tokenOverride || getVubelWebToken()).trim();
  if (!cleanKey) return { synced: false, error: 'Key trống', needsWebToken: false };
  if (!activeWebToken) {
    return {
      synced: false,
      needsWebToken: true,
      error: 'Chưa có VUBEL_WEB_TOKEN để đồng bộ lên dodanhvu.net',
    };
  }
  try {
    const up = await vubelWebFetch('/user/tokens', 'POST', { nganmiu: cleanKey }, activeWebToken);
    if (!up.ok) {
      const isAuthErr = up.status === 401 || up.status === 403;
      if (isAuthErr && regStore.settings && regStore.settings.vubelWebToken === activeWebToken) {
        regStore.settings.vubelWebToken = '';
        persistRegStore();
      }
      return {
        synced: false,
        needsWebToken: isAuthErr,
        status: up.status,
        error: maskBrandText(up.json?.error || up.json?.message || `Lỗi cập nhật (${up.status})`),
      };
    }
    let tokenCheck = null;
    try {
      const chk = await vubelWebFetch('/user/check-token', 'POST', { type: 'nganmiu', value: cleanKey }, activeWebToken);
      if (chk.ok && chk.json) {
        tokenCheck = { valid: Boolean(chk.json.ok), msg: String(chk.json.msg || '') };
      }
    } catch {}
    return { synced: true, needsWebToken: false, error: '', tokenCheck };
  } catch (e) {
    return { synced: false, needsWebToken: false, error: e.message || 'Lỗi kết nối dodanhvu.net' };
  }
}

function isNganmiuKeyError(errMsg) {
  const s = String(errMsg || '').toLowerCase();
  if (!s) return false;
  if (/cần đăng nhập hoặc gửi api key|chưa cấu hình vubel_api_key/.test(s)) return false;
  return /nganmiu|xác thực dịch vụ sms|xác thực|xac thuc|không hợp lệ|khong hop le|hết tiền|het tien|số dư|so du|vượt quá|vuot qua|10 phiên|10 phien|quá tải|qua tai|không thuê được|khong thue duoc/.test(s);
}

async function switchNganmiuKey(reason = '') {
  const st = ensureRegSettings();
  const curIdx = st.nganmiuActiveIdx === 1 ? 1 : 0;
  const nextIdx = 1 - curIdx;
  const nextKey = st.nganmiuKeys[nextIdx];
  if (!nextKey) {
    return { switched: false, activeIdx: curIdx, activeKey: st.nganmiuKeys[curIdx], reason: 'Không có key dự phòng' };
  }
  st.nganmiuActiveIdx = nextIdx;
  st.nganmiuSessionCount = 0;
  st.nganmiuKey = nextKey;
  persistRegStore();
  const syncRes = await syncNganmiuKeyToVubel(nextKey);
  console.log(`[nganmiu] Switched key #${curIdx + 1} -> #${nextIdx + 1} (${reason}), synced=${syncRes.synced}`);
  return {
    switched: true,
    activeIdx: nextIdx,
    activeKey: nextKey,
    synced: syncRes.synced,
    syncError: syncRes.error || '',
    reason,
  };
}

async function beforeNganmiuRegAttempt() {
  const st = ensureRegSettings();
  let switchRes = { switched: false, activeIdx: st.nganmiuActiveIdx, activeKey: st.nganmiuKey, reason: '' };
  if (st.nganmiuSessionCount >= NGANMIU_MAX_SESSIONS && st.nganmiuKeys[1 - st.nganmiuActiveIdx]) {
    switchRes = await switchNganmiuKey(`Đạt giới hạn ${NGANMIU_MAX_SESSIONS} phiên thuê SIM`);
  }
  st.nganmiuSessionCount = (st.nganmiuSessionCount || 0) + 1;
  persistRegStore();
  return switchRes;
}

async function handleNganmiuRegFailure(errMsg) {
  if (!isNganmiuKeyError(errMsg)) return { switched: false };
  return await switchNganmiuKey(`Key lỗi: ${String(errMsg || '').slice(0, 80)}`);
}

const VUBEL_SMS_KEY_MAP = {
  boss: 'bossotp',
  bower: 'smsbower',
  otis: 'otistx',
  router9: '9router',
  sms3682: '3682sms',
};

function extractSheetId(urlOrId) {
  const s = String(urlOrId || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : s;
}

async function ensureVubelSheetLinked(force = false) {
  if (!getVubelApiKey() || !VUBEL_SHEET_URL) return null;
  const targetId = extractSheetId(VUBEL_SHEET_URL);
  try {
    if (!force) {
      const info = await vubelFetch('/account', 'GET');
      const curId = info.json?.data?.sheet?.sheetId || '';
      if (info.ok && info.json?.data?.sheet?.connected && curId === targetId) {
        return info.json.data.sheet;
      }
    }
    const res = await vubelFetch('/account/sheet', 'POST', {
      sheetUrl: VUBEL_SHEET_URL,
      sheetTab: VUBEL_SHEET_TAB || 'Trang tính1',
    });
    if (res.ok && res.json?.ok) {
      console.log(`[vubel] Linked Google Sheet -> ${res.json.sheet?.sheetId} (${res.json.sheet?.sheetTab})`);
      return res.json.sheet;
    }
    console.warn('[vubel] Sheet link warning:', res.json?.message || res.status);
  } catch (err) {
    console.warn('[vubel] Sheet link failed:', err.message);
  }
  return null;
}

let cachedGoogleToken = { token: '', exp: 0 };

function loadGoogleServiceAccount() {
  try {
    if (GOOGLE_SERVICE_ACCOUNT_JSON) {
      return JSON.parse(GOOGLE_SERVICE_ACCOUNT_JSON);
    }
    if (GOOGLE_SERVICE_ACCOUNT_FILE && fs.existsSync(GOOGLE_SERVICE_ACCOUNT_FILE)) {
      return JSON.parse(fs.readFileSync(GOOGLE_SERVICE_ACCOUNT_FILE, 'utf8'));
    }
    const defaultSaPath = path.join(__dirname, 'google-service-account.json');
    if (fs.existsSync(defaultSaPath)) {
      return JSON.parse(fs.readFileSync(defaultSaPath, 'utf8'));
    }
  } catch {}
  return null;
}

function base64Url(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getGoogleSheetsToken(sa) {
  if (!sa?.client_email || !sa?.private_key) return '';
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedGoogleToken.token && cachedGoogleToken.exp - 60 > nowSec) {
    return cachedGoogleToken.token;
  }
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    exp: nowSec + 3600,
    iat: nowSec,
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = base64Url(signer.sign(sa.private_key));
  const assertion = `${header}.${claim}.${sig}`;

  const r = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error(j.error_description || j.error || `Google OAuth HTTP ${r.status}`);
  }
  cachedGoogleToken = { token: j.access_token, exp: nowSec + Number(j.expires_in || 3600) };
  return j.access_token;
}

function colIndexToA1(idx) {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function getSheetWebhookUrl() {
  return String(regStore.settings?.sheetWebhookUrl || GOOGLE_SHEET_WEBHOOK_URL || '').trim();
}

function formatMachineLabel(item = {}) {
  const di = item?.deviceInfo;
  if (!di || typeof di !== 'object') return '';
  return [di.label, di.model, di.serial].filter(Boolean).join(' · ');
}

async function syncSpcStToGoogleSheet(opts = {}) {
  const spcSt = String(opts.spc_st || '').trim();
  if (!spcSt) return { saved: false, reason: 'empty_spc_st' };
  const { sheetId, sheetTab } = await resolveTargetGoogleSheet();
  const phone = String(opts.phone || '').trim();
  const username = String(opts.username || '').trim();
  const password = String(opts.password || '').trim();
  const accountLine = String(opts.accountLine || '').trim();
  const timeCreated = String(opts.timeCreated || '').trim();
  const webhookUrl = getSheetWebhookUrl();

  if (webhookUrl) {
    try {
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_spc_st',
          sheetId,
          sheetTab,
          columnName: 'SPC_ST',
          columnIndex: 8,
          columnLetter: 'I',
          phone,
          username,
          password,
          accountLine,
          spc_st: spcSt,
          timeCreated,
        }),
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) {
        return { saved: false, reason: 'webhook_error', msg: j.msg || j.error || `Webhook HTTP ${r.status}` };
      }
      return { saved: true, via: 'webhook', columnName: 'SPC_ST', row: j.row || null };
    } catch (e) {
      return { saved: false, reason: 'webhook_error', msg: e.message };
    }
  }

  const sa = loadGoogleServiceAccount();
  if (sa) {
    try {
      const token = await getGoogleSheetsToken(sa);
      const apiRoot = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
      const readRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:Z`)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
      const readJson = await readRes.json().catch(() => ({}));
      if (!readRes.ok) {
        return { saved: false, reason: 'sheets_api_error', msg: readJson.error?.message || `Sheets API HTTP ${readRes.status}` };
      }
      const values = Array.isArray(readJson.values) ? readJson.values : [];
      const headers = Array.isArray(values[0]) ? [...values[0]] : [];
      let colIdx = headers.findIndex((h) => String(h || '').trim().toUpperCase() === 'SPC_ST');
      if (colIdx === -1) {
        colIdx = 8;
        const colLetter = colIndexToA1(colIdx);
        await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!${colLetter}1`)}?valueInputOption=RAW`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [['SPC_ST']] }),
          signal: AbortSignal.timeout(15000),
        });
      }

      let matchRowNum = -1;
      for (let i = 1; i < values.length; i++) {
        const colA = String(values[i]?.[0] || '');
        if (
          (accountLine && colA === accountLine) ||
          (username && colA.includes(`|${username}|`)) ||
          (phone && colA.includes(`|${phone}|`)) ||
          (phone && colA.startsWith(`${phone}|`))
        ) {
          matchRowNum = i + 1;
          break;
        }
      }

      const colLetter = colIndexToA1(colIdx);
      if (matchRowNum > 0) {
        const putRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!${colLetter}${matchRowNum}`)}?valueInputOption=RAW`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [[spcSt]] }),
          signal: AbortSignal.timeout(15000),
        });
        if (!putRes.ok) {
          const pj = await putRes.json().catch(() => ({}));
          return { saved: false, reason: 'sheets_api_error', msg: pj.error?.message || `Sheets PUT HTTP ${putRes.status}` };
        }
        return { saved: true, via: 'sheets_api', columnName: 'SPC_ST', row: matchRowNum };
      }

      const newRow = new Array(colIdx + 1).fill('');
      newRow[0] = accountLine || [phone, username, password].filter(Boolean).join('|');
      newRow[1] = 'N/A';
      newRow[2] = timeCreated || new Date().toLocaleString('vi-VN');
      newRow[3] = 'TrienChanger SPC_ST';
      newRow[colIdx] = spcSt;
      const appRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:${colLetter}`)}:append?valueInputOption=RAW`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [newRow] }),
        signal: AbortSignal.timeout(15000),
      });
      if (!appRes.ok) {
        const aj = await appRes.json().catch(() => ({}));
        return { saved: false, reason: 'sheets_api_error', msg: aj.error?.message || `Sheets Append HTTP ${appRes.status}` };
      }
      return { saved: true, via: 'sheets_api', columnName: 'SPC_ST', appended: true };
    } catch (e) {
      return { saved: false, reason: 'sheets_api_error', msg: e.message };
    }
  }
  return {
    saved: false,
    reason: 'missing_credentials',
    msg: 'Chưa cấu hình GOOGLE_SHEET_WEBHOOK_URL (Apps Script) hoặc GOOGLE_SERVICE_ACCOUNT_JSON để ghi cột SPC_ST vào Google Sheet',
  };
}

async function resolveTargetGoogleSheet() {
  const cfgId = extractSheetId(VUBEL_SHEET_URL);
  if (cfgId) {
    return { sheetId: cfgId, sheetTab: VUBEL_SHEET_TAB || 'Trang tính1' };
  }
  try {
    const acc = await vubelFetch('/account', 'GET');
    if (acc.ok && acc.json?.data?.sheet?.sheetId) {
      return {
        sheetId: String(acc.json.data.sheet.sheetId).trim(),
        sheetTab: String(acc.json.data.sheet.sheetTab || 'Trang tính1').trim(),
      };
    }
  } catch {}
  return { sheetId: '', sheetTab: 'Trang tính1' };
}

function formatVnDateTime(ts = Date.now()) {
  const d = new Date(Number(ts) || Date.now());
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${m.day}/${m.month}/${m.year} ${m.hour}:${m.minute}:${m.second}`;
}

async function syncDoneToGoogleSheet(item = {}) {
  const d = item?.data || item || {};
  const username = String(d.username || '').trim();
  const phone = String(d.phone || '').trim();
  const password = String(d.password || '').trim();
  const accountLine = String(d.accountLine || '').trim();
  if (!username && !phone && !accountLine) return { saved: false, reason: 'empty_account' };
  const isDone = Boolean(item.sentUser && item.sentPass);
  const statusVal = isDone ? 'DONE' : '';
  const doneTimeStr = isDone ? String(item.doneTimeStr || formatVnDateTime(item.doneAt || Date.now())).trim() : '';
  const machineStr = formatMachineLabel(item);

  const { sheetId, sheetTab } = await resolveTargetGoogleSheet();
  if (!sheetId) return { saved: false, reason: 'no_sheet' };

  const webhookUrl = getSheetWebhookUrl();
  if (webhookUrl) {
    try {
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_done',
          sheetId,
          sheetTab,
          columnIndex: 4,
          columnLetter: 'E',
          value: statusVal,
          timeColumnIndex: 5,
          timeColumnLetter: 'F',
          timeValue: doneTimeStr,
          machineColumnIndex: 6,
          machineColumnLetter: 'G',
          machineValue: machineStr,
          phone,
          username,
          password,
          accountLine,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) {
        return { saved: false, reason: 'webhook_error', msg: j.msg || j.error || `Webhook HTTP ${r.status}` };
      }
      return { saved: true, via: 'webhook', column: 'E:G', row: j.row || null };
    } catch (e) {
      return { saved: false, reason: 'webhook_error', msg: e.message };
    }
  }

  const sa = loadGoogleServiceAccount();
  if (sa) {
    try {
      const token = await getGoogleSheetsToken(sa);
      const apiRoot = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
      const readRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:Z`)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
      const readJson = await readRes.json().catch(() => ({}));
      if (!readRes.ok) {
        return { saved: false, reason: 'sheets_api_error', msg: readJson.error?.message || `Sheets API HTTP ${readRes.status}` };
      }
      const values = Array.isArray(readJson.values) ? readJson.values : [];
      let matchRowNum = -1;
      for (let i = 1; i < values.length; i++) {
        const colA = String(values[i]?.[0] || '');
        if (
          (accountLine && colA === accountLine) ||
          (username && colA.includes(`|${username}|`)) ||
          (phone && colA.includes(`|${phone}|`)) ||
          (phone && colA.startsWith(`${phone}|`))
        ) {
          matchRowNum = i + 1;
          break;
        }
      }
      if (matchRowNum <= 0) {
        return { saved: false, reason: 'row_not_found' };
      }
      const putRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!E${matchRowNum}:G${matchRowNum}`)}?valueInputOption=RAW`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [[statusVal, doneTimeStr, machineStr]] }),
        signal: AbortSignal.timeout(15000),
      });
      if (!putRes.ok) {
        const pj = await putRes.json().catch(() => ({}));
        return { saved: false, reason: 'sheets_api_error', msg: pj.error?.message || `Sheets PUT HTTP ${putRes.status}` };
      }
      return { saved: true, via: 'sheets_api', column: 'E:G', row: matchRowNum };
    } catch (e) {
      return { saved: false, reason: 'sheets_api_error', msg: e.message };
    }
  }
  return { saved: false, reason: 'not_configured' };
}

async function syncCancelF02ToGoogleSheet(item = {}) {
  const d = item?.data || item || {};
  const username = String(d.username || '').trim();
  const phone = String(d.phone || '').trim();
  const password = String(d.password || '').trim();
  const accountLine = String(d.accountLine || '').trim();
  if (!username && !phone && !accountLine) return { saved: false, reason: 'empty_account' };
  const cancelVal = item.cancelF02 ? String(item.cancelF02Text || 'Hủy/F02/M02').trim() : '';

  const { sheetId, sheetTab } = await resolveTargetGoogleSheet();
  if (!sheetId) return { saved: false, reason: 'no_sheet' };

  const webhookUrl = getSheetWebhookUrl();
  if (webhookUrl) {
    try {
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_cancel_f02',
          sheetId,
          sheetTab,
          columnIndex: 7,
          columnLetter: 'H',
          value: cancelVal,
          phone,
          username,
          password,
          accountLine,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) {
        return { saved: false, reason: 'webhook_error', msg: j.msg || j.error || `Webhook HTTP ${r.status}` };
      }
      return { saved: true, via: 'webhook', column: 'H', row: j.row || null };
    } catch (e) {
      return { saved: false, reason: 'webhook_error', msg: e.message };
    }
  }

  const sa = loadGoogleServiceAccount();
  if (sa) {
    try {
      const token = await getGoogleSheetsToken(sa);
      const apiRoot = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
      const readRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:Z`)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
      const readJson = await readRes.json().catch(() => ({}));
      if (!readRes.ok) {
        return { saved: false, reason: 'sheets_api_error', msg: readJson.error?.message || `Sheets API HTTP ${readRes.status}` };
      }
      const values = Array.isArray(readJson.values) ? readJson.values : [];
      let matchRowNum = -1;
      for (let i = 1; i < values.length; i++) {
        const colA = String(values[i]?.[0] || '');
        if (
          (accountLine && colA === accountLine) ||
          (username && colA.includes(`|${username}|`)) ||
          (phone && colA.includes(`|${phone}|`)) ||
          (phone && colA.startsWith(`${phone}|`))
        ) {
          matchRowNum = i + 1;
          break;
        }
      }
      if (matchRowNum <= 0) return { saved: false, reason: 'row_not_found' };
      const putRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!H${matchRowNum}`)}?valueInputOption=RAW`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [[cancelVal]] }),
        signal: AbortSignal.timeout(15000),
      });
      if (!putRes.ok) {
        const pj = await putRes.json().catch(() => ({}));
        return { saved: false, reason: 'sheets_api_error', msg: pj.error?.message || `Sheets PUT HTTP ${putRes.status}` };
      }
      return { saved: true, via: 'sheets_api', column: 'H', row: matchRowNum };
    } catch (e) {
      return { saved: false, reason: 'sheets_api_error', msg: e.message };
    }
  }
  return {
    saved: false,
    reason: 'missing_credentials',
    msg: 'Chưa cấu hình GOOGLE_SHEET_WEBHOOK_URL (Apps Script) hoặc GOOGLE_SERVICE_ACCOUNT_JSON để ghi cột H vào Google Sheet',
  };
}

function normalizeRotProxy(item) {
  const px = item.proxy || {};
  const ipObj = px.ipaddress || {};
  const meta = pandaRotateMeta.get(String(item.id)) || {};
  const rotateInterval = Number(px.rotateInterval || 0);
  const ttlSec = ipObj.ttl != null ? Number(ipObj.ttl) : null;
  const changeIpAtMs = ipObj.changeIpAt ? new Date(ipObj.changeIpAt).getTime() : null;
  const lastRotatedAt = meta.lastRotatedAt || (Number.isFinite(changeIpAtMs) ? changeIpAtMs : null);
  let nextRotateAt = meta.nextRotateAt || null;

  if (!nextRotateAt && lastRotatedAt) {
    if (rotateInterval > 0) nextRotateAt = lastRotatedAt + rotateInterval * 60 * 1000;
    else if (ttlSec && ttlSec > 0) nextRotateAt = lastRotatedAt + ttlSec * 1000;
  }

  const fixedHost = ipObj.ip && px.port ? `${ipObj.ip}:${px.port}` : '';
  const fixedProxy = ipObj.ip && px.port ? `${ipObj.ip}:${px.port}:${px.username || ''}:${px.password || ''}` : '';

  return {
    id: item.id,
    code: item.code || String(item.id),
    protocol: (item.protocol || px.protocol || 'HTTP').toUpperCase(),
    ip: meta.lastIp || ipObj.ip || '',
    prevIp: item.prevIp || ipObj.prevIp || null,
    port: px.port || null,
    username: px.username || '',
    password: px.password || '',
    location: ipObj.location || '',
    rotateInterval,
    ttlSec,
    changeIpAt: ipObj.changeIpAt || null,
    updatedAt: ipObj.updatedAt || item.updatedAt || null,
    expiredAt: item.expiredAt || null,
    statusName: item.status?.name || '',
    lastRotatedAt,
    nextRotateAt,
    fixedHost,
    fixedProxy,
    proxyString: fixedProxy || meta.lastProxyString || '',
  };
}

const server = http.createServer(async (req, res) => {
  req.socket.setNoDelay(true);
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = reqUrl.pathname;

  try {
    if (p === '/api/health') {
      const ready = Array.from(nodes.values()).every((n) => n.cookies.size > 0);
      return sendJson(res, 200, { ok: true, upstreamReady: ready, nodeCount: nodes.size });
    }

    if (p === '/api/config') {
      const auth = getAuthSession(req);
      const authed = verifyAuthCookie(req);
      if (authed) {
        await Promise.allSettled(
          Array.from(nodes.values()).map((n) => (n.lastResolvedAt ? null : n.resolveActiveDeviceId()))
        );
      }
      return sendJson(res, 200, {
        authRequired: Boolean(APP_PASSWORD),
        authenticated: authed,
        username: auth?.username || (APP_PASSWORD ? null : (APP_USER || 'Admin')),
        nodes: authed
          ? Array.from(nodes.values()).map((n) => ({
              key: n.key,
              label: n.label,
              deviceId: n.defaultDeviceId,
            }))
          : [],
      });
    }

    if (p === '/api/local-auth/login' && req.method === 'POST') {
      const clientIp = getClientIp(req);
      if (!checkRateLimit(clientIp)) {
        return sendJson(res, 429, { ok: false, msg: 'Thử sai quá nhiều lần, vui lòng đợi vài phút' });
      }
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const userOk = !APP_USER || safeEqual(username, APP_USER);
      const passOk = !APP_PASSWORD || safeEqual(password, APP_PASSWORD);

      if (userOk && passOk) {
        loginAttempts.delete(clientIp);
        const authedUser = APP_USER || username || 'Admin';
        const token = encodeURIComponent(signAuthToken(authedUser));
        const secureAttr = isHttpsRequest(req) ? '; Secure' : '';
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Set-Cookie': `cr_auth=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secureAttr}`,
        });
        res.end(JSON.stringify({ ok: true, username: authedUser }));
        return;
      }
      recordFailedLogin(clientIp);
      return sendJson(res, 401, { ok: false, msg: 'Sai tài khoản hoặc mật khẩu' });
    }

    if (p === '/api/local-auth/logout' && req.method === 'POST') {
      const secureAttr = isHttpsRequest(req) ? '; Secure' : '';
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Set-Cookie': `cr_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttr}`,
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (p === '/api/rot-proxy/list' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const q = '?sort=[{"orderBy":"createdAt","order":"desc"}]&filters={"proxy":{"ipaddress":{"categorytype":{"id":2}}}}';
      const up = await pandaFetch(`/api/v1/users/proxies${q}`);
      if (!up.ok || !up.json) {
        return sendJson(res, upstreamErrStatus(up.status), { ok: false, msg: up.json?.message || 'Không lấy được danh sách proxy xoay' });
      }
      const items = Array.isArray(up.json.data) ? up.json.data.map(normalizeRotProxy) : [];
      return sendJson(res, 200, { ok: true, items, total: up.json.total ?? items.length });
    }

    const rotateMatch = p.match(/^\/api\/rot-proxy\/([^/]+)\/rotate$/);
    if (rotateMatch && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const proxyId = decodeURIComponent(rotateMatch[1]);
      const up = await pandaFetch(`/api/v1/proxies/${encodeURIComponent(proxyId)}/rotate`);
      const data = up.json || {};
      const now = Date.now();
      const rem = Number(data.timeRemaining ?? data.time_remaining ?? data.ttl ?? 0);
      const prevMeta = pandaRotateMeta.get(proxyId) || {};

      if (data.status === 'success') {
        const nextAt = rem > 0 ? now + rem * 1000 : prevMeta.nextRotateAt || null;
        pandaRotateMeta.set(proxyId, {
          lastRotatedAt: now,
          nextRotateAt: nextAt,
          lastIp: data.ip || prevMeta.lastIp || null,
          lastProxyString: data.proxy || prevMeta.lastProxyString || null,
        });
        return sendJson(res, 200, {
          ok: true,
          status: 'success',
          ip: data.ip || '',
          proxy: data.proxy || '',
          lastRotatedAt: now,
          nextRotateAt: nextAt,
          timeRemaining: rem > 0 ? rem : 0,
        });
      }

      if (data.status === 'too_soon' || rem > 0) {
        const nextAt = rem > 0 ? now + rem * 1000 : prevMeta.nextRotateAt || null;
        pandaRotateMeta.set(proxyId, { ...prevMeta, nextRotateAt: nextAt });
        return sendJson(res, 200, {
          ok: false,
          status: 'too_soon',
          timeRemaining: rem,
          nextRotateAt: nextAt,
          msg: data.message || `Chưa tới lượt xoay tiếp theo (còn ${rem}s)`,
        });
      }

      return sendJson(res, up.ok ? 200 : upstreamErrStatus(up.status), {
        ok: false,
        status: data.status || 'error',
        msg: data.message || data.errors?.msg || `Xoay proxy thất bại (${up.status})`,
      });
    }

    if (p === '/api/reg-acc/account' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const up = await vubelFetch('/account', 'GET');
      const d = up.json?.data || {};
      if (!up.ok || !up.json?.ok) {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          msg: maskBrandText(up.json?.message || up.json?.error || `Không lấy được thông tin tài khoản tạo acc (${up.status})`),
        });
      }
      const liveActiveJob = await getLiveActiveRegJob();
      const smsObj = d.sms || {};
      const smsConfigured = [];
      for (const [k, v] of Object.entries(smsObj)) {
        if (typeof v === 'string' && v.trim() && !k.endsWith('Mode') && !k.endsWith('Country') && !k.endsWith('Service')) {
          smsConfigured.push(VUBEL_SMS_KEY_MAP[k] || k);
        }
      }
      const st = ensureRegSettings();
      const upstreamNganmiu = typeof smsObj.nganmiu === 'string' ? smsObj.nganmiu.trim() : '';
      if (upstreamNganmiu) {
        if (!st.nganmiuKeys[0] && !st.nganmiuKeys[1]) {
          st.nganmiuKeys[0] = upstreamNganmiu;
          st.nganmiuActiveIdx = 0;
          st.nganmiuKey = upstreamNganmiu;
        } else {
          const matchIdx = st.nganmiuKeys.findIndex((k) => k === upstreamNganmiu);
          if (matchIdx >= 0) {
            st.nganmiuActiveIdx = matchIdx;
            st.nganmiuKey = upstreamNganmiu;
          }
        }
      }
      const rot = getNganmiuRotationState();
      return sendJson(res, 200, {
        ok: true,
        credits: Number(d.credits ?? 0),
        regToday: Number(d.stats?.regToday ?? 0),
        regMonth: Number(d.stats?.regMonth ?? 0),
        smsConfigured,
        ...rot,
        upstreamNganmiuKey: upstreamNganmiu,
        backSo: d.settings?.backSo ?? true,
        hasProxy: Boolean(d.proxy && (d.proxy[d.proxy.activeType] || d.proxy.proxy || d.proxy.socks5)),
        proxyType: d.proxy?.activeType || '',
        sheetConnected: Boolean(d.sheet?.connected),
        sheetId: d.sheet?.sheetId || '',
        sheetTab: d.sheet?.sheetTab || '',
        sheetUrl: d.sheet?.sheetId
          ? (extractSheetId(VUBEL_SHEET_URL) === d.sheet.sheetId
              ? VUBEL_SHEET_URL
              : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(d.sheet.sheetId)}/edit?gid=0#gid=0`)
          : (VUBEL_SHEET_URL || ''),
        historyBySlot: regStore.historyBySlot,
        selectedBySlot: regStore.selectedBySlot,
        activeJob: liveActiveJob,
      });
    }

    if (p === '/api/app-settings' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const st = regStore.settings || { addressText: '', vouchersBySlot: {} };
      const fallbackVoucher = Object.values(st.vouchersBySlot || {}).find((v) => String(v || '').trim()) || '';
      return sendJson(res, 200, {
        ok: true,
        addressText: String(st.addressText || ''),
        vouchersBySlot: st.vouchersBySlot || {},
        globalVoucher: String(st.globalVoucher ?? fallbackVoucher ?? ''),
        sheetWebhookUrl: String(st.sheetWebhookUrl || ''),
      });
    }

    if (p === '/api/app-settings' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      if (!regStore.settings || typeof regStore.settings !== 'object') {
        regStore.settings = { addressText: '', vouchersBySlot: {} };
      }
      if (!regStore.settings.vouchersBySlot || typeof regStore.settings.vouchersBySlot !== 'object') {
        regStore.settings.vouchersBySlot = {};
      }
      if ('addressText' in body) {
        regStore.settings.addressText = String(body.addressText || '').slice(0, 20000);
      }
      if ('globalVoucher' in body) {
        regStore.settings.globalVoucher = String(body.globalVoucher || '').slice(0, 2000);
      }
      if ('sheetWebhookUrl' in body) {
        regStore.settings.sheetWebhookUrl = String(body.sheetWebhookUrl || '').trim().slice(0, 1000);
      }
      if (body.voucherSlotKey && ('voucherValue' in body)) {
        const sk = String(body.voucherSlotKey).trim().slice(0, 32);
        if (sk) {
          const val = String(body.voucherValue || '').slice(0, 2000);
          if (val) regStore.settings.vouchersBySlot[sk] = val;
          else delete regStore.settings.vouchersBySlot[sk];
        }
      }
      persistRegStore();
      return sendJson(res, 200, {
        ok: true,
        addressText: regStore.settings.addressText || '',
        vouchersBySlot: regStore.settings.vouchersBySlot || {},
        globalVoucher: String(regStore.settings.globalVoucher || ''),
        sheetWebhookUrl: String(regStore.settings.sheetWebhookUrl || ''),
      });
    }

    if (p === '/api/reg-acc/history' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const liveActiveJob = await getLiveActiveRegJob();
      return sendJson(res, 200, {
        ok: true,
        historyBySlot: regStore.historyBySlot,
        selectedBySlot: regStore.selectedBySlot,
        activeJob: liveActiveJob,
      });
    }

    if (p === '/api/reg-acc/sync' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      mergeRegHistoryFromClient(body.historyBySlot, body.selectedBySlot);
      return sendJson(res, 200, {
        ok: true,
        historyBySlot: regStore.historyBySlot,
        selectedBySlot: regStore.selectedBySlot,
      });
    }

    if (p === '/api/reg-acc/select' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const slotKey = String(body.slotKey || '').trim();
      const id = String(body.id || '').trim();
      if (!slotKey || !id) return sendJson(res, 400, { ok: false, msg: 'Thiếu slotKey hoặc id' });
      const found = findRegItemAnywhere(slotKey, id);
      if (!found) return sendJson(res, 404, { ok: false, msg: 'Không tìm thấy tài khoản' });
      regStore.selectedBySlot[slotKey] = id;
      persistRegStore();
      return sendJson(res, 200, { ok: true, item: found });
    }

    if (p === '/api/reg-acc/mark-sent' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const slotKey = String(body.slotKey || Array.from(nodes.keys())[0] || 'pool').trim();
      const id = String(body.id || '').trim();
      const field = String(body.field || '').trim();
      if (!id || !['username', 'password', 'phone', 'spc_st', 'other', 'done', 'undone', 'cancel_f02', 'uncancel_f02'].includes(field)) {
        return sendJson(res, 400, { ok: false, msg: 'Tham số không hợp lệ' });
      }
      let found = findRegItemAnywhere(slotKey, id);
      if (!found) return sendJson(res, 404, { ok: false, msg: 'Không tìm thấy tài khoản' });
      const wasDone = Boolean(found.sentUser && found.sentPass);
      if (field === 'username') found.sentUser = true;
      if (field === 'password') found.sentPass = true;
      if (field === 'done') {
        found.sentUser = true;
        found.sentPass = true;
      }
      if (field === 'undone') {
        found.sentUser = false;
        found.sentPass = false;
        delete found.doneAt;
        delete found.doneTimeStr;
      }
      if (field === 'cancel_f02') {
        found.cancelF02 = true;
        found.cancelF02Text = 'Hủy/F02/M02';
      }
      if (field === 'uncancel_f02') {
        found.cancelF02 = false;
        delete found.cancelF02Text;
      }
      if (found.sentUser && found.sentPass) {
        if (!found.doneAt) found.doneAt = Number(body.doneAt) || Date.now();
        if (!found.doneTimeStr) found.doneTimeStr = formatVnDateTime(found.doneAt);
      }
      const devInfo = sanitizeDeviceInfo(body.deviceInfo);
      if (devInfo) found.deviceInfo = devInfo;
      found.updatedAt = Date.now();
      persistRegStore();
      let sheetDone = null;
      if (
        field === 'done' ||
        field === 'undone' ||
        (!wasDone && found.sentUser && found.sentPass) ||
        devInfo
      ) {
        sheetDone = await syncDoneToGoogleSheet(found).catch(() => null);
      }
      let sheetCancel = null;
      if (field === 'cancel_f02' || field === 'uncancel_f02') {
        sheetCancel = await syncCancelF02ToGoogleSheet(found).catch(() => null);
      }
      return sendJson(res, 200, { ok: true, item: found, sheetDone, sheetCancel });
    }

    if (p === '/api/reg-acc/sync-to-sheet' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const { sheetId, sheetTab } = await resolveTargetGoogleSheet();
      if (!sheetId) return sendJson(res, 400, { ok: false, msg: 'Chưa có Google Sheet để đồng bộ' });

      const byUserMap = new Map();
      const extraItems = [];
      for (const list of Object.values(regStore.historyBySlot || {})) {
        if (!Array.isArray(list)) continue;
        for (const it of list) {
          if (!it?.data) continue;
          const u = String(it.data.username || '').trim().toLowerCase();
          if (!u) {
            extraItems.push(it);
            continue;
          }
          const prev = byUserMap.get(u);
          if (!prev) {
            byUserMap.set(u, { ...it });
          } else {
            byUserMap.set(u, {
              ...prev,
              ...it,
              sentUser: Boolean(prev.sentUser || it.sentUser),
              sentPass: Boolean(prev.sentPass || it.sentPass),
              cancelF02: Boolean(prev.cancelF02 || it.cancelF02),
              cancelF02Text: it.cancelF02Text || prev.cancelF02Text || '',
              doneAt: Number(prev.doneAt || it.doneAt) || undefined,
              doneTimeStr: it.doneTimeStr || prev.doneTimeStr || '',
              deviceInfo: it.deviceInfo || prev.deviceInfo || null,
            });
          }
        }
      }
      const allItems = [...byUserMap.values(), ...extraItems];

      const webhookUrl = getSheetWebhookUrl();
      if (webhookUrl) {
        try {
          const itemsPayload = allItems.map((it) => {
            const done = Boolean(it.sentUser && it.sentPass);
            const doneTimeStr = done ? String(it.doneTimeStr || formatVnDateTime(it.doneAt || it.updatedAt || Date.now())).trim() : '';
            const machineStr = formatMachineLabel(it);
            return {
              username: String(it.data?.username || '').trim(),
              phone: String(it.data?.phone || '').trim(),
              accountLine: String(it.data?.accountLine || '').trim(),
              status: done ? 'DONE' : '',
              doneTimeStr,
              machineStr,
              cancelF02Str: it.cancelF02 ? String(it.cancelF02Text || 'Hủy/F02/M02').trim() : '',
            };
          });
          const r = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'sync_done_batch', sheetId, sheetTab, items: itemsPayload }),
            signal: AbortSignal.timeout(25000),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.ok === false) {
            return sendJson(res, 400, { ok: false, msg: j.msg || j.error || `Webhook HTTP ${r.status}` });
          }
          return sendJson(res, 200, { ok: true, updated: j.updated ?? itemsPayload.length, msg: `Đã đồng bộ ${j.updated ?? itemsPayload.length} dòng (cột E, F, G, H) tới Sheet (${sheetTab})` });
        } catch (e) {
          return sendJson(res, 400, { ok: false, msg: e.message || 'Lỗi gửi Webhook Google Sheet' });
        }
      }

      const sa = loadGoogleServiceAccount();
      if (!sa) {
        return sendJson(res, 400, {
          ok: false,
          needsWebhook: true,
          msg: 'Chưa cấu hình Google Sheet Webhook (Apps Script) trong Setting hoặc GOOGLE_SERVICE_ACCOUNT_JSON để ghi cột E, F, G lên Sheet.',
        });
      }

      try {
        const token = await getGoogleSheetsToken(sa);
        const apiRoot = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
        const readRes = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:Z`)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15000),
        });
        const readJson = await readRes.json().catch(() => ({}));
        if (!readRes.ok) {
          return sendJson(res, 400, { ok: false, msg: readJson.error?.message || `Sheets API HTTP ${readRes.status}` });
        }
        const values = Array.isArray(readJson.values) ? readJson.values : [];
        const byUser = new Map();
        const byPhone = new Map();
        const byLine = new Map();
        for (const it of allItems) {
          const u = String(it.data?.username || '').trim().toLowerCase();
          const ph = String(it.data?.phone || '').trim();
          const ln = String(it.data?.accountLine || '').trim();
          if (u) byUser.set(u, it);
          if (ph) byPhone.set(ph, it);
          if (ln) byLine.set(ln, it);
        }

        const dataUpdates = [];
        for (let i = 1; i < values.length; i++) {
          const row = values[i] || [];
          const colA = String(row[0] || '').trim();
          if (!colA) continue;
          let matched = byLine.get(colA) || null;
          if (!matched && colA.includes('|')) {
            const parts = colA.split('|');
            const u = String(parts.length >= 4 ? parts[1] : parts[0]).trim().toLowerCase();
            const ph = String(parts.length >= 4 ? parts[2] : (parts[2] || '')).trim();
            matched = (u && byUser.get(u)) || (ph && byPhone.get(ph)) || null;
          } else if (!matched) {
            matched = byUser.get(colA.toLowerCase()) || null;
          }
          if (!matched) continue;
          const done = Boolean(matched.sentUser && matched.sentPass);
          const nextE = done ? 'DONE' : '';
          const nextF = done ? String(matched.doneTimeStr || formatVnDateTime(matched.doneAt || matched.updatedAt || Date.now())).trim() : '';
          const nextG = formatMachineLabel(matched);
          const nextH = matched.cancelF02 ? String(matched.cancelF02Text || 'Hủy/F02/M02').trim() : '';
          const curE = String(row[4] || '').trim();
          const curF = String(row[5] || '').trim();
          const curG = String(row[6] || '').trim();
          const curH = String(row[7] || '').trim();
          if (curE !== nextE || curF !== nextF || (nextG && curG !== nextG) || curH !== nextH) {
            dataUpdates.push({
              range: `${sheetTab}!E${i + 1}:H${i + 1}`,
              values: [[nextE, nextF, nextG || curG, nextH]],
            });
          }
        }

        if (dataUpdates.length) {
          const batchRes = await fetch(`${apiRoot}/values:batchUpdate`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ valueInputOption: 'RAW', data: dataUpdates }),
            signal: AbortSignal.timeout(20000),
          });
          const bj = await batchRes.json().catch(() => ({}));
          if (!batchRes.ok) {
            return sendJson(res, 400, { ok: false, msg: bj.error?.message || `Sheets batchUpdate HTTP ${batchRes.status}` });
          }
        }
        return sendJson(res, 200, {
          ok: true,
          updated: dataUpdates.length,
          msg: dataUpdates.length
            ? `Đã đồng bộ ${dataUpdates.length} dòng (cột E, F & G) lên Sheet (${sheetTab})`
            : `Dữ liệu cột E, F & G trên Sheet (${sheetTab}) đã khớp`,
        });
      } catch (e) {
        return sendJson(res, 400, { ok: false, msg: e.message || 'Lỗi đồng bộ Google Sheet' });
      }
    }

    if (p === '/api/reg-acc/import-sheet' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}

      let { sheetId, sheetTab } = await resolveTargetGoogleSheet();
      if (body.sheetUrl) sheetId = extractSheetId(body.sheetUrl) || sheetId;
      if (body.sheetTab && String(body.sheetTab).trim()) sheetTab = String(body.sheetTab).trim();
      if (!sheetId) return sendJson(res, 400, { ok: false, msg: 'Chưa có Google Sheet để đồng bộ' });

      let rows = [];
      const sa = loadGoogleServiceAccount();
      if (sa) {
        try {
          const token = await getGoogleSheetsToken(sa);
          const apiRoot = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
          const r = await fetch(`${apiRoot}/values/${encodeURIComponent(`${sheetTab}!A:Z`)}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(15000),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok && Array.isArray(j.values)) rows = j.values;
        } catch {}
      }
      if (!rows.length) {
        const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetTab)}&_ts=${Date.now()}`;
        const r = await fetch(csvUrl, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
        const csv = await r.text();
        if (!r.ok || csv.trim().startsWith('<!')) {
          return sendJson(res, 400, {
            ok: false,
            msg: `Không đọc được Sheet ${sheetId} (${sheetTab}). Hãy bật chia sẻ "Bất kỳ ai có đường liên kết đều có thể xem".`,
          });
        }
        // Parse CSV rows cleanly (handles quoted fields with commas/newlines)
        const parsed = [];
        let curRow = [], curVal = '', inQuotes = false;
        for (let i = 0; i < csv.length; i++) {
          const ch = csv[i];
          if (inQuotes) {
            if (ch === '"' && csv[i + 1] === '"') { curVal += '"'; i++; }
            else if (ch === '"') inQuotes = false;
            else curVal += ch;
          } else if (ch === '"') {
            inQuotes = true;
          } else if (ch === ',') {
            curRow.push(curVal); curVal = '';
          } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && csv[i + 1] === '\n') i++;
            curRow.push(curVal); curVal = '';
            if (curRow.some((c) => c !== '')) parsed.push(curRow);
            curRow = [];
          } else {
            curVal += ch;
          }
        }
        if (curVal !== '' || curRow.length) {
          curRow.push(curVal);
          if (curRow.some((c) => c !== '')) parsed.push(curRow);
        }
        rows = parsed;
      }

      const replaceMode = body.replace !== false;
      if (replaceMode) {
        regStore.historyBySlot = {};
        regStore.selectedBySlot = {};
      }
      const existingByUser = new Map();
      for (const list of Object.values(regStore.historyBySlot || {})) {
        if (!Array.isArray(list)) continue;
        for (const it of list) {
          const u = String(it?.data?.username || '').trim().toLowerCase();
          if (u && !existingByUser.has(u)) existingByUser.set(u, it);
        }
      }
      const slotKeys = Array.from(nodes.keys());
      if (!slotKeys.length) slotKeys.push('pool');
      let imported = 0;
      let updatedDone = 0;
      let rr = 0;
      for (let i = 1; i < rows.length; i++) {
        const cols = rows[i] || [];
        const rawInfo = String(cols[0] || '').trim();
        if (!rawInfo) continue;
        let username = '';
        let phone = '';
        let password = '';
        if (rawInfo.includes('|')) {
          const parts = rawInfo.split('|');
          if (parts.length >= 4) {
            username = String(parts[1] || '').trim();
            phone = String(parts[2] || '').trim();
            password = String(parts[3] || '').trim();
          } else {
            username = String(parts[0] || '').trim();
            password = String(parts[1] || '').trim();
            phone = String(parts[2] || '').trim();
          }
        } else if (rawInfo.includes(':')) {
          const parts = rawInfo.split(':');
          username = String(parts[0] || '').trim();
          password = String(parts[1] || '').trim();
        } else {
          username = rawInfo;
        }
        if (!username) continue;
        const colE = String(cols[4] || '').trim().toUpperCase();
        const isSheetDone = colE === 'DONE';
        const doneTimeStr = String(cols[5] || '').trim();
        const colG = String(cols[6] || '').trim();
        const colH = String(cols[7] || '').trim();
        const uKey = username.toLowerCase();
        const existing = existingByUser.get(uKey);
        if (existing) {
          if (isSheetDone && !(existing.sentUser && existing.sentPass)) {
            existing.sentUser = true;
            existing.sentPass = true;
            existing.doneAt = existing.doneAt || Date.now();
            if (doneTimeStr) existing.doneTimeStr = doneTimeStr;
            existing.updatedAt = Date.now();
            updatedDone++;
          } else if (doneTimeStr && !existing.doneTimeStr) {
            existing.doneTimeStr = doneTimeStr;
          }
          if (colG && !existing.deviceInfo) {
            existing.deviceInfo = { label: colG };
          }
          if (colH) {
            existing.cancelF02 = true;
            existing.cancelF02Text = colH;
          }
          continue;
        }
        const spcCol = String(cols[1] || '').trim();
        const spcSt = spcCol && spcCol !== 'N/A' ? spcCol : '';
        const pipeParts = rawInfo.includes('|') ? rawInfo.split('|') : [];
        const timeCreated = String(cols[2] || (pipeParts.length >= 4 ? pipeParts[pipeParts.length - 1] : '') || '').trim();
        const sk = slotKeys[rr % slotKeys.length];
        rr++;
        const added = addRegHistoryItem(sk, {
          username,
          password,
          phone,
          accountLine: rawInfo,
          spc_st: spcSt,
          timeCreated,
        }, { saved: true }, '', {});
        if (added) {
          existingByUser.set(uKey, added);
          if (isSheetDone) {
            added.sentUser = true;
            added.sentPass = true;
            added.doneAt = added.doneAt || Date.now();
          }
          if (doneTimeStr) added.doneTimeStr = doneTimeStr;
          if (colG) added.deviceInfo = { label: colG };
          if (colH) {
            added.cancelF02 = true;
            added.cancelF02Text = colH;
          }
        }
        imported++;
      }
      persistRegStore();
      const partsMsg = [];
      if (imported) partsMsg.push(`khôi phục ${imported} acc`);
      if (updatedDone) partsMsg.push(`cập nhật ${updatedDone} acc DONE`);
      return sendJson(res, 200, {
        ok: true,
        sheetId,
        sheetTab,
        imported,
        updatedDone,
        totalRows: Math.max(0, rows.length - 1),
        historyBySlot: regStore.historyBySlot,
        selectedBySlot: regStore.selectedBySlot,
        msg: partsMsg.length
          ? `Đã ${partsMsg.join(', ')} từ Sheet (${sheetTab})`
          : `Sheet (${sheetTab}) hiện có ${Math.max(0, rows.length - 1)} dòng`,
      });
    }

    if (p === '/api/reg-acc/sheet' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const payload = body.disconnect
        ? { disconnect: true }
        : {
            sheetUrl: String(body.sheetUrl || VUBEL_SHEET_URL || '').trim(),
            sheetTab: String(body.sheetTab || VUBEL_SHEET_TAB || 'pee_accounts').trim(),
          };
      const up = await vubelFetch('/account/sheet', 'POST', payload);
      const j = up.json || {};
      if (!up.ok || j.ok === false) {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          msg: maskBrandText(j.message || j.msg || j.error || `Không liên kết được Google Sheet (${up.status})`),
        });
      }
      return sendJson(res, 200, { ok: true, sheet: j.sheet || null });
    }

    if (p === '/api/reg-acc/start' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}

      const slotKey = String(body.slotKey || '').trim();
      const provider = String(body.provider || '').trim();
      if (!provider) {
        return sendJson(res, 400, { ok: false, msg: 'Vui lòng chọn cổng SMS (provider)' });
      }

      const payload = {
        provider,
        platform: body.platform === 'mobile' ? 'mobile' : 'web',
        allowBackSo: body.allowBackSo !== false,
        asyncPoll: true,
        tabId: String(body.tabId || 'tc_worker_1').slice(0, 64),
      };
      if (body.password && String(body.password).trim()) {
        payload.password = String(body.password).trim();
      }
      if (body.proxy && String(body.proxy).trim()) {
        payload.proxy = String(body.proxy).trim();
      }
      for (const optKey of [
        'bowerCountry', 'router9Country', 'router9Mode', 'nganmiuMode',
        'cmsnpaMode', 'chaycodeMode', 'sms3682Service', 'otisMode',
      ]) {
        if (body[optKey] && String(body[optKey]).trim()) {
          payload[optKey] = String(body[optKey]).trim();
        }
      }

      if (provider === 'nganmiu') {
        await beforeNganmiuRegAttempt();
      }

      const up = await vubelFetch('/shopee/reg', 'POST', payload);
      const j = up.json || {};
      if (!up.ok || j.ok === false) {
        const err = maskBrandText(j.message || j.msg || j.error || `Không khởi tạo được tạo account (${up.status})`);
        if (provider === 'nganmiu') await handleNganmiuRegFailure(err);
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          error: j.error || '',
          msg: err,
        });
      }
      let savedItem = null;
      if (j.pending && j.jobId && slotKey) {
        setActiveRegJob({
          slotKey,
          jobId: j.jobId,
          provider,
          platform: payload.platform,
          status: j.status || 'pending',
          step: j.step || '',
          logLine: maskBrandText(j.message || j.step || `Tạo Account mới (${provider} · ${payload.platform})…`),
          startedAt: Date.now(),
        });
        watchPendingRegJob(j.jobId, slotKey);
      } else if (!j.pending && j.data && slotKey) {
        clearActiveRegJob(j.jobId || '');
        savedItem = addRegHistoryItem(slotKey, j.data, j.sheet || null, j.jobId || '', { j, serverDate: up.serverDate });
      }
      return sendJson(res, 200, {
        ok: true,
        pending: Boolean(j.pending),
        jobId: j.jobId || null,
        status: j.status || null,
        data: savedItem?.data || j.data || null,
        sheet: j.sheet || null,
        item: savedItem,
        msg: maskBrandText(j.message || ''),
      });
    }

    if (p === '/api/reg-acc/auto-loop/start' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      if (!regStore.autoLoop) regStore.autoLoop = defaultAutoLoopState();
      if (body.provider) regStore.autoLoop.provider = String(body.provider).trim();
      if (body.platform) regStore.autoLoop.platform = body.platform === 'web' ? 'web' : 'mobile';
      if ('allowBackSo' in body) regStore.autoLoop.allowBackSo = body.allowBackSo !== false;
      if ('autoAddAddress' in body) regStore.autoLoop.autoAddAddress = Boolean(body.autoAddAddress);
      if ('targetCount' in body) regStore.autoLoop.targetCount = Math.max(0, Number(body.targetCount) || 0);
      if (body.providersBySlot && typeof body.providersBySlot === 'object') {
        regStore.autoLoop.providersBySlot = body.providersBySlot;
      }
      if (body.backSoBySlot && typeof body.backSoBySlot === 'object') {
        regStore.autoLoop.backSoBySlot = body.backSoBySlot;
      }
      regStore.autoLoop.sessionOkCount = 0;
      regStore.autoLoop.running = true;
      persistRegStore();
      ensureAutoRegLoopWorker();
      return sendJson(res, 200, { ok: true, autoLoop: regStore.autoLoop });
    }

    if (p === '/api/reg-acc/auto-loop/config' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      if (!regStore.autoLoop) regStore.autoLoop = defaultAutoLoopState();
      if (body.provider) regStore.autoLoop.provider = String(body.provider).trim();
      if (body.platform) regStore.autoLoop.platform = body.platform === 'web' ? 'web' : 'mobile';
      if ('allowBackSo' in body) regStore.autoLoop.allowBackSo = body.allowBackSo !== false;
      if ('autoAddAddress' in body) regStore.autoLoop.autoAddAddress = Boolean(body.autoAddAddress);
      if ('targetCount' in body) regStore.autoLoop.targetCount = Math.max(0, Number(body.targetCount) || 0);
      persistRegStore();
      return sendJson(res, 200, { ok: true, autoLoop: regStore.autoLoop });
    }

    if (p === '/api/reg-acc/auto-loop/stop' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      if (!regStore.autoLoop) regStore.autoLoop = defaultAutoLoopState();
      regStore.autoLoop.running = false;
      regStore.autoLoop.statusText = regStore.activeJob ? 'Đang dừng sau lượt hiện tại…' : '';
      persistRegStore();
      return sendJson(res, 200, { ok: true, autoLoop: regStore.autoLoop });
    }

    if (p === '/api/reg-acc/sms-key' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const st = ensureRegSettings();

      const hasArray = Array.isArray(body.nganmiuKeys);
      const key1 = hasArray
        ? String(body.nganmiuKeys[0] || '').trim()
        : ('nganmiuKey1' in body ? String(body.nganmiuKey1 || '').trim() : String(body.nganmiuKey || st.nganmiuKeys[0] || '').trim());
      const key2 = hasArray
        ? String(body.nganmiuKeys[1] || '').trim()
        : ('nganmiuKey2' in body ? String(body.nganmiuKey2 || '').trim() : String(st.nganmiuKeys[1] || '').trim());
      const vubelWebToken = String(body.vubelWebToken || '').trim();
      const vubelApiKey = 'vubelApiKey' in body ? String(body.vubelApiKey || '').trim() : undefined;

      if (!key1 && !key2 && !vubelApiKey && !vubelWebToken) {
        return sendJson(res, 400, { ok: false, msg: 'Vui lòng nhập Key Vubel hoặc ít nhất 1 Key SMS Nganmiu' });
      }
      st.nganmiuKeys = [key1, key2];
      if (body.activeIdx === 0 || body.activeIdx === 1) {
        st.nganmiuActiveIdx = body.activeIdx;
        st.nganmiuSessionCount = 0;
      }
      if (!st.nganmiuKeys[st.nganmiuActiveIdx] && st.nganmiuKeys[1 - st.nganmiuActiveIdx]) {
        st.nganmiuActiveIdx = 1 - st.nganmiuActiveIdx;
        st.nganmiuSessionCount = 0;
      }
      if (body.resetCount) st.nganmiuSessionCount = 0;
      st.nganmiuKey = st.nganmiuKeys[st.nganmiuActiveIdx] || key1 || key2 || '';
      if (vubelWebToken) st.vubelWebToken = vubelWebToken;
      if (vubelApiKey !== undefined && vubelApiKey) st.vubelApiKey = vubelApiKey;
      persistRegStore();

      if (vubelApiKey) {
        const chk = await vubelFetch('/account', 'GET');
        if (!chk.ok || !chk.json?.ok) {
          return sendJson(res, 400, {
            ok: false,
            synced: false,
            ...getNganmiuRotationState(),
            msg: maskBrandText(chk.json?.message || chk.json?.error || `Key Vubel không hợp lệ (${chk.status})`),
          });
        }
        ensureVubelSheetLinked(false).catch(() => {});
      }

      if (!st.nganmiuKey) {
        return sendJson(res, 200, {
          ok: true,
          synced: Boolean(vubelApiKey),
          needsWebToken: false,
          ...getNganmiuRotationState(),
          msg: vubelApiKey ? 'Đã lưu & xác thực Key Vubel' : 'Đã lưu cấu hình',
        });
      }

      const syncRes = await syncNganmiuKeyToVubel(st.nganmiuKey, vubelWebToken);
      const rot = getNganmiuRotationState();
      if (!syncRes.synced && syncRes.status) {
        return sendJson(res, syncRes.status === 401 || syncRes.status === 403 ? 401 : 400, {
          ok: false,
          synced: false,
          needsWebToken: Boolean(syncRes.needsWebToken),
          ...rot,
          msg: syncRes.error || 'Lỗi đồng bộ Key SMS Nganmiu',
        });
      }

      const tokWarn = syncRes.tokenCheck && syncRes.tokenCheck.valid === false
        ? ` — Cảnh báo: Key NganMiu #${rot.nganmiuActiveIdx + 1} báo "${syncRes.tokenCheck.msg || 'Token không hợp lệ'}"`
        : '';
      return sendJson(res, 200, {
        ok: true,
        synced: Boolean(syncRes.synced),
        needsWebToken: Boolean(syncRes.needsWebToken),
        tokenCheck: syncRes.tokenCheck || null,
        ...rot,
        msg: syncRes.synced
          ? `Đã lưu 2 Key Nganmiu & đồng bộ Key #${rot.nganmiuActiveIdx + 1} lên hệ thống${tokWarn}`
          : 'Đã lưu 2 Key Nganmiu (cần VUBEL_WEB_TOKEN để đồng bộ lên dodanhvu.net)',
      });
    }

    if (p === '/api/reg-acc/auto-loop/status' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      return sendJson(res, 200, {
        ok: true,
        autoLoop: regStore.autoLoop || defaultAutoLoopState(),
        activeJob: regStore.activeJob || null,
        historyBySlot: regStore.historyBySlot,
        selectedBySlot: regStore.selectedBySlot,
        ...getNganmiuRotationState(),
      });
    }

    if (p === '/api/reg-acc/status' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const jobId = String(reqUrl.searchParams.get('jobId') || '').trim();
      const slotKey = String(reqUrl.searchParams.get('slotKey') || '').trim();
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(jobId)) {
        return sendJson(res, 400, { ok: false, msg: 'jobId không hợp lệ' });
      }
      const up = await vubelFetch(`/shopee/reg/status?jobId=${encodeURIComponent(jobId)}`, 'GET');
      const j = up.json || {};
      if (!up.ok && !j.pending) {
        clearActiveRegJob(jobId);
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          pending: false,
          error: j.error || '',
          msg: maskBrandText(j.message || j.msg || j.error || `Lỗi kiểm tra tiến trình (${up.status})`),
        });
      }
      let savedItem = null;
      if (j.pending && regStore.activeJob?.jobId === jobId) {
        regStore.activeJob.status = j.status || regStore.activeJob.status;
        regStore.activeJob.step = j.step || regStore.activeJob.step;
        const msg = maskBrandText(j.message || j.step || j.status || '');
        if (msg) regStore.activeJob.logLine = msg;
      }
      if (!j.pending) {
        clearActiveRegJob(jobId);
        if (j.ok && j.data && slotKey) {
          savedItem = addRegHistoryItem(slotKey, j.data, j.sheet || null, jobId, { j, serverDate: up.serverDate });
        }
      }
      return sendJson(res, 200, {
        ok: Boolean(j.ok),
        pending: Boolean(j.pending),
        jobId: j.jobId || jobId,
        status: j.status || '',
        step: j.step || '',
        message: maskBrandText(j.message || ''),
        error: j.error || '',
        msg: maskBrandText(j.message || j.msg || j.error || ''),
        data: savedItem?.data || j.data || null,
        sheet: j.sheet || null,
        item: savedItem,
      });
    }

    if (p === '/api/reg-acc/login' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}

      const slotKey = String(body.slotKey || '').trim();
      const payload = {};
      if (body.input && String(body.input).trim()) {
        payload.input = String(body.input).trim();
      } else {
        if (body.phone && String(body.phone).trim()) payload.phone = String(body.phone).trim();
        else if (body.username && String(body.username).trim()) payload.username = String(body.username).trim();
        else if (body.email && String(body.email).trim()) payload.email = String(body.email).trim();
        if (body.password) payload.password = String(body.password);
        if (body.spc_f && String(body.spc_f).trim()) payload.spc_f = String(body.spc_f).trim();
      }
      if (!payload.input && !(payload.phone || payload.username || payload.email)) {
        return sendJson(res, 400, { ok: false, msg: 'Thiếu SĐT/Username hoặc chuỗi input để lấy SPC_ST' });
      }
      if (body.proxy && String(body.proxy).trim()) {
        payload.proxy = String(body.proxy).trim();
      }

      const up = await vubelFetch('/shopee/login', 'POST', payload);
      const j = up.json || {};
      if (!up.ok || (j.ok === false && !j.need_verify)) {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          error: j.error || '',
          msg: maskBrandText(j.message || j.msg || j.error || `Đăng nhập lấy SPC_ST thất bại (${up.status})`),
        });
      }
      if (j.need_verify || j.status === 'verification_required') {
        return sendJson(res, 200, {
          ok: true,
          need_verify: true,
          sessionId: j.sessionId || j.data?.sessionId || '',
          status: j.status || 'verification_required',
          methods: j.methods || j.data?.methods || ['device', 'email', 'qr'],
          msg: maskBrandText(j.message || 'Cần xác minh đăng nhập (IVS)'),
        });
      }
      const itemId = String(body.itemId || '').trim() || null;
      let savedRec = null;
      if (j.data && slotKey) savedRec = mergeRegLoginData(slotKey, j.data, itemId);
      let sheetSync = null;
      if (j.data?.spc_st) {
        const dRec = savedRec?.data || {};
        sheetSync = await syncSpcStToGoogleSheet({
          phone: dRec.phone || j.data.account?.phone || body.phone || '',
          username: dRec.username || j.data.account?.username || body.username || '',
          password: dRec.password || body.password || '',
          accountLine: dRec.accountLine || '',
          timeCreated: dRec.timeCreated || '',
          spc_st: j.data.spc_st,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        need_verify: false,
        data: j.data || null,
        sheetSync,
        msg: maskBrandText(j.message || ''),
      });
    }

    if (p === '/api/reg-acc/save-sheet-spc-st' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const spcSt = String(body.spc_st || '').trim();
      if (!spcSt) return sendJson(res, 400, { ok: false, msg: 'Thiếu spc_st' });
      const sheetSync = await syncSpcStToGoogleSheet({
        phone: body.phone || '',
        username: body.username || '',
        password: body.password || '',
        accountLine: body.accountLine || '',
        timeCreated: body.timeCreated || '',
        spc_st: spcSt,
      });
      return sendJson(res, 200, { ok: Boolean(sheetSync?.saved), sheetSync });
    }

    if (p === '/api/reg-acc/login-select' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const sessionId = String(body.sessionId || '').trim();
      const method = body.method || 'device';
      if (!sessionId) return sendJson(res, 400, { ok: false, msg: 'Thiếu sessionId' });
      const payload = { sessionId, method };
      if (body.forceResend) payload.forceResend = true;
      if (body.proxy && String(body.proxy).trim()) payload.proxy = String(body.proxy).trim();

      const up = await vubelFetch('/shopee/login/select', 'POST', payload);
      const j = up.json || {};
      if (!up.ok || j.ok === false) {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          msg: maskBrandText(j.message || j.msg || j.error || `Không kích hoạt được xác minh (${up.status})`),
        });
      }
      return sendJson(res, 200, {
        ok: true,
        data: j.data || null,
        msg: maskBrandText(j.data?.message || j.message || ''),
      });
    }

    if (p === '/api/reg-acc/login-status' && req.method === 'GET') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const sessionId = String(reqUrl.searchParams.get('sessionId') || '').trim();
      const slotKey = String(reqUrl.searchParams.get('slotKey') || '').trim();
      const itemId = String(reqUrl.searchParams.get('itemId') || '').trim() || null;
      if (!sessionId) return sendJson(res, 400, { ok: false, msg: 'Thiếu sessionId' });
      const up = await vubelFetch(`/shopee/login/status?sessionId=${encodeURIComponent(sessionId)}`, 'GET');
      const j = up.json || {};
      if (!up.ok && j.status !== 'pending') {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          msg: maskBrandText(j.message || j.msg || j.error || `Lỗi kiểm tra xác minh (${up.status})`),
        });
      }
      let savedRec = null;
      if (j.status === 'success' && j.data && slotKey) savedRec = mergeRegLoginData(slotKey, j.data, itemId);
      let sheetSync = null;
      if (j.status === 'success' && j.data?.spc_st) {
        const dRec = savedRec?.data || {};
        sheetSync = await syncSpcStToGoogleSheet({
          phone: dRec.phone || j.data.account?.phone || '',
          username: dRec.username || j.data.account?.username || '',
          password: dRec.password || '',
          accountLine: dRec.accountLine || '',
          timeCreated: dRec.timeCreated || '',
          spc_st: j.data.spc_st,
        });
      }
      return sendJson(res, 200, {
        ok: Boolean(j.ok),
        status: j.status || '',
        data: j.data || null,
        sheetSync,
        msg: maskBrandText(j.message || j.data?.message || ''),
      });
    }

    if (p === '/api/reg-acc/device-enable' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const payload = buildShopeeAuthPayload(body);
      if (!payload.cookie_vubel && !payload.spc_st && !payload.input && !(payload.phone || payload.username || payload.email)) {
        return sendJson(res, 400, { ok: false, msg: 'Chưa có Cookie (SPC_ST / cookie_vubel) hoặc tài khoản để bật xác minh' });
      }
      const up = await vubelFetch('/shopee/device/pending', 'POST', {
        ...payload,
        only_enable: true,
        action: 'enable',
      });
      const j = up.json || {};
      if (!up.ok || j.ok === false) {
        return sendJson(res, upstreamErrStatus(up.status), {
          ok: false,
          error: j.error || '',
          msg: maskBrandText(j.message || j.msg || j.error || `Không thể bật xác minh bằng mật khẩu điện tử (${up.status})`),
        });
      }
      return sendJson(res, 200, {
        ok: true,
        account: j.data?.account || '',
        deviceName: j.data?.deviceName || '',
        data: j.data || null,
        msg: maskBrandText(j.data?.message || j.message || 'Đã bật xác minh bằng mật khẩu điện tử'),
      });
    }

    if (p === '/api/reg-acc/device-approve' && req.method === 'POST') {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const raw = await readRequestBody(req);
      let body = {};
      try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch {}
      const payload = buildShopeeAuthPayload(body);
      if (!payload.cookie_vubel && !payload.spc_st && !payload.input && !(payload.phone || payload.username || payload.email)) {
        return sendJson(res, 400, { ok: false, msg: 'Chưa có Cookie (SPC_ST / cookie_vubel) hoặc tài khoản để phê duyệt đăng nhập' });
      }
      const up = await vubelFetch('/verify/device', 'POST', {
        ...payload,
        decision: 'approve',
        action: 'approve',
      });
      const j = up.json || {};
      if (up.ok && j.ok !== false) {
        return sendJson(res, 200, {
          ok: true,
          account: j.data?.account || '',
          total: Number(j.data?.total ?? 0),
          success: Number(j.data?.success ?? 0),
          failed: Number(j.data?.failed ?? 0),
          results: Array.isArray(j.data?.results) ? j.data.results : [],
          msg: maskBrandText(j.data?.message || j.message || ''),
        });
      }
      // Fallback to two-step /shopee/device/pending + /shopee/device/approve if /verify/device is unavailable
      if (up.status === 404 || up.status === 405) {
        const pUp = await vubelFetch('/shopee/device/pending', 'POST', payload);
        const pj = pUp.json || {};
        if (!pUp.ok || pj.ok === false) {
          return sendJson(res, upstreamErrStatus(pUp.status), {
            ok: false,
            msg: maskBrandText(pj.message || pj.msg || pj.error || `Không kiểm tra được yêu cầu đăng nhập (${pUp.status})`),
          });
        }
        const devices = Array.isArray(pj.data?.devices) ? pj.data.devices : [];
        let success = 0;
        let failed = 0;
        const results = [];
        for (const dev of devices) {
          const tok = dev?.token || dev?.sessionId;
          if (!tok) continue;
          const apPayload = { ...payload, token: tok, decision: 'approve' };
          if (dev.dfp) { apPayload.dfp = dev.dfp; apPayload.fingerprint = dev.dfp; }
          const aUp = await vubelFetch('/shopee/device/approve', 'POST', apPayload);
          if (aUp.ok && aUp.json?.ok !== false) {
            success += 1;
            results.push({ token: tok, status: 'approved', deviceName: dev.deviceName || '' });
          } else {
            failed += 1;
            results.push({ token: tok, status: 'failed', deviceName: dev.deviceName || '' });
          }
        }
        return sendJson(res, 200, {
          ok: true,
          account: pj.data?.account || '',
          total: devices.length,
          success,
          failed,
          results,
          msg: maskBrandText(pj.data?.message || ''),
        });
      }
      return sendJson(res, upstreamErrStatus(up.status), {
        ok: false,
        error: j.error || '',
        msg: maskBrandText(j.message || j.msg || j.error || `Phê duyệt đăng nhập thất bại (${up.status})`),
      });
    }

    // Namespaced per-node HTTP & SignalR proxy
    const apiNodeMatch = p.match(/^\/(?:api\/nodes|rt)\/([^/]+)\//);
    if (apiNodeMatch) {
      if (!verifyAuthCookie(req)) return sendJson(res, 401, { ok: false, msg: 'Unauthorized' });
      const node = nodes.get(apiNodeMatch[1]);
      if (!node) return sendJson(res, 404, { ok: false, msg: 'Unknown node' });

      if (p === `/api/nodes/${node.key}/restore-watch` && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, watch: regStore.restoreWatchBySlot?.[node.key] || null });
      }
      if (p === `/api/nodes/${node.key}/restore-watch/ack` && req.method === 'POST') {
        const cur = regStore.restoreWatchBySlot?.[node.key];
        if (cur) {
          cur.acknowledged = true;
          cur.status = 'idle';
          persistRegStore();
        }
        return sendJson(res, 200, { ok: true, watch: cur || null });
      }

      if (p === `/rt/${node.key}/hub` && req.method === 'GET' && (req.headers.accept || '').includes('text/event-stream')) {
        await node.ensureLoggedIn(false);
        return handleSseProxy(node, req, res, reqUrl);
      }
      return await handleNodeProxy(node, req, res, reqUrl);
    }

    serveStatic(req, res, p);
  } catch (err) {
    console.error('[http error]', p, err.message);
    if (!res.headersSent) {
      sendJson(res, 502, { ok: false, msg: maskBrandText(err.message || 'Lỗi kết nối trung chuyển') });
    }
  }
});

// Zero-compression WebSocket relay for raw H.264 video, scrcpy control, and SignalR per node
const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: 16 * 1024 * 1024,
});

server.on('upgrade', async (req, socket, head) => {
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 10000);

  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = reqUrl.pathname;
  const m = p.match(/^\/(?:ws|rt)\/([^/]+)\//);
  const node = m ? nodes.get(m[1]) : null;
  const allowed = Boolean(
    node &&
      (p.startsWith(`/ws/${node.key}/v/`) ||
        p.startsWith(`/ws/${node.key}/c/`) ||
        p.startsWith(`/rt/${node.key}/hub`))
  );

  if (!allowed || !verifyAuthCookie(req)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  try {
    await node.ensureLoggedIn(false);
  } catch {
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    bridgeWebSocket(node, clientWs, mapNodeUpstreamPath(node.key, reqUrl.pathname) + reqUrl.search);
  });
});

function bridgeWebSocket(node, clientWs, pathWithQuery) {
  const upstreamUrl = `${node.wsBase}${pathWithQuery}`;
  const pendingToUpstream = [];
  let closed = false;
  let upAlive = true;
  let clientAlive = true;

  const upWs = new WebSocket(upstreamUrl, {
    headers: {
      Cookie: node.getCookieHeader(),
      Origin: node.baseUrl,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    perMessageDeflate: false,
    handshakeTimeout: 8000,
    maxPayload: 16 * 1024 * 1024,
  });

  const cleanup = (code = 1000, reason = '') => {
    if (closed) return;
    closed = true;
    clearInterval(pingTimer);
    try { if (clientWs.readyState <= 1) clientWs.close(code, reason); } catch {}
    try { if (upWs.readyState <= 1) upWs.close(); } catch {}
  };

  const startedAt = Date.now();
  let gotFrame = false;

  upWs.on('open', () => {
    if (upWs._socket?.setNoDelay) upWs._socket.setNoDelay(true);
    if (upWs._socket?.setKeepAlive) upWs._socket.setKeepAlive(true, 10000);
    while (pendingToUpstream.length > 0 && upWs.readyState === WebSocket.OPEN) {
      const item = pendingToUpstream.shift();
      upWs.send(item.data, { binary: item.isBinary });
    }
  });

  upWs.on('message', (data, isBinary) => {
    gotFrame = true;
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data, { binary: isBinary });
    }
  });

  upWs.on('pong', () => { upAlive = true; });
  clientWs.on('pong', () => { clientAlive = true; });

  clientWs.on('message', (data, isBinary) => {
    if (upWs.readyState === WebSocket.OPEN) {
      upWs.send(data, { binary: isBinary });
    } else if (upWs.readyState === WebSocket.CONNECTING && pendingToUpstream.length < 64) {
      pendingToUpstream.push({ data, isBinary });
    }
  });

  upWs.on('unexpected-response', async (_req, upRes) => {
    console.warn(`[ws:${node.key}] upstream rejected (${upRes.statusCode}) ${pathWithQuery}`);
    if (upRes.statusCode === 401 || upRes.statusCode === 403) {
      await node.ensureLoggedIn(true).catch(() => {});
      cleanup(4401, 'Session refreshed');
    } else {
      cleanup(1011, 'Upstream rejected');
    }
  });

  upWs.on('close', (code, reason) => {
    const ms = Date.now() - startedAt;
    if (!gotFrame || ms < 2000) {
      console.warn(`[ws:${node.key}] upstream closed early (${code}${reason?.length ? ': ' + reason.toString() : ''}, ${ms}ms, gotFrame=${gotFrame}) ${pathWithQuery}`);
    }
    const safeCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
    cleanup(safeCode);
  });
  upWs.on('error', (err) => {
    console.warn(`[ws:${node.key}] upstream error: ${err.message} (${pathWithQuery})`);
    cleanup(1011);
  });
  clientWs.on('close', (code) => {
    const ms = Date.now() - startedAt;
    if (!gotFrame && ms < 2000) {
      console.warn(`[ws:${node.key}] client closed early (${code}, ${ms}ms) ${pathWithQuery}`);
    }
    cleanup(1000);
  });
  clientWs.on('error', () => cleanup(1011));

  const pingTimer = setInterval(() => {
    if (!upAlive || !clientAlive) {
      cleanup(1001, 'Ping timeout');
      return;
    }
    upAlive = false;
    clientAlive = false;
    try { if (upWs.readyState === WebSocket.OPEN) upWs.ping(); } catch {}
    try { if (clientWs.readyState === WebSocket.OPEN) clientWs.ping(); } catch {}
  }, 15000);
}

server.listen(PORT, HOST, async () => {
  console.log(`[server] TrienChanger gateway listening on http://${HOST}:${PORT}`);
  if (APP_PASSWORD && !process.env.SESSION_SECRET && !_derivedSecretSeed) {
    console.warn('[auth] SESSION_SECRET is not set; login sessions will reset on restart.');
  }
  await Promise.allSettled([
    ...Array.from(nodes.values()).map((n) =>
      n.ensureLoggedIn(true).catch((err) => {
        console.warn(`[auth:${n.key}] Initial login failed:`, err.message);
      })
    ),
    ensureVubelSheetLinked(false),
  ]);
  if (regStore.autoLoop?.running) {
    ensureAutoRegLoopWorker();
  }
  for (const n of nodes.values()) {
    if (regStore.restoreWatchBySlot?.[n.key]?.status === 'watching') {
      watchRestoreLogsForNode(n);
    }
  }
});

function shutdown(signal) {
  console.log(`[server] Received ${signal}, shutting down...`);
  try { wss.close(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
