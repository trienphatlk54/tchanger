const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function parseAnyDate(s) {
  if (s == null || s === '') return null;
  if (typeof s === 'number' && Number.isFinite(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const txt = String(s).trim();
  if (!txt) return null;
  if (/^\d{10,15}$/.test(txt)) {
    const d = new Date(Number(txt));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  let m = txt.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const yr = m[6].length === 2 ? 2000 + Number(m[6]) : Number(m[6]);
    const d = new Date(yr, Number(m[5]) - 1, Number(m[4]), Number(m[1]), Number(m[2]), Number(m[3] || 0));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  m = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const yr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(yr, Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(txt);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dt = (s) => {
  if (!s) return '—';
  const d = parseAnyDate(s);
  if (!d) return String(s).trim() || '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
};
const mb = (b) => (b ? (b / 1048576).toFixed(1) + ' MB' : '—');
const gb = (b) => ((b || 0) / 1073741824).toFixed(2) + ' GB';

const NAMES = {
  openApp: 'Mở ứng dụng', wifi: 'Cài Wifi', rotateIp: 'Đổi IP mạng', setProxy: 'Proxy riêng',
  clearProxy: 'Gỡ proxy riêng', link: 'Mở link', change: 'Change thông tin máy',
  backup: 'Backup dữ liệu', restore: 'Khôi phục backup', identify: 'Kiểm tra máy',
  reboot: 'Khởi động lại máy', syncTime: 'Cập nhật giờ', installApk: 'Cài ứng dụng',
};
const LONG = ['change', 'backup', 'restore', 'identify', 'reboot'];
const BUSY_MSG = 'Máy đang xử lý lệnh — màn hình tự nối lại khi xong.';

const appState = {
  authRequired: false,
  authenticated: false,
  activeKey: null,
  slots: new Map(),
  acTarget: null,
  acBody: null,
  nextAccTarget: null,
  nextAccItems: [],
  rotItems: [],
  rotId: null,
  rotating: false,
  regAcc: null,
  regActive: null,
  addressText: '',
};

const REG_PROVIDERS = [
  'nganmiu', 'nvtotp', 'bossotp', 'smsbower', 'otistx', 'ironsim', 'funotp',
  'chaycode', 'dvdd', 'otp365', 'gsmotp5s', 'cmsnpa', '9router', '3682sms',
];

// ---------- Theme (dark-mode-toggle) ----------
function applyColorScheme(val) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = val || 'light dark';
  const sel = $('themeSelect');
  if (sel) sel.value = val || 'light dark';
}

(function initTheme() {
  let saved = 'light dark';
  try { saved = localStorage.getItem('color-scheme') || 'light dark'; } catch {}
  applyColorScheme(saved);

  $('themeSelect').addEventListener('change', (e) => {
    const val = e.target.value;
    try {
      if (val === 'light dark') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', val);
    } catch {}
    applyColorScheme(val);
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applyColorScheme(e.newValue || 'light dark');
  });
})();

for (const dlgId of ['acModal', 'ckModal', 'nextAccModal', 'authModal']) {
  const dlg = $(dlgId);
  if (dlg) dlg.addEventListener('close', () => { dlg.returnValue = ''; });
}
$('authModal').addEventListener('cancel', (e) => {
  if (appState.authRequired && !appState.authenticated) e.preventDefault();
});

// ---------- Toast (persistent-toast-notifications) ----------
function toast(msg, isBad = false) {
  const region = $('toastRegion');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast-item' + (isBad ? ' bad' : '');
  el.setAttribute('popover', 'manual');

  const span = document.createElement('span');
  span.textContent = msg;
  span.style.flex = '1';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn sm ghost';
  btn.textContent = '✕';
  btn.setAttribute('aria-label', 'Đóng thông báo');
  btn.addEventListener('click', () => removeToast());

  el.append(span, btn);
  region.appendChild(el);

  let timer = null;
  const removeToast = () => {
    clearTimeout(timer);
    try { if (typeof el.hidePopover === 'function') el.hidePopover(); } catch {}
    el.remove();
  };

  const scheduleHide = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (el.contains(document.activeElement)) return;
      removeToast();
    }, isBad ? 5500 : 3200);
  };

  el.addEventListener('focusout', () => setTimeout(scheduleHide, 500));
  try {
    if (typeof el.showPopover === 'function') el.showPopover();
    else el.classList.add(':popover-open');
  } catch {
    el.classList.add(':popover-open');
  }
  scheduleHide();

  if (typeof navigator.ariaNotify === 'function') {
    try { navigator.ariaNotify(msg); } catch {}
  } else {
    $('srLive').textContent = msg;
  }
}

// ---------- API & Auth ----------
async function api(url, opt = {}) {
  const res = await fetch(url, opt);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (res.status === 401 && url !== '/api/local-auth/login') {
    const isLocalAuth = Boolean(json?.localAuth || (json && json.msg === 'Unauthorized'));
    if (isLocalAuth) {
      appState.authenticated = false;
      const modal = $('authModal');
      if (modal) {
        if (!modal.open) modal.showModal();
        toast('Phiên đăng nhập đã hết hạn — vui lòng đăng nhập lại', true);
      } else {
        location.href = '/';
      }
      throw new Error('auth');
    }
    throw new Error(json?.msg || json?.error || 'HTTP 401');
  }
  if (!res.ok) throw new Error(json?.msg || json?.error || `HTTP ${res.status}`);
  if (json && json.ok === false && json.msg) throw new Error(json.msg);
  return json ?? text;
}

const post = (url, body) => api(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

window.submitLocalLogin = async (e) => {
  e.preventDefault();
  const btn = $('localLoginBtn');
  $('localAuthErr').textContent = '';
  btn.disabled = true;
  try {
    await post('/api/local-auth/login', {
      username: $('localUserInput').value.trim(),
      password: $('localPassInput').value,
    });
    $('localPassInput').value = '';
    appState.authenticated = true;
    $('authModal').close();
    await boot();
  } catch (err) {
    $('localAuthErr').textContent = err.message;
    $('localPassInput').focus();
  } finally {
    btn.disabled = false;
  }
  return false;
};

window.localLogout = async () => {
  for (const s of appState.slots.values()) s.dispose();
  try { await fetch('/api/local-auth/logout', { method: 'POST' }); } catch {}
  location.href = '/';
};

function renderQuickNav() {
  const nav = $('quickNav');
  if (!nav) return;
  nav.innerHTML = '';
  for (const [k, s] of appState.slots.entries()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn sm quick-jump ' + (appState.activeKey === k ? 'is-active' : 'soft');
    btn.textContent = `${s.label} #${s.deviceId}`;
    btn.title = `Đi tới ${s.label} (#${s.deviceId})`;
    btn.addEventListener('click', () => {
      setFocusedSlot(k);
      s.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    nav.appendChild(btn);
  }
  const rotBtn = document.createElement('button');
  rotBtn.type = 'button';
  rotBtn.className = 'btn sm soft quick-jump';
  rotBtn.textContent = 'Proxy';
  rotBtn.title = 'Đi tới bảng Proxy xoay';
  rotBtn.addEventListener('click', () => {
    $('rotCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  nav.appendChild(rotBtn);
}

function setFocusedSlot(key) {
  appState.activeKey = key;
  for (const [k, s] of appState.slots.entries()) {
    const on = k === key;
    s.root.classList.toggle('is-focused', on);
    const pill = s.el('focusTag');
    if (pill) {
      pill.textContent = on ? '⌨ Nhận phím' : 'Click để nhập';
      pill.className = 'pill ' + (on ? 'active-focus' : '');
    }
  }
  const active = appState.slots.get(key);
  if (active) {
    $('focusPill').textContent = `Nhận phím: ${active.label} (#${active.deviceId})`;
  }
  renderQuickNav();
}

window.reconnectAll = () => {
  for (const s of appState.slots.values()) s.reconnect();
};

// ---------- Per-Phone Workspace Controller ----------
class PhoneSlot {
  constructor(cfg) {
    this.key = cfg.key;
    this.label = cfg.label;
    this.deviceId = Number(cfg.deviceId);
    this.D = null;
    this.P = null;
    this.PX = null;
    this.PXOWN = false;
    this.CAT = null;
    this.isRichCatalog = false;
    this.AUTO = { running: false };
    this.BK = {};
    this.ALL_BK_LIST = [];
    this.ALL_BK_AT = 0;
    this.ALL_BK_PROMISE = null;
    this._bkReqSeq = 0;
    this.BKPAGE = 1;
    this.regState = null;
    this.regHistory = [];
    this.regSelectedId = '';
    this.BKSIZE = 5;
    this.BKQ = '';
    this.bkqT = 0;
    this.viewOn = true;
    this.starting = false;
    this.busy = false;
    this.busyCmd = 0;
    this.CKWAIT = 0;
    this.CKBK = 0;
    this.VFAIL = 0;
    this.lastDrop = 0;
    this.retryT = null;
    this.hub = null;
    this.videoLink = 'down';
    this.ctrlLink = 'down';
    this.lastPingMs = null;

    try {
      const v = +localStorage.getItem(`tc-bksize-${this.key}`);
      if ([5, 10, 20, 50].includes(v)) this.BKSIZE = v;
    } catch {}

    this.root = this.renderCard();
    this.bindEvents();
  }

  el(suffix) {
    return this.root ? this.root.querySelector(`#${this.key}-${suffix}`) : $(`${this.key}-${suffix}`);
  }

  apiBase() {
    return `/api/nodes/${this.key}`;
  }

  renderCard() {
    const k = this.key;
    const card = document.createElement('article');
    card.className = 'card phone-card';
    card.id = `${k}-card`;
    card.innerHTML = `
      <div class="phone-head">
        <h2 id="${k}-title">${esc(this.label)} · #${this.deviceId}</h2>
        <span class="pill" id="${k}-badge">—</span>
        <span class="pill" id="${k}-pingPill">Ping: —</span>
        <span class="pill" id="${k}-linkPill">Luồng: —</span>
        <span class="pill" id="${k}-focusTag">Click để nhập</span>
        <span class="sp"></span>
        <label class="small mute" style="display:inline-flex;align-items:center;gap:4px">
          ID <input id="${k}-idInp" type="text" inputmode="numeric" value="${this.deviceId}" style="width:52px;padding:3px 6px" aria-label="ID thiết bị ${esc(this.label)}">
        </label>
        <button type="button" class="btn sm soft" id="${k}-switchBtn">Mở</button>
        <button type="button" class="btn sm ghost" id="${k}-reloadBtn" title="Tải lại">↻</button>
      </div>

      <div class="phone-meta">
        <span>Model: <b id="${k}-model">—</b></span>
        <span>Serial: <b class="mono" id="${k}-serial">—</b></span>
        <span>Change: <b id="${k}-chg">—</b></span>
        <span>Hết hạn: <b id="${k}-end">—</b></span>
      </div>

      <div class="phone-restore-notice" id="${k}-restoreNotice" hidden>
        <span class="phone-restore-notice-txt" id="${k}-restoreNoticeTxt">✔ Đã khôi phục backup và cài Wifi</span>
        <button type="button" class="btn sm" id="${k}-restoreConfirmBtn">Xác nhận</button>
      </div>

      <div class="phone-body" id="${k}-phoneBody">
        <section class="screen-card" id="${k}-screenCard">
          <div class="screen-bar">
            <span id="${k}-stat" class="mono">Đang kết nối…</span>
            <span class="sp"></span>
            <button type="button" class="btn sm soft" id="${k}-zoomBtn">Phóng</button>
            <button type="button" class="btn sm soft" id="${k}-viewBtn">Tắt</button>
          </div>
          <div class="screen-stage" id="${k}-screenStage">
            <canvas class="phone-canvas" id="${k}-screen" width="496" height="1024" tabindex="0" style="display:none"></canvas>
            <div class="screen-off" id="${k}-off">Đang mở màn hình…</div>
            <div class="phone-gen-float" id="${k}-phoneGenFloat" aria-label="Tạo dữ liệu nhanh trên màn hình">
              <div class="phone-gen-head" title="Kéo để di chuyển">⋮⋮</div>
              <div class="phone-gen-acc-row">
                <button type="button" class="phone-gen-btn phone-gen-acc-btn is-empty" id="${k}-floatUserBtn" data-float-reg="username" title="Chưa có Username">User: —</button>
                <button type="button" class="phone-gen-btn phone-gen-acc-btn is-empty" id="${k}-floatPassBtn" data-float-reg="password" title="Chưa có Mật khẩu">Pass: —</button>
              </div>
              <button type="button" class="phone-gen-btn" id="${k}-floatVoucherBtn" data-float-voucher>Gửi voucher</button>
              <button type="button" class="phone-gen-btn" data-qgen="name">Tạo tên</button>
              <button type="button" class="phone-gen-btn" data-qgen="phone">Tạo SĐT</button>
              <button type="button" class="phone-gen-btn" data-send-ward="1">Gửi phường</button>
              <button type="button" class="phone-gen-btn" data-qgen="addr">Tạo địa chỉ</button>
            </div>
          </div>
          <div class="keys mobile-only-keys">
            <button type="button" data-nav="back">◀ Back</button>
            <button type="button" data-nav="home">● Home</button>
            <button type="button" data-nav="recent">▤ Đa nhiệm</button>
            <button type="button" data-nav="reconn">↻ Nối lại</button>
          </div>
        </section>

        <aside class="phone-side-send" id="${k}-sideSend" aria-label="Chức năng nhanh ${esc(this.label)}">
          <div class="phone-side-box">
            <button type="button" class="btn sm ghost" id="${k}-sideWifiBtn">Cài Wifi</button>
          </div>
          <div class="phone-side-box">
            <button type="button" class="btn sm" id="${k}-sideNextAccBtn" title="Chọn acc chưa làm mới nhất">Acc tiếp theo</button>
            <button type="button" class="btn sm soft phone-side-acc is-empty" id="${k}-sideUserBtn" data-float-reg="username" title="Chưa có Username">User: —</button>
            <button type="button" class="btn sm soft phone-side-acc is-empty" id="${k}-sidePassBtn" data-float-reg="password" title="Chưa có Mật khẩu">Pass: —</button>
            <button type="button" class="btn sm soft" id="${k}-sideVoucherBtn" data-float-voucher>Gửi voucher</button>
            <button type="button" class="btn sm soft" data-qgen="name">Tạo tên</button>
            <button type="button" class="btn sm soft" data-qgen="phone">Tạo SĐT</button>
            <button type="button" class="btn sm soft" data-send-ward="1">Gửi phường</button>
            <button type="button" class="btn sm soft" data-qgen="addr">Tạo địa chỉ</button>
          </div>
          <div class="phone-side-box" id="${k}-sideApproveBox" hidden>
            <button type="button" class="btn sm soft" id="${k}-sideApproveBtn">Login Approved</button>
          </div>
          <div class="phone-side-box" id="${k}-sideCancelF02Box">
            <button type="button" class="btn sm soft" id="${k}-sideCancelF02Btn" title="Tick Hủy/F02 cho acc hiện tại và đồng bộ lên Sheet cột H">Hủy/F02/M02</button>
          </div>
          <div class="phone-side-box phone-side-nav">
            <button type="button" class="btn sm soft" id="${k}-backBtn">◀ Back</button>
            <button type="button" class="btn sm soft" id="${k}-homeBtn">● Home</button>
            <button type="button" class="btn sm soft" id="${k}-recentBtn">▤ Đa nhiệm</button>
            <button type="button" class="btn sm soft" id="${k}-reconnBtn">↻ Nối lại</button>
          </div>
        </aside>
      </div>

      <div class="tabs" id="${k}-tabs">
          <div class="tablist" focusgroup="tablist nomemory" aria-label="Bảng điều khiển ${esc(this.label)}">
            <button type="button" id="${k}-tab-home" aria-selected="true" focusgroupstart>Tổng quan</button>
            <button type="button" id="${k}-tab-acts" aria-selected="false">Thao tác</button>
            <button type="button" id="${k}-tab-bk" aria-selected="false">Acc · Backup</button>
            <button type="button" id="${k}-tab-px" aria-selected="false">Proxy riêng</button>
            <button type="button" id="${k}-tab-log" aria-selected="false">Nhật ký</button>
          </div>
          <div class="tab-panels">
            <!-- Tab 0: Tổng quan (4 hàng tối ưu vừa chiều cao phone) -->
            <div role="tabpanel" id="${k}-panel-home" aria-labelledby="${k}-tab-home">
              <div class="tab-inner" style="gap:8px">
                <div class="q-row1">
                  <button type="button" class="btn sm ghost nowrap" id="${k}-qWifiBtn">Cài Wifi</button>
                  <button type="button" class="btn sm soft nowrap" id="${k}-qJumpCurBtn" title="Nhảy tới dòng đang chạy trên máy (có nút 🔄)">Dòng hiện tại</button>
                  <div class="input-group">
                    <input id="${k}-qTxtBox" maxlength="2000" placeholder="Gửi chữ vào máy…">
                    <button type="button" class="btn sm soft" id="${k}-qTxtBtn">Gửi chữ</button>
                  </div>
                </div>
                <div class="q-latest-log" id="${k}-qLatestLog" title="Nhật ký mới nhất">
                  <span class="mute small">Nhật ký:</span>
                  <span class="mono small" id="${k}-qLatestLogTxt">—</span>
                </div>
                <div class="q-box q-bk-box" id="${k}-qBkBox">
                  <div tabindex="0" role="region" aria-label="Danh sách backup ${esc(this.label)}" class="table-wrapper q-bk-wrap scroller">
                    <table class="bk">
                      <tbody id="${k}-qBkList"><tr><td class="mute small">Đang tải…</td></tr></tbody>
                    </table>
                  </div>
                </div>
                <div class="matched-rot-area" id="${k}-qMatchedRot">
                  <span class="small mute">Đang quét proxy trùng user…</span>
                </div>
              </div>
            </div>

            <!-- Tab 1: Thao tác -->
            <div role="tabpanel" id="${k}-panel-acts" aria-labelledby="${k}-tab-acts" hidden="until-found">
              <div class="tab-inner">
                <div class="acts">
                  <button type="button" class="btn sm soft" data-cmd="installApk" data-payload='{"set":"main"}'>Cài Shopee</button>
                  <button type="button" class="btn sm soft" data-cmd="installApk" data-payload='{"set":"spam"}'>Cài app phổ biến</button>
                  <button type="button" class="btn sm soft" data-cmd="installApk" data-payload='{"set":"tiktok"}'>Cài TikTok</button>
                  <button type="button" class="btn sm soft" data-cmd="openApp" data-payload='{"app":"shopee"}'>Mở Shopee</button>
                  <button type="button" class="btn sm soft" data-cmd="openApp" data-payload='{"app":"tiktok"}'>Mở TikTok</button>
                  <button type="button" class="btn sm soft" data-cmd="openApp" data-payload='{"app":"checkip"}'>CheckIP</button>
                  <button type="button" class="btn sm ghost" data-cmd="wifi" data-payload='{}'>Cài Wifi</button>
                  <button type="button" class="btn sm ghost" data-cmd="identify">Định danh</button>
                  <button type="button" class="btn sm ghost" data-cmd="syncTime">Cập nhật giờ</button>
                  <button type="button" class="btn sm ghost" data-cmd="reboot">Khởi động lại</button>
                </div>
                <div class="input-group">
                  <input id="${k}-linkBox" maxlength="500" placeholder="Link Shopee: https://s.shopee.vn/…">
                  <button type="button" class="btn sm soft" id="${k}-linkBtn">Mở Shopee</button>
                </div>
                <div class="input-group">
                  <input id="${k}-ttBox" maxlength="500" placeholder="Link TikTok: https://vt.tiktok.com/…">
                  <button type="button" class="btn sm soft" id="${k}-ttBtn">Mở TikTok</button>
                </div>
                <div class="input-group">
                  <input id="${k}-txtBox" maxlength="2000" placeholder="Gửi chữ vào ô đang chọn trên máy">
                  <button type="button" class="btn sm soft" id="${k}-txtBtn">Gửi chữ</button>
                </div>
              </div>
            </div>

            <!-- Tab 2: Acc & Backup -->
            <div role="tabpanel" id="${k}-panel-bk" aria-labelledby="${k}-tab-bk" hidden="until-found">
              <div class="tab-inner">
                <div class="small mute" id="${k}-quota">Đang tải…</div>
                <div class="prog"><i id="${k}-quotabar" style="width:0"></i></div>
                <div class="acts">
                  <input id="${k}-bkName" maxlength="40" placeholder="Tên acc (vd Acc1)" style="flex:1 1 130px;min-width:110px">
                  <label class="small" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
                    <input type="checkbox" id="${k}-accAuto"> Tự đặt tên
                  </label>
                  <button type="button" class="btn sm orange" id="${k}-chgBtn">Change</button>
                  <button type="button" class="btn sm green" id="${k}-bkBtn">Backup</button>
                  <button type="button" class="btn sm" id="${k}-autoBtn">⚡ AutoCreat</button>
                </div>
                <div class="acts" id="${k}-catRow">
                  <select id="${k}-chgMode" hidden aria-label="Chế độ Change">
                    <option value="deep">Chuyên sâu</option>
                    <option value="allmodel">Allmodel</option>
                  </select>
                  <select id="${k}-chgAnd" hidden aria-label="Phiên bản Android"></select>
                  <select id="${k}-chgBrand" aria-label="Hãng máy giả"></select>
                  <select id="${k}-chgModel" aria-label="Model máy giả"></select>
                  <button type="button" class="btn sm soft" id="${k}-jumpCurBtn" title="Quét các trang để nhảy tới dòng đang chạy trên máy (có nút 🔄)">Dòng hiện tại</button>
                </div>
                <div class="small" id="${k}-autoSt"></div>
                <div class="acts">
                  <input id="${k}-bkq" maxlength="40" placeholder="Tìm acc…" style="flex:1">
                  <button type="button" class="btn sm ghost" id="${k}-bkxbtn" hidden>✕</button>
                </div>
                <div tabindex="0" role="region" aria-label="Danh sách backup ${esc(this.label)}" class="table-wrapper scroller">
                  <table class="bk">
                    <thead>
                      <tr><th>Acc</th><th>Serial</th><th>Model</th><th>Lượt</th><th>Trạng thái</th><th>Ghi chú</th><th>Cookie</th><th>Thao tác</th></tr>
                    </thead>
                    <tbody id="${k}-bklist"></tbody>
                  </table>
                </div>
                <div class="pager" id="${k}-bkpager"></div>
              </div>
            </div>

            <!-- Tab 3: Proxy riêng -->
            <div role="tabpanel" id="${k}-panel-px" aria-labelledby="${k}-tab-px" hidden="until-found">
              <div class="tab-inner">
                <div class="acts">
                  <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                    <input type="radio" name="${k}-pxMode" id="${k}-pxShared" value="shared"> Dùng chung
                  </label>
                  <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                    <input type="radio" name="${k}-pxMode" id="${k}-pxOwn" value="own"> Dùng riêng
                  </label>
                </div>
                <div class="small" id="${k}-pxState">Đang tải…</div>
                <div id="${k}-pxSharedBox" style="display:none">
                  <button type="button" class="btn sm soft" id="${k}-rotateIpBtn">Đổi IP mạng</button>
                </div>
                <div id="${k}-pxForm" class="acts">
                  <select id="${k}-pxProto" aria-label="Giao thức proxy">
                    <option value="http">HTTP</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                  <input id="${k}-pxBox" maxlength="600" autocomplete="off" spellcheck="false" placeholder="ip:port · ip:port:user:pass" style="flex:1;min-width:140px">
                  <button type="button" class="btn sm" id="${k}-pxSave">Lưu</button>
                </div>
                <div class="matched-rot-area" id="${k}-matchedRot" hidden></div>
              </div>
            </div>

            <!-- Tab 4: Nhật ký -->
            <div role="tabpanel" id="${k}-panel-log" aria-labelledby="${k}-tab-log" hidden="until-found">
              <div class="tab-inner">
                <div style="display:flex;align-items:center;gap:8px">
                  <span class="small mute">Sự kiện thiết bị</span>
                  <span class="sp"></span>
                  <span class="pill" id="${k}-hubPill">Hub: —</span>
                </div>
                <div class="logbox scroller" id="${k}-log" tabindex="0"></div>
              </div>
            </div>
          </div>
        </div>
    `;
    return card;
  }

  bindEvents() {
    const k = this.key;
    const tabs = [...this.root.querySelectorAll('[focusgroup~="tablist"] > button')];
    const panels = [...this.root.querySelectorAll('[role="tabpanel"]')];

    const selectTab = (tab, scroll = true) => {
      for (let i = 0; i < tabs.length; i++) {
        const active = tabs[i] === tab;
        tabs[i].setAttribute('aria-selected', String(active));
        tabs[i].toggleAttribute('focusgroupstart', active);
        if (active) {
          panels[i].removeAttribute('hidden');
          panels[i].removeAttribute('focusgroup');
        } else {
          panels[i].setAttribute('hidden', 'until-found');
          if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup')) {
            panels[i].setAttribute('focusgroup', 'none');
          }
        }
      }
      if (scroll) {
        tab.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
      }
      if (tab.id === `${k}-tab-home`) {
        this.renderOverviewBkList();
      } else if (tab.id === `${k}-tab-bk`) {
        const curRow = this.el('bklist')?.querySelector('tr.bk-row-current');
        if (curRow) requestAnimationFrame(() => curRow.scrollIntoView({ block: 'center', inline: 'nearest' }));
      }
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => selectTab(tab));
      tab.addEventListener('focus', () => selectTab(tab));
      panels[idx].addEventListener('beforematch', () => selectTab(tab));
    });

    this.root.addEventListener('pointerdown', () => setFocusedSlot(this.key));
    this.el('switchBtn').addEventListener('click', () => {
      const next = Number(this.el('idInp').value.trim());
      if (!next) return;
      this.deviceId = next;
      this._autoRecoveredDevice = false;
      this._autoScrolledOverviewKey = '';
      this._autoOpenedBkCurKey = '';
      this._overviewUserScrolled = false;
      this.BK = {};
      this.ALL_BK_LIST = [];
      this.ALL_BK_AT = 0;
      this.ALL_BK_PROMISE = null;
      this.reloadAll();
    });
    this.el('reloadBtn').addEventListener('click', () => this.reloadAll());
    this.el('zoomBtn').addEventListener('click', () => this.toggleZoom());
    this.el('viewBtn').addEventListener('click', () => this.toggleView());
    this.el('backBtn').addEventListener('click', () => this.P?.back());
    this.el('homeBtn').addEventListener('click', () => this.P?.key(this.P.KEY.HOME));
    this.el('recentBtn').addEventListener('click', () => this.P?.key(this.P.KEY.APP_SWITCH));
    this.el('reconnBtn').addEventListener('click', () => this.reconnect());
    for (const btn of this.root.querySelectorAll('[data-nav]')) {
      btn.addEventListener('click', () => {
        const nav = btn.dataset.nav;
        if (nav === 'back') this.P?.back();
        else if (nav === 'home') this.P?.key(this.P.KEY.HOME);
        else if (nav === 'recent') this.P?.key(this.P.KEY.APP_SWITCH);
        else if (nav === 'reconn') this.reconnect();
      });
    }

    for (const btn of this.root.querySelectorAll('[data-cmd]')) {
      btn.addEventListener('click', () => {
        const payload = btn.dataset.payload ? JSON.parse(btn.dataset.payload) : undefined;
        this.cmd(btn.dataset.cmd, payload);
      });
    }

    this.el('linkBtn').addEventListener('click', () => this.doLink());
    this.el('linkBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doLink(); });
    this.el('ttBtn').addEventListener('click', () => this.doLinkTT());
    this.el('ttBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doLinkTT(); });
    this.el('txtBtn').addEventListener('click', () => this.doSendText());
    this.el('txtBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doSendText(); });
    this.el('qWifiBtn').addEventListener('click', () => this.cmd('wifi', {}));
    this.el('qTxtBtn').addEventListener('click', () => this.doSendText(this.el('qTxtBox')));
    this.el('qTxtBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doSendText(this.el('qTxtBox')); });
    this.el('qJumpCurBtn')?.addEventListener('click', () => this.jumpToCurrentBackupRow('q'));
    let justDraggedGenAt = 0;
    for (const btn of this.root.querySelectorAll('[data-qgen]')) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (Date.now() - justDraggedGenAt < 250) return;
        sendGeneratedToSlot(this, btn.dataset.qgen);
      });
    }
    for (const btn of this.root.querySelectorAll('[data-send-ward]')) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (Date.now() - justDraggedGenAt < 250) return;
        if (!this.P) { toast(`[${this.label}] Màn hình chưa kết nối`, true); return; }
        this.P.pasteText('phường phú thạnh thành phố hồ chí minh');
        toast(`[${this.label}] Đã gửi phường`);
      });
    }
    for (const btn of this.root.querySelectorAll('[data-float-reg]')) {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (Date.now() - justDraggedGenAt < 250) return;
        const field = btn.dataset.floatReg;
        const d = this.regState?.data || {};
        const itemId = this.regState?.itemId || this.regSelectedId || '';
        const val = d[field] || '';
        const lbl = field === 'username' ? 'Username' : 'Mật khẩu';
        if (!val) { toast(`[${this.label}] Chưa có ${lbl} trong bảng Account`, true); return; }
        sendRegValToPhone(this, lbl, val, field, itemId);
      });
    }
    this.el('floatVoucherBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (Date.now() - justDraggedGenAt < 250) return;
      this.doSendVoucher();
    });
    this.el('sideVoucherBtn')?.addEventListener('click', () => this.doSendVoucher());
    this.el('sideWifiBtn')?.addEventListener('click', () => this.cmd('wifi', {}));
    this.el('sideNextAccBtn')?.addEventListener('click', () => selectNextUnusedRegAccount(this));
    this.el('sideApproveBtn')?.addEventListener('click', () => toggleRegAutoApprove(this));
    this.el('sideCancelF02Btn')?.addEventListener('click', () => triggerSlotCancelF02(this));
    setupFloatingGenDrag(this, () => { justDraggedGenAt = Date.now(); });

    this.el('accAuto').addEventListener('change', (e) => { this.el('bkName').disabled = e.target.checked; });
    this.el('bkName').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.doBackup(); });
    this.el('chgBtn').addEventListener('click', () => this.doChange());
    this.el('bkBtn').addEventListener('click', () => this.doBackup());
    this.el('autoBtn').addEventListener('click', () => this.autoToggle());
    this.el('chgMode').addEventListener('change', () => this.loadCat(true));
    this.el('chgAnd').addEventListener('change', () => this.fillBrands());
    this.el('chgBrand').addEventListener('change', () => this.fillModels());
    this.el('chgModel').addEventListener('change', () => this.pickSave());
    this.el('jumpCurBtn')?.addEventListener('click', () => this.jumpToCurrentBackupRow());

    this.el('bkq').addEventListener('input', () => {
      clearTimeout(this.bkqT);
      this.bkqT = setTimeout(() => {
        this.BKQ = this.el('bkq').value.trim();
        this.el('bkxbtn').hidden = !this.BKQ;
        this.loadBackups(1);
      }, 300);
    });
    this.el('bkxbtn').addEventListener('click', () => {
      this.el('bkq').value = '';
      this.BKQ = '';
      this.el('bkxbtn').hidden = true;
      this.loadBackups(1);
    });

    this.el('pxShared').addEventListener('change', () => this.pxMode('shared'));
    this.el('pxOwn').addEventListener('change', () => this.pxMode('own'));
    this.el('pxSave').addEventListener('click', () => this.saveProxy());
    this.el('pxBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.saveProxy(); });
    this.el('rotateIpBtn').addEventListener('click', () => {
      if (confirm(`[${this.label}] Đổi sang IP mạng khác?`)) this.cmd('rotateIp', {});
    });
    this.el('restoreConfirmBtn')?.addEventListener('click', () => this.ackRestoreNotice());
  }

  updateLinkPills() {
    const lp = this.el('linkPill');
    const v = this.videoLink, c = this.ctrlLink;
    if (v === 'up' && c === 'up') {
      lp.textContent = 'Luồng: Ổn định';
      lp.className = 'pill ok';
    } else if (v === 'connecting' || v === 'up') {
      lp.textContent = `V:${v} · C:${c}`;
      lp.className = 'pill warn';
    } else {
      lp.textContent = 'Luồng: Ngắt';
      lp.className = 'pill bad';
    }
  }

  updatePing(ms) {
    this.lastPingMs = ms;
    const el = this.el('pingPill');
    el.textContent = `${ms} ms`;
    el.className = 'pill ' + (ms < 80 ? 'ok' : ms < 180 ? 'warn' : 'bad');
  }

  appendLogBox(box, s, cls = '', ts = null) {
    if (!box) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const r = document.createElement('div');
    if (cls) r.className = cls;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = (ts ? new Date(ts) : new Date()).toLocaleTimeString('vi-VN', { hour12: false });
    r.append(t, document.createTextNode(s));
    box.appendChild(r);
    while (box.childElementCount > 300) box.firstElementChild.remove();
    if (atBottom) box.scrollTop = box.scrollHeight;
  }

  logln(s, cls = '', ts = null) {
    this.appendLogBox(this.el('log'), s, cls, ts);
    const latestEl = this.el('qLatestLogTxt');
    const wrapEl = this.el('qLatestLog');
    if (latestEl) {
      const d = ts ? new Date(ts) : new Date();
      const tStr = Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour12: false });
      const txt = tStr ? `${tStr} · ${s}` : String(s || '—');
      latestEl.textContent = txt;
      latestEl.className = `mono small ${cls || ''}`.trim();
      if (wrapEl) wrapEl.title = txt;
    }
  }

  logsep() {
    for (const box of [this.el('log'), this.el('qLog')]) {
      if (!box) continue;
      const r = document.createElement('div');
      r.className = 'sep';
      box.appendChild(r);
    }
  }

  setHubPill(text, cls) {
    for (const id of ['hubPill', 'qHubPill']) {
      const el = this.el(id);
      if (el) {
        el.textContent = text;
        el.className = cls;
      }
    }
  }

  errToast(e) {
    if (e.message !== 'auth') {
      toast(`[${this.label}] ${e.message}`, true);
      this.logln(e.message, 'bad');
    }
  }

  async loadDevice() {
    const prevSerial = String(this.D?.currentSerial || '').trim().toLowerCase();
    try {
      this.D = await api(`${this.apiBase()}/info/${this.deviceId}`);
      this._autoRecoveredDevice = false;
    } catch (e) {
      if (/\b(403|404)\b/.test(String(e.message || '')) && !this._autoRecoveredDevice) {
        this._autoRecoveredDevice = true;
        try {
          const raw = await api(`${this.apiBase()}/devices`);
          const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
          const ids = list.map((d) => Number(d.deviceId ?? d.id)).filter((n) => Number.isFinite(n) && n > 0);
          if (ids.length > 0 && !ids.includes(this.deviceId)) {
            const oldId = this.deviceId;
            this.deviceId = ids[0];
            const inp = this.el('idInp');
            if (inp) inp.value = String(this.deviceId);
            this.BK = {};
            this.ALL_BK_LIST = [];
            this.ALL_BK_AT = 0;
            this.ALL_BK_PROMISE = null;
            this.logln(`Thiết bị #${oldId} không còn khả dụng, tự chuyển sang #${this.deviceId}`, 'warn');
            renderQuickNav();
            return this.loadDevice();
          }
        } catch {}
      }
      this.errToast(e);
      return false;
    }
    const D = this.D;
    this.el('title').textContent = `${this.label} · #${D.deviceId}`;
    this.el('model').textContent = D.model || '—';
    this.el('serial').textContent = D.currentSerial || '—';
    this.el('end').textContent = D.rentalEndAt ? dt(D.rentalEndAt) : '—';
    const maxChg = this.key === 'n2' ? 15 : 12;
    this.el('chg').textContent = `${D.changesToday}/${maxChg}`;
    const online = D.farmOnline && D.status !== 'offline';
    const badge = this.el('badge');
    badge.textContent = online ? (D.status === 'online' ? 'Sẵn sàng' : D.status) : 'Offline';
    badge.className = 'pill ' + (online && D.status === 'online' ? 'ok' : 'warn');
    renderQuickNav();
    const nextSerial = String(D.currentSerial || '').trim().toLowerCase();
    if (nextSerial && nextSerial !== prevSerial && (Object.keys(this.BK).length > 0 || this.ALL_BK_LIST.length > 0)) {
      this.ALL_BK_AT = 0;
      this.loadBackups();
    }
    return true;
  }

  async loadHistory() {
    try {
      const j = await api(`${this.apiBase()}/device/${this.deviceId}/logs`);
      this.el('log').innerHTML = '';
      if (this.el('qLog')) this.el('qLog').innerHTML = '';
      let lastCmd = 0;
      for (const x of j.items || []) {
        if (lastCmd && x.cmdId !== lastCmd && x.kind === 0) this.logsep();
        lastCmd = x.cmdId;
        this.logln(x.text, x.kind === 2 ? (x.status === 'done' ? 'ok' : 'bad') : '', x.ts);
      }
      if (j.items?.length) this.logsep();
      this.el('log').scrollTop = this.el('log').scrollHeight;
      if (this.el('qLog')) this.el('qLog').scrollTop = this.el('qLog').scrollHeight;
    } catch {}
  }

  setOff(msg) {
    this.el('screen').style.display = 'none';
    this.el('off').style.display = '';
    this.el('off').textContent = msg;
    this.el('stat').textContent = 'Ngắt luồng';
  }

  stopView() {
    clearTimeout(this.retryT);
    this.retryT = null;
    if (this.P) {
      const p = this.P;
      this.P = null;
      p.stop();
    }
    this.videoLink = 'down';
    this.ctrlLink = 'down';
    this.updateLinkPills();
  }

  async startView() {
    if (this.P || this.starting) return;
    this.starting = true;
    try { await this.openView(); } finally { this.starting = false; }
  }

  async openView() {
    clearTimeout(this.retryT);
    if (!this.viewOn) return;
    if (document.visibilityState === 'hidden') {
      this.setOff('Đang chờ kích hoạt lại khi mở tab…');
      return;
    }
    if (this.busy) { this.setOff(BUSY_MSG); return; }
    this.setOff('Đang mở màn hình…');

    const D = this.D;
    if (D && (!D.farmOnline || D.status === 'offline' || D.status === 'recovery')) {
      this.setOff(D.status === 'recovery' ? 'Máy đang xử lý trong recovery…' : 'Máy đang mất kết nối.');
      this.retryT = setTimeout(async () => {
        this.retryT = null;
        if (this.viewOn && !this.P && await this.loadDevice()) this.startView();
      }, 3000);
      return;
    }

    let j;
    try {
      j = await post(`${this.apiBase()}/stream/open`, { deviceId: +this.deviceId, via: 'web' });
    } catch (e) {
      if (e.message === 'auth') return;
      if (/^Máy đang xử lý/.test(e.message)) {
        this.setOff(e.message + '…');
        this.retryT = setTimeout(() => this.startView(), 15000);
        return;
      }
      this.VFAIL++;
      const wait = Math.min(10000, Math.round(1500 * Math.pow(1.6, this.VFAIL - 1)));
      this.setOff(`Không mở được: ${e.message} — thử lại sau ${Math.round(wait / 1000)}s…`);
      this.retryT = setTimeout(() => this.startView(), wait);
      return;
    }

    this.VFAIL = 0;
    const base = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
    this.el('off').style.display = 'none';
    this.el('screen').style.display = '';

    this.P = CRPlayer.start({
      canvas: this.el('screen'),
      wsUrl: base + j.ws,
      ctrlUrl: base + j.wsCtrl,
      onFocus: () => setFocusedSlot(this.key),
      isFocused: () => appState.activeKey === this.key,
      onLink: (kind, st) => {
        if (kind === 'video') this.videoLink = st;
        else this.ctrlLink = st;
        this.updateLinkPills();
      },
      onStat: (s) => {
        this.el('stat').textContent = `${s.fps} fps · ${s.kbps} kbps · ${s.w}×${s.h}`;
      },
      onPing: (ms) => this.updatePing(ms),
      onClip: (k, t) => {
        if (k === 'pasted') toast(`[${this.label}] Đã dán ${t.length} ký tự`);
        else if (k === 'copied') toast(t ? `[${this.label}] Đã chép ${t.length} ký tự` : `[${this.label}] Chưa có chữ được chọn`);
        else toast('Trình duyệt chặn ghi clipboard', true);
      },
      onEnd: (m) => {
        this.P = null;
        if (this.busy) { this.setOff(BUSY_MSG); return; }
        const quick = Date.now() - this.lastDrop > 20000;
        this.lastDrop = Date.now();
        this.setOff(`${m} — đang nối lại…`);
        this.retryT = setTimeout(() => this.startView(), quick ? 500 : 2500);
      },
    });
  }

  reconnect() {
    this.viewOn = true;
    this.el('viewBtn').textContent = 'Tắt';
    this.stopView();
    this.startView();
  }

  toggleView() {
    this.viewOn = !this.viewOn;
    this.el('viewBtn').textContent = this.viewOn ? 'Tắt' : 'Bật';
    if (this.viewOn) this.startView();
    else { this.stopView(); this.setOff('Màn hình đã tắt.'); }
  }

  toggleZoom(on) {
    const s = this.el('screenCard');
    on = on ?? !s.classList.contains('zoomed');
    s.classList.toggle('zoomed', on);
    this.el('zoomBtn').textContent = on ? 'Thu nhỏ' : 'Phóng';
    if (on && this.el('screen').style.display !== 'none') this.el('screen').focus();
  }

  async cmd(type, payload) {
    const body = { type };
    if (payload) body.payload = JSON.stringify(payload);
    try {
      const j = await post(`${this.apiBase()}/device/${this.deviceId}/command`, body);
      if (LONG.includes(type)) {
        this.busy = true;
        this.busyCmd = j.commandId;
        this.stopView();
        this.setOff(BUSY_MSG);
      }
      if (type === 'restore') this.syncRestoreWatch();
      toast(`[${this.label}] Đã gửi: ${NAMES[type] || type}`);
    } catch (e) { this.errToast(e); }
  }

  doLink() {
    const url = this.el('linkBox').value.trim();
    if (!/^https?:\/\/([a-z0-9-]+\.)*(shopee\.vn|shopee\.com|shp\.ee)(\/|$)/i.test(url)) {
      toast('Nhập link Shopee hợp lệ', true);
      return;
    }
    this.cmd('link', { url });
  }

  doLinkTT() {
    const url = this.el('ttBox').value.trim();
    if (!/^https?:\/\/([a-z0-9-]+\.)*tiktok\.com(\/|$)/i.test(url)) {
      toast('Nhập link TikTok hợp lệ', true);
      return;
    }
    this.cmd('link', { url, app: 'tiktok' });
  }

  doSendText(inpEl = null) {
    const inp = inpEl || this.el('txtBox');
    const t = inp.value;
    if (!t.trim()) { toast('Nhập chữ cần gửi', true); return; }
    if (!this.P) { toast(`[${this.label}] Màn hình chưa kết nối`, true); return; }
    this.P.pasteText(t);
    inp.value = '';
  }

  doSendVoucher() {
    const inp = $('globalVoucherBox');
    let t = inp ? inp.value : '';
    if (!t) {
      try { t = localStorage.getItem('tc-global-voucher') || ''; } catch {}
    }
    if (!t.trim()) { toast('Nhập voucher cần gửi ở thanh điều hướng', true); inp?.focus(); return; }
    if (!this.P) { toast(`[${this.label}] Màn hình chưa kết nối`, true); return; }
    this.P.pasteText(t);
    toast(`[${this.label}] Đã gửi voucher`);
  }

  // ---------- Proxy riêng ----------
  async loadProxy() {
    try {
      this.PX = await api(`${this.apiBase()}/device/${this.deviceId}/proxy`);
    } catch {
      this.el('pxState').textContent = '';
      return;
    }
    const PX = this.PX;
    const own = PX.has && PX.state !== 'removing';
    this.el('pxShared').checked = !own && !this.PXOWN;
    this.el('pxOwn').checked = own || this.PXOWN;
    this.el('pxForm').style.display = own || this.PXOWN ? 'flex' : 'none';
    this.el('pxSharedBox').style.display = PX.rented && !PX.has && !this.PXOWN ? '' : 'none';
    this.el('pxShared').disabled = this.el('pxOwn').disabled = this.el('pxSave').disabled = !PX.rented;

    if (!PX.rented) {
      this.el('pxState').textContent = 'Thiết bị chưa trong thời gian thuê.';
      this.renderMatchedRot();
      return;
    }
    if (!PX.has) {
      this.el('pxState').innerHTML = this.PXOWN
        ? '<span class="mute">Nhập proxy rồi bấm Lưu.</span>'
        : '<span class="mute">Đang dùng mạng mặc định.</span>';
      this.renderMatchedRot();
      return;
    }
    this.el('pxProto').value = PX.protocol === 'socks5' ? 'socks5' : 'http';
    const lab = { pending: '⏳ Đang áp dụng…', active: '✅ Đang dùng', error: '⚠️ Chưa áp dụng', removing: '⏳ Đang gỡ…' }[PX.state] || PX.state;
    const what = `${PX.protocol === 'socks5' ? 'SOCKS5' : 'HTTP'} ${esc(PX.host)}:${PX.port}${PX.hasAuth ? ` · user ${esc(PX.user || '')}` : ''}`;
    this.el('pxState').innerHTML = `<b>${lab}</b>: ${what}${PX.state === 'active' && PX.exitIp ? ` · IP <b>${esc(PX.exitIp)}</b>` : ''}${PX.state === 'error' && PX.error ? `<div style="color:var(--bad)">${esc(PX.error)}</div>` : ''}`;
    this.renderMatchedRot();
  }

  extractProxyUser() {
    if (this.PX?.has && this.PX?.user) return String(this.PX.user).trim();
    const txt = this.el('pxState')?.textContent || '';
    const m = txt.match(/(?:user|tài khoản)\s+([^\s·,]+)/i);
    return m ? m[1].trim() : '';
  }

  renderMatchedRot() {
    this.renderMatchedRotInto(this.el('matchedRot'), true);
    this.renderMatchedRotInto(this.el('qMatchedRot'), false);
  }

  renderMatchedRotInto(box, hideWhenEmpty) {
    if (!box) return;
    const user = this.extractProxyUser();
    if (!user) {
      if (hideWhenEmpty) {
        box.hidden = true;
        box.innerHTML = '';
      } else {
        box.hidden = false;
        box.innerHTML = '<div class="small mute">Máy chưa gắn Proxy riêng có user.</div>';
      }
      return;
    }
    const px = appState.rotItems.find((item) => item.username && item.username.toLowerCase() === user.toLowerCase());
    box.hidden = false;
    if (!px) {
      box.innerHTML = `<div class="small mute">User <b>${esc(user)}</b> chưa khớp dòng nào trong bảng Proxy xoay.</div>`;
      return;
    }
    const active = String(px.statusName || '').toLowerCase() === 'completed';
    const stText = active ? 'Hoạt động' : (px.statusName || 'Sẵn sàng');
    const stCls = active ? 'ok' : 'warn';
    const fixedStr = px.fixedProxy || px.proxyString || '—';
    const lastMs = px.lastRotatedAt || (px.changeIpAt ? new Date(px.changeIpAt).getTime() : null) || (px.updatedAt ? new Date(px.updatedAt).getTime() : null);
    const lastStr = lastMs ? dt(new Date(lastMs).toISOString()) : '—';
    const busy = rotatingIds.has(String(px.id));

    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <b class="small">Proxy xoay trùng user: ${esc(user)}</b>
        <span class="pill ${stCls}">${esc(stText)}</span>
        <span class="sp"></span>
        <span class="small mute">${esc(px.code)} · ${esc(px.protocol)}</span>
      </div>
      <div class="matched-rot-kv">
        <span>Chuỗi cố định</span><span class="mono small" style="word-break:break-all">${esc(fixedStr)}</span>
        <span>IP hiện tại</span><span class="mono small">${esc(px.ip || '—')}${px.prevIp ? ` <span class="mute">(cũ: ${esc(px.prevIp)})</span>` : ''}</span>
        <span>Lần xoay cuối</span><span class="small">${esc(lastStr)}</span>
        <span>Lượt tiếp theo</span><span data-rot-next="${esc(px.id)}">${nextRotateHtml(px)}</span>
      </div>
      <div class="acts">
        <button type="button" class="btn sm" data-mrot-act="rotate" ${busy ? 'disabled' : ''}>${busy ? '⏳ Đang xoay…' : '↻ Xoay proxy'}</button>
        <button type="button" class="btn sm soft" data-mrot-act="copy" ${fixedStr && fixedStr !== '—' ? '' : 'disabled'}>Copy chuỗi</button>
      </div>
    `;

    const rotBtn = box.querySelector('[data-mrot-act="rotate"]');
    const copyBtn = box.querySelector('[data-mrot-act="copy"]');
    if (rotBtn) rotBtn.addEventListener('click', () => rotateRotById(px.id));
    if (copyBtn) copyBtn.addEventListener('click', () => copyRotById(px.id));
  }

  async saveProxy() {
    const v = this.el('pxBox').value.trim();
    if (!v) { toast('Nhập proxy dạng ip:port hoặc ip:port:user:pass', true); return; }
    this.el('pxSave').disabled = true;
    try {
      await post(`${this.apiBase()}/device/${this.deviceId}/proxy`, { protocol: this.el('pxProto').value, proxy: v });
      this.el('pxBox').value = '';
      toast(`[${this.label}] Đã lưu proxy riêng`);
    } catch (e) { this.errToast(e); }
    this.el('pxSave').disabled = false;
    this.loadProxy();
  }

  async pxMode(v) {
    if (v === 'own') { this.PXOWN = true; this.loadProxy(); return; }
    this.PXOWN = false;
    if (this.PX?.has && this.PX.state !== 'removing') {
      if (!confirm(`[${this.label}] Chuyển về Dùng chung và gỡ proxy riêng?`)) { this.el('pxOwn').checked = true; return; }
      try { await post(`${this.apiBase()}/device/${this.deviceId}/proxy/clear`); toast(`[${this.label}] Đang gỡ proxy riêng…`); }
      catch (e) { this.errToast(e); }
    }
    this.loadProxy();
  }

  // ---------- Catalog (supports flat and deep/versions payload formats) ----------
  async loadCat(fromModeChange = false) {
    let sv = {};
    try { sv = JSON.parse(localStorage.getItem(`tc-chg-${this.key}`) || '{}'); } catch {}
    if (!fromModeChange && sv.mode === 'allmodel') this.el('chgMode').value = 'allmodel';

    const mode = this.el('chgMode').value || 'deep';
    try {
      this.CAT = await api(`${this.apiBase()}/models?mode=${encodeURIComponent(mode)}`);
    } catch { return; }

    this.isRichCatalog = Array.isArray(this.CAT.androids);
    this.el('chgMode').hidden = !this.isRichCatalog || !this.CAT.allmodel;
    this.el('chgAnd').hidden = !this.isRichCatalog;

    if (this.isRichCatalog) {
      this.el('chgAnd').innerHTML = `<option value="">Android ngẫu nhiên</option>` +
        this.CAT.androids.map((v) => `<option value="${esc(v)}">Android ${esc(v)}</option>`).join('');
      if (!fromModeChange && sv.and && this.CAT.androids.includes(sv.and)) this.el('chgAnd').value = sv.and;
    }

    this.fillBrands(fromModeChange ? {} : sv);
  }

  fillBrands(sv = {}) {
    if (!this.CAT) return;
    const andVer = this.isRichCatalog ? this.el('chgAnd').value : '';
    const hasAnd = (m) => !andVer || (Array.isArray(m.versions) && m.versions.some((v) => v.android === andVer));
    const brands = this.CAT.brands.map((b) => ({
      b,
      count: b.models.filter(hasAnd).length,
    })).filter((x) => x.count > 0);

    const prev = this.el('chgBrand').value;
    this.el('chgBrand').innerHTML = `<option value="">Hãng ngẫu nhiên</option>` +
      brands.map((x) => `<option value="${esc(x.b.brand)}">${esc(x.b.label)} (${x.count})</option>`).join('');

    const pick = sv.brand || prev;
    if (pick && brands.some((x) => x.b.brand === pick)) this.el('chgBrand').value = pick;
    this.fillModels(sv);
  }

  fillModels(sv = {}) {
    if (!this.CAT) return;
    const bVal = this.el('chgBrand').value;
    const g = bVal ? this.CAT.brands.find((x) => x.brand === bVal) : null;
    const andVer = this.isRichCatalog ? this.el('chgAnd').value : '';
    const hasAnd = (m) => !andVer || (Array.isArray(m.versions) && m.versions.some((v) => v.android === andVer));
    const ms = g ? g.models.filter(hasAnd) : [];

    const prev = this.el('chgModel').value;
    this.el('chgModel').innerHTML = `<option value="">Model ngẫu nhiên</option>` +
      ms.map((m) => {
        const val = this.isRichCatalog ? m.model : m.key;
        return `<option value="${esc(val)}">${esc(m.model)}</option>`;
      }).join('');
    this.el('chgModel').disabled = !g;

    const pick = sv.model || prev;
    if (pick && ms.some((m) => (this.isRichCatalog ? m.model : m.key) === pick)) {
      this.el('chgModel').value = pick;
    }
    this.pickSave();
  }

  pickSave() {
    try {
      localStorage.setItem(`tc-chg-${this.key}`, JSON.stringify({
        mode: this.el('chgMode').value,
        and: this.el('chgAnd').value,
        brand: this.el('chgBrand').value,
        model: this.el('chgModel').value,
      }));
    } catch {}
  }

  pickBody() {
    if (!this.CAT) return { text: 'ngẫu nhiên', sel: {} };
    const b = this.el('chgBrand').value;
    const m = this.el('chgModel').value;
    const g = b ? this.CAT.brands.find((x) => x.brand === b) : null;
    const bLabel = g ? g.label : 'Hãng ngẫu nhiên';

    if (this.isRichCatalog) {
      const md = this.el('chgMode').value || 'deep';
      const a = this.el('chgAnd').value;
      const sel = { mode: md };
      if (b) sel.brand = b;
      if (m) sel.mname = m;
      if (a) sel.android = a;
      return { text: `${md === 'allmodel' ? 'Allmodel' : 'Chuyên sâu'} · ${bLabel} ${m || '(ngẫu nhiên)'}${a ? `, Android ${a}` : ''}`, sel };
    }

    if (!b) return { text: 'hãng + model ngẫu nhiên', sel: {} };
    if (!m) return { text: `${bLabel}, model ngẫu nhiên`, sel: { brand: b } };
    const mOpt = this.el('chgModel').selectedOptions[0]?.textContent || m;
    return { text: `${bLabel} ${mOpt}`, sel: { model: m } };
  }

  accName() {
    const inp = this.el('bkName');
    const name = inp.value.normalize('NFC').trim();
    if (!name) { toast('Vui lòng nhập tên acc', true); inp.focus(); return null; }
    if (name.length > 40) { toast('Tên acc tối đa 40 ký tự', true); return null; }
    if (!/^[\p{L}\p{N}_-]+$/u.test(name)) { toast('Tên acc chỉ gồm chữ, số, - và _', true); return null; }
    return name;
  }

  async sendAcc(type, body, confirmMsg) {
    let r, j;
    try {
      r = await fetch(`${this.apiBase()}/device/${this.deviceId}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, payload: JSON.stringify(body) }),
      });
      j = await r.json().catch(() => ({ ok: false, msg: 'Lỗi ' + r.status }));
    } catch (e) { toast('Không gửi được lệnh: ' + e.message, true); return; }
    if (r.status === 401) { location.href = '/'; return; }
    if (j.exists && confirm(`${j.msg}\n\n${confirmMsg}`)) {
      return this.sendAcc(type, { ...body, overwrite: true, name: j.name || body.name, auto: false }, confirmMsg);
    }
    if (j.suggest) {
      this.el('bkName').value = j.suggest;
      this.el('accAuto').checked = false;
      this.el('bkName').disabled = false;
      toast(j.msg, true);
      return;
    }
    if (!j.ok) { toast(j.msg || 'Không gửi được lệnh', true); return; }
    if (j.name) {
      this.el('bkName').value = j.name;
      this.el('accAuto').checked = false;
      this.el('bkName').disabled = false;
    }
    this.busy = true;
    this.busyCmd = j.commandId;
    this.stopView();
    this.setOff(BUSY_MSG);
    toast(`[${this.label}] Đã gửi: ${NAMES[type]}${j.name ? ' — ' + j.name : ''}`);
    this.BKPAGE = 1;
  }

  doChange() {
    const auto = this.el('accAuto').checked;
    const name = auto ? '' : this.accName();
    if (!auto && !name) return;
    const pk = this.pickBody();
    if (!confirm(`[${this.label}] Change (${pk.text}) — thao tác này sẽ xoá sạch dữ liệu hiện tại trên máy. Tiếp tục?`)) return;
    this.sendAcc('change', auto ? { auto: true, ...pk.sel } : { name, ...pk.sel }, 'Ghi đè thư mục acc cũ?');
  }

  doBackup() {
    const name = this.accName();
    if (!name) return;
    this.sendAcc('backup', { name }, 'Xoá data cũ và ghi đè data backup mới?');
  }

  // ---------- Backups ----------
  isBackupOnMachine(b) {
    const s1 = String(b?.serial || '').trim().toLowerCase();
    const s2 = String(this.D?.currentSerial || '').trim().toLowerCase();
    return Boolean(s1 && s2 && s1 === s2);
  }

  async fetchAllBackups({ force = false, maxAgeMs = 15000 } = {}) {
    if (!force && this.ALL_BK_LIST.length > 0 && Date.now() - this.ALL_BK_AT < maxAgeMs) {
      return this.ALL_BK_LIST;
    }
    if (this.ALL_BK_PROMISE) return this.ALL_BK_PROMISE;

    this.ALL_BK_PROMISE = (async () => {
      const targetDevice = this.deviceId;
      const first = await api(`${this.apiBase()}/device/${targetDevice}/backups?page=1&size=100`);
      const byId = new Map();
      const firstItems = Array.isArray(first.items) ? first.items : [];
      for (const b of firstItems) byId.set(b.id, b);

      const total = Number(first.total ?? first.backupCount ?? firstItems.length) || 0;
      const pageCap = firstItems.length > 0 ? firstItems.length : 100;
      const estPages = total > firstItems.length ? Math.ceil(total / pageCap) : 1;
      const reportedPages = Number(first.pages || 0);
      const totalPages = Math.min(Math.max(1, reportedPages, estPages), 100);

      if (totalPages > 1 && firstItems.length > 0) {
        const batchSize = 4;
        for (let p = 2; p <= totalPages; p += batchSize) {
          const batchNums = [];
          for (let q = p; q < p + batchSize && q <= totalPages; q++) batchNums.push(q);
          const results = await Promise.all(
            batchNums.map((pg) =>
              api(`${this.apiBase()}/device/${targetDevice}/backups?page=${pg}&size=100`).catch(() => ({ items: [] }))
            )
          );
          let gotAny = false;
          for (const r of results) {
            const list = Array.isArray(r.items) ? r.items : [];
            if (list.length > 0) gotAny = true;
            for (const b of list) byId.set(b.id, b);
          }
          if (!gotAny || byId.size >= total) break;
        }
      }

      const all = Array.from(byId.values());
      if (this.deviceId === targetDevice) {
        this.ALL_BK_LIST = all;
        this.ALL_BK_AT = Date.now();
        for (const b of all) this.BK[b.id] = b;
      }
      return all;
    })();

    try {
      return await this.ALL_BK_PROMISE;
    } finally {
      this.ALL_BK_PROMISE = null;
    }
  }

  async resolveActiveAcc(currentItems = []) {
    if (!this.D?.currentSerial) return null;
    let matched = currentItems.find((b) => this.isBackupOnMachine(b)) || null;
    if (matched) return matched;

    matched = this.ALL_BK_LIST.find((b) => this.isBackupOnMachine(b))
      || Object.values(this.BK).find((b) => this.isBackupOnMachine(b))
      || null;
    if (matched) return matched;

    try {
      const all = await this.fetchAllBackups({ force: true });
      matched = all.find((b) => this.isBackupOnMachine(b)) || null;
    } catch {}
    return matched;
  }

  async loadBackups(page) {
    if (page !== undefined) this.BKPAGE = Math.max(1, Number(page) || 1);
    const seq = ++this._bkReqSeq;
    const targetDevice = this.deviceId;
    let j;
    try {
      const q = this.BKQ ? `&q=${encodeURIComponent(this.BKQ)}` : '';
      j = await api(`${this.apiBase()}/device/${targetDevice}/backups?page=${this.BKPAGE}&size=${this.BKSIZE}${q}`);
    } catch { return; }
    if (seq !== this._bkReqSeq || this.deviceId !== targetDevice) return;

    const items = Array.isArray(j.items) ? j.items : [];
    const curSize = Math.max(1, Number(this.BKSIZE) || 5);
    const total = Number(j.total ?? items.length) || 0;
    const pages = Math.max(1, Number(j.pages || 0) || Math.ceil(total / curSize));
    const curPage = Math.min(pages, Math.max(1, Number(j.page || this.BKPAGE) || 1));

    if (items.length === 0 && this.BKPAGE > 1 && total > 0) {
      const fallbackPage = Math.max(1, Math.min(pages, this.BKPAGE - 1));
      if (fallbackPage !== this.BKPAGE) return this.loadBackups(fallbackPage);
    }
    this.BKPAGE = curPage;

    this.el('quota').textContent = `${gb(j.usedBytes)} / ${gb(j.quotaBytes)} · ${j.backupCount} bản (máy này: ${total})`;
    this.el('quotabar').style.width = (j.quotaBytes ? Math.min(100, (100 * j.usedBytes) / j.quotaBytes) : 0) + '%';

    // Merge into this.BK without wiping items cached from other pages (used by #nextAccModal & #qAccBox)
    for (const b of items) this.BK[b.id] = b;

    const tbody = this.el('bklist');
    tbody.innerHTML = items.length
      ? items.map((b) => this.renderBackupRowHtml(b, this.isBackupOnMachine(b))).join('')
      : `<tr><td colspan="8" class="mute">Chưa có backup.</td></tr>`;

    for (const node of tbody.querySelectorAll('[data-act]')) {
      node.addEventListener('click', () => this.handleBackupAct(node.dataset.act, Number(node.dataset.bid)));
    }

    const pager = this.el('bkpager');
    pager.innerHTML = '';
    if (pages > 1) {
      const prev = document.createElement('button');
      prev.type = 'button'; prev.className = 'btn sm ghost'; prev.textContent = '‹';
      prev.disabled = curPage <= 1;
      prev.addEventListener('click', () => this.loadBackups(curPage - 1));
      const lbl = document.createElement('span');
      lbl.className = 'small mute'; lbl.textContent = `Trang ${curPage}/${pages}`;
      const next = document.createElement('button');
      next.type = 'button'; next.className = 'btn sm ghost'; next.textContent = '›';
      next.disabled = curPage >= pages;
      next.addEventListener('click', () => this.loadBackups(curPage + 1));
      pager.append(prev, lbl, next);
    }
    if (total > 5) {
      const sel = document.createElement('select');
      sel.innerHTML = [5, 10, 20, 50].map((n) => `<option value="${n}"${n === this.BKSIZE ? ' selected' : ''}>${n}/trang</option>`).join('');
      sel.addEventListener('change', (e) => {
        this.BKSIZE = +e.target.value;
        try { localStorage.setItem(`tc-bksize-${this.key}`, this.BKSIZE); } catch {}
        this.loadBackups(1);
      });
      pager.appendChild(sel);
    }

    this.renderOverviewBkList(this.ALL_BK_LIST.length ? this.ALL_BK_LIST : items);
    if (!this.ALL_BK_LIST.length || Date.now() - this.ALL_BK_AT > 15000) {
      this.fetchAllBackups().then((all) => {
        if (this.deviceId === targetDevice && Array.isArray(all) && all.length) {
          this.renderOverviewBkList(all);
          if (!this.BKQ && this.D?.currentSerial) {
            const curKey = `${this.deviceId}:${String(this.D.currentSerial).trim().toLowerCase()}`;
            if (this._autoOpenedBkCurKey !== curKey) {
              this._autoOpenedBkCurKey = curKey;
              const idx = all.findIndex((b) => this.isBackupOnMachine(b));
              if (idx >= 0) {
                const pageSize = Math.max(1, Number(this.BKSIZE) || 5);
                const estPage = Math.floor(idx / pageSize) + 1;
                if (estPage !== this.BKPAGE) {
                  this.loadBackups(estPage).then(() => {
                    const row = this.el('bklist')?.querySelector('tr.bk-row-current');
                    if (row && !this.el('panel-bk')?.hidden) row.scrollIntoView({ block: 'center', inline: 'nearest' });
                  }).catch(() => {});
                }
              }
            }
          }
        }
      }).catch(() => {});
    }
  }

  renderOverviewBkList(fallbackItems = []) {
    const tbody = this.el('qBkList');
    if (!tbody) return;
    const wrap = tbody.closest('.q-bk-wrap');
    if (wrap && !wrap.dataset.userScrollBound) {
      wrap.dataset.userScrollBound = '1';
      const markManual = () => { this._overviewUserScrolled = true; };
      wrap.addEventListener('wheel', markManual, { passive: true });
      wrap.addEventListener('touchstart', markManual, { passive: true });
      wrap.addEventListener('pointerdown', markManual, { passive: true });
    }
    const prevScrollTop = wrap?.scrollTop || 0;
    const list = this.ALL_BK_LIST.length ? this.ALL_BK_LIST : fallbackItems;
    tbody.innerHTML = list.length
      ? list.map((b) => this.renderBackupRowHtml(b, this.isBackupOnMachine(b))).join('')
      : `<tr><td class="mute small">Chưa có backup.</td></tr>`;
    for (const node of tbody.querySelectorAll('[data-act]')) {
      node.addEventListener('click', () => this.handleBackupAct(node.dataset.act, Number(node.dataset.bid)));
    }
    const curRow = tbody.querySelector('tr.bk-row-current');
    const anchorRow = (!this._overviewUserScrolled && curRow) ? curRow : null;
    if (anchorRow) {
      scrollOverviewRowToMiddle(wrap, tbody, anchorRow, false);
    } else {
      fitRowsScrollWrap(wrap, tbody, null, 5, null, () => {
        if (wrap && this._overviewUserScrolled && prevScrollTop > 0) {
          wrap.scrollTop = prevScrollTop;
        }
      });
    }
  }

  highlightCurrentRowInTable(target = 'bk') {
    const tbody = this.el(target === 'q' ? 'qBkList' : 'bklist');
    const rckBtn = tbody?.querySelector('button[data-act="rck"]');
    const row = rckBtn?.closest('tr');
    if (!row) return null;
    for (const old of tbody.querySelectorAll('tr.bk-row-hit')) old.classList.remove('bk-row-hit');
    row.classList.add('bk-row-hit');
    if (target === 'q') {
      this._overviewUserScrolled = false;
      const wrap = tbody.closest('.q-bk-wrap');
      scrollOverviewRowToMiddle(wrap, tbody, row, true);
      if (!wrap) row.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } else {
      row.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
    setTimeout(() => row.classList.remove('bk-row-hit'), 2600);
    return row;
  }

  async jumpToCurrentBackupRow(target = 'bk') {
    const isOverview = target === 'q';
    const btn = this.el(isOverview ? 'qJumpCurBtn' : 'jumpCurBtn');
    const origText = btn?.textContent || 'Dòng hiện tại';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang tìm…'; }

    try {
      if (this.highlightCurrentRowInTable(target)) {
        toast(`[${this.label}] Đã tới dòng hiện tại`);
        return;
      }

      if (!this.D?.currentSerial) await this.loadDevice();
      if (!this.D?.currentSerial) {
        toast(`[${this.label}] Máy chưa có Serial hoạt động`, true);
        return;
      }

      if (isOverview) {
        const all = await this.fetchAllBackups({ force: true });
        this.renderOverviewBkList(all);
        const row = this.highlightCurrentRowInTable('q');
        if (row) toast(`[${this.label}] Đã tới dòng hiện tại`);
        else toast(`[${this.label}] Không có dòng nào khớp Serial hiện tại (${this.D.currentSerial})`, true);
        return;
      }

      if (this.BKQ) {
        this.BKQ = '';
        if (this.el('bkq')) this.el('bkq').value = '';
        if (this.el('bkxbtn')) this.el('bkxbtn').hidden = true;
      }

      const all = await this.fetchAllBackups({ force: true });
      const idx = all.findIndex((b) => this.isBackupOnMachine(b));
      if (idx === -1) {
        toast(`[${this.label}] Không có dòng nào khớp Serial hiện tại (${this.D.currentSerial})`, true);
        return;
      }

      const pageSize = Math.max(1, Number(this.BKSIZE) || 5);
      const estPage = Math.floor(idx / pageSize) + 1;
      await this.loadBackups(estPage);

      let row = this.highlightCurrentRowInTable('bk');
      if (!row) {
        const first = await api(`${this.apiBase()}/device/${this.deviceId}/backups?page=1&size=${pageSize}`);
        const total = Number(first.total ?? 0) || 0;
        const totalPages = Math.max(1, Number(first.pages || 0) || Math.ceil(total / pageSize));
        let foundPage = (first.items || []).some((b) => this.isBackupOnMachine(b)) ? 1 : 0;
        for (let p = 2; !foundPage && p <= totalPages; p += 4) {
          const nums = [];
          for (let q = p; q < p + 4 && q <= totalPages; q++) nums.push(q);
          const pagesData = await Promise.all(
            nums.map((pg) => api(`${this.apiBase()}/device/${this.deviceId}/backups?page=${pg}&size=${pageSize}`).catch(() => ({ items: [] })))
          );
          for (let i = 0; i < pagesData.length; i++) {
            if ((pagesData[i].items || []).some((b) => this.isBackupOnMachine(b))) {
              foundPage = nums[i];
              break;
            }
          }
        }
        if (foundPage > 0) {
          await this.loadBackups(foundPage);
          row = this.highlightCurrentRowInTable('bk');
        }
      }

      if (row) {
        toast(`[${this.label}] Đã nhảy tới "${all[idx].name}" (Trang ${this.BKPAGE})`);
      } else {
        toast(`[${this.label}] Không tìm thấy dòng có nút 🔄 trên bảng`, true);
      }
    } catch (e) {
      toast(`[${this.label}] Lỗi tìm dòng hiện tại: ${e.message}`, true);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = origText; }
    }
  }

  renderBackupRowHtml(b, isOnMachine) {
    const stLabel = b.damaged ? 'Bản lỗi'
      : b.hasProfile && b.hasData ? 'Đầy đủ'
      : b.hasProfile ? 'Chỉ định danh'
      : b.hasData ? 'Chỉ dữ liệu' : 'Trống';
    const rowCls = [
      Number(b.restoreCount || 0) !== 0 ? 'bk-row-used' : '',
      isOnMachine ? 'bk-row-current' : '',
    ].filter(Boolean).join(' ');
    return `<tr${rowCls ? ` class="${rowCls}"` : ''}>
      <th><div>${esc(b.name)}</div><div class="small mute">${esc(dt(b.createdAt))}</div>${b.shopeeUser ? `<div class="small mute">Shopee: ${esc(b.shopeeUser)}</div>` : ''}</th>
      <td class="mono small nowrap">${esc(b.serial || '—')}</td>
      <td class="nowrap">${esc(b.model || '—')}${b.android ? `<div class="small mute">A${esc(b.android)}</div>` : ''}</td>
      <td>${b.restoreCount || 0}</td>
      <td class="nowrap"><b>${stLabel}</b><div class="small mute">${b.hasData ? mb(b.sizeBytes) : '—'}</div></td>
      <td class="bknote" data-act="note" data-bid="${b.id}" title="${b.note ? esc(b.note) : 'Thêm ghi chú'}">${b.note ? esc(b.note) : '<span class="mute">+ ghi chú</span>'}</td>
      <td class="nowrap">${b.hasCookie ? `<button type="button" class="btn sm soft" data-act="ck" data-bid="${b.id}">Xem</button>` : '—'}${isOnMachine ? ` <button type="button" class="btn sm ghost" data-act="rck" data-bid="${b.id}">🔄</button>` : ''}</td>
      <td><div class="bkbtns">${b.hasData && !b.locked ? `<button type="button" class="btn sm soft" data-act="res" data-bid="${b.id}">Restore</button>` : ''}<button type="button" class="btn sm danger" data-act="del" data-bid="${b.id}">Xoá</button></div></td>
    </tr>`;
  }

  handleBackupAct(act, bid) {
    if (act === 'nextAcc') openNextAccModal(this);
    else if (act === 'note') this.editNote(bid);
    else if (act === 'ck') this.showCookie(bid);
    else if (act === 'rck') this.refreshCookie(bid);
    else if (act === 'res') this.restoreBk(bid);
    else if (act === 'del') this.delBk(bid);
  }

  async editNote(bid) {
    const b = this.BK[bid];
    if (!b) return;
    const v = prompt(`Ghi chú cho "${b.name}":`, b.note || '');
    if (v === null) return;
    try {
      await post(`${this.apiBase()}/device/${this.deviceId}/backups/${bid}/note`, { note: v.slice(0, 200) });
      b.note = v.trim();
      toast(`[${this.label}] Đã lưu ghi chú`);
      this.renderOverviewBkList();
      this.loadBackups();
      if ($('nextAccModal').open && appState.nextAccTarget === this) renderNextAccRows();
    } catch (e) { this.errToast(e); }
  }

  async showCookie(bid) {
    const b = this.BK[bid];
    if (!b) return;
    $('ckTitle').textContent = `[${this.label}] Cookie — ${b.name}`;
    $('ckInfo').textContent = 'Đang đọc…';
    $('ckText').value = '';
    $('ckModal').showModal();
    try {
      const j = await api(`${this.apiBase()}/device/${this.deviceId}/backups/${bid}/cookie`);
      $('ckInfo').textContent = [j.shopeeUser ? `Tài khoản: ${j.shopeeUser}` : '', j.userId ? `ID: ${j.userId}` : ''].filter(Boolean).join(' · ');
      $('ckText').value = j.cookie || '';
    } catch (e) { $('ckInfo').textContent = e.message; }
  }

  async refreshCookie(bid) {
    const b = this.BK[bid];
    if (!b || !confirm(`[${this.label}] Đọc cookie mới nhất của "${b.name}"? Máy sẽ khởi động lại.`)) return;
    try {
      const j = await post(`${this.apiBase()}/device/${this.deviceId}/backups/${bid}/refresh-cookie`, {});
      this.CKWAIT = j.commandId;
      this.CKBK = bid;
      this.busy = true;
      this.busyCmd = j.commandId;
      this.stopView();
      this.setOff('Đang đọc cookie mới — máy khởi động lại…');
      if ($('nextAccModal').open) $('nextAccModal').close();
    } catch (e) { this.errToast(e); }
  }

  restoreBk(bid) {
    const b = this.BK[bid] || this.ALL_BK_LIST.find((x) => x.id === bid);
    if (!b) return;
    const isUsed = Number(b.restoreCount || 0) !== 0;
    const isCurrent = this.isBackupOnMachine(b);
    if (isUsed || isCurrent) {
      openRestoreWarnModal(this, b, { isUsed, isCurrent });
      return;
    }
    if (!confirm(`[${this.label}] Restore "${b.name}"? Dữ liệu hiện tại trên máy sẽ bị thay thế.`)) return;
    this.cmd('restore', { backupId: b.id });
    if ($('nextAccModal').open) $('nextAccModal').close();
  }

  async delBk(bid) {
    const b = this.BK[bid];
    if (!b || !confirm(`[${this.label}] Xoá backup "${b.name}"?`)) return;
    try {
      await post(`${this.apiBase()}/device/${this.deviceId}/backups/${bid}/delete`);
      toast(`[${this.label}] Đã xoá backup`);
      delete this.BK[bid];
      this.ALL_BK_LIST = this.ALL_BK_LIST.filter((x) => x.id !== bid);
      appState.nextAccItems = appState.nextAccItems.filter((x) => x.id !== bid);
      if ($('nextAccModal').open && appState.nextAccTarget === this) renderNextAccRows();
      this.renderOverviewBkList();
      this.loadBackups();
    } catch (e) { this.errToast(e); }
  }

  // ---------- AutoCreat ----------
  renderAuto(a) {
    this.AUTO = a || { running: false };
    const A = this.AUTO;
    const b = this.el('autoBtn'), st = this.el('autoSt');
    if (!A.running) {
      b.textContent = '⚡ AutoCreat';
      b.disabled = false;
      st.innerHTML = `<span class="mute">${esc(A.last || 'AutoCreat chưa chạy')}</span>`;
      return;
    }
    b.textContent = A.stopReq ? '⏳ Đang dừng…' : '⏹ Dừng AutoCreat';
    b.disabled = !!A.stopReq;
    st.innerHTML = `<b>Đang chạy:</b> ${esc(A.name)} ${A.stepNo ? `(Bước ${A.stepNo}/${A.stepTotal}: ${esc(A.step)})` : ''}`;
  }

  async loadAuto() {
    try { this.renderAuto(await api(`${this.apiBase()}/device/${this.deviceId}/auto`)); } catch {}
  }

  async autoToggle() {
    if (this.AUTO.running) {
      if (!confirm(`[${this.label}] Dừng AutoCreat sau khi xong acc đang chạy?`)) return;
      try { await post(`${this.apiBase()}/device/${this.deviceId}/auto/stop`); } catch (e) { this.errToast(e); }
      return;
    }
    const auto = this.el('accAuto').checked;
    const name = auto ? '' : this.accName();
    if (!auto && !name) return;

    appState.acTarget = this;
    appState.acBody = { name, auto, overwrite: false };
    await this.loadProxy();
    const PX = this.PX;
    const has = !!(PX?.has && PX.state !== 'removing');
    $('acTitle').textContent = `Cấu hình AutoCreat — ${this.label} (#${this.deviceId})`;
    $('acInfo').textContent = (auto ? 'Tự đặt tên liên tục.' : `Tạo 1 acc "${name}".`) + ` Máy giả: ${this.pickBody().text}.`;
    $('acWifi').checked = true; $('acInsS').checked = true; $('acInsT').checked = false;
    $('acOpenS').checked = true; $('acOpenT').checked = false;
    $('acPxOwn').checked = has; $('acPxShared').checked = !has;
    $('acPxOwn').disabled = !(PX && PX.rented);
    $('acPxText').value = ''; $('acLink').value = ''; $('acLinkClear').checked = false;
    $('acPxProto').value = has && PX.protocol === 'socks5' ? 'socks5' : 'http';
    $('acPxSaved').textContent = has ? `Đang lưu: ${PX.host}:${PX.port}` : '';
    $('acLinkClearRow').hidden = !(has && PX.changeHost);
    acSync();
    $('acModal').showModal();
  }

  async autoStart(body) {
    let r, j;
    try {
      r = await fetch(`${this.apiBase()}/device/${this.deviceId}/auto/start`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      j = await r.json().catch(() => ({ ok: false, msg: 'Lỗi ' + r.status }));
    } catch (e) { toast('Không gửi được lệnh: ' + e.message, true); return; }
    if (j.exists && confirm(`${j.msg}\n\nGhi đè thư mục acc cũ?`)) {
      return this.autoStart({ ...body, name: j.name, auto: false, overwrite: true });
    }
    if (!j.ok) { toast(j.msg || 'Không chạy được AutoCreat', true); this.loadAuto(); return; }
    toast(`[${this.label}] Đã bắt đầu AutoCreat — ${j.name}`);
    this.BKPAGE = 1;
    setTimeout(() => this.loadProxy(), 800);
  }

  // ---------- SignalR Hub ----------
  initHub() {
    if (this.hub) { try { this.hub.stop(); } catch {} }
    const hub = new signalR.HubConnectionBuilder()
      .withUrl(`/rt/${this.key}/hub`)
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000])
      .build();
    this.hub = hub;

    hub.on('commandLog', (_cid, line) => this.logln(line));
    hub.on('commandStatus', (cid, status, result) => {
      if (status === 'sent') this.logsep();
      this.logln(result || '', status === 'done' ? 'ok' : status === 'failed' ? 'bad' : '');
      if (status === 'done' || status === 'failed') setTimeout(() => this.loadProxy(), 800);
      if (status === 'done' && cid !== this.CKWAIT) {
        setTimeout(() => {
          this.ALL_BK_AT = 0;
          this.loadDevice().then(() => this.loadBackups());
        }, 700);
      }
      if (cid === this.CKWAIT && (status === 'done' || status === 'failed')) {
        const bk = this.CKBK; this.CKWAIT = 0; this.CKBK = 0; this.ALL_BK_AT = 0; this.loadBackups();
        if (status === 'done') { toast(`[${this.label}] Đã đọc cookie mới`); setTimeout(() => this.showCookie(bk), 600); }
        else toast(result || 'Chưa đọc được cookie', true);
      }
      if (this.busy && cid === this.busyCmd && (status === 'done' || status === 'failed')) {
        this.busy = false; this.busyCmd = 0;
        setTimeout(() => this.startView(), 2500);
      }
    });
    hub.on('autoState', (a) => {
      const wasRunning = this.AUTO.running;
      this.renderAuto(a);
      if (wasRunning && !a.running) {
        this.ALL_BK_AT = 0;
        setTimeout(() => this.loadDevice().then(() => this.loadBackups()), 700);
      }
    });
    hub.on('deviceEvent', (level, source, msg) => this.logln(`[${source}] ${msg}`, level === 'error' ? 'bad' : ''));
    hub.on('deviceUpdated', async (devId) => {
      if (devId != +this.deviceId) return;
      const was = this.D?.status;
      await this.loadDevice();
      this.ALL_BK_AT = 0;
      this.loadBackups();
      this.loadProxy();
      if (this.viewOn && !this.P && (was !== this.D?.status || this.retryT)) {
        clearTimeout(this.retryT);
        this.retryT = null;
        this.VFAIL = 0;
        this.startView();
      }
    });

    const startHub = async () => {
      try {
        await hub.start();
        this.setHubPill('Hub: Kết nối', 'pill ok');
        await hub.invoke('WatchDevice', +this.deviceId);
      } catch {
        this.setHubPill('Hub: Thử lại…', 'pill warn');
        setTimeout(startHub, 4000);
      }
    };
    hub.onreconnecting(() => {
      this.setHubPill('Hub: Đang nối…', 'pill warn');
    });
    hub.onreconnected(() => {
      this.setHubPill('Hub: Kết nối', 'pill ok');
      hub.invoke('WatchDevice', +this.deviceId).catch(() => {});
      this.loadAuto();
    });
    startHub();
  }

  renderRestoreWatch(w) {
    const box = this.el('restoreNotice');
    const txt = this.el('restoreNoticeTxt');
    if (!box) return;
    if (w && w.status === 'waiting_confirm' && !w.acknowledged) {
      if (txt) txt.textContent = '✔ Đã khôi phục backup và cài Wifi';
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  }

  async syncRestoreWatch() {
    clearTimeout(this.restoreWatchT);
    this.restoreWatchT = null;
    try {
      const j = await api(`${this.apiBase()}/restore-watch`);
      const w = j?.watch || null;
      this.renderRestoreWatch(w);
      if (w && w.status === 'watching') {
        this.restoreWatchT = setTimeout(() => this.syncRestoreWatch(), 2200);
      }
    } catch {}
  }

  async ackRestoreNotice() {
    try {
      await post(`${this.apiBase()}/restore-watch/ack`, {});
    } catch {}
    const box = this.el('restoreNotice');
    if (box) box.hidden = true;
  }

  async reloadAll() {
    this.stopView();
    this.syncRestoreWatch();
    if (await this.loadDevice()) {
      this.loadBackups();
      this.loadAuto();
      this.loadProxy();
      this.loadCat();
      await this.loadHistory();
      this.initHub();
      this.startView();
    }
  }

  dispose() {
    clearTimeout(this.restoreWatchT);
    this.restoreWatchT = null;
    this.stopView();
    if (this.hub) { try { this.hub.stop(); } catch {} this.hub = null; }
  }
}

// ---------- Shared Modals ----------
window.acSync = () => {
  const own = $('acPxOwn').checked;
  $('acPxBox').hidden = !own;
  if (own) $('acWifi').checked = true;
  $('acWifi').disabled = own;
  $('acWifiNote').textContent = own ? 'cần cho proxy riêng' : '';
  const lock = (o, i, n) => {
    if ($(o).checked) $(i).checked = true;
    $(i).disabled = $(o).checked;
    $(n).textContent = $(o).checked ? 'cần để mở app' : '';
  };
  lock('acOpenS', 'acInsS', 'acInsSNote');
  lock('acOpenT', 'acInsT', 'acInsTNote');
};

window.acGo = () => {
  const slot = appState.acTarget;
  if (!slot) return;
  const own = $('acPxOwn').checked;
  const txt = $('acPxText').value.trim();
  if (own && !txt && !(slot.PX?.has && slot.PX.state !== 'removing')) {
    toast('Nhập proxy riêng hoặc chọn Dùng chung', true);
    return;
  }
  $('acModal').close();
  slot.autoStart({
    ...appState.acBody,
    ...slot.pickBody().sel,
    wifi: $('acWifi').checked,
    installShopee: $('acInsS').checked,
    installTiktok: $('acInsT').checked,
    openShopee: $('acOpenS').checked,
    openTiktok: $('acOpenT').checked,
    proxyMode: own ? 'own' : 'shared',
    proxyProtocol: $('acPxProto').value,
    proxyText: own ? txt : '',
    changeUrl: own ? $('acLink').value.trim() : '',
    clearChangeUrl: own && $('acLinkClear').checked,
  });
};

window.copyCookie = async () => {
  const t = $('ckText').value;
  if (!t) return;
  try { await navigator.clipboard.writeText(t); toast('Đã sao chép cookie'); }
  catch { $('ckText').select(); toast('Nhấn Ctrl+C để sao chép'); }
};

function renderNextAccRows() {
  const slot = appState.nextAccTarget;
  const tbody = $('nextAccList');
  const countEl = $('nextAccCount');
  if (!slot || !tbody) return;

  const q = ($('nextAccFilter')?.value || '').trim().toLowerCase();
  const list = appState.nextAccItems.filter((b) => {
    if (!q) return true;
    return [b.name, b.serial, b.model, b.note, b.shopeeUser].some((v) => v && String(v).toLowerCase().includes(q));
  });

  if (countEl) {
    countEl.textContent = `${list.length} acc (Lượt = 0)`;
    countEl.className = 'pill ' + (list.length ? 'ok' : 'warn');
  }

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="mute">Không có acc nào có Lượt = 0.</td></tr>';
    return;
  }

  const onMachine = (b) => slot.isBackupOnMachine(b);
  tbody.innerHTML = list.map((b) => slot.renderBackupRowHtml(b, onMachine(b))).join('');
  for (const node of tbody.querySelectorAll('[data-act]')) {
    node.addEventListener('click', () => slot.handleBackupAct(node.dataset.act, Number(node.dataset.bid)));
  }
}

async function scanNextAcc(slot) {
  const tbody = $('nextAccList');
  const countEl = $('nextAccCount');
  const btn = $('nextAccScanBtn');
  if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="mute">Đang quét tất cả backup có Lượt = 0…</td></tr>';
  if (countEl) { countEl.textContent = 'Đang quét…'; countEl.className = 'pill warn'; }
  if (btn) btn.disabled = true;

  try {
    const all = await slot.fetchAllBackups({ force: true });
    const zeroList = all.filter((b) => Number(b.restoreCount ?? 0) === 0);
    appState.nextAccItems = zeroList;
    renderNextAccRows();
  } catch (e) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="mute">Lỗi quét dữ liệu: ${esc(e.message)}</td></tr>`;
    if (countEl) { countEl.textContent = 'Lỗi'; countEl.className = 'pill bad'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openNextAccModal(slot) {
  appState.nextAccTarget = slot;
  appState.nextAccItems = [];
  $('nextAccTitle').textContent = `Acc tiếp theo (Lượt = 0) — ${slot.label} (#${slot.deviceId})`;
  $('nextAccFilter').value = '';
  $('nextAccModal').showModal();
  scanNextAcc(slot);
}

$('nextAccScanBtn')?.addEventListener('click', () => {
  if (appState.nextAccTarget) scanNextAcc(appState.nextAccTarget);
});
$('nextAccFilter')?.addEventListener('input', () => renderNextAccRows());

// ---------- Rotating Proxy Row List Panel ----------
const rotatingIds = new Set();

function fmtTime(ms) {
  return ms ? new Date(ms).toLocaleTimeString('vi-VN', { hour12: false }) : '—';
}

function fmtCountdown(msLeft) {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

function computeNextRotateAt(px) {
  let nextAt = px.nextRotateAt;
  if (!nextAt && px.rotateInterval > 0) {
    const baseMs = px.lastRotatedAt || (px.changeIpAt ? new Date(px.changeIpAt).getTime() : null) || (px.updatedAt ? new Date(px.updatedAt).getTime() : null);
    if (baseMs && Number.isFinite(baseMs)) {
      const iv = px.rotateInterval * 60 * 1000;
      nextAt = baseMs + iv;
      while (nextAt <= Date.now()) nextAt += iv;
    }
  }
  return nextAt;
}

function nextRotateHtml(px) {
  const nextAt = computeNextRotateAt(px);
  if (nextAt && nextAt > Date.now()) {
    return `<b>Còn ${fmtCountdown(nextAt - Date.now())}</b> <span class="small mute">(${fmtTime(nextAt)})</span>`;
  }
  return `<span style="color:var(--ok);font-weight:600">Sẵn sàng xoay ngay</span>`;
}

function renderRotCountdowns() {
  for (const px of appState.rotItems) {
    const html = nextRotateHtml(px);
    for (const cell of document.querySelectorAll(`[data-rot-next="${CSS.escape(String(px.id))}"]`)) {
      cell.innerHTML = html;
    }
  }
}

function syncMatchedRotAreas() {
  for (const slot of appState.slots.values()) slot.renderMatchedRot();
}

setInterval(renderRotCountdowns, 1000);

function renderRotTable() {
  const tbody = $('rotList');
  const countPill = $('rotCountPill');
  const items = appState.rotItems || [];
  if (countPill) {
    countPill.textContent = `${items.length} proxy`;
    countPill.className = 'pill ' + (items.length ? 'ok' : 'warn');
  }
  if (!tbody) return;

  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="mute">Chưa có proxy xoay nào.</td></tr>';
    syncMatchedRotAreas();
    return;
  }

  tbody.innerHTML = items.map((px) => {
    const active = String(px.statusName || '').toLowerCase() === 'completed';
    const stText = active ? 'Hoạt động' : (px.statusName || 'Sẵn sàng');
    const stCls = active ? 'ok' : 'warn';
    const fixedStr = px.fixedProxy || px.proxyString || (px.port ? `${px.ip}:${px.port}` : (px.ip || '—'));
    const ipHtml = px.ip
      ? `<div>${esc(px.ip)}</div>${px.prevIp ? `<div class="small mute">cũ: ${esc(px.prevIp)}</div>` : ''}`
      : '—';
    const cycle = px.rotateInterval > 0 ? `Mỗi ${px.rotateInterval} phút` : (px.ttlSec ? `Cooldown ${px.ttlSec}s` : 'Thủ công');
    const lastMs = px.lastRotatedAt || (px.changeIpAt ? new Date(px.changeIpAt).getTime() : null) || (px.updatedAt ? new Date(px.updatedAt).getTime() : null);
    const lastStr = lastMs ? dt(new Date(lastMs).toISOString()) : '—';
    const expStr = px.expiredAt ? dt(px.expiredAt) : '—';
    const busy = rotatingIds.has(String(px.id));

    return `<tr data-rot-row="${esc(px.id)}">
      <th class="nowrap">${esc(px.code)} · ${esc(px.protocol)}</th>
      <td class="nowrap"><span class="pill ${stCls}">${esc(stText)}</span></td>
      <td class="mono small rot-fixed-cell">${esc(fixedStr)}</td>
      <td class="mono small nowrap">${ipHtml}</td>
      <td class="nowrap">${esc(cycle)}</td>
      <td class="small">${esc(lastStr)}</td>
      <td class="nowrap" data-rot-next="${esc(px.id)}">${nextRotateHtml(px)}</td>
      <td class="small">${esc(expStr)}</td>
      <td>
        <div class="bkbtns">
          <button type="button" class="btn sm" data-rot-act="rotate" data-rot-id="${esc(px.id)}" ${busy ? 'disabled' : ''}>${busy ? '⏳ Đang xoay…' : '↻ Xoay'}</button>
          <button type="button" class="btn sm soft" data-rot-act="copy" data-rot-id="${esc(px.id)}" ${fixedStr && fixedStr !== '—' ? '' : 'disabled'}>Copy</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  for (const btn of tbody.querySelectorAll('[data-rot-act]')) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.rotId;
      if (btn.dataset.rotAct === 'rotate') rotateRotById(id);
      else if (btn.dataset.rotAct === 'copy') copyRotById(id);
    });
  }
  syncMatchedRotAreas();
}

async function loadRotProxies() {
  const pill = $('rotCountPill');
  try {
    const j = await api('/api/rot-proxy/list');
    appState.rotItems = j.items || [];
    renderRotTable();
  } catch (e) {
    if (pill) { pill.textContent = 'Lỗi API'; pill.className = 'pill bad'; }
    toast(`Proxy xoay: ${e.message}`, true);
  }
}
window.loadRotProxies = loadRotProxies;

async function rotateRotById(id) {
  const px = appState.rotItems.find((x) => String(x.id) === String(id));
  if (!px || rotatingIds.has(String(id))) return;
  rotatingIds.add(String(id));
  renderRotTable();

  try {
    const j = await post(`/api/rot-proxy/${encodeURIComponent(px.id)}/rotate`, {});
    if (j.ok) {
      px.prevIp = px.ip;
      if (j.ip) px.ip = j.ip;
      if (!px.fixedProxy && j.proxy) px.proxyString = j.proxy;
      if (j.lastRotatedAt) px.lastRotatedAt = j.lastRotatedAt;
      if (j.nextRotateAt) px.nextRotateAt = j.nextRotateAt;
      toast(`Đã xoay proxy ${px.code}: ${j.ip || j.proxy}`);
      setTimeout(() => { for (const s of appState.slots.values()) s.loadProxy(); }, 1000);
    } else {
      if (j.nextRotateAt) px.nextRotateAt = j.nextRotateAt;
      toast(j.msg || 'Chưa tới lượt xoay tiếp theo', true);
    }
  } catch (e) {
    toast(e.message, true);
  } finally {
    rotatingIds.delete(String(id));
    renderRotTable();
  }
}

async function copyRotById(id) {
  const px = appState.rotItems.find((x) => String(x.id) === String(id));
  const val = px?.fixedProxy || px?.proxyString;
  if (!val) return;
  try { await navigator.clipboard.writeText(val); toast(`Đã sao chép proxy ${px.code}`); }
  catch { toast('Không thể sao chép vào clipboard', true); }
}

// ---------- Global Ping Fallback & Auto-Recovery ----------
setInterval(async () => {
  if (appState.authRequired && !appState.authenticated) return;
  for (const s of appState.slots.values()) {
    if (s.P && s.P.wsPingAlive()) continue;
    try {
      const t0 = performance.now();
      await fetch(`${s.apiBase()}/ping`);
      s.updatePing(Math.round(performance.now() - t0));
    } catch {}
  }
}, 3000);

window.addEventListener('beforeunload', () => {
  for (const s of appState.slots.values()) s.dispose();
});
window.addEventListener('online', () => {
  for (const s of appState.slots.values()) {
    if (s.viewOn && !s.P) s.reconnect();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    for (const s of appState.slots.values()) {
      if (s.viewOn && !s.P && !s.busy) s.startView();
    }
  }
});

// ---------- Boot ----------
async function boot() {
  const cfg = await fetch('/api/config').then((r) => r.json()).catch(() => ({ nodes: [], authRequired: false, authenticated: true }));
  appState.authRequired = Boolean(cfg.authRequired);
  appState.authenticated = Boolean(cfg.authenticated);

  if (cfg.authRequired && !cfg.authenticated) {
    $('mainWrap').hidden = true;
    $('userPill').hidden = true;
    $('logoutBtn').hidden = true;
    if (!$('authModal').open) $('authModal').showModal();
    $('localUserInput').focus();
    return;
  }

  $('mainWrap').hidden = false;
  if (cfg.authRequired) {
    $('userPill').textContent = `👤 ${cfg.username || 'Admin'}`;
    $('userPill').hidden = false;
    $('logoutBtn').hidden = false;
  }

  for (const s of appState.slots.values()) s.dispose();
  appState.slots.clear();
  const grid = $('dualGrid');
  grid.innerHTML = '';

  const nodeList = cfg.nodes?.length ? cfg.nodes : [{ key: 'n2', label: 'Máy 2', deviceId: 19 }];
  for (const n of nodeList) {
    const slot = new PhoneSlot(n);
    appState.slots.set(n.key, slot);
    grid.appendChild(slot.root);
    restoreSlotRegStoreLocal(slot);
    renderRegResult(slot);
    renderRegHistory(slot);
  }
  if (nodeList[0]) setFocusedSlot(nodeList[0].key);
  initGlobalPhoneSizeControls();
  bindGlobalVoucherControls();

  const localActiveJob = loadLocalActiveRegJob();
  if (localActiveJob && localActiveJob.jobId && appState.slots.has(localActiveJob.slotKey)) {
    resumePendingRegAcc(appState.slots.get(localActiveJob.slotKey), localActiveJob);
  }

  bindSpcStModalEvents();
  bindAutoRegLoopEvents();
  renderAutoRegLoop();
  loadAppSettings();
  loadRotProxies();
  loadRegHistoryFromServer().then(() => {
    if (!getCentralRegHistory().length) importAccountsFromSheet(true);
  });
  loadRegAccount();
  loadAutoRegLoopStatus();
  await Promise.all(Array.from(appState.slots.values()).map((s) => s.reloadAll()));
}

async function loadAppSettings() {
  try {
    const localAddr = localStorage.getItem('tc-address-text') || '';
    if (localAddr) appState.addressText = localAddr;
  } catch {}
  try {
    const j = await api('/api/app-settings');
    if (j && j.ok) {
      if (j.addressText) {
        appState.addressText = j.addressText;
        try { localStorage.setItem('tc-address-text', j.addressText); } catch {}
      } else if (appState.addressText) {
        post('/api/app-settings', { addressText: appState.addressText }).catch(() => {});
      }
      let locWebhook = '';
      try { locWebhook = localStorage.getItem('tc-sheet-webhook-url') || ''; } catch {}
      if (j.sheetWebhookUrl) {
        try { localStorage.setItem('tc-sheet-webhook-url', j.sheetWebhookUrl); } catch {}
      } else if (locWebhook) {
        post('/api/app-settings', { sheetWebhookUrl: locWebhook }).catch(() => {});
      }
      const vBox = $('globalVoucherBox');
      if (vBox) {
        let locHasKey = false;
        let locVal = '';
        try {
          const raw = localStorage.getItem('tc-global-voucher');
          if (raw !== null) {
            locHasKey = true;
            locVal = raw;
          } else {
            for (const s of appState.slots.values()) {
              const oldRaw = localStorage.getItem(`tc-voucher-${s.key}`);
              if (oldRaw) { locHasKey = true; locVal = oldRaw; break; }
            }
          }
        } catch {}
        const srvVoucher = String(j.globalVoucher || Object.values(j.vouchersBySlot || {}).find((v) => String(v || '').trim()) || '');
        if (!locHasKey && srvVoucher) {
          vBox.value = srvVoucher;
          try { localStorage.setItem('tc-global-voucher', srvVoucher); } catch {}
        } else if (locHasKey) {
          vBox.value = locVal;
          if (!j.globalVoucher && locVal) {
            post('/api/app-settings', { globalVoucher: locVal }).catch(() => {});
          }
        }
      }
    }
  } catch {}
}

window.addEventListener('storage', (e) => {
  if (e.key === 'tc-address-text') {
    appState.addressText = e.newValue || '';
  } else if (e.key && e.key.startsWith('tc-voucher-')) {
    const sk = e.key.slice('tc-voucher-'.length);
    const s = appState.slots.get(sk);
    const vBox = s?.el('qVoucherBox');
    if (vBox && vBox.value !== (e.newValue || '')) vBox.value = e.newValue || '';
  }
});

function fitRowsScrollWrap(wrap, tbody, thead = null, maxRows = 3, startRow = null, afterFit = null) {
  if (!wrap || !tbody) return;
  const apply = () => {
    const rows = Array.from(tbody.querySelectorAll('tr')).filter((r) => !r.querySelector('td[colspan]'));
    if (rows.length <= maxRows) {
      wrap.style.maxBlockSize = '';
      if (afterFit) afterFit();
      return;
    }
    let startIdx = startRow ? rows.indexOf(startRow) : 0;
    if (startIdx < 0) startIdx = 0;
    if (startIdx > rows.length - maxRows) startIdx = Math.max(0, rows.length - maxRows);
    const cs = getComputedStyle(wrap);
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const headH = thead ? thead.getBoundingClientRect().height : 0;
    const rowsH = rows.slice(startIdx, startIdx + maxRows).reduce((sum, r) => sum + r.getBoundingClientRect().height, 0);
    if (rowsH > 0) wrap.style.maxBlockSize = `${Math.ceil(headH + rowsH + pad)}px`;
    if (afterFit) afterFit();
  };
  requestAnimationFrame(() => {
    apply();
    requestAnimationFrame(() => apply());
  });
}

function scrollOverviewRowToMiddle(wrap, tbody, targetRow, smooth = false) {
  if (!wrap || !tbody || !targetRow) return;
  const rows = Array.from(tbody.querySelectorAll('tr')).filter((r) => !r.querySelector('td[colspan]'));
  const idx = rows.indexOf(targetRow);
  const startIdx = idx > 1 ? Math.min(idx - 2, Math.max(0, rows.length - 5)) : 0;
  const startRow = rows[startIdx] || targetRow;
  fitRowsScrollWrap(wrap, tbody, null, 5, startRow, () => {
    const top = Math.max(0, startRow.offsetTop);
    if (smooth && typeof wrap.scrollTo === 'function') {
      wrap.scrollTo({ top, behavior: 'smooth' });
    } else {
      wrap.scrollTop = top;
    }
  });
}

let _refitTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(_refitTimer);
  _refitTimer = setTimeout(() => {
    for (const s of appState.slots.values()) {
      const qTbody = s.el('qBkList');
      const wrap = qTbody?.closest('.q-bk-wrap');
      const curRow = !s._overviewUserScrolled ? qTbody?.querySelector('tr.bk-row-current') : null;
      if (curRow) scrollOverviewRowToMiddle(wrap, qTbody, curRow, false);
      else fitRowsScrollWrap(wrap, qTbody, null, 5);
    }
    const cBox = $('centralAccBox');
    fitRowsScrollWrap(cBox, cBox?.querySelector('tbody'), cBox?.querySelector('thead'), 7);
  }, 120);
});

const VN_POPULAR_NAMES = [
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
const _recentGenNames = [];

function pickPopularVnName() {
  const pool = VN_POPULAR_NAMES.filter((n) => !_recentGenNames.includes(n));
  const src = pool.length ? pool : VN_POPULAR_NAMES;
  const picked = src[Math.floor(Math.random() * src.length)];
  _recentGenNames.push(picked);
  if (_recentGenNames.length > 12) _recentGenNames.shift();
  return picked;
}

function generateVnPhone099() {
  const prefixes = ['0998', '0997', '0996'];
  const pfx = prefixes[Math.floor(Math.random() * prefixes.length)];
  const tail = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
  return `${pfx}${tail}`;
}

const _recentGenAddrs = [];
const ADDR_LANDMARKS = [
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
const ADDR_DELIVERY_NOTES = [
  'tới đầu hẻm gọi ra lấy', 'gọi trước 5p', 'treo trước cổng',
  'gửi bảo vệ giúp', 'giao sau 17h', 'tới gọi mình ra nhận',
  'không nghe máy thì nhắn tin giúp', 'giao giờ hành chính', 'gửi chú bảo vệ đầu hẻm',
  'alô trước khi tới 10p', 'nhắn tin khi tới nơi', 'để ở kệ trước nhà giúp mình',
  'giao buổi chiều giúp mình', 'tới trước cổng bấm chuông', 'tới hẻm alo ra lấy liền',
];

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}
function pickOne(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateHouseOrAlleyPrefix(avoidRaw = '') {
  const letters = ['A', 'B', 'C', 'D'];
  for (let t = 0; t < 6; t++) {
    const mode = Math.random();
    let cand;
    if (mode < 0.25) {
      cand = `${randInt(12, 480)}/${randInt(1, 38)}`;
    } else if (mode < 0.45) {
      cand = `${randInt(10, 420)}${pickOne(letters)}`;
    } else if (mode < 0.62) {
      cand = `${randInt(12, 260)}/${randInt(2, 25)}${pickOne(letters)}`;
    } else if (mode < 0.78) {
      cand = pickOne([
        `Hẻm ${randInt(12, 280)}`,
        `Hẻm ${randInt(15, 190)}/${randInt(2, 18)}`,
        `Số ${randInt(3, 68)} hẻm ${randInt(12, 180)}`,
      ]);
    } else {
      cand = pickOne([
        `Đầu hẻm ${randInt(12, 220)}`,
        `Cuối hẻm ${randInt(15, 220)}`,
        `Nhà trọ hẻm ${randInt(11, 160)}`,
        `Trong hẻm ${randInt(14, 180)}`,
        `Nhà cuối hẻm ${randInt(12, 160)}`,
      ]);
    }
    if (!avoidRaw || !avoidRaw.startsWith(cand)) return cand;
  }
  return `${randInt(15, 390)}/${randInt(2, 29)}`;
}

function varyWardFormat(seg) {
  const s = String(seg || '').trim();
  const m = s.match(/^(?:Phường|phường|P\.?|p\.?)\s*(.+)$/);
  if (!m) return s;
  const wardName = m[1].trim();
  if (!wardName || /^\d+$/.test(wardName)) return s;
  const pfx = pickOne(['Phường ', 'P. ', 'P.', 'p. ']);
  return `${pfx}${wardName}`;
}

function parseAddressForCooking(rawLine) {
  let clean = String(rawLine || '').trim();
  // Remove existing parenthesized landmarks and common trailing delivery note clauses
  clean = clean.replace(/\([^)]*\)/g, ' ');
  clean = clean.replace(/\s*[-–·]\s*(?:gọi|tới|treo|gửi|giao|alô|nhắn|để|không nghe)[^,]*$/i, '');
  clean = clean.replace(/\s*,\s*(?:gọi trước|tới đầu hẻm|treo trước|gửi bảo vệ|giao sau|giao giờ|tới gọi|nhắn |alô )[^,]*$/i, '');
  clean = clean.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim();

  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;

  const adminRe = /^(?:Phường|P\.|p\.|Xã|Thị trấn|TT\.|Quận|Q\.|q\.|Huyện|H\.|Thành phố|TP\.|Tỉnh|Thủ Đức|TP\.?\s*HCM|Hồ Chí Minh|Hà Nội|Đà Nẵng|Bình Dương|Đồng Nai|Cần Thơ|Hải Phòng)/i;
  let adminIdx = parts.findIndex((p, idx) => idx > 0 && adminRe.test(p));
  if (adminIdx === -1 && parts.length > 1) adminIdx = 1;

  const frontParts = adminIdx > 0 ? parts.slice(0, adminIdx) : [parts[0]];
  const adminParts = adminIdx > 0 ? parts.slice(adminIdx) : [];

  const leadingPrefixRe = /^\s*(?:(Số(?:\s+nhà)?|Đầu\s+hẻm|Cuối\s+hẻm|Nhà\s+(?:trọ\s+)?(?:cuối\s+)?hẻm|Trong\s+hẻm|Dãy\s+trọ\s+hẻm|Hẻm|Ngõ|Ngách|Kiệt|Lô)\s+)?(\d+(?:[\/.\-]\d+)*[A-Za-z]?)(?:\s*(?:hẻm|ngõ|ngách)\s+\d+(?:[\/.\-]\d+)*[A-Za-z]?)?\s*[-–]?\s*/i;
  const buildingRe = /^(?:Chung cư|CC|Khu\s+dân\s+cư|KDC|Khu\s+đô\s+thị|KĐT|Tòa|Block|Lô|Căn\s+hộ|Landmark|Vinhomes|Masteri)(?=\s|$)/i;

  let coreStreet = '';
  let buildingName = '';
  let baseNum = '';
  let isAlley = false;

  for (const fp of frontParts) {
    if (!buildingName && buildingRe.test(fp) && frontParts.length > 1) {
      buildingName = fp;
      continue;
    }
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

  const normalizedAdmin = adminParts.map((seg, i) => (i === 0 ? varyWardFormat(seg) : seg)).join(', ');
  return {
    raw: rawLine,
    buildingName,
    coreStreet,
    adminTail: normalizedAdmin,
    baseNum,
    isAlley,
  };
}

function cookFromExistingPrefix(baseNum, isAlley) {
  const curDepth = (baseNum.match(/\//g) || []).length;
  const extraCount = curDepth === 0
    ? (Math.random() < 0.55 ? 2 : 1)
    : (curDepth === 1 ? (Math.random() < 0.8 ? 1 : 0) : 0);

  const subs = [];
  for (let i = 0; i < extraCount; i++) {
    subs.push(String(Math.floor(Math.random() * 48) + 1));
  }
  if (subs.length > 0 && !/[A-Za-z]$/.test(baseNum) && Math.random() < 0.2) {
    subs[subs.length - 1] += pickOne(['A', 'B']);
  }
  const combinedNum = subs.length ? `${baseNum}/${subs.join('/')}` : baseNum;

  if (isAlley) {
    const alleyLabel = pickOne(['Hẻm', 'hẻm', 'Đầu hẻm', 'Cuối hẻm', 'Nhà trọ hẻm', 'Trong hẻm']);
    return `${alleyLabel} ${combinedNum}`;
  }
  const r = Math.random();
  if (r < 0.55) return combinedNum;
  if (r < 0.8) return `Số ${combinedNum}`;
  return `Hẻm ${combinedNum}`;
}

function cookAddressFromBase(rawLine) {
  const parsed = parseAddressForCooking(rawLine);
  if (!parsed) return '';
  const { coreStreet, buildingName, adminTail, baseNum, isAlley } = parsed;
  const numOrAlley = baseNum
    ? cookFromExistingPrefix(baseNum, isAlley)
    : generateHouseOrAlleyPrefix(rawLine);
  const landmark = pickOne(ADDR_LANDMARKS);
  const note = pickOne(ADDR_DELIVERY_NOTES);
  const lmBare = landmark.replace(/^\(|\)$/g, '');

  const locPrimary = buildingName
    ? `${numOrAlley} ${coreStreet} (${buildingName})`
    : `${numOrAlley} ${coreStreet}`;
  const locFlipped = buildingName
    ? `${buildingName}, ${numOrAlley} ${coreStreet}`
    : `${coreStreet}, ${numOrAlley}`;

  const patterns = [
    () => adminTail ? `${locPrimary} ${landmark}, ${adminTail}, ${note}` : `${locPrimary} ${landmark}, ${note}`,
    () => adminTail ? `${locPrimary}, ${adminTail} ${landmark} - ${note}` : `${locPrimary} ${landmark} - ${note}`,
    () => adminTail ? `${locPrimary} (${note}; ${lmBare}), ${adminTail}` : `${locPrimary} (${note}; ${lmBare})`,
    () => adminTail ? `${locFlipped} ${landmark}, ${adminTail} (${note})` : `${locFlipped} ${landmark} (${note})`,
    () => adminTail ? `${locPrimary}, ${adminTail}, ${landmark} · ${note}` : `${locPrimary}, ${landmark} · ${note}`,
  ];
  return pickOne(patterns)();
}

function pickSavedAddress() {
  let raw = appState.addressText || '';
  if (!raw) {
    try { raw = localStorage.getItem('tc-address-text') || ''; } catch {}
  }
  const lines = String(raw).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return '';
  let baseLine = lines[0];
  if (lines.length > 1) {
    const pool = lines.filter((a) => !_recentGenAddrs.includes(a));
    const src = pool.length ? pool : lines;
    baseLine = src[Math.floor(Math.random() * src.length)];
    _recentGenAddrs.push(baseLine);
    if (_recentGenAddrs.length > Math.min(8, lines.length - 1)) _recentGenAddrs.shift();
  }
  return cookAddressFromBase(baseLine) || baseLine;
}

function sendGeneratedToSlot(slot, kind) {
  let val = '';
  let label = '';
  if (kind === 'addr') {
    val = pickSavedAddress();
    if (!val) {
      toast(`[${slot.label}] Chưa có địa chỉ — mở ⚙ Setting để nhập và lưu địa chỉ`, true);
      return;
    }
    label = 'Địa chỉ';
  } else {
    val = kind === 'phone' ? generateVnPhone099() : pickPopularVnName();
    label = kind === 'phone' ? 'SĐT' : 'Tên';
  }
  if (!slot.P) {
    toast(`[${slot.label}] Màn hình chưa kết nối (đã tạo ${label}: ${val})`, true);
    return;
  }
  slot.P.pasteText(val);
  toast(`[${slot.label}] Đã gửi ${label}: ${val}`);
}

function clampFloatingGenPos(slot) {
  const floatEl = slot.el('phoneGenFloat');
  const stage = slot.el('screenStage');
  if (!floatEl || !stage) return;
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  const fw = floatEl.offsetWidth;
  const fh = floatEl.offsetHeight;
  if (!sw || !sh || !fw || !fh) return;
  if (floatEl.style.left && floatEl.style.left !== 'auto') {
    const curL = parseFloat(floatEl.style.left) || 4;
    const maxL = Math.max(4, sw - fw - 4);
    floatEl.style.left = `${Math.min(maxL, Math.max(4, Math.round(curL)))}px`;
  }
  if (floatEl.style.top && floatEl.style.top !== 'auto') {
    const curT = parseFloat(floatEl.style.top) || 8;
    const maxT = Math.max(4, sh - fh - 4);
    floatEl.style.top = `${Math.min(maxT, Math.max(4, Math.round(curT)))}px`;
  }
}

function setupFloatingGenDrag(slot, onDragged) {
  const floatEl = slot.el('phoneGenFloat');
  const stage = slot.el('screenStage');
  if (!floatEl || !stage) return;

  try {
    const saved = JSON.parse(localStorage.getItem(`tc-gen-pos-${slot.key}`) || 'null');
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      floatEl.style.left = `${Math.max(4, saved.left)}px`;
      floatEl.style.top = `${Math.max(4, saved.top)}px`;
      floatEl.style.right = 'auto';
      requestAnimationFrame(() => clampFloatingGenPos(slot));
    }
  } catch {}
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => clampFloatingGenPos(slot));
    ro.observe(stage);
    ro.observe(floatEl);
  }
  window.addEventListener('resize', () => clampFloatingGenPos(slot));

  let dragState = null;
  floatEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const sRect = stage.getBoundingClientRect();
    const fRect = floatEl.getBoundingClientRect();
    dragState = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: fRect.left - sRect.left,
      origTop: fRect.top - sRect.top,
      stageW: sRect.width,
      stageH: sRect.height,
      boxW: fRect.width,
      boxH: fRect.height,
      moved: false,
    };
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.id) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 6) return;
    dragState.moved = true;
    floatEl.classList.add('is-dragging');
    const maxL = Math.max(4, dragState.stageW - dragState.boxW - 4);
    const maxT = Math.max(4, dragState.stageH - dragState.boxH - 4);
    const left = Math.min(maxL, Math.max(4, Math.round(dragState.origLeft + dx)));
    const top = Math.min(maxT, Math.max(4, Math.round(dragState.origTop + dy)));
    floatEl.style.left = `${left}px`;
    floatEl.style.top = `${top}px`;
    floatEl.style.right = 'auto';
  });

  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.id) return;
    const wasMoved = dragState.moved;
    dragState = null;
    floatEl.classList.remove('is-dragging');
    if (wasMoved) {
      if (onDragged) onDragged();
      try {
        localStorage.setItem(`tc-gen-pos-${slot.key}`, JSON.stringify({
          left: parseFloat(floatEl.style.left) || 4,
          top: parseFloat(floatEl.style.top) || 8,
        }));
      } catch {}
    }
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
}

// ---------- Tạo Account mới (/api/reg-acc/*) ----------
function saveSlotRegStoreLocal(slot) {
  try {
    localStorage.setItem(`tc-reg-store-${slot.key}`, JSON.stringify({
      history: slot.regHistory || [],
      selectedId: slot.regSelectedId || '',
    }));
  } catch {}
}

function restoreSlotRegStoreLocal(slot) {
  try {
    const raw = localStorage.getItem(`tc-reg-store-${slot.key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.history)) slot.regHistory = parsed.history;
      if (parsed?.selectedId) slot.regSelectedId = parsed.selectedId;
    } else {
      const legacyRaw = localStorage.getItem(`tc-reg-saved-${slot.key}`);
      if (legacyRaw) {
        const leg = JSON.parse(legacyRaw);
        if (leg?.data) {
          const item = {
            id: `reg_${leg.updatedAt || Date.now()}`,
            slotKey: slot.key,
            createdAt: leg.updatedAt || Date.now(),
            updatedAt: leg.updatedAt || Date.now(),
            data: leg.data,
            sheet: leg.sheet || null,
            sentUser: false,
            sentPass: false,
          };
          slot.regHistory = [item];
          slot.regSelectedId = item.id;
          saveSlotRegStoreLocal(slot);
        }
      }
    }
    const picked = slot.regHistory.find((x) => x.id === slot.regSelectedId) || slot.regHistory[0] || null;
    if (picked) {
      slot.regSelectedId = picked.id;
      slot.regState = {
        pending: false,
        itemId: picked.id,
        updatedAt: picked.updatedAt || picked.createdAt || 0,
        data: picked.data,
        sheet: picked.sheet || null,
      };
    }
  } catch {}
}

function syncRegControls() {
  const info = appState.regAcc;
  const configured = new Set(info?.smsConfigured || []);
  const allProviders = [...REG_PROVIDERS];
  for (const p of configured) {
    if (p && !allProviders.includes(p)) allProviders.push(p);
  }

  const sel = $('autoRegProvider');
  if (sel) {
    const prev = appState.autoRegLoop?.provider || sel.value;
    const ordered = [
      ...allProviders.filter((p) => configured.has(p)),
      ...allProviders.filter((p) => !configured.has(p)),
    ];
    sel.innerHTML = ordered
      .map((p) => `<option value="${esc(p)}">${esc(p)}${configured.has(p) ? ' ✓' : ''}</option>`)
      .join('');
    if (prev && ordered.includes(prev)) sel.value = prev;
    else if (ordered[0]) sel.value = ordered[0];
  }
  const platSel = $('autoRegPlatform');
  if (platSel && appState.autoRegLoop?.platform) {
    platSel.value = appState.autoRegLoop.platform === 'web' ? 'web' : 'mobile';
  }
  const backChk = $('autoRegBackSo');
  if (backChk && typeof appState.autoRegLoop?.allowBackSo === 'boolean') {
    backChk.checked = appState.autoRegLoop.allowBackSo;
  }

  const pill = $('autoRegAccountPill');
  if (pill) {
    if (info && info.ok) {
      const linkUrl = info.sheetUrl || (info.sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(info.sheetId)}/edit` : '');
      const sheetHtml = info.sheetConnected
        ? (linkUrl
            ? ` · Sheet: <a href="${esc(linkUrl)}" target="_blank" rel="noopener noreferrer" title="Mở Google Sheet">${esc(info.sheetTab || 'Trang tính1')} ↗</a>`
            : ` · Sheet: ${esc(info.sheetTab || 'OK')}`)
        : '';
      pill.innerHTML = `Credits: ${esc(info.credits)} · Hôm nay: ${esc(info.regToday)}${sheetHtml}`;
      pill.className = 'pill ' + (info.credits > 0 ? 'ok' : 'bad');
    } else {
      pill.textContent = 'Credits: —';
      pill.className = 'pill';
    }
  }
}

function mergeServerAndLocalRegHistory(localList = [], serverList = []) {
  const byKey = new Map();
  const itemKey = (it) => it.id || `${it.data?.phone || ''}|${it.data?.username || ''}|${it.createdAt || 0}`;
  for (const it of [...localList, ...serverList]) {
    if (!it || !it.data) continue;
    const k = itemKey(it);
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, { ...it });
    } else {
      const newer = (it.updatedAt || 0) >= (prev.updatedAt || 0) ? it : prev;
      const older = newer === it ? prev : it;
      byKey.set(k, {
        ...older,
        ...newer,
        data: { ...(older.data || {}), ...(newer.data || {}) },
        sentUser: Boolean(prev.sentUser || it.sentUser),
        sentPass: Boolean(prev.sentPass || it.sentPass),
        doneAt: Number(older.doneAt || newer.doneAt) || undefined,
        deviceInfo: newer.deviceInfo || older.deviceInfo || null,
      });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0));
}

function applyServerRegHistoryPayload(j) {
  if (!j) return;
  const needPushHistory = {};
  const needPushSelected = {};
  let hasUnsyncedLocal = false;

  const poolItems = [];
  for (const [k, arr] of Object.entries(j.historyBySlot || {})) {
    if (!appState.slots.has(k) && Array.isArray(arr)) {
      poolItems.push(...arr);
    }
  }
  appState.poolRegHistory = poolItems;

  for (const s of appState.slots.values()) {
    const srvList = Array.isArray(j.historyBySlot?.[s.key]) ? j.historyBySlot[s.key] : [];
    const localList = Array.isArray(s.regHistory) ? s.regHistory : [];
    if (localList.length) {
      const srvIds = new Set(srvList.map((x) => x.id));
      for (const loc of localList) {
        const srvMatch = srvList.find((x) => x.id === loc.id);
        if (!srvMatch || (!srvMatch.sentUser && loc.sentUser) || (!srvMatch.sentPass && loc.sentPass) || (!srvMatch.data?.spc_st && loc.data?.spc_st)) {
          hasUnsyncedLocal = true;
        }
        if (!srvIds.has(loc.id)) hasUnsyncedLocal = true;
      }
      if (hasUnsyncedLocal) {
        needPushHistory[s.key] = localList;
        if (s.regSelectedId) needPushSelected[s.key] = s.regSelectedId;
      }
    }

    if (srvList.length || localList.length) {
      s.regHistory = mergeServerAndLocalRegHistory(localList, srvList);
      const srvSel = j.selectedBySlot?.[s.key];
      const targetId = s.regSelectedId || srvSel || s.regHistory[0]?.id || '';
      const picked = s.regHistory.find((x) => x.id === targetId) || s.regHistory[0] || null;
      if (picked) {
        s.regSelectedId = picked.id;
        if (!s.regState?.pending) {
          s.regState = {
            pending: false,
            itemId: picked.id,
            apiCreatedAt: picked.apiCreatedAt || picked.data?.timeCreated || picked.createdAt || '',
            createdAt: picked.createdAt || picked.updatedAt || Date.now(),
            updatedAt: picked.updatedAt || picked.createdAt || Date.now(),
            data: picked.data,
            sheet: picked.sheet || null,
          };
        }
      }
      saveSlotRegStoreLocal(s);
      renderRegResult(s);
      renderRegHistory(s);
    }
  }

  if (j.activeJob && j.activeJob.jobId && j.activeJob.slotKey && !String(j.activeJob.jobId).startsWith('auto_')) {
    const activeSlot = appState.slots.get(j.activeJob.slotKey);
    if (activeSlot && !appState.regActive) {
      resumePendingRegAcc(activeSlot, j.activeJob);
    } else if (appState.regActive && appState.regActive.jobId === j.activeJob.jobId) {
      if (j.activeJob.step) appState.regActive.step = j.activeJob.step;
      if (j.activeJob.logLine) appState.regActive.logLine = j.activeJob.logLine;
      syncRegControls();
    }
  } else if ('activeJob' in j && !j.activeJob && !appState.regActive) {
    clearLocalActiveRegJob();
  }

  if (hasUnsyncedLocal && Object.keys(needPushHistory).length) {
    post('/api/reg-acc/sync', { historyBySlot: needPushHistory, selectedBySlot: needPushSelected }).catch(() => {});
  }
}

async function loadRegHistoryFromServer() {
  try {
    const j = await api('/api/reg-acc/history');
    applyServerRegHistoryPayload(j);
  } catch {}
}

const REG_KEYS_CACHE_LS = 'tc_reg_keys_v1';
let _regKeysRestored = false;

function saveLocalRegKeysCache(cfg) {
  try {
    const cur = JSON.parse(localStorage.getItem(REG_KEYS_CACHE_LS) || '{}');
    const next = {
      vubelApiKey: cfg.vubelApiKey || cur.vubelApiKey || '',
      nganmiuKey1: ('nganmiuKey1' in cfg) ? cfg.nganmiuKey1 : (cur.nganmiuKey1 || ''),
      nganmiuKey2: ('nganmiuKey2' in cfg) ? cfg.nganmiuKey2 : (cur.nganmiuKey2 || ''),
    };
    localStorage.setItem(REG_KEYS_CACHE_LS, JSON.stringify(next));
  } catch {}
}

function readLocalRegKeysCache() {
  try {
    return JSON.parse(localStorage.getItem(REG_KEYS_CACHE_LS) || '{}') || {};
  } catch { return {}; }
}

async function loadRegAccount(showToast = false) {
  try {
    const j = await api('/api/reg-acc/account');
    appState.regAcc = j;
    const prevSheetId = (() => { try { return localStorage.getItem('tc_reg_sheet_id') || ''; } catch { return ''; } })();
    if (j.sheetId) {
      try { localStorage.setItem('tc_reg_sheet_id', j.sheetId); } catch {}
    }
    syncNganmiuKeyInput(j);
    if (j.sheetId && prevSheetId !== j.sheetId) {
      for (const s of appState.slots.values()) {
        s.regHistory = [];
        s.regSelectedId = '';
        s.regState = null;
        try { localStorage.removeItem(`tc-reg-store-${s.key}`); } catch {}
      }
      await importAccountsFromSheet(true);
    } else {
      applyServerRegHistoryPayload(j);
    }
    syncRegControls();
    if (showToast) toast(`Credits tạo acc: ${j.credits} (hôm nay: ${j.regToday})`);
  } catch (e) {
    if (e.message !== 'auth') {
      if (!_regKeysRestored) {
        _regKeysRestored = true;
        const cached = readLocalRegKeysCache();
        if (cached.vubelApiKey) {
          try {
            await post('/api/reg-acc/sms-key', {
              vubelApiKey: cached.vubelApiKey,
              nganmiuKey1: cached.nganmiuKey1 || '',
              nganmiuKey2: cached.nganmiuKey2 || '',
            });
            return await loadRegAccount(showToast);
          } catch {}
        }
      }
      syncRegControls();
      const pill = $('autoRegAccountPill');
      if (pill) { pill.textContent = 'Lỗi key'; pill.className = 'pill bad'; }
      if (showToast) toast(`Tạo Account: ${e.message}`, true);
    }
  }
}

function copyRegVal(label, val) {
  if (!val) return;
  navigator.clipboard?.writeText(val).then(
    () => toast(`Đã sao chép ${label}`),
    () => toast('Trình duyệt chặn ghi clipboard', true)
  );
}

function findCentralItem(itemId) {
  if (!itemId) return null;
  const pf = (appState.poolRegHistory || []).find((x) => x && x.id === itemId);
  if (pf) return pf;
  for (const s of appState.slots.values()) {
    const f = (s.regHistory || []).find((x) => x && x.id === itemId);
    if (f) return f;
  }
  return getCentralRegHistory().find((x) => x && x.id === itemId) || null;
}

function getCentralRegHistory() {
  const byKey = new Map();
  const sources = [appState.poolRegHistory || []];
  for (const s of appState.slots.values()) {
    sources.push(s.regHistory || []);
  }
  for (const list of sources) {
    for (const it of list) {
      if (!it || !it.data) continue;
      const uNorm = String(it.data.username || '').trim().toLowerCase();
      const k = uNorm || String(it.data.phone || '').trim() || it.id;
      const prev = byKey.get(k);
      if (!prev) {
        byKey.set(k, { ...it });
      } else {
        byKey.set(k, {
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
  return Array.from(byKey.values());
}

function markRegFieldSent(slot, itemId, field = 'other') {
  const targetId = itemId || slot.regState?.itemId || slot.regSelectedId || '';
  if (!targetId) return;
  let item = (slot.regHistory || []).find((x) => x.id === targetId);
  if (!item) {
    const central = findCentralItem(targetId);
    if (central) {
      item = { ...central };
      slot.regHistory = [item, ...(slot.regHistory || [])];
    }
  }
  if (!item) return;
  if (field === 'username') item.sentUser = true;
  if (field === 'password') item.sentPass = true;
  if (item.sentUser && item.sentPass && !item.doneAt) {
    item.doneAt = Date.now();
  }
  const devInfo = {
    deviceId: slot.D?.deviceId || slot.deviceId || '',
    label: slot.label || '',
    model: slot.D?.model || '',
    serial: slot.D?.currentSerial || '',
    sentAt: Date.now(),
  };
  if (devInfo.model || devInfo.serial || devInfo.deviceId) {
    item.deviceInfo = devInfo;
  }
  item.updatedAt = Date.now();
  for (const s of appState.slots.values()) {
    const other = (s.regHistory || []).find((x) => x.id === targetId);
    if (other && other !== item) {
      if (field === 'username') other.sentUser = true;
      if (field === 'password') other.sentPass = true;
      if (item.doneAt && !other.doneAt) other.doneAt = item.doneAt;
      if (item.deviceInfo) other.deviceInfo = item.deviceInfo;
      other.updatedAt = item.updatedAt;
      saveSlotRegStoreLocal(s);
    }
  }
  saveSlotRegStoreLocal(slot);
  renderRegHistory(slot);
  syncFloatingRegButtons(slot);
  post('/api/reg-acc/mark-sent', {
    slotKey: slot.key,
    id: targetId,
    field: field || 'other',
    doneAt: item.doneAt || undefined,
    deviceInfo: item.deviceInfo || null,
  }).then((res) => {
    if (res?.item?.doneTimeStr) {
      item.doneTimeStr = res.item.doneTimeStr;
      renderCentralAccountTable();
    }
  }).catch(() => {});
}

function sendRegValToPhone(slot, label, val, fieldKey = '', itemId = '') {
  if (!val) return;
  if (!slot.P) { toast(`[${slot.label}] Màn hình chưa kết nối`, true); return; }
  if (fieldKey === 'username' || fieldKey === 'password') {
    const targetId = itemId || slot.regState?.itemId || slot.regSelectedId || '';
    const item = targetId ? ((slot.regHistory || []).find((x) => x.id === targetId) || findCentralItem(targetId)) : null;
    if (item && item.sentUser && item.sentPass) {
      const accName = item.data?.username || val;
      if (!confirm(`[${slot.label}] Cảnh báo trùng acc: Tài khoản "${accName}" đã ở trạng thái ĐÃ LÀM.\nBạn vẫn muốn tiếp tục gửi ${label}?`)) {
        return;
      }
    }
  }
  slot.P.pasteText(val);
  toast(`[${slot.label}] Đã gửi ${label} vào máy`);
  markRegFieldSent(slot, itemId, fieldKey || 'other');
}

function getCentralAccSortMode() {
  const sel = $('centralAccSortMode');
  if (sel && (sel.value === 'oldest' || sel.value === 'newest')) return sel.value;
  try {
    const v = localStorage.getItem('tc-acc-sort-mode');
    if (v === 'oldest' || v === 'newest') return v;
  } catch {}
  return 'newest';
}

function selectNextUnusedRegAccount(slot) {
  const takenIds = new Set();
  const takenUsers = new Set();
  for (const s of appState.slots.values()) {
    if (s.key !== slot.key && s.regSelectedId) {
      takenIds.add(s.regSelectedId);
      const u = String(s.regState?.data?.username || '').trim().toLowerCase();
      if (u) takenUsers.add(u);
    }
  }
  const oldestFirst = getCentralAccSortMode() === 'oldest';
  const unused = getCentralRegHistory()
    .filter((it) => !(it.sentUser && it.sentPass) && !it.cancelF02)
    .sort((a, b) => (oldestFirst ? regItemTimeMs(a) - regItemTimeMs(b) : regItemTimeMs(b) - regItemTimeMs(a)));
  if (!unused.length) {
    toast(`[${slot.label}] Không còn acc chưa làm`, true);
    return;
  }
  const picked = unused.find((it) => {
    if (takenIds.has(it.id)) return false;
    const u = String(it.data?.username || '').trim().toLowerCase();
    if (u && takenUsers.has(u)) return false;
    return true;
  });
  if (!picked) {
    toast(`[${slot.label}] Các acc chưa làm đều đang được máy khác chọn`, true);
    return;
  }
  selectRegHistoryItem(slot, picked.id);
  toast(`[${slot.label}] Đã chọn acc tiếp theo: ${picked.data?.username || picked.id}`);
}

let _globalVoucherBound = false;
function bindGlobalVoucherControls() {
  const vBox = $('globalVoucherBox');
  const vBtn = $('globalVoucherBtn');
  if (vBox) {
    try {
      const sv = localStorage.getItem('tc-global-voucher');
      if (sv !== null) vBox.value = sv;
    } catch {}
  }
  if (_globalVoucherBound) return;
  _globalVoucherBound = true;
  let vSyncT = null;
  vBox?.addEventListener('input', () => {
    const val = vBox.value;
    try { localStorage.setItem('tc-global-voucher', val); } catch {}
    clearTimeout(vSyncT);
    vSyncT = setTimeout(() => {
      post('/api/app-settings', { globalVoucher: val }).catch(() => {});
    }, 350);
  });
  const sendGlobalVoucher = () => {
    const target = appState.slots.get(appState.activeKey) || Array.from(appState.slots.values())[0];
    if (!target) { toast('Chưa có máy nào', true); return; }
    target.doSendVoucher();
  };
  vBox?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendGlobalVoucher();
    }
  });
  vBtn?.addEventListener('click', sendGlobalVoucher);
}
let _globalPhoneSizeBound = false;
function initGlobalPhoneSizeControls() {
  const DEF_W = 240;
  const MIN_W = 120;
  const MAX_W = 460;
  const STEP = 35;
  const applyAll = (rawW, persist = true) => {
    const w = Math.min(MAX_W, Math.max(MIN_W, Math.round(Number(rawW) || DEF_W)));
    appState.globalPhoneW = w;
    for (const s of appState.slots.values()) {
      const body = s.el('phoneBody');
      if (body) {
        if (w === DEF_W) body.style.removeProperty('--phone-col-w');
        else body.style.setProperty('--phone-col-w', `${w}px`);
      }
    }
    const up = $('globalSizeUpBtn');
    const down = $('globalSizeDownBtn');
    if (up) up.disabled = w >= MAX_W;
    if (down) down.disabled = w <= MIN_W;
    if (persist) {
      try {
        if (w === DEF_W) localStorage.removeItem('tc-phone-w-all');
        else localStorage.setItem('tc-phone-w-all', String(w));
      } catch {}
    }
  };
  let savedW = DEF_W;
  try {
    const sv = Number(localStorage.getItem('tc-phone-w-all'));
    if (Number.isFinite(sv) && sv >= MIN_W && sv <= MAX_W) savedW = sv;
  } catch {}
  applyAll(savedW, false);
  if (_globalPhoneSizeBound) return;
  _globalPhoneSizeBound = true;
  $('globalSizeUpBtn')?.addEventListener('click', () => applyAll((appState.globalPhoneW || DEF_W) + STEP));
  $('globalSizeResetBtn')?.addEventListener('click', () => applyAll(DEF_W));
  $('globalSizeDownBtn')?.addEventListener('click', () => applyAll((appState.globalPhoneW || DEF_W) - STEP));
}

function regApiCreatedAt(src, data = null) {
  const d = data || src?.data || {};
  return d.time_reg || d.timeCreated || d.createdAt || d.created_at || d.time || d.ctime
    || src?.apiCreatedAt || src?.createdAt || src?.updatedAt || '';
}

function selectRegHistoryItem(slot, itemId) {
  if (!slot) return;
  let item = (slot.regHistory || []).find((x) => x.id === itemId);
  if (!item) {
    const central = findCentralItem(itemId);
    if (!central) return;
    item = { ...central };
    slot.regHistory = [item, ...(slot.regHistory || [])];
  }
  slot.regSelectedId = item.id;
  slot.regState = {
    pending: false,
    itemId: item.id,
    apiCreatedAt: item.apiCreatedAt || item.data?.timeCreated || item.createdAt || '',
    createdAt: item.createdAt || item.updatedAt || Date.now(),
    updatedAt: item.updatedAt || item.createdAt || Date.now(),
    data: item.data,
    sheet: item.sheet || null,
  };
  saveSlotRegStoreLocal(slot);
  renderRegResult(slot);
  renderRegHistory(slot);
  post('/api/reg-acc/select', { slotKey: slot.key, id: item.id }).catch(() => {});
}

function upsertRegHistoryItem(slot, data, sheet = null, serverItem = null, preserveSelection = true) {
  const now = Date.now();
  const item = serverItem && serverItem.id
    ? { ...serverItem, sentUser: Boolean(serverItem.sentUser), sentPass: Boolean(serverItem.sentPass) }
    : {
        id: `reg_${now}_${Math.random().toString(36).slice(2, 7)}`,
        slotKey: slot.key,
        apiCreatedAt: data?.timeCreated || data?.createdAt || now,
        createdAt: now,
        updatedAt: now,
        data,
        sheet: sheet || null,
        sentUser: false,
        sentPass: false,
      };
  slot.regHistory = [item, ...(slot.regHistory || []).filter((x) => x.id !== item.id)];
  const prevSelId = slot.regSelectedId || slot.regState?.itemId || '';
  const keepExisting = preserveSelection && Boolean(prevSelId && prevSelId !== item.id && slot.regHistory.some((x) => x.id === prevSelId));
  if (keepExisting) {
    if (slot.regState) slot.regState.pending = false;
  } else {
    slot.regSelectedId = item.id;
    slot.regState = {
      pending: false,
      itemId: item.id,
      apiCreatedAt: item.apiCreatedAt || item.data?.timeCreated || item.createdAt || now,
      createdAt: item.createdAt || now,
      updatedAt: item.updatedAt || now,
      data: item.data,
      sheet: item.sheet || null,
    };
  }
  saveSlotRegStoreLocal(slot);
  renderRegResult(slot);
  renderRegHistory(slot);
}

function syncFloatingRegButtons(slot) {
  const d = slot.regState?.data || {};
  const itemId = slot.regState?.itemId || slot.regSelectedId || '';
  const item = itemId ? (slot.regHistory || []).find((x) => x.id === itemId) : null;
  const isDone = Boolean(item && item.sentUser && item.sentPass);
  for (const id of ['floatUserBtn', 'sideUserBtn']) {
    const uBtn = slot.el(id);
    if (uBtn) {
      const hasVal = Boolean(d.username);
      uBtn.textContent = d.username || 'User: —';
      uBtn.title = d.username ? `Username: ${d.username} (${isDone ? 'Đã làm' : 'Chưa làm'} — Click để gửi)` : 'Chưa có Username';
      uBtn.classList.toggle('is-empty', !hasVal);
      uBtn.classList.toggle('is-todo', hasVal && !isDone);
      uBtn.classList.toggle('is-done', hasVal && isDone);
    }
  }
  for (const id of ['floatPassBtn', 'sidePassBtn']) {
    const pBtn = slot.el(id);
    if (pBtn) {
      const hasVal = Boolean(d.password);
      pBtn.textContent = d.password || 'Pass: —';
      pBtn.title = d.password ? `Mật khẩu: ${d.password} (${isDone ? 'Đã làm' : 'Chưa làm'} — Click để gửi)` : 'Chưa có Mật khẩu';
      pBtn.classList.toggle('is-empty', !hasVal);
      pBtn.classList.toggle('is-todo', hasVal && !isDone);
      pBtn.classList.toggle('is-done', hasVal && isDone);
    }
  }
  const apBox = slot.el('sideApproveBox');
  const apBtn = slot.el('sideApproveBtn');
  if (apBtn) {
    const hasAcc = Boolean(d.username || d.phone);
    if (apBox) apBox.hidden = !hasAcc;
    apBtn.hidden = !hasAcc;
    if (hasAcc) {
      const apKey = itemId || d.phone || d.username || '';
      const ap = (slot._autoApprove && slot._autoApprove.key === apKey) ? slot._autoApprove : null;
      apBtn.disabled = Boolean(ap?.enabling);
      apBtn.className = ap?.active ? 'btn sm reg-approve-on' : 'btn sm soft';
      apBtn.textContent = ap?.enabling
        ? '⏳ Đang bật…'
        : (ap?.active ? (ap.approvedCount > 0 ? `✓ Auto (${ap.approvedCount})` : '✓ Đang duyệt') : 'Login Approved');
      apBtn.title = ap?.active
        ? 'Đã bật xác minh mật khẩu điện tử — tự động phê duyệt mọi yêu cầu đăng nhập (Click để tắt)'
        : 'Bật xác minh mật khẩu điện tử & tự động phê duyệt yêu cầu đăng nhập';
    }
  }
  const cBtn = slot.el('sideCancelF02Btn');
  if (cBtn) {
    const curItem = itemId ? (slot.regHistory || []).find((x) => x.id === itemId) : null;
    const isCancelled = Boolean(curItem?.cancelF02);
    cBtn.disabled = !itemId;
    cBtn.className = isCancelled ? 'btn sm bad' : 'btn sm soft';
    cBtn.textContent = isCancelled ? '✓ Hủy/F02/M02' : 'Hủy/F02/M02';
    cBtn.title = itemId
      ? (isCancelled ? 'Đã đánh dấu Hủy/F02/M02 (cột H Sheet) — Click để đồng bộ lại' : 'Tick Hủy/F02 cho acc hiện tại và đồng bộ lên Sheet cột H')
      : 'Chưa chọn tài khoản';
  }
}

function renderRegResult(slot) {
  syncFloatingRegButtons(slot);
  const box = slot.el('regResult');
  if (!box) return;
  const st = slot.regState || {};
  const d = st.data || {};
  const itemId = st.itemId || slot.regSelectedId || '';
  const trunc = (v, n = 16) => (v && String(v).length > n ? String(v).slice(0, n) + '…' : (v || '—'));

  const statusHtml = (!st.pending && st.errorMsg)
    ? `<div class="reg-status-bar"><span class="small" style="color:var(--bad)">✖ ${esc(st.errorMsg)}</span></div>`
    : '';

  const ivs = st.ivs || null;
  const ivsHtml = ivs ? `
    <div class="reg-val-row" style="padding-top:4px">
      <span class="pill warn">IVS: ${esc(ivs.msg || 'Chọn xác minh')}</span>
      ${!ivs.polling ? `
        <button type="button" class="btn xs soft" data-ivs-m="device">Xác minh App</button>
        <button type="button" class="btn xs soft" data-ivs-m="email">Email</button>
        <button type="button" class="btn xs soft" data-ivs-m="qr">QR</button>
      ` : `<span class="small mute">Đang chờ xác nhận…</span>`}
    </div>
  ` : '';

  const stErrHtml = '';
  const createdRaw = regApiCreatedAt(st, d);
  const createdStr = createdRaw ? dt(createdRaw) : '—';
  const apKey = itemId || d.phone || d.username || '';
  const ap = (slot._autoApprove && slot._autoApprove.key === apKey) ? slot._autoApprove : null;
  const apBtnCls = ap?.active ? 'btn xs reg-approve-on' : 'btn xs soft';
  const apBtnLabel = ap?.enabling
    ? '⏳ Đang bật…'
    : (ap?.active ? (ap.approvedCount > 0 ? `✓ Auto (${ap.approvedCount})` : '✓ Đang duyệt') : 'Login Approved');
  const apBtnTitle = ap?.active
    ? 'Đã bật xác minh mật khẩu điện tử — đang tự động phê duyệt mọi yêu cầu đăng nhập (Click để tắt)'
    : 'Bật xác minh mật khẩu điện tử & tự động phê duyệt tất cả yêu cầu đăng nhập';

  box.innerHTML = `
    ${statusHtml}
    <div class="reg-active-wrap scroller">
      <table class="reg-tbl">
        <thead>
          <tr>
            <th>Username</th>
            <th>Mật khẩu</th>
            <th>Time Created</th>
            <th>Login Approved</th>
            <th>Cookie SPC_ST</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td${d.username ? ` class="reg-send-cell" data-rsend="username" tabindex="0" role="button" title="Click để gửi Username vào máy"` : ''}>
              <span class="mono">${esc(d.username || '—')}</span>
            </td>
            <td${d.password ? ` class="reg-send-cell" data-rsend="password" tabindex="0" role="button" title="Click để gửi Mật khẩu vào máy"` : ''}>
              <span class="mono">${esc(d.password || '—')}</span>
            </td>
            <td>
              <span class="small mute">${esc(createdStr)}</span>
            </td>
            <td>
              <button type="button" class="${apBtnCls}" data-reg-approve title="${esc(apBtnTitle)}"${ap?.enabling ? ' disabled' : ''}>${esc(apBtnLabel)}</button>
            </td>
            <td>
              <button type="button" class="btn xs" data-reg-fetch-st>${slot._fetchingSt ? '⏳ Đang lấy…' : 'Lấy SPC_ST'}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    ${stErrHtml}
  `;

  const labels = {
    phone: 'SĐT', password: 'Mật khẩu', username: 'Username',
    accountLine: 'Dòng acc', spc_st: 'SPC_ST', cookie_vubel: 'cookie_vubel', spc_f: 'SPC_F',
  };
  for (const cell of box.querySelectorAll('[data-rsend]')) {
    const key = cell.dataset.rsend;
    const sendFn = () => sendRegValToPhone(slot, labels[key] || key, d[key], key, itemId);
    cell.addEventListener('click', sendFn);
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        sendFn();
      }
    });
  }
  box.querySelector('[data-reg-approve]')?.addEventListener('click', () => toggleRegAutoApprove(slot));
  box.querySelector('[data-reg-fetch-st]')?.addEventListener('click', () => openSpcStModal(slot));
  if (appState.spcStModalSlotKey === slot.key && $('spcStModal')?.open) renderSpcStModal();
}

function dtShort(v) {
  if (!v) return '—';
  const d = parseAnyDate(v);
  if (!d) return String(v);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function regItemTimeMs(it) {
  const rawT = regApiCreatedAt(it, it?.data);
  const d = parseAnyDate(rawT);
  if (d) return d.getTime();
  return Number(it?.createdAt) || Number(it?.updatedAt) || 0;
}

function renderCentralAccountTable() {
  const box = $('centralAccBox');
  const stats = $('centralAccStats');
  if (!box) return;
  const oldestFirst = getCentralAccSortMode() === 'oldest';
  const list = getCentralRegHistory().sort((a, b) => {
    const da = Boolean(a.sentUser && a.sentPass);
    const db = Boolean(b.sentUser && b.sentPass);
    if (da !== db) return da ? 1 : -1;
    if (!da) return oldestFirst ? regItemTimeMs(a) - regItemTimeMs(b) : regItemTimeMs(b) - regItemTimeMs(a);
    const ta = Number(a.doneAt) || Number(a.updatedAt) || regItemTimeMs(a);
    const tb = Number(b.doneAt) || Number(b.updatedAt) || regItemTimeMs(b);
    return tb - ta;
  });
  const todoCount = list.filter((it) => !(it.sentUser && it.sentPass)).length;
  if (stats) stats.textContent = `Chưa làm: ${todoCount} · Tổng: ${list.length}`;

  if (!list.length) {
    box.innerHTML = `
      <table class="reg-hist-tbl">
        <thead><tr><th>Chọn</th><th>Status (0)</th><th>User</th><th>Pass</th><th>Thời gian</th><th>Thời gian làm</th><th>Máy</th><th>Hủy/F02</th><th>Xong</th></tr></thead>
        <tbody><tr><td colspan="9" class="mute small">Chưa có tài khoản nào trên Sheet.</td></tr></tbody>
      </table>
    `;
    return;
  }

  const slotList = Array.from(appState.slots.values());

  box.innerHTML = `
    <table class="reg-hist-tbl">
      <thead>
        <tr>
          <th>Chọn</th>
          <th>Status (${todoCount})</th>
          <th>User</th>
          <th>Pass</th>
          <th>Thời gian</th>
          <th>Thời gian làm</th>
          <th>Máy</th>
          <th>Hủy/F02</th>
          <th>Xong</th>
        </tr>
      </thead>
      <tbody>
        ${list.map((it) => {
          const d = it.data || {};
          const done = Boolean(it.sentUser && it.sentPass);
          const picked = slotList.some((s) => s.regSelectedId === it.id);
          const apiTime = regApiCreatedAt(it, d);
          const doneTimeDisplay = it.doneTimeStr
            ? dtShort(it.doneTimeStr)
            : (it.doneAt ? dtShort(it.doneAt) : (done && it.updatedAt ? dtShort(it.updatedAt) : '—'));
          const devTxt = it.deviceInfo && (it.deviceInfo.label || it.deviceInfo.model || it.deviceInfo.serial)
            ? [it.deviceInfo.label, it.deviceInfo.model, it.deviceInfo.serial].filter(Boolean).join(' · ')
            : '—';
          const slotPickHtml = slotList.map((s) => {
            const isSel = s.regSelectedId === it.id;
            const shortLbl = s.label.replace('Máy ', 'M');
            return `<button type="button" class="btn xs ${isSel ? '' : 'soft'}" data-central-pick-slot="${esc(s.key)}" data-id="${esc(it.id)}" title="Chọn vào ${esc(s.label)}">${esc(shortLbl)}</button>`;
          }).join('');
          return `
            <tr class="${done ? 'reg-row-done' : 'reg-row-todo'}${picked ? ' reg-row-picked' : ''}">
              <td>
                <div class="central-pick-btns">${slotPickHtml}</div>
              </td>
              <td>
                <label class="reg-st-badge ${done ? 'bad' : 'ok'}">
                  <input type="checkbox" ${done ? 'checked' : ''} disabled>
                  <span>${done ? 'Đã làm' : 'Chưa làm'}</span>
                </label>
              </td>
              <td class="mono small reg-hist-cell-trunc${d.username ? ' reg-send-cell' : ''}" ${d.username ? `data-central-send="username" data-id="${esc(it.id)}" title="Click gửi Username vào máy đang chọn"` : ''}>${esc(d.username || '—')}${it.sentUser ? ' ✓' : ''}</td>
              <td class="mono small reg-hist-cell-trunc mute${d.password ? ' reg-send-cell' : ''}" ${d.password ? `data-central-send="password" data-id="${esc(it.id)}" title="Click gửi Mật khẩu vào máy đang chọn"` : ''}>${esc(d.password || '—')}${it.sentPass ? ' ✓' : ''}</td>
              <td class="small mute" title="${apiTime ? esc(dt(apiTime)) : ''}">${apiTime ? esc(dtShort(apiTime)) : '—'}</td>
              <td class="small mute">${esc(doneTimeDisplay)}</td>
              <td class="small mute reg-hist-cell-trunc" title="${esc(devTxt)}">${esc(devTxt)}</td>
              <td style="text-align:center">
                <input type="checkbox" data-central-toggle-cancel="${esc(it.id)}" ${it.cancelF02 ? 'checked' : ''} title="${it.cancelF02 ? 'Đã đánh dấu Hủy/F02/M02 (cột H Sheet)' : 'Tick để lưu Hủy/F02/M02 vào cột H Sheet'}" style="cursor:pointer">
              </td>
              <td style="text-align:center">
                <input type="checkbox" data-central-toggle-done="${esc(it.id)}" ${done ? 'checked' : ''} title="${done ? 'Đang ở trạng thái Đã làm (tick lại để chuyển Chưa làm)' : 'Tick để chuyển sang Đã làm'}" style="cursor:pointer">
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;

  for (const chk of box.querySelectorAll('[data-central-toggle-cancel]')) {
    chk.addEventListener('change', () => {
      toggleCentralItemCancelF02(chk.dataset.centralToggleCancel, chk.checked);
    });
  }

  for (const chk of box.querySelectorAll('[data-central-toggle-done]')) {
    chk.addEventListener('change', () => {
      toggleCentralItemDone(chk.dataset.centralToggleDone, chk.checked);
    });
  }

  for (const btn of box.querySelectorAll('[data-central-pick-slot]')) {
    btn.addEventListener('click', () => {
      const target = appState.slots.get(btn.dataset.centralPickSlot);
      if (!target) return;
      setFocusedSlot(target.key);
      selectRegHistoryItem(target, btn.dataset.id);
      toast(`[${target.label}] Đã chọn acc`);
    });
  }
  for (const cell of box.querySelectorAll('[data-central-send]')) {
    cell.addEventListener('click', () => {
      const target = appState.slots.get(appState.activeKey) || Array.from(appState.slots.values())[0];
      if (!target) { toast('Chưa chọn máy nào', true); return; }
      const item = findCentralItem(cell.dataset.id);
      if (!item) return;
      const field = cell.dataset.centralSend;
      const val = item.data?.[field] || '';
      const lbl = field === 'username' ? 'Username' : 'Mật khẩu';
      sendRegValToPhone(target, lbl, val, field, item.id);
    });
  }
  fitRowsScrollWrap(box, box.querySelector('tbody'), box.querySelector('thead'), 7, null, () => {
    box.scrollTop = 0;
  });
}

function renderRegHistory(slot) {
  renderCentralAccountTable();
}

let _pendingRestoreWarn = null;
function openRestoreWarnModal(slot, b, flags = {}) {
  const modal = $('restoreWarnModal');
  const box = $('restoreWarnMsg');
  if (!modal || !box) {
    if (confirm(`[${slot.label}] CẢNH BÁO: Restore "${b.name}"?`)) {
      slot.cmd('restore', { backupId: b.id });
      if ($('nextAccModal')?.open) $('nextAccModal').close();
    }
    return;
  }
  const reasons = [];
  if (flags.isCurrent) {
    reasons.push(`<div>• <b>Dòng hiện tại</b> đang chạy trên <b>${esc(slot.label)}</b> (Serial: <span class="mono">${esc(b.serial || '—')}</span>).</div>`);
  }
  if (flags.isUsed) {
    reasons.push(`<div>• <b>Dòng tô đỏ</b> đã từng dùng (Lượt: <b>${esc(b.restoreCount)}</b> ≠ 0).</div>`);
  }
  box.innerHTML = `
    <div>Bạn sắp Restore backup <b>${esc(b.name)}</b> trên <b>${esc(slot.label)} (#${esc(slot.deviceId)})</b>:</div>
    ${reasons.join('')}
    <div class="mute">Dữ liệu hiện tại trên máy sẽ bị ghi đè. Hãy xác nhận nếu bạn muốn tiếp tục.</div>
  `;
  _pendingRestoreWarn = { slot, bid: b.id };
  if (!modal.open) modal.showModal();
}

let _spcStModalBound = false;
function bindSpcStModalEvents() {
  if (_spcStModalBound) return;
  _spcStModalBound = true;
  $('restoreWarnConfirmBtn')?.addEventListener('click', () => {
    const p = _pendingRestoreWarn;
    _pendingRestoreWarn = null;
    if ($('restoreWarnModal')?.open) $('restoreWarnModal').close();
    if (!p) return;
    p.slot.cmd('restore', { backupId: p.bid });
    if ($('nextAccModal')?.open) $('nextAccModal').close();
  });
  $('restoreWarnModal')?.addEventListener('close', () => { _pendingRestoreWarn = null; });
  $('spcStCopyBtn')?.addEventListener('click', () => {
    const val = $('spcStText')?.value || '';
    if (!val) { toast('Chưa có SPC_ST để sao chép', true); return; }
    copyRegVal('SPC_ST', val);
  });
  $('spcStSendBtn')?.addEventListener('click', () => {
    const slot = appState.slots.get(appState.spcStModalSlotKey);
    const val = $('spcStText')?.value || '';
    if (!slot || !val) { toast('Chưa có SPC_ST để gửi', true); return; }
    sendRegValToPhone(slot, 'SPC_ST', val, 'spc_st', slot.regState?.itemId || slot.regSelectedId || '');
  });
  $('spcStRefetchBtn')?.addEventListener('click', () => {
    const slot = appState.slots.get(appState.spcStModalSlotKey);
    if (!slot) return;
    const d = slot.regState?.data || {};
    if ((d.phone || d.username) && d.password) {
      fetchSpcStForSlot(slot, true);
    } else {
      const row = $('spcStManualRow');
      if (row) row.hidden = false;
      $('spcStManualInput')?.focus();
    }
  });
  $('spcStManualBtn')?.addEventListener('click', () => {
    const slot = appState.slots.get(appState.spcStModalSlotKey);
    const raw = $('spcStManualInput')?.value.trim() || '';
    if (!slot || !raw) { toast('Nhập SĐT|Mật khẩu hoặc user|pass|SPC_F=…', true); return; }
    fetchSpcStForSlot(slot, true, raw);
  });
  $('spcStManualInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('spcStManualBtn')?.click();
  });
}

function renderSpcStModal() {
  const modal = $('spcStModal');
  if (!modal) return;
  const slot = appState.slots.get(appState.spcStModalSlotKey);
  if (!slot) return;
  const st = slot.regState || {};
  const d = st.data || {};

  $('spcStTitle').textContent = `[${slot.label}] Cookie SPC_ST`;
  $('spcStInfo').textContent = [d.phone ? `SĐT: ${d.phone}` : '', d.username ? `User: ${d.username}` : ''].filter(Boolean).join(' · ') || 'Chưa chọn tài khoản — có thể nhập thủ công bên dưới';

  const statusPill = $('spcStStatus');
  const errEl = $('spcStErr');
  const ivsEl = $('spcStIvs');
  const manualRow = $('spcStManualRow');
  const txtEl = $('spcStText');

  const hasCreds = Boolean((d.phone || d.username) && d.password);
  if (manualRow) manualRow.hidden = hasCreds && !slot._showManualSpcSt;

  if (slot._fetchingSt) {
    statusPill.textContent = '⏳ Đang lấy…';
    statusPill.className = 'pill warn';
  } else if (st.ivs) {
    statusPill.textContent = 'Cần xác minh IVS';
    statusPill.className = 'pill warn';
  } else if (d.spc_st) {
    statusPill.textContent = 'Đã có SPC_ST';
    statusPill.className = 'pill ok';
  } else {
    statusPill.textContent = 'Chưa có';
    statusPill.className = 'pill';
  }

  if (st.stError) {
    errEl.textContent = `✖ ${st.stError}`;
    errEl.hidden = false;
  } else {
    errEl.textContent = '';
    errEl.hidden = true;
  }

  if (st.ivs) {
    ivsEl.hidden = false;
    ivsEl.innerHTML = `
      <span class="pill warn">IVS: ${esc(st.ivs.msg || 'Chọn xác minh')}</span>
      ${!st.ivs.polling ? `
        <button type="button" class="btn xs soft" data-modal-ivs="device">Xác minh App</button>
        <button type="button" class="btn xs soft" data-modal-ivs="email">Email</button>
        <button type="button" class="btn xs soft" data-modal-ivs="qr">QR</button>
      ` : `<span class="small mute">Đang chờ xác nhận…</span>`}
    `;
    for (const btn of ivsEl.querySelectorAll('[data-modal-ivs]')) {
      btn.addEventListener('click', () => selectLoginIvs(slot, btn.dataset.modalIvs));
    }
  } else {
    ivsEl.hidden = true;
    ivsEl.innerHTML = '';
  }

  txtEl.value = d.spc_st || '';
  $('spcStCopyBtn').disabled = !d.spc_st;
  $('spcStSendBtn').disabled = !d.spc_st;
  $('spcStRefetchBtn').disabled = Boolean(slot._fetchingSt);

  const noteEl = $('spcStSheetNote');
  if (noteEl) {
    const syncInfo = st.sheetSync || null;
    if (syncInfo?.saved) {
      noteEl.textContent = `✔ Đã tự động lưu vào cột SPC_ST của Google Sheet${syncInfo.row ? ` (dòng ${syncInfo.row})` : ''}.`;
      noteEl.style.color = 'var(--ok)';
      noteEl.hidden = false;
    } else if (syncInfo && syncInfo.saved === false && syncInfo.msg) {
      noteEl.textContent = `ℹ Sheet SPC_ST: ${syncInfo.msg}`;
      noteEl.style.color = 'var(--warn)';
      noteEl.hidden = false;
    } else {
      noteEl.textContent = '';
      noteEl.hidden = true;
    }
  }
}

async function saveExistingSpcStToSheet(slot, d) {
  if (!d?.spc_st) return;
  try {
    const r = await post('/api/reg-acc/save-sheet-spc-st', {
      phone: d.phone || '',
      username: d.username || '',
      password: d.password || '',
      accountLine: d.accountLine || '',
      timeCreated: regApiCreatedAt(slot.regState, d) || '',
      spc_st: d.spc_st,
    });
    if (slot.regState) slot.regState.sheetSync = r.sheetSync || { saved: Boolean(r.ok) };
    renderSpcStModal();
    if (r.sheetSync?.saved) toast(`[${slot.label}] Đã lưu SPC_ST vào cột SPC_ST trên Google Sheet`);
  } catch {}
}

function openSpcStModal(slot) {
  appState.spcStModalSlotKey = slot.key;
  const d = slot.regState?.data || {};
  slot._showManualSpcSt = !((d.phone || d.username) && d.password);
  renderSpcStModal();
  if (!$('spcStModal').open) $('spcStModal').showModal();
  if (!d.spc_st && !slot._fetchingSt && (d.phone || d.username) && d.password) {
    fetchSpcStForSlot(slot, false);
  } else if (d.spc_st && !slot.regState?.sheetSync?.saved) {
    saveExistingSpcStToSheet(slot, d);
  }
}

async function fetchSpcStForSlot(slot, force = false, manualInput = '') {
  if (slot._fetchingSt) return;
  const d = slot.regState?.data || {};
  if (!force && d.spc_st && !manualInput) {
    renderSpcStModal();
    return;
  }
  const itemId = slot.regState?.itemId || slot.regSelectedId || '';
  const payload = { slotKey: slot.key, itemId };

  if (manualInput) {
    payload.input = manualInput;
  } else if ((d.phone || d.username) && d.password) {
    if (d.phone) payload.phone = d.phone;
    else payload.username = d.username;
    payload.password = d.password;
    if (d.spc_f) payload.spc_f = d.spc_f;
  } else {
    slot._showManualSpcSt = true;
    renderSpcStModal();
    $('spcStManualInput')?.focus();
    return;
  }

  slot._fetchingSt = true;
  if (!slot.regState) slot.regState = { pending: false, data: {}, sheet: null };
  slot.regState.stError = '';
  slot.regState.ivs = null;
  renderRegResult(slot);
  renderSpcStModal();

  try {
    const res = await post('/api/reg-acc/login', payload);
    if (res.need_verify && res.sessionId) {
      slot.regState.ivs = { sessionId: res.sessionId, msg: res.msg || 'Cần xác minh đăng nhập', polling: false };
      renderRegResult(slot);
      renderSpcStModal();
      toast(`[${slot.label}] Chọn phương thức xác minh IVS`, true);
      return;
    }

    const loginData = res.data || {};
    const mergedData = {
      ...(slot.regState?.data || {}),
      spc_st: loginData.spc_st || slot.regState?.data?.spc_st || '',
      cookie_vubel: loginData.cookie_vubel || slot.regState?.data?.cookie_vubel || '',
      cookie: loginData.cookie || slot.regState?.data?.cookie || '',
    };
    if (loginData.account?.username && !mergedData.username) mergedData.username = loginData.account.username;
    if (loginData.account?.phone && !mergedData.phone) mergedData.phone = loginData.account.phone;

    const existing = itemId ? slot.regHistory.find((x) => x.id === itemId) : null;
    if (existing) {
      existing.data = mergedData;
      existing.updatedAt = Date.now();
      slot.regState = {
        pending: false,
        itemId: existing.id,
        apiCreatedAt: existing.apiCreatedAt || mergedData.timeCreated || existing.createdAt || '',
        createdAt: existing.createdAt || existing.updatedAt,
        updatedAt: existing.updatedAt,
        data: mergedData,
        sheet: existing.sheet || null,
        sheetSync: res.sheetSync || null,
        ivs: null,
        stError: '',
      };
      saveSlotRegStoreLocal(slot);
      renderRegResult(slot);
      renderRegHistory(slot);
    } else {
      upsertRegHistoryItem(slot, mergedData, null);
      if (slot.regState) slot.regState.sheetSync = res.sheetSync || null;
    }
    toast(res.sheetSync?.saved ? `[${slot.label}] Đã lấy & lưu SPC_ST vào Google Sheet!` : `[${slot.label}] Đã lấy Cookie SPC_ST thành công!`);
  } catch (e) {
    if (slot.regState) slot.regState.stError = e.message;
    renderRegResult(slot);
    renderSpcStModal();
    toast(`[${slot.label}] ${e.message}`, true);
  } finally {
    slot._fetchingSt = false;
    renderRegResult(slot);
    renderSpcStModal();
  }
}

async function selectLoginIvs(slot, method) {
  const ivs = slot.regState?.ivs;
  if (!ivs?.sessionId) return;
  const itemId = slot.regState?.itemId || slot.regSelectedId || '';
  ivs.polling = true;
  ivs.msg = `Đang gửi yêu cầu ${method}…`;
  renderRegResult(slot);
  renderSpcStModal();

  try {
    const sel = await post('/api/reg-acc/login-select', { sessionId: ivs.sessionId, method });
    ivs.msg = sel.msg || `Chờ xác minh (${method})…`;
    renderRegResult(slot);
    renderSpcStModal();

    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      const st = await api(`/api/reg-acc/login-status?sessionId=${encodeURIComponent(ivs.sessionId)}&slotKey=${encodeURIComponent(slot.key)}&itemId=${encodeURIComponent(itemId)}`);
      if (st.status === 'success' && st.data) {
        const mergedData = {
          ...(slot.regState?.data || {}),
          spc_st: st.data.spc_st || '',
          cookie_vubel: st.data.cookie_vubel || slot.regState?.data?.cookie_vubel || '',
          cookie: st.data.cookie || '',
        };
        const existing = itemId ? slot.regHistory.find((x) => x.id === itemId) : null;
        if (existing) {
          existing.data = mergedData;
          existing.updatedAt = Date.now();
          slot.regState = {
            pending: false,
            itemId: existing.id,
            apiCreatedAt: existing.apiCreatedAt || mergedData.timeCreated || existing.createdAt || '',
            createdAt: existing.createdAt || existing.updatedAt,
            updatedAt: existing.updatedAt,
            data: mergedData,
            sheet: existing.sheet || null,
            sheetSync: st.sheetSync || null,
            ivs: null,
            stError: '',
          };
          saveSlotRegStoreLocal(slot);
          renderRegResult(slot);
          renderRegHistory(slot);
          renderSpcStModal();
        } else {
          upsertRegHistoryItem(slot, mergedData, null, null, false);
          if (slot.regState) slot.regState.sheetSync = st.sheetSync || null;
          renderSpcStModal();
        }
        toast(st.sheetSync?.saved ? `[${slot.label}] Đã lấy & lưu SPC_ST vào Google Sheet!` : `[${slot.label}] Đã lấy Cookie SPC_ST thành công!`);
        return;
      }
      if (st.status && st.status !== 'pending') {
        throw new Error(st.msg || `Xác minh thất bại (${st.status})`);
      }
    }
    throw new Error('Hết thời gian chờ xác minh IVS');
  } catch (e) {
    if (slot.regState) {
      slot.regState.ivs = null;
      slot.regState.stError = e.message;
    }
    renderRegResult(slot);
    renderSpcStModal();
    toast(`[${slot.label}] ${e.message}`, true);
  }
}

function stopRegAutoApprove(slot, notify = false) {
  const cur = slot?._autoApprove;
  if (!cur) return;
  cur.stopped = true;
  if (cur.timer) clearTimeout(cur.timer);
  slot._autoApprove = null;
  renderRegResult(slot);
  if (notify) toast(`[${slot.label}] Đã tắt tự động phê duyệt đăng nhập`);
}

async function toggleRegAutoApprove(slot) {
  const st = slot.regState || {};
  const d = st.data || {};
  const itemId = st.itemId || slot.regSelectedId || '';
  const apKey = itemId || d.phone || d.username || '';

  if (slot._autoApprove && slot._autoApprove.key === apKey && slot._autoApprove.active) {
    stopRegAutoApprove(slot, true);
    return;
  }
  if (slot._autoApprove?.enabling) return;

  const hasCred = Boolean(d.cookie_vubel || d.spc_st || d.accountLine || ((d.phone || d.username || d.email) && d.password));
  if (!hasCred) {
    toast(`[${slot.label}] Chưa có Cookie SPC_ST hoặc thông tin tài khoản để bật Login Approved`, true);
    return;
  }

  stopRegAutoApprove(slot, false);
  const ap = {
    key: apKey,
    itemId,
    enabling: true,
    active: false,
    approvedCount: 0,
    errCount: 0,
    timer: null,
    stopped: false,
    startedAt: Date.now(),
  };
  slot._autoApprove = ap;
  if (slot.regState) slot.regState.errorMsg = '';
  renderRegResult(slot);

  const creds = {
    slotKey: slot.key,
    itemId,
    cookie_vubel: d.cookie_vubel || '',
    spc_st: d.spc_st || '',
    spc_f: d.spc_f || '',
    phone: d.phone || '',
    username: d.username || '',
    password: d.password || '',
    input: (!d.cookie_vubel && !d.spc_st && d.accountLine) ? d.accountLine : '',
  };

  try {
    const enRes = await post('/api/reg-acc/device-enable', creds);
    if (ap.stopped || slot._autoApprove !== ap) return;
    ap.enabling = false;
    ap.active = true;
    renderRegResult(slot);
    const devLabel = enRes.deviceName ? ` (${enRes.deviceName})` : '';
    toast(`[${slot.label}] ✔ Đã bật xác minh mật khẩu điện tử${devLabel} — tự động duyệt đăng nhập`);
  } catch (e) {
    if (ap.stopped || slot._autoApprove !== ap) return;
    slot._autoApprove = null;
    if (slot.regState) slot.regState.errorMsg = e.message;
    renderRegResult(slot);
    toast(`[${slot.label}] ${e.message}`, true);
    return;
  }

  const runLoop = async () => {
    if (ap.stopped || slot._autoApprove !== ap) return;
    if (Date.now() - ap.startedAt > 10 * 60 * 1000) {
      stopRegAutoApprove(slot, false);
      toast(`[${slot.label}] Hết thời gian tự động phê duyệt (10 phút) — bấm lại nếu cần`);
      return;
    }
    try {
      const r = await post('/api/reg-acc/device-approve', creds);
      if (ap.stopped || slot._autoApprove !== ap) return;
      ap.errCount = 0;
      const hit = Number(r.success || 0);
      if (hit > 0) {
        ap.approvedCount += hit;
        renderRegResult(slot);
        toast(`[${slot.label}] ✔ Đã tự động phê duyệt ${hit}/${r.total || hit} yêu cầu đăng nhập!`);
      }
    } catch (e) {
      if (ap.stopped || slot._autoApprove !== ap) return;
      ap.errCount += 1;
      if (ap.errCount >= 5) {
        stopRegAutoApprove(slot, false);
        if (slot.regState) slot.regState.errorMsg = e.message;
        renderRegResult(slot);
        toast(`[${slot.label}] Dừng tự động duyệt: ${e.message}`, true);
        return;
      }
    }
    if (!ap.stopped && slot._autoApprove === ap) {
      ap.timer = setTimeout(runLoop, 3500);
    }
  };
  runLoop();
}

const REG_ACTIVE_STORAGE_KEY = 'tc-reg-active-job';

function saveLocalActiveRegJob(job) {
  if (!job || !job.slotKey) return;
  try {
    localStorage.setItem(REG_ACTIVE_STORAGE_KEY, JSON.stringify({
      slotKey: job.slotKey,
      slotLabel: job.slotLabel || '',
      jobId: job.jobId || '',
      provider: job.provider || '',
      platform: job.platform || '',
      status: job.status || 'pending',
      step: job.step || '',
      logLine: job.logLine || '',
      startedAt: Number(job.startedAt) || Date.now(),
    }));
  } catch {}
}

function loadLocalActiveRegJob() {
  try {
    const raw = localStorage.getItem(REG_ACTIVE_STORAGE_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!j || !j.slotKey || !j.jobId) return null;
    if (Date.now() - (Number(j.startedAt) || 0) > 10 * 60 * 1000) {
      localStorage.removeItem(REG_ACTIVE_STORAGE_KEY);
      return null;
    }
    return j;
  } catch {
    return null;
  }
}

function clearLocalActiveRegJob() {
  try { localStorage.removeItem(REG_ACTIVE_STORAGE_KEY); } catch {}
}

function resumePendingRegAcc(slot, job) {
  if (!slot || !job?.jobId) return;
  if (appState.regActive?.jobId === job.jobId) return;
  if (appState.regActive) return;

  appState.regActive = {
    slotKey: slot.key,
    slotLabel: slot.label,
    jobId: job.jobId,
    provider: job.provider || '',
    platform: job.platform || 'mobile',
    status: job.status || 'pending',
    step: job.step || 'Đang xử lý…',
    logLine: job.logLine || job.step || 'Đang khôi phục tiến trình tạo account…',
    startedAt: Number(job.startedAt) || Date.now(),
  };
  saveLocalActiveRegJob(appState.regActive);
  slot.regState = {
    ...(slot.regState || {}),
    pending: true,
    jobId: job.jobId,
    status: appState.regActive.status,
    step: appState.regActive.step,
    errorMsg: '',
  };
  syncRegControls();
  renderRegResult(slot);

  (async () => {
    try {
      await pollRegStatus(slot, job.jobId, true);
    } finally {
      clearLocalActiveRegJob();
      appState.regActive = null;
      if (slot.regState) slot.regState.pending = false;
      syncRegControls();
      renderRegResult(slot);
      loadRegAccount();
    }
  })();
}

async function startRegAcc(slot) {
  if (appState.regActive) {
    toast('Đang có phiên tạo account khác đang chạy — vui lòng chờ xong', true);
    return { ok: false, error: 'Đang có phiên tạo account khác đang chạy' };
  }
  const provider = slot.el('regProvider')?.value || 'nganmiu';
  const platform = slot.el('regPlatform')?.value || 'web';
  const allowBackSo = Boolean(slot.el('regBackSo')?.checked);

  appState.regActive = {
    slotKey: slot.key,
    slotLabel: slot.label,
    jobId: null,
    provider,
    platform,
    status: 'starting',
    step: 'Khởi tạo…',
    logLine: `Tạo Account mới (${provider} · ${platform})…`,
    startedAt: Date.now(),
  };
  slot.regState = {
    ...(slot.regState || {}),
    pending: true,
    jobId: null,
    status: 'starting',
    step: 'Đang gửi yêu cầu tạo account…',
    errorMsg: '',
  };
  syncRegControls();
  renderRegResult(slot);

  try {
    const res = await post('/api/reg-acc/start', {
      slotKey: slot.key, provider, platform, allowBackSo, tabId: `tc_${slot.key}`,
    });

    if (res.pending && res.jobId) {
      appState.regActive.jobId = res.jobId;
      if (res.step || res.message) appState.regActive.logLine = res.step || res.message;
      saveLocalActiveRegJob(appState.regActive);
      slot.regState.jobId = res.jobId;
      syncRegControls();
      renderRegResult(slot);
      return await pollRegStatus(slot, res.jobId, false);
    }

    upsertRegHistoryItem(slot, res.data, res.sheet, res.item);
    if (res.sheet && res.sheet.saved === false) {
      const shErr = res.sheet.error || 'Chưa có quyền ghi Sheet (Editor)';
      toast(`[${slot.label}] Đã tạo acc, nhưng Google Sheet chưa lưu được (${shErr})`, true);
    } else {
      toast(`[${slot.label}] Tạo Account thành công!`);
    }
    return { ok: true, data: res.data || null, sheet: res.sheet || null };
  } catch (e) {
    slot.regState = { ...(slot.regState || {}), pending: false, errorMsg: e.message };
    renderRegResult(slot);
    toast(`[${slot.label}] ${e.message}`, true);
    return { ok: false, error: e.message };
  } finally {
    clearLocalActiveRegJob();
    appState.regActive = null;
    if (slot.regState) slot.regState.pending = false;
    syncRegControls();
    renderRegResult(slot);
    loadRegAccount();
  }
}

async function pollRegStatus(slot, jobId, immediateFirst = false) {
  for (let i = 0; i < 90; i++) {
    if (!immediateFirst || i > 0) {
      await new Promise((r) => setTimeout(r, 2200));
    }
    let j;
    try {
      j = await api(`/api/reg-acc/status?jobId=${encodeURIComponent(jobId)}&slotKey=${encodeURIComponent(slot.key)}`);
    } catch (e) {
      slot.regState = { ...(slot.regState || {}), pending: false, errorMsg: e.message };
      renderRegResult(slot);
      toast(`[${slot.label}] ${e.message}`, true);
      return { ok: false, error: e.message };
    }

    if (j.pending) {
      const stepTxt = j.message || j.step || j.status || 'Đang xử lý…';
      if (appState.regActive) {
        appState.regActive.step = stepTxt;
        appState.regActive.logLine = stepTxt;
        saveLocalActiveRegJob(appState.regActive);
      }
      slot.regState = { ...(slot.regState || {}), pending: true, jobId, status: j.status, step: stepTxt };
      syncRegControls();
      renderRegResult(slot);
      continue;
    }

    if (j.ok && j.data) {
      upsertRegHistoryItem(slot, j.data, j.sheet, j.item);
      if (j.sheet && j.sheet.saved === false) {
        const shErr = j.sheet.error || 'Chưa có quyền ghi Sheet (Editor)';
        toast(`[${slot.label}] Đã tạo acc, nhưng Google Sheet chưa lưu được (${shErr})`, true);
      } else {
        toast(`[${slot.label}] Tạo Account thành công!`);
      }
      return { ok: true, data: j.data, sheet: j.sheet || null };
    }

    const errMsg = j.msg || j.error || 'Tạo account thất bại';
    slot.regState = { ...(slot.regState || {}), pending: false, errorMsg: errMsg };
    renderRegResult(slot);
    toast(`[${slot.label}] ${errMsg}`, true);
    return { ok: false, error: errMsg };
  }

  const timeoutMsg = 'Quá thời gian chờ phản hồi từ cổng OTP';
  slot.regState = { ...(slot.regState || {}), pending: false, errorMsg: timeoutMsg };
  renderRegResult(slot);
  toast(`[${slot.label}] Quá thời gian chờ tạo account`, true);
  return { ok: false, error: timeoutMsg };
}

let _autoRegLoopBound = false;
function syncNganmiuKeyInput(info) {
  if (!info) return;
  const vubelInp = $('autoRegVubelApiKey');
  const webTokInp = $('autoRegVubelWebToken');
  const inp1 = $('autoRegNganmiuKey1');
  const inp2 = $('autoRegNganmiuKey2');
  const b1 = $('autoRegNganmiuBadge1');
  const b2 = $('autoRegNganmiuBadge2');
  const hint = $('autoRegNganmiuHint');
  if (vubelInp && typeof info.vubelApiKey === 'string' && document.activeElement !== vubelInp && (info.vubelApiKey || !vubelInp.value)) {
    vubelInp.value = info.vubelApiKey;
  }
  if (webTokInp && typeof info.hasVubelWebToken === 'boolean') {
    webTokInp.placeholder = info.hasVubelWebToken
      ? 'Đã có Vubel Web Token (để trống nếu giữ nguyên)…'
      : 'vubel_token từ dodanhvu.net (để tự đổi key SMS)…';
  }
  const keys = Array.isArray(info.nganmiuKeys) ? info.nganmiuKeys : [info.nganmiuKey || '', ''];
  if (inp1 && typeof keys[0] === 'string' && document.activeElement !== inp1 && (keys[0] || !inp1.value)) {
    inp1.value = keys[0];
  }
  if (inp2 && typeof keys[1] === 'string' && document.activeElement !== inp2 && (keys[1] || !inp2.value)) {
    inp2.value = keys[1];
  }
  const activeIdx = info.nganmiuActiveIdx === 1 ? 1 : 0;
  const count = Number(info.nganmiuSessionCount) || 0;
  const maxS = Number(info.nganmiuMaxSessions) || 10;
  if (b1) {
    b1.textContent = activeIdx === 0 ? `Đang dùng (${count}/${maxS})` : 'Dự phòng';
    b1.className = activeIdx === 0 ? 'pill ok' : 'pill';
  }
  if (b2) {
    b2.textContent = activeIdx === 1 ? `Đang dùng (${count}/${maxS})` : 'Dự phòng';
    b2.className = activeIdx === 1 ? 'pill ok' : 'pill';
  }
  if (hint && typeof info.hasVubelWebToken === 'boolean') {
    hint.textContent = info.hasVubelWebToken
      ? `Tự đổi key khi lỗi hoặc quá ${maxS} phiên · Đã kết nối đồng bộ web`
      : `Tự đổi key khi lỗi hoặc quá ${maxS} phiên · Chưa có VUBEL_WEB_TOKEN`;
  }
}

async function saveNganmiuSmsKeys(opts = {}) {
  const vubelInp = $('autoRegVubelApiKey');
  const webTokInp = $('autoRegVubelWebToken');
  const inp1 = $('autoRegNganmiuKey1');
  const inp2 = $('autoRegNganmiuKey2');
  const saveBtn = $('autoRegNganmiuSaveBtn');
  const switchBtn = $('autoRegNganmiuSwitchBtn');
  const vubelApiKey = String(vubelInp?.value || '').trim();
  const vubelWebToken = String(webTokInp?.value || '').trim();
  const nganmiuKey1 = String(inp1?.value || '').trim();
  const nganmiuKey2 = String(inp2?.value || '').trim();
  if (!nganmiuKey1 && !nganmiuKey2 && !vubelApiKey && !vubelWebToken) {
    toast('Vui lòng nhập Key Vubel hoặc ít nhất 1 Key SMS Nganmiu', true);
    vubelInp?.focus();
    return;
  }
  if (saveBtn) saveBtn.disabled = true;
  if (switchBtn) switchBtn.disabled = true;
  try {
    const payload = {
      nganmiuKey1,
      nganmiuKey2,
      ...(vubelApiKey ? { vubelApiKey } : {}),
      ...(vubelWebToken ? { vubelWebToken } : {}),
      ...opts,
    };
    let j = await post('/api/reg-acc/sms-key', payload);
    if (j.needsWebToken && (nganmiuKey1 || nganmiuKey2) && !vubelWebToken) {
      const tok = window.prompt('Chưa có VUBEL_WEB_TOKEN để đồng bộ lên dodanhvu.net.\nDán vubel_token (hoặc để trống nếu chỉ lưu tạm):', '');
      if (tok && tok.trim()) {
        j = await post('/api/reg-acc/sms-key', {
          ...payload,
          vubelWebToken: tok.trim(),
        });
      }
    }
    if (webTokInp && vubelWebToken && j.synced) webTokInp.value = '';
    saveLocalRegKeysCache({ vubelApiKey: j.vubelApiKey || vubelApiKey, nganmiuKey1, nganmiuKey2 });
    syncNganmiuKeyInput(j);
    const hasNganmiu = Boolean(nganmiuKey1 || nganmiuKey2);
    toast(j.msg || 'Đã lưu cấu hình', hasNganmiu && !j.synced);
    if (j.synced || vubelApiKey) loadRegAccount();
  } catch (e) {
    if (String(e.message || '').toLowerCase().includes('token') || String(e.message || '').includes('đăng nhập')) {
      const tok = window.prompt('Vubel Web Token hết hạn hoặc chưa hợp lệ.\nDán vubel_token mới từ dodanhvu.net để đồng bộ:', '');
      if (tok && tok.trim()) {
        try {
          const j2 = await post('/api/reg-acc/sms-key', {
            nganmiuKey1,
            nganmiuKey2,
            vubelWebToken: tok.trim(),
            ...opts,
          });
          syncNganmiuKeyInput(j2);
          toast(j2.msg || 'Đã cập nhật Key SMS Nganmiu');
          loadRegAccount();
          return;
        } catch (e2) {
          toast(e2.message || 'Không lưu được Key SMS Nganmiu', true);
          return;
        }
      }
    }
    toast(e.message || 'Không lưu được Key SMS Nganmiu', true);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
    if (switchBtn) switchBtn.disabled = false;
  }
}

async function toggleCentralItemDone(itemId, markDone) {
  const now = Date.now();
  let targetSlot = appState.slots.get(appState.activeKey) || Array.from(appState.slots.values())[0];
  for (const pit of (appState.poolRegHistory || [])) {
    if (pit.id === itemId) {
      pit.sentUser = Boolean(markDone);
      pit.sentPass = Boolean(markDone);
      if (markDone) pit.doneAt = pit.doneAt || now;
      else { delete pit.doneAt; delete pit.doneTimeStr; }
      pit.updatedAt = now;
    }
  }
  for (const s of appState.slots.values()) {
    const it = (s.regHistory || []).find((x) => x.id === itemId);
    if (it) {
      if (s.regSelectedId === itemId) targetSlot = s;
      it.sentUser = Boolean(markDone);
      it.sentPass = Boolean(markDone);
      if (markDone) {
        it.doneAt = it.doneAt || now;
      } else {
        delete it.doneAt;
        delete it.doneTimeStr;
      }
      it.updatedAt = now;
      saveSlotRegStoreLocal(s);
      syncFloatingRegButtons(s);
    }
  }
  renderCentralAccountTable();
  try {
    const res = await post('/api/reg-acc/mark-sent', {
      slotKey: targetSlot?.key || 'pool',
      id: itemId,
      field: markDone ? 'done' : 'undone',
      doneAt: markDone ? now : undefined,
    });
    if (res?.item?.doneTimeStr) {
      for (const s of appState.slots.values()) {
        const it = (s.regHistory || []).find((x) => x.id === itemId);
        if (it) it.doneTimeStr = res.item.doneTimeStr;
      }
      renderCentralAccountTable();
    }
    if (res?.sheetDone?.saved) {
      toast(markDone ? 'Đã chuyển sang Đã làm & tự động đồng bộ lên Sheet' : 'Đã chuyển về Chưa làm & tự động đồng bộ lên Sheet');
    } else if (res?.sheetDone?.msg) {
      toast(`Đã cập nhật trạng thái, nhưng đồng bộ Sheet lỗi: ${res.sheetDone.msg}`, true);
    } else {
      toast(markDone ? 'Đã chuyển sang Đã làm' : 'Đã chuyển về Chưa làm');
    }
  } catch (e) {
    toast(e.message || 'Không cập nhật được trạng thái', true);
  }
}

async function toggleCentralItemCancelF02(itemId, markCancel, preferredSlot = null) {
  const now = Date.now();
  let targetSlot = preferredSlot || appState.slots.get(appState.activeKey) || Array.from(appState.slots.values())[0];
  for (const pit of (appState.poolRegHistory || [])) {
    if (pit.id === itemId) {
      pit.cancelF02 = Boolean(markCancel);
      if (markCancel) pit.cancelF02Text = 'Hủy/F02/M02';
      else delete pit.cancelF02Text;
      pit.updatedAt = now;
    }
  }
  for (const s of appState.slots.values()) {
    const it = (s.regHistory || []).find((x) => x.id === itemId);
    if (it) {
      if (!preferredSlot && s.regSelectedId === itemId) targetSlot = s;
      it.cancelF02 = Boolean(markCancel);
      if (markCancel) {
        it.cancelF02Text = 'Hủy/F02/M02';
      } else {
        delete it.cancelF02Text;
      }
      it.updatedAt = now;
      saveSlotRegStoreLocal(s);
      syncFloatingRegButtons(s);
    }
  }
  renderCentralAccountTable();
  try {
    const res = await post('/api/reg-acc/mark-sent', {
      slotKey: targetSlot?.key || 'pool',
      id: itemId,
      field: markCancel ? 'cancel_f02' : 'uncancel_f02',
    });
    if (res?.sheetCancel?.saved) {
      toast(markCancel ? 'Đã tick Hủy/F02/M02 và đồng bộ cột H Sheet' : 'Đã bỏ tick Hủy/F02/M02 và đồng bộ cột H Sheet');
    } else if (res?.sheetCancel?.msg) {
      toast(`Đã lưu trên web, nhưng đồng bộ Sheet cột H lỗi: ${res.sheetCancel.msg}`, true);
    } else {
      toast(markCancel ? 'Đã tick Hủy/F02/M02' : 'Đã bỏ tick Hủy/F02/M02');
    }
  } catch (e) {
    toast(e.message || 'Không cập nhật được Hủy/F02/M02', true);
  }
}

function triggerSlotCancelF02(slot) {
  const itemId = slot?.regState?.itemId || slot?.regSelectedId || '';
  if (!itemId) {
    toast(`[${slot?.label || 'Máy'}] Chưa chọn tài khoản nào`, true);
    return;
  }
  toggleCentralItemCancelF02(itemId, true, slot);
}

async function importAccountsFromSheet(silent = false) {
  const btn = $('centralImportSheetBtn');
  if (btn) btn.disabled = true;
  try {
    const j = await post('/api/reg-acc/import-sheet', { replace: true });
    const hMap = j.historyBySlot || {};
    const sMap = j.selectedBySlot || {};
    for (const s of appState.slots.values()) {
      s.regHistory = Array.isArray(hMap[s.key]) ? hMap[s.key] : [];
      s.regSelectedId = sMap[s.key] || '';
      const picked = s.regHistory.find((x) => x.id === s.regSelectedId) || null;
      s.regState = picked
        ? {
            pending: false,
            itemId: picked.id,
            apiCreatedAt: picked.apiCreatedAt || picked.data?.timeCreated || picked.createdAt || '',
            createdAt: picked.createdAt || picked.updatedAt || Date.now(),
            updatedAt: picked.updatedAt || picked.createdAt || Date.now(),
            data: picked.data,
            sheet: picked.sheet || null,
          }
        : null;
      saveSlotRegStoreLocal(s);
      syncFloatingRegButtons(s);
    }
    renderCentralAccountTable();
    if (!silent) toast(j.msg || `Đã tải ${j.totalRows || 0} tài khoản từ Sheet`);
  } catch (e) {
    if (!silent) toast(e.message || 'Không khôi phục được từ Sheet', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function saveAutoRegConfig(overrides = {}) {
  const provider = $('autoRegProvider')?.value || 'nganmiu';
  const platform = $('autoRegPlatform')?.value === 'web' ? 'web' : 'mobile';
  const allowBackSo = Boolean($('autoRegBackSo')?.checked);
  const targetCount = Math.max(0, parseInt($('autoRegTargetCount')?.value || '0', 10) || 0);
  const autoAddAddress = 'autoAddAddress' in overrides
    ? Boolean(overrides.autoAddAddress)
    : Boolean(appState.autoRegLoop?.autoAddAddress);
  try {
    const j = await post('/api/reg-acc/auto-loop/config', { provider, platform, allowBackSo, targetCount, autoAddAddress });
    if (j?.autoLoop) appState.autoRegLoop = j.autoLoop;
    renderAutoRegLoop();
    toast(`Đã cập nhật Auto: ${provider} · ${platform === 'web' ? 'Web' : 'Mobile'}${targetCount > 0 ? ` · Mục tiêu ${targetCount}` : ''}${autoAddAddress ? ' · Auto ĐC: Bật' : ''}`);
  } catch (e) {
    toast(e.message || 'Không cập nhật được cấu hình Auto', true);
  }
}

async function syncAccountsToSheet() {
  const btn = $('centralSyncSheetBtn');
  if (btn) btn.disabled = true;
  try {
    const j = await post('/api/reg-acc/sync-to-sheet', {});
    toast(j.msg || `Đã đồng bộ ${j.updated || 0} dòng tới Sheet`);
  } catch (e) {
    toast(e.message || 'Không đồng bộ được tới Sheet', true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function bindAutoRegLoopEvents() {
  if (_autoRegLoopBound) return;
  _autoRegLoopBound = true;
  $('autoRegLoopStartBtn')?.addEventListener('click', () => startAutoRegLoop());
  $('autoRegLoopStopBtn')?.addEventListener('click', () => stopAutoRegLoop());
  $('centralImportSheetBtn')?.addEventListener('click', () => importAccountsFromSheet(false));
  $('centralSyncSheetBtn')?.addEventListener('click', () => syncAccountsToSheet());
  const sortSel = $('centralAccSortMode');
  if (sortSel) {
    sortSel.value = getCentralAccSortMode();
    sortSel.addEventListener('change', () => {
      const mode = sortSel.value === 'oldest' ? 'oldest' : 'newest';
      try { localStorage.setItem('tc-acc-sort-mode', mode); } catch {}
      renderCentralAccountTable();
      toast(mode === 'oldest' ? 'Chế độ chọn acc: Thời gian cũ nhất' : 'Chế độ chọn acc: Thời gian mới nhất');
    });
  }
  $('autoRegRefreshBtn')?.addEventListener('click', () => loadRegAccount(true));
  $('autoRegProvider')?.addEventListener('change', () => saveAutoRegConfig());
  $('autoRegPlatform')?.addEventListener('change', () => saveAutoRegConfig());
  $('autoRegBackSo')?.addEventListener('change', () => saveAutoRegConfig());
  $('autoRegTargetCount')?.addEventListener('change', () => saveAutoRegConfig());
  $('autoRegAddAddrBtn')?.addEventListener('click', () => {
    const next = !Boolean(appState.autoRegLoop?.autoAddAddress);
    saveAutoRegConfig({ autoAddAddress: next });
  });
  $('autoRegNganmiuSaveBtn')?.addEventListener('click', () => saveNganmiuSmsKeys());
  $('autoRegNganmiuSwitchBtn')?.addEventListener('click', () => {
    const curActive = appState.regAcc?.nganmiuActiveIdx === 1 ? 1 : 0;
    const nextIdx = 1 - curActive;
    saveNganmiuSmsKeys({ activeIdx: nextIdx, resetCount: true });
  });
  for (const id of ['autoRegVubelApiKey', 'autoRegVubelWebToken', 'autoRegNganmiuKey1', 'autoRegNganmiuKey2']) {
    $(id)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveNganmiuSmsKeys();
      }
    });
  }
}

let _autoRegLoopTimer = null;
function renderAutoRegLoop() {
  const st = appState.autoRegLoop || { running: false, currentSlotLabel: '', statusText: '', okCount: 0, failCount: 0, logs: [] };
  const pill = $('autoRegLoopPill');
  const stats = $('autoRegLoopStats');
  const startBtn = $('autoRegLoopStartBtn');
  const loader = $('autoRegLoopLoader');
  const loaderTxt = $('autoRegLoopLoaderTxt');
  const stopBtn = $('autoRegLoopStopBtn');
  const resBox = $('autoRegLoopResults');

  if (pill) {
    if (st.running) {
      const txt = st.statusText || (st.currentSlotLabel ? `Đang chạy: ${st.currentSlotLabel}` : 'Đang chạy…');
      pill.textContent = `⏳ ${txt}`;
      pill.className = 'pill ok';
    } else if (st.statusText) {
      pill.textContent = `⏳ ${st.statusText}`;
      pill.className = 'pill warn';
    } else {
      pill.textContent = 'Đang dừng';
      pill.className = 'pill';
    }
  }
  if (stats) {
    const tgt = Number(st.targetCount) || 0;
    const ses = Number(st.sessionOkCount) || 0;
    stats.textContent = `Thành công: ${st.okCount || 0}${tgt > 0 ? ` (${ses}/${tgt})` : ''} · Thất bại: ${st.failCount || 0}`;
  }
  const tgtInp = $('autoRegTargetCount');
  if (tgtInp && document.activeElement !== tgtInp && typeof st.targetCount === 'number') {
    tgtInp.value = String(st.targetCount);
  }
  const addAddrBtn = $('autoRegAddAddrBtn');
  if (addAddrBtn) {
    const on = Boolean(st.autoAddAddress);
    addAddrBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    addAddrBtn.className = on ? 'btn sm' : 'btn sm soft';
    addAddrBtn.textContent = on ? '📍 Auto địa chỉ: Bật' : '📍 Auto địa chỉ: Tắt';
  }
  const isRunning = Boolean(st.running);
  if (startBtn) {
    startBtn.disabled = isRunning;
    startBtn.hidden = isRunning;
  }
  if (loader) {
    loader.hidden = !isRunning;
    if (loaderTxt && isRunning) {
      loaderTxt.textContent = st.currentSlotLabel ? `Đang chạy · ${st.currentSlotLabel}` : 'Đang chạy…';
    }
  }
  if (stopBtn) stopBtn.disabled = !isRunning;

  if (resBox) {
    const logs = (st.logs || []).slice(0, 6);
    if (!logs.length) {
      resBox.innerHTML = '<div class="small mute">Bấm "Bắt đầu" để tự động tạo account vào danh sách chung (vẫn chạy khi đóng trang web).</div>';
    } else {
      resBox.innerHTML = logs.map((it) => {
        const t = new Date(it.ts).toLocaleTimeString('vi-VN', { hour12: false });
        return `
          <div class="auto-reg-row">
            <span class="mono small mute nowrap">${esc(t)}</span>
            <span class="pill ${it.ok ? 'ok' : 'bad'} nowrap">${it.ok ? '✔ Thành công' : '✖ Thất bại'}</span>
            <b class="small nowrap">${esc(it.slotLabel)}</b>
            <span class="auto-reg-detail mono small" title="${esc(it.detail || '')}">${esc(it.detail || '')}</span>
          </div>
        `;
      }).join('');
    }
  }
}

function hasNewServerHistoryItem(historyBySlot) {
  if (!historyBySlot || typeof historyBySlot !== 'object') return false;
  const localIds = new Set((appState.poolRegHistory || []).map((x) => x.id));
  for (const s of appState.slots.values()) {
    for (const x of (s.regHistory || [])) {
      if (x && x.id) localIds.add(x.id);
    }
  }
  for (const srvList of Object.values(historyBySlot)) {
    if (!Array.isArray(srvList)) continue;
    if (srvList.some((x) => x && x.id && !localIds.has(x.id))) return true;
  }
  return false;
}

function applyAutoLoopPayload(j) {
  if (!j || !j.autoLoop) return;
  syncNganmiuKeyInput(j);
  const prevLen = appState.autoRegLoop?.logs?.length || 0;
  const prevOk = appState.autoRegLoop?.okCount || 0;
  const prevTopTs = appState.autoRegLoop?.logs?.[0]?.ts || 0;
  appState.autoRegLoop = j.autoLoop;
  const newLen = j.autoLoop.logs?.length || 0;
  const newOk = j.autoLoop.okCount || 0;
  const newTopTs = j.autoLoop.logs?.[0]?.ts || 0;
  if (j.autoLoop.running && j.autoLoop.currentSlotKey) {
    const curSlot = appState.slots.get(j.autoLoop.currentSlotKey);
    const platSel = curSlot?.el('regPlatform');
    if (platSel && platSel.value !== 'mobile') platSel.value = 'mobile';
  }
  if (j.activeJob && String(j.activeJob.jobId || '').startsWith('auto_')) {
    const s = appState.slots.get(j.activeJob.slotKey);
    appState.regActive = {
      slotKey: j.activeJob.slotKey,
      slotLabel: s?.label || j.autoLoop.currentSlotLabel || j.activeJob.slotKey,
      jobId: j.activeJob.jobId,
      status: j.activeJob.status || 'pending',
      step: j.activeJob.step || '',
      logLine: j.activeJob.logLine || j.autoLoop.statusText || '',
    };
    syncRegControls();
  } else if (!j.activeJob && appState.regActive && String(appState.regActive.jobId || '').startsWith('auto_')) {
    appState.regActive = null;
    syncRegControls();
  }
  const hasNewHist = hasNewServerHistoryItem(j.historyBySlot);
  if (j.historyBySlot && (hasNewHist || newOk !== prevOk || newTopTs !== prevTopTs || newLen !== prevLen || !j.autoLoop.running)) {
    applyServerRegHistoryPayload({ historyBySlot: j.historyBySlot, selectedBySlot: j.selectedBySlot });
    if (hasNewHist || newOk > prevOk) loadRegAccount();
  }
  renderAutoRegLoop();
}

function scheduleAutoLoopPoll() {
  if (_autoRegLoopTimer) clearTimeout(_autoRegLoopTimer);
  if (!appState.autoRegLoop?.running) return;
  _autoRegLoopTimer = setTimeout(async () => {
    await loadAutoRegLoopStatus();
  }, 2200);
}

async function loadAutoRegLoopStatus() {
  try {
    const j = await api('/api/reg-acc/auto-loop/status');
    applyAutoLoopPayload(j);
    if (appState.autoRegLoop?.running) scheduleAutoLoopPoll();
  } catch {
    if (appState.autoRegLoop?.running) scheduleAutoLoopPoll();
  }
}

async function stopAutoRegLoop() {
  try {
    const j = await post('/api/reg-acc/auto-loop/stop', {});
    applyAutoLoopPayload(j);
    toast('Đã gửi lệnh dừng Auto tạo Account');
  } catch (e) {
    toast(e.message || 'Không dừng được Auto tạo Account', true);
  }
}

async function startAutoRegLoop() {
  const provider = $('autoRegProvider')?.value || 'nganmiu';
  const platform = $('autoRegPlatform')?.value === 'web' ? 'web' : 'mobile';
  const allowBackSo = Boolean($('autoRegBackSo')?.checked);
  const targetCount = Math.max(0, parseInt($('autoRegTargetCount')?.value || '0', 10) || 0);
  const autoAddAddress = Boolean(appState.autoRegLoop?.autoAddAddress);
  const startBtn = $('autoRegLoopStartBtn');
  const loader = $('autoRegLoopLoader');
  const loaderTxt = $('autoRegLoopLoaderTxt');
  if (startBtn) {
    startBtn.disabled = true;
    startBtn.hidden = true;
  }
  if (loader) {
    loader.hidden = false;
    if (loaderTxt) loaderTxt.textContent = 'Đang khởi động…';
  }
  try {
    const j = await post('/api/reg-acc/auto-loop/start', { provider, platform, allowBackSo, targetCount, autoAddAddress });
    applyAutoLoopPayload(j);
    scheduleAutoLoopPoll();
    toast(`Đã bật Auto tạo Account (${provider} · ${platform === 'web' ? 'Web' : 'Mobile'})`);
  } catch (e) {
    renderAutoRegLoop();
    toast(e.message || 'Không bật được Auto tạo Account', true);
  }
}

boot();
