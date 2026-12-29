/* ==========================================================================
   MODX M7 Live Set 切换台
   - 纯静态、零依赖：所有逻辑都在浏览器本地运行
   - 槽位切换：Bank Select MSB=62 → LSB=页(0–15) → Program Change=槽位(0–15)
   - 库切换（可选）：SysEx 切换琴上当前 Live Set 库（社区验证地址）
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     常量
     ------------------------------------------------------------------------ */

  const APP_ID = 'modx-m7-liveset-switcher';
  const STORAGE_KEY = 'modx-m7-liveset-switcher.v1';
  const PAGE_COUNT = 16;
  const SLOT_COUNT = 16;
  const BANK_MAX = 16;
  const LIVE_SET_MSB = 62;
  const MAX_SLOT_NAME = 32;
  const MAX_PAGE_NAME = 24;

  const AUTO_COLORS = ['#f6a723', '#2ec4b6', '#5b9cff', '#f06aa9'];

  const COLORS = [
    { value: '#f6a723', name: '琥珀' },
    { value: '#ff7a45', name: '橙色' },
    { value: '#f2555a', name: '红色' },
    { value: '#f06aa9', name: '玫红' },
    { value: '#a78bfa', name: '紫色' },
    { value: '#5b9cff', name: '蓝色' },
    { value: '#38c6d9', name: '青色' },
    { value: '#2ec4b6', name: '碧绿' },
    { value: '#7bd957', name: '绿色' },
    { value: '#d6b87a', name: '沙色' },
  ];

  const KEY_MAP = ['1', '2', '3', '4', 'q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'];
  const KEY_LABELS = ['1', '2', '3', '4', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'];

  const BANK_GROUPS = [
    {
      label: '预设',
      items: [{ value: 0, label: 'Preset 预设库', short: 'Preset 预设库' }],
    },
    {
      label: '用户库（User）',
      items: Array.from({ length: 8 }, (_, i) => ({
        value: i + 1,
        label: `User ${i + 1} 用户库`,
        short: `User ${i + 1}`,
      })),
    },
    {
      label: '扩展库（Library）',
      items: Array.from({ length: 8 }, (_, i) => ({
        value: i + 9,
        label: `Library ${pad2(i + 1)} 扩展库`,
        short: `Library ${pad2(i + 1)}`,
      })),
    },
  ];
  const BANK_MAP = new Map(BANK_GROUPS.flatMap((group) => group.items).map((bank) => [bank.value, bank]));

  /**
   * 琴上 Live Set 库的切换方式。
   * MODX M OS 3.00 起改用与 MONTAGE M 相同的型号 ID 0D 与 4 字节地址（社区在 YamahaSynth 论坛验证）。
   */
  const SYSEX_MODES = {
    modxm: {
      label: 'MODX M · OS 3.00 及以上（推荐）',
      template: 'F0 43 10 7F 1C 0D 02 00 00 00 xx F7',
      build: (bank) => [0xf0, 0x43, 0x10, 0x7f, 0x1c, 0x0d, 0x02, 0x00, 0x00, 0x00, bank, 0xf7],
    },
    legacy: {
      label: '旧款 MODX / MODX+ · 型号 07',
      template: 'F0 43 10 7F 1C 07 09 00 00 xx F7',
      build: (bank) => [0xf0, 0x43, 0x10, 0x7f, 0x1c, 0x07, 0x09, 0x00, 0x00, bank, 0xf7],
    },
    modxm_old: {
      label: 'MODX M 旧固件 · OS 3.00 之前',
      template: 'F0 43 10 7F 1C 06 09 00 00 xx F7',
      build: (bank) => [0xf0, 0x43, 0x10, 0x7f, 0x1c, 0x06, 0x09, 0x00, 0x00, bank, 0xf7],
    },
    none: {
      label: '不发送（仅切换网页配置）',
      template: '',
      build: null,
    },
  };

  /* ------------------------------------------------------------------------
     小工具
     ------------------------------------------------------------------------ */

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '124, 134, 148';
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  function isHexColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  }

  function cleanText(value, maxLength) {
    if (typeof value !== 'string') return '';
    const normalized = value.replace(/\s+/g, ' ').trim();
    return Array.from(normalized).slice(0, maxLength).join('');
  }

  function formatBytes(bytes) {
    return Array.from(bytes, (b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0')).join(' ');
  }

  function formatClock(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function bankInfo(bank) {
    return BANK_MAP.get(bank) || BANK_MAP.get(0);
  }

  function bankByteHex(bank) {
    return (bank & 0x7f).toString(16).toUpperCase().padStart(2, '0');
  }

  function slotCode(page, slot) {
    return `${pad2(page + 1)}-${pad2(slot + 1)}`;
  }

  /** 槽位切换用的 Bank Select + Program Change 消息（CC0、CC32、PC 顺序不可变） */
  function buildSlotMessage(channel, page, slot) {
    const ch = channel & 0x0f;
    return [
      0xb0 | ch, 0x00, LIVE_SET_MSB, // Bank Select MSB = 62：Live Set
      0xb0 | ch, 0x20, page & 0x0f, // Bank Select LSB = 页码 0–15
      0xc0 | ch, slot & 0x0f, // Program Change = 槽位 0–15
    ];
  }

  /* ------------------------------------------------------------------------
     状态与持久化
     ------------------------------------------------------------------------ */

  function createEmptySlot() {
    return { name: '', color: '' };
  }

  function createEmptyPage() {
    return {
      name: '',
      slots: Array.from({ length: SLOT_COUNT }, createEmptySlot),
    };
  }

  function createEmptyBank() {
    return {
      pages: Array.from({ length: PAGE_COUNT }, createEmptyPage),
    };
  }

  function defaultState() {
    return {
      settings: {
        channel: 0,
        bank: 0,
        sysexMode: 'modxm',
        outputId: null,
      },
      ui: {
        page: 0,
      },
      banks: {},
    };
  }

  function normalizeSlot(raw) {
    const slot = createEmptySlot();
    if (raw && typeof raw === 'object') {
      slot.name = cleanText(raw.name, MAX_SLOT_NAME);
      slot.color = isHexColor(raw.color) ? raw.color.toLowerCase() : '';
    }
    return slot;
  }

  function normalizeBank(raw) {
    const pagesIn = raw && Array.isArray(raw.pages) ? raw.pages : [];
    return {
      pages: Array.from({ length: PAGE_COUNT }, (_, p) => {
        const pageIn = pagesIn[p] && typeof pagesIn[p] === 'object' ? pagesIn[p] : {};
        const slotsIn = Array.isArray(pageIn.slots) ? pageIn.slots : [];
        return {
          name: cleanText(pageIn.name, MAX_PAGE_NAME),
          slots: Array.from({ length: SLOT_COUNT }, (_, s) => normalizeSlot(slotsIn[s])),
        };
      }),
    };
  }

  function normalizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== 'object') return base;

    const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    base.settings.channel = Number.isInteger(s.channel) && s.channel >= 0 && s.channel <= 15 ? s.channel : 0;
    base.settings.bank = Number.isInteger(s.bank) && s.bank >= 0 && s.bank <= BANK_MAX ? s.bank : 0;
    base.settings.sysexMode = SYSEX_MODES[s.sysexMode] ? s.sysexMode : 'modxm';
    base.settings.outputId = typeof s.outputId === 'string' && s.outputId ? s.outputId : null;

    const page = raw.ui && Number.isInteger(raw.ui.page) ? raw.ui.page : 0;
    base.ui.page = page >= 0 && page < PAGE_COUNT ? page : 0;

    if (raw.banks && typeof raw.banks === 'object' && !Array.isArray(raw.banks)) {
      for (const [key, value] of Object.entries(raw.banks)) {
        const bank = Number(key);
        if (Number.isInteger(bank) && bank >= 0 && bank <= BANK_MAX) {
          base.banks[String(bank)] = normalizeBank(value);
        }
      }
    }
    return base;
  }

  let storageAvailable = true;

  function loadState() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      storageAvailable = false;
      return defaultState();
    }
    if (!raw) return defaultState();
    try {
      return normalizeState(JSON.parse(raw));
    } catch (_) {
      return defaultState();
    }
  }

  let state = loadState();

  function persist() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          settings: state.settings,
          ui: state.ui,
          banks: state.banks,
        })
      );
    } catch (err) {
      if (storageAvailable) {
        storageAvailable = false;
        showToast('浏览器禁用了本地存储，名称和设置将无法保存', 'warn', 3600);
      }
      console.warn('persist failed', err);
    }
  }

  function ensureBank(bank = state.settings.bank) {
    const key = String(bank);
    if (!state.banks[key]) state.banks[key] = createEmptyBank();
    return state.banks[key];
  }

  function peekBank(bank) {
    return state.banks[String(bank)] || null;
  }

  function currentBankData() {
    return ensureBank(state.settings.bank);
  }

  function slotColor(slotIndex, slot) {
    return (slot && slot.color) || AUTO_COLORS[slotIndex % AUTO_COLORS.length];
  }

  /* ------------------------------------------------------------------------
     DOM 引用
     ------------------------------------------------------------------------ */

  const els = {};

  const ELEMENT_IDS = [
    'unsupportedBanner', 'connStatus', 'connStatusText', 'deviceSelect', 'connectBtn', 'helpBtn', 'settingsBtn',
    'bankSelect', 'syncBankBtn', 'nowBadge', 'nowName', 'resendBtn',
    'prevPageBtn', 'nextPageBtn', 'pageTabs', 'pageIndexLabel', 'renamePageBtn', 'pageNameLabel', 'pageHint',
    'padGrid', 'footerKeys', 'footerProtocol',
    'slotDialog', 'slotDialogEyebrow', 'slotNameInput', 'colorPalette', 'slotResetBtn', 'slotSaveBtn',
    'pageDialog', 'pageDialogEyebrow', 'pageNameInput', 'pageSaveBtn',
    'settingsDialog', 'settingsNotice', 'channelSelect', 'sysexSelect', 'sysexTemplate',
    'exportBtn', 'importBtn', 'importFile', 'resetBankBtn', 'clearLogBtn', 'logList',
    'helpDialog', 'toast',
  ];

  function cacheEls() {
    ELEMENT_IDS.forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  /* ------------------------------------------------------------------------
     运行时状态（不持久化）
     ------------------------------------------------------------------------ */

  const runtime = {
    access: null, // MIDIAccess
    sysexGranted: false,
    outputs: [],
    activeOutputId: null,
    connecting: false,
    connectionError: '',
    lastSent: null, // { bank, page, slot, at }
    log: [],
  };

  let slotEditing = null; // { page, slot, color }
  let pageEditing = null; // page index

  /* ------------------------------------------------------------------------
     Toast 与设置内提示
     ------------------------------------------------------------------------ */

  let toastTimer = 0;

  function showToast(message, type = 'info', duration = 2000) {
    const node = els.toast;
    if (!node) return;
    window.clearTimeout(toastTimer);
    node.textContent = message;
    node.className = `toast${type && type !== 'info' ? ` toast--${type}` : ''}`;
    // 读取一次布局，确保连续提示时过渡动画能重新触发
    void node.offsetWidth;
    node.classList.add('is-visible');
    toastTimer = window.setTimeout(() => node.classList.remove('is-visible'), duration);
  }

  let noticeTimer = 0;

  function showNotice(message, type = 'ok', duration = 3200) {
    window.clearTimeout(noticeTimer);
    els.settingsNotice.textContent = message;
    els.settingsNotice.className = `notice${type === 'error' ? ' notice--error' : ''}`;
    els.settingsNotice.hidden = false;
    if (duration > 0) {
      noticeTimer = window.setTimeout(() => {
        els.settingsNotice.hidden = true;
      }, duration);
    }
  }

  function hideNotice() {
    window.clearTimeout(noticeTimer);
    els.settingsNotice.hidden = true;
  }

  /* ------------------------------------------------------------------------
     MIDI
     ------------------------------------------------------------------------ */

  function midiSupported() {
    return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
  }

  function getActiveOutput() {
    if (!runtime.access || !runtime.activeOutputId) return null;
    let out = null;
    try {
      out = runtime.access.outputs.get(runtime.activeOutputId);
    } catch (_) {
      out = null;
    }
    if (!out || out.state === 'disconnected') return null;
    return out;
  }

  function deviceLabel(output) {
    if (!output) return '';
    const name = output.name || '未命名设备';
    const maker = output.manufacturer || '';
    if (maker && !name.toLowerCase().includes(maker.toLowerCase())) return `${name} · ${maker}`;
    return name;
  }

  function describeMidiError(err) {
    const name = err && err.name;
    if (name === 'SecurityError' || name === 'NotAllowedError') {
      return '浏览器拒绝了 MIDI 访问权限，请在地址栏左侧的网站权限中允许 MIDI 后重试';
    }
    if (name === 'NotSupportedError') return '当前浏览器或页面环境不支持 Web MIDI';
    if (name === 'AbortError') return 'MIDI 访问被中断，请重试';
    return (err && err.message) || '未知错误';
  }

  function addLog(label, bytes) {
    const now = new Date();
    runtime.log.push({ time: formatClock(now), label, hex: formatBytes(bytes) });
    if (runtime.log.length > 80) runtime.log.shift();
    if (els.settingsDialog && els.settingsDialog.open) renderLog();
  }

  async function connectMidi() {
    if (!midiSupported() || runtime.connecting) {
      renderConnection();
      return;
    }
    runtime.connecting = true;
    runtime.connectionError = '';
    renderConnection();

    let access = null;
    let sysexGranted = false;
    let firstError = null;

    try {
      access = await navigator.requestMIDIAccess({ sysex: true });
      sysexGranted = true;
    } catch (err) {
      firstError = err;
      try {
        // 回退：不请求 SysEx，仅做槽位切换
        access = await navigator.requestMIDIAccess({ sysex: false });
        sysexGranted = false;
      } catch (err2) {
        access = null;
        runtime.connectionError = describeMidiError(err2 || firstError);
      }
    }

    runtime.connecting = false;

    if (!access) {
      runtime.access = null;
      runtime.sysexGranted = false;
      runtime.outputs = [];
      runtime.activeOutputId = null;
      renderConnection();
      renderNow();
      showToast(`无法访问 MIDI：${runtime.connectionError}`, 'error', 4400);
      return;
    }

    runtime.access = access;
    runtime.sysexGranted = sysexGranted;
    runtime.connectionError = '';
    access.onstatechange = () => refreshOutputs();

    if (!sysexGranted) {
      window.setTimeout(() => {
        if (runtime.access && !runtime.sysexGranted) {
          showToast('未获得 SysEx 权限：槽位切换可用，但音色库切换只会在网页生效', 'warn', 3600);
        }
      }, 1900);
    }

    refreshOutputs({ initial: true });
  }

  function refreshOutputs({ initial = false } = {}) {
    if (!runtime.access) {
      runtime.outputs = [];
      runtime.activeOutputId = null;
      updateDeviceSelect();
      renderConnection();
      renderNow();
      return;
    }

    const outs = [];
    const ports = runtime.access.outputs;
    if (ports && typeof ports.forEach === 'function') {
      ports.forEach((port) => {
        outs.push({
          id: port.id,
          name: port.name || '未命名设备',
          manufacturer: port.manufacturer || '',
          state: port.state || 'connected',
        });
      });
    }
    runtime.outputs = outs;

    const connected = outs.filter((o) => o.state === 'connected');
    const prev = runtime.activeOutputId;
    let next = null;

    if (prev && connected.some((o) => o.id === prev)) {
      // 当前输出仍在线：保持不变
      next = prev;
    } else if (!prev) {
      // 尚未选定输出（首次连接，或之前的设备已断开后重新接入）：恢复已保存的设备，否则优先选 Yamaha
      if (state.settings.outputId && connected.some((o) => o.id === state.settings.outputId)) {
        next = state.settings.outputId;
      } else {
        const preferred = connected.find((o) => /modx|montage|yamaha|digital\s*keyboard/i.test(`${o.name} ${o.manufacturer}`));
        if (preferred) next = preferred.id;
        else if (connected.length) next = connected[0].id;
      }
    }
    // 当前输出断开时不自动切到别的设备，避免把 MIDI 误发到其他端口

    runtime.activeOutputId = next;
    if (next && state.settings.outputId !== next) {
      state.settings.outputId = next;
      persist();
    }

    updateDeviceSelect();
    renderConnection();
    renderNow();

    const nextInfo = next ? outs.find((o) => o.id === next) : null;

    if (initial) {
      if (!next) {
        showToast('未发现 MIDI 输出设备：请检查 USB 线，并确认琴上的 USB MIDI 已启用', 'warn', 3800);
      } else {
        showToast(`已连接：${deviceLabel(nextInfo)}`, 'success', 1900);
      }
    } else if (prev && !next) {
      showToast('MIDI 输出设备已断开，请检查连接后重新选择设备', 'warn', 2800);
    } else if (!prev && next) {
      showToast(`已连接：${deviceLabel(nextInfo)}`, 'success', 1900);
    }
  }

  async function tryAutoConnect() {
    if (!midiSupported()) return;
    try {
      if (!navigator.permissions || typeof navigator.permissions.query !== 'function') return;
      const status = await navigator.permissions.query({ name: 'midi', sysex: true });
      if (status && status.state === 'granted') connectMidi();
    } catch (_) {
      // 浏览器不认识 midi 权限名时，等用户点击「连接 MIDI」
    }
  }

  function triggerSlot(slotIndex, options = {}) {
    const page = Number.isInteger(options.page) ? options.page : state.ui.page;
    const out = getActiveOutput();

    if (!out) {
      if (!midiSupported()) {
        showToast('当前浏览器不支持 Web MIDI，无法切换音色；请使用电脑版 Chrome 或 Edge 打开', 'warn', 3400);
      } else if (!runtime.access) {
        showToast('请先点击右上角「连接 MIDI」连接 MODX M7', 'warn', 2600);
      } else if (!runtime.outputs.length) {
        showToast('未发现 MIDI 输出设备，请检查 USB 连接后点击「重新扫描」', 'warn', 3000);
      } else {
        showToast('没有已连接的 MIDI 输出设备，请检查 USB 或重新选择设备', 'warn', 2800);
      }
      nudgeConnectButton();
      return false;
    }

    const bank = state.settings.bank;
    const bytes = buildSlotMessage(state.settings.channel, page, slotIndex);

    try {
      out.send(bytes);
    } catch (err) {
      console.error('MIDI send failed', err);
      showToast(`发送 MIDI 失败：${(err && err.message) || err}`, 'error', 3200);
      return false;
    }

    runtime.lastSent = { bank, page, slot: slotIndex, at: Date.now() };
    addLog(`槽位 ${slotCode(page, slotIndex)}`, bytes);

    if (page !== state.ui.page) {
      state.ui.page = page;
      persist();
      renderTabs();
      renderPage();
    } else {
      applyActivePad();
    }
    renderNow();

    if (!options.silent) {
      const slot = peekBank(bank)?.pages?.[page]?.slots?.[slotIndex];
      const name = slot && slot.name ? `「${slot.name}」` : '';
      showToast(`已切换：第 ${page + 1} 页 · 槽位 ${slotIndex + 1}${name}`, 'success', 1500);
    }
    return true;
  }

  function sendBankSysex({ announce = true } = {}) {
    const mode = SYSEX_MODES[state.settings.sysexMode];
    if (!mode || !mode.build) return { sent: false, reason: 'disabled' };

    const out = getActiveOutput();
    if (!out) {
      if (announce) {
        showToast('尚未连接 MIDI 设备，无法同步音色库', 'warn', 2400);
        nudgeConnectButton();
      }
      return { sent: false, reason: 'no-output' };
    }

    if (!runtime.sysexGranted) {
      if (announce) {
        showToast('当前连接未获得 SysEx 权限，无法同步琴上的 Live Set 库；请在站点权限中允许 SysEx 后重新连接', 'warn', 4200);
      }
      return { sent: false, reason: 'no-sysex' };
    }

    const bank = state.settings.bank;
    const bytes = mode.build(bank);
    try {
      out.send(bytes);
    } catch (err) {
      console.error('SysEx send failed', err);
      showToast(`发送 SysEx 失败：${(err && err.message) || err}`, 'error', 3200);
      return { sent: false, reason: 'error' };
    }

    addLog(`音色库 → ${bankInfo(bank).short}`, bytes);
    if (announce) {
      showToast(`已同步琴上的 Live Set 库 → ${bankInfo(bank).short}`, 'success', 2000);
    }
    return { sent: true, reason: 'sent' };
  }

  function nudgeConnectButton() {
    const btn = els.connectBtn;
    if (!btn || btn.disabled || typeof btn.animate !== 'function') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    btn.animate(
      [
        { boxShadow: '0 0 0 0 rgba(246, 167, 35, 0.6)' },
        { boxShadow: '0 0 0 9px rgba(246, 167, 35, 0)' },
        { boxShadow: '0 0 0 0 rgba(246, 167, 35, 0.6)' },
        { boxShadow: '0 0 0 9px rgba(246, 167, 35, 0)' },
      ],
      { duration: 720, easing: 'ease-out' }
    );
  }

  /* ------------------------------------------------------------------------
     渲染：顶栏 / 连接状态
     ------------------------------------------------------------------------ */

  function buildStaticSelects() {
    els.bankSelect.innerHTML = BANK_GROUPS.map(
      (group) =>
        `<optgroup label="${esc(group.label)}">${group.items
          .map((bank) => `<option value="${bank.value}">${esc(bank.label)}</option>`)
          .join('')}</optgroup>`
    ).join('');

    els.channelSelect.innerHTML = Array.from({ length: 16 }, (_, i) => `<option value="${i}">通道 ${i + 1}</option>`).join('');

    els.sysexSelect.innerHTML = Object.entries(SYSEX_MODES)
      .map(([key, mode]) => `<option value="${key}">${esc(mode.label)}</option>`)
      .join('');
  }

  function updateDeviceSelect() {
    const sel = els.deviceSelect;
    if (!sel) return;

    if (!runtime.access) {
      sel.innerHTML = '<option value="">连接后选择设备</option>';
      sel.disabled = true;
      return;
    }
    if (!runtime.outputs.length) {
      sel.innerHTML = '<option value="">未发现 MIDI 输出设备</option>';
      sel.disabled = true;
      return;
    }

    const options = ['<option value="">请选择 MIDI 输出设备</option>'];
    runtime.outputs.forEach((o) => {
      const selected = o.id === runtime.activeOutputId ? ' selected' : '';
      const disconnected = o.state !== 'connected';
      options.push(
        `<option value="${esc(o.id)}"${selected}${disconnected ? ' disabled' : ''}>${esc(deviceLabel(o))}${disconnected ? '（已断开）' : ''}</option>`
      );
    });
    sel.innerHTML = options.join('');
    sel.value = runtime.activeOutputId || '';
    sel.disabled = false;
  }

  function renderConnection() {
    const supported = midiSupported();
    els.unsupportedBanner.hidden = supported;

    let statusKind = 'idle';
    let statusText = '未连接';
    let statusTitle = '尚未连接 MIDI 设备';

    if (!supported) {
      statusKind = 'error';
      statusText = '不支持 MIDI';
      statusTitle = '当前浏览器不支持 Web MIDI';
    } else if (runtime.connecting) {
      statusKind = 'busy';
      statusText = '连接中…';
      statusTitle = '正在请求 MIDI 访问权限';
    } else if (runtime.access) {
      const active = getActiveOutput();
      if (active) {
        statusKind = 'ok';
        statusText = '已连接';
        statusTitle = `当前输出：${deviceLabel(active)}`;
      } else if (runtime.outputs.length) {
        statusKind = 'warn';
        statusText = '未选择设备';
        statusTitle = '请在右侧下拉框选择 MIDI 输出设备';
      } else {
        statusKind = 'warn';
        statusText = '未发现设备';
        statusTitle = '未发现 MIDI 输出设备，请检查 USB 连接与琴上的 USB MIDI 设置';
      }
    } else if (runtime.connectionError) {
      statusKind = 'error';
      statusText = '连接失败';
      statusTitle = runtime.connectionError;
    }

    els.connStatus.className = `status status--${statusKind}`;
    els.connStatus.title = statusTitle;
    els.connStatusText.textContent = statusText;

    updateDeviceSelect();

    let btnLabel = '连接 MIDI';
    let btnClass = 'btn btn--primary';
    let btnDisabled = false;
    let btnTitle = '';

    if (!supported) {
      btnLabel = '不支持 MIDI';
      btnClass = 'btn btn--ghost';
      btnDisabled = true;
      btnTitle = '当前浏览器不支持 Web MIDI';
    } else if (runtime.connecting) {
      btnLabel = '连接中…';
      btnDisabled = true;
    } else if (runtime.access) {
      if (getActiveOutput()) {
        btnLabel = '已连接';
        btnClass = 'btn btn--ok';
        btnDisabled = true;
        btnTitle = statusTitle;
      } else {
        btnLabel = '重新扫描';
        btnClass = 'btn btn--primary';
        btnTitle = '重新扫描 MIDI 输出设备';
      }
    } else if (runtime.connectionError) {
      btnLabel = '重试连接';
      btnTitle = runtime.connectionError;
    }

    els.connectBtn.textContent = btnLabel;
    els.connectBtn.className = btnClass;
    els.connectBtn.disabled = btnDisabled;
    els.connectBtn.title = btnTitle;
    els.connectBtn.setAttribute('aria-busy', runtime.connecting ? 'true' : 'false');

    updateSyncControls();
  }

  function updateSyncControls() {
    const mode = SYSEX_MODES[state.settings.sysexMode];
    const hasSysex = Boolean(mode && mode.build);
    const out = getActiveOutput();

    let disabled = false;
    let title = '';

    if (!hasSysex) {
      disabled = true;
      title = '当前设置为不发送 SysEx，只切换网页配置（可在设置中开启）';
    } else if (!out) {
      disabled = true;
      title = '连接 MIDI 设备后可把 Live Set 库切换同步到琴';
    } else if (!runtime.sysexGranted) {
      disabled = true;
      title = '当前连接未获得 SysEx 权限，无法同步琴上的 Live Set 库';
    } else {
      title = `发送 SysEx，把琴上的 Live Set 库切换到 ${bankInfo(state.settings.bank).short}`;
    }

    els.syncBankBtn.disabled = disabled;
    els.syncBankBtn.title = title;
  }

  /* ------------------------------------------------------------------------
     渲染：工具栏、页面标签、音色格
     ------------------------------------------------------------------------ */

  function renderBankToolbar() {
    els.bankSelect.value = String(state.settings.bank);
    els.bankSelect.title = `当前配置库：${bankInfo(state.settings.bank).short}。MIDI 切换指令只作用于琴上当前选中的 Live Set 库`;
    updateSyncControls();
  }

  function renderTabs() {
    const bankData = currentBankData();
    const active = state.ui.page;
    els.pageTabs.innerHTML = bankData.pages
      .map((page, i) => {
        const name = page.name || '';
        const label = name ? `第 ${i + 1} 页：${name}` : `第 ${i + 1} 页`;
        const current = i === active;
        return `<button class="ptab${current ? ' is-active' : ''}" type="button" data-page="${i}"${current ? ' aria-current="page"' : ''} aria-label="${esc(label)}" title="${esc(label)}">
          <span class="ptab__num">${pad2(i + 1)}</span>${name ? `<span class="ptab__name">${esc(name)}</span>` : ''}
        </button>`;
      })
      .join('');
    scrollActiveTabIntoView();
  }

  function scrollActiveTabIntoView() {
    const track = els.pageTabs;
    const activeTab = track.querySelector('.ptab.is-active');
    if (!activeTab) return;
    const tabRect = activeTab.getBoundingClientRect();
    const trackRect = track.getBoundingClientRect();
    if (tabRect.left < trackRect.left) {
      track.scrollLeft -= trackRect.left - tabRect.left + 8;
    } else if (tabRect.right > trackRect.right) {
      track.scrollLeft += tabRect.right - trackRect.right + 8;
    }
  }

  function renderPage() {
    const bankData = currentBankData();
    const pageIdx = state.ui.page;
    const page = bankData.pages[pageIdx];

    els.pageIndexLabel.textContent = `第 ${pad2(pageIdx + 1)} 页`;
    els.pageNameLabel.textContent = page.name || '点击为本页命名';
    els.renamePageBtn.classList.toggle('is-empty', !page.name);
    els.renamePageBtn.title = page.name ? '重命名本页' : '为本页命名';
    els.renamePageBtn.setAttribute('aria-label', page.name ? `重命名本页：${page.name}` : '为本页命名');
    els.padGrid.setAttribute('aria-label', `第 ${pageIdx + 1} 页音色槽位`);

    els.padGrid.innerHTML = page.slots
      .map((slot, s) => {
        const color = slotColor(s, slot);
        const rgb = hexToRgb(color);
        const hasName = Boolean(slot.name);
        const shown = hasName ? slot.name : '未命名';
        const aria = `第 ${pageIdx + 1} 页，槽位 ${s + 1}，${shown}`;
        return `<div class="pad" data-slot="${s}" style="--pad-rgb: ${rgb}">
          <button class="pad__main" type="button" data-action="trigger" data-slot="${s}" aria-label="${esc(aria)}" aria-pressed="false">
            <span class="pad__top">
              <span class="pad__num">${pad2(s + 1)}</span>
              <span class="pad__live" aria-hidden="true">LIVE</span>
            </span>
            <span class="pad__name${hasName ? '' : ' is-empty'}">${esc(shown)}</span>
          </button>
          <span class="pad__key" aria-hidden="true">${KEY_LABELS[s]}</span>
          <button class="pad__edit" type="button" data-action="edit" data-slot="${s}" aria-label="编辑槽位 ${s + 1} 的名称与颜色" title="编辑名称与颜色">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
        </div>`;
      })
      .join('');

    applyActivePad();
  }

  function applyActivePad() {
    const last = runtime.lastSent;
    const sameContext = Boolean(last && last.bank === state.settings.bank && last.page === state.ui.page);
    els.padGrid.querySelectorAll('.pad').forEach((pad) => {
      const slot = Number(pad.dataset.slot);
      const active = sameContext && last.slot === slot;
      pad.classList.toggle('is-active', active);
      const main = pad.querySelector('.pad__main');
      if (main) main.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderNow() {
    const last = runtime.lastSent;
    if (!last) {
      els.nowBadge.hidden = true;
      els.nowName.textContent = '尚未切换';
      els.nowName.classList.add('is-empty');
      els.nowBadge.removeAttribute('title');
    } else {
      els.nowBadge.hidden = false;
      els.nowBadge.textContent = slotCode(last.page, last.slot);
      const bank = peekBank(last.bank);
      const slot = bank?.pages?.[last.page]?.slots?.[last.slot];
      const hasName = Boolean(slot && slot.name);
      els.nowName.textContent = hasName ? slot.name : '未命名';
      els.nowName.classList.toggle('is-empty', !hasName);
      els.nowBadge.title = `最近发送：${bankInfo(last.bank).short} · 第 ${last.page + 1} 页 · 槽位 ${last.slot + 1}`;
    }

    const canResend = Boolean(last) && Boolean(getActiveOutput());
    els.resendBtn.disabled = !canResend;
    els.resendBtn.title = !last
      ? '还没有可重发的音色'
      : canResend
        ? '重新发送最近一次音色的切换指令'
        : '连接 MIDI 设备后可重发';
  }

  function renderFooter() {
    els.footerProtocol.textContent = `MIDI 通道 ${state.settings.channel + 1} · CC0=62 · CC32=页码−1 · PC=槽位−1`;
  }

  function renderLog() {
    if (!runtime.log.length) {
      els.logList.innerHTML = '<p class="log__empty">暂无记录。连接设备并切换音色或音色库后，这里会显示实际发送的 MIDI 字节。</p>';
      return;
    }
    els.logList.innerHTML = runtime.log
      .map(
        (entry) =>
          `<div class="log__row"><span class="log__time">${esc(entry.time)}</span><span class="log__body"><span class="log__label">${esc(entry.label)}</span><span class="log__bytes">${esc(entry.hex)}</span></span></div>`
      )
      .join('');
    els.logList.scrollTop = els.logList.scrollHeight;
  }

  function renderAll() {
    renderBankToolbar();
    renderTabs();
    renderPage();
    renderNow();
    renderConnection();
    renderFooter();
  }

  /* ------------------------------------------------------------------------
     页面切换
     ------------------------------------------------------------------------ */

  function setPage(index) {
    const next = ((index % PAGE_COUNT) + PAGE_COUNT) % PAGE_COUNT;
    if (next === state.ui.page) return;
    state.ui.page = next;
    persist();
    renderTabs();
    renderPage();
  }

  /* ------------------------------------------------------------------------
     槽位编辑器
     ------------------------------------------------------------------------ */

  function openSlotEditor(pageIdx, slotIdx) {
    const bank = currentBankData();
    const slot = bank.pages[pageIdx]?.slots?.[slotIdx];
    if (!slot) return;

    slotEditing = { page: pageIdx, slot: slotIdx, color: slot.color || '' };
    els.slotDialogEyebrow.textContent = `${bankInfo(state.settings.bank).short} · 第 ${pad2(pageIdx + 1)} 页 · 槽位 ${pad2(slotIdx + 1)}`;
    els.slotNameInput.value = slot.name || '';
    renderPalette();
    els.slotDialog.showModal();
    window.requestAnimationFrame(() => {
      els.slotNameInput.focus();
      els.slotNameInput.select();
    });
  }

  function renderPalette() {
    const selected = slotEditing ? slotEditing.color.toLowerCase() : '';
    const items = [
      `<button class="swatch swatch--auto" type="button" data-color="" aria-pressed="${selected === '' ? 'true' : 'false'}" aria-label="自动配色" title="自动配色（按列）"></button>`,
    ];
    COLORS.forEach((color) => {
      items.push(
        `<button class="swatch" type="button" data-color="${color.value}" style="--c: ${color.value}" aria-pressed="${selected === color.value ? 'true' : 'false'}" aria-label="${esc(color.name)}" title="${esc(color.name)}"></button>`
      );
    });
    els.colorPalette.innerHTML = items.join('');
  }

  function saveSlotEdit(reset = false) {
    if (!slotEditing) return;
    const { page, slot } = slotEditing;
    const bank = ensureBank(state.settings.bank);
    const target = bank.pages[page]?.slots?.[slot];
    if (!target) {
      slotEditing = null;
      els.slotDialog.close();
      return;
    }

    if (reset) {
      target.name = '';
      target.color = '';
    } else {
      target.name = cleanText(els.slotNameInput.value, MAX_SLOT_NAME);
      target.color = slotEditing.color || '';
    }

    slotEditing = null;
    persist();
    els.slotDialog.close();
    renderPage();
    renderNow();
    showToast(reset ? '已重置此槽位' : '已保存槽位', 'success', 1300);
    window.requestAnimationFrame(() => {
      const main = els.padGrid.querySelector(`.pad[data-slot="${slot}"] .pad__main`);
      if (main) main.focus({ preventScroll: true });
    });
  }

  /* ------------------------------------------------------------------------
     页面名称编辑器
     ------------------------------------------------------------------------ */

  function openPageEditor() {
    const pageIdx = state.ui.page;
    const page = currentBankData().pages[pageIdx];
    pageEditing = pageIdx;
    els.pageDialogEyebrow.textContent = `${bankInfo(state.settings.bank).short} · 第 ${pad2(pageIdx + 1)} 页`;
    els.pageNameInput.value = page.name || '';
    els.pageDialog.showModal();
    window.requestAnimationFrame(() => {
      els.pageNameInput.focus();
      els.pageNameInput.select();
    });
  }

  function savePageName() {
    if (pageEditing === null) return;
    const page = ensureBank(state.settings.bank).pages[pageEditing];
    if (page) page.name = cleanText(els.pageNameInput.value, MAX_PAGE_NAME);
    pageEditing = null;
    persist();
    els.pageDialog.close();
    renderTabs();
    renderPage();
    window.requestAnimationFrame(() => els.renamePageBtn.focus({ preventScroll: true }));
  }

  /* ------------------------------------------------------------------------
     设置、导入导出、日志
     ------------------------------------------------------------------------ */

  function updateSysexInfo() {
    const mode = SYSEX_MODES[state.settings.sysexMode];
    const line = els.sysexTemplate;

    if (!mode || !mode.build) {
      line.textContent = '不会发送 SysEx；切换「Live Set 库」只会切换网页上的命名配置。';
      line.className = 'code-line is-muted';
      return;
    }

    let text = `发送：${mode.template}（xx 为库编号，当前为 0x${bankByteHex(state.settings.bank)}）`;
    let cls = 'code-line';
    if (runtime.access && !runtime.sysexGranted) {
      text += '。注意：当前连接未获得 SysEx 权限，暂时无法发送。';
      cls = 'code-line is-warn';
    }
    line.textContent = text;
    line.className = cls;
  }

  function openSettings() {
    hideNotice();
    els.channelSelect.value = String(state.settings.channel);
    els.sysexSelect.value = state.settings.sysexMode;
    updateSysexInfo();
    renderLog();
    els.settingsDialog.showModal();
  }

  function exportConfig() {
    const payload = {
      app: APP_ID,
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        channel: state.settings.channel,
        sysexMode: state.settings.sysexMode,
      },
      banks: state.banks,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `modx-m7-liveset-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    const bankCount = Object.keys(state.banks).length;
    showNotice(`已导出配置文件（含 ${bankCount} 个音色库的命名配置）。`);
  }

  async function handleImportFile(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;

    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('文件过大（上限 2 MB）');
      const text = await file.text();

      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch (_) {
        throw new Error('文件不是有效的 JSON');
      }

      if (!parsed || parsed.app !== APP_ID || !parsed.banks || typeof parsed.banks !== 'object' || Array.isArray(parsed.banks)) {
        throw new Error('这不是本工具导出的配置文件');
      }

      const importedBanks = {};
      Object.entries(parsed.banks).forEach(([key, value]) => {
        const bank = Number(key);
        if (Number.isInteger(bank) && bank >= 0 && bank <= BANK_MAX) {
          importedBanks[String(bank)] = normalizeBank(value);
        }
      });

      const count = Object.keys(importedBanks).length;
      if (!count) throw new Error('配置文件中没有可导入的音色库');

      const ok = window.confirm(
        `导入将覆盖配置中 ${count} 个音色库的页面与槽位命名，并应用文件中的 MIDI 通道与 SysEx 设置。\n\n当前连接与所在音色库保持不变。确定继续吗？`
      );
      if (!ok) {
        showNotice('已取消导入。', 'ok', 1800);
        return;
      }

      Object.assign(state.banks, importedBanks);

      const s = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
      if (Number.isInteger(s.channel) && s.channel >= 0 && s.channel <= 15) state.settings.channel = s.channel;
      if (SYSEX_MODES[s.sysexMode]) state.settings.sysexMode = s.sysexMode;

      ensureBank(state.settings.bank);
      persist();

      els.channelSelect.value = String(state.settings.channel);
      els.sysexSelect.value = state.settings.sysexMode;
      updateSysexInfo();
      renderBankToolbar();
      renderTabs();
      renderPage();
      renderNow();
      renderConnection();
      renderFooter();
      showNotice(`已导入 ${count} 个音色库的配置。`);
    } catch (err) {
      console.warn('Import failed', err);
      showNotice(`导入失败：${(err && err.message) || '文件无法读取'}`, 'error', 4400);
    }
  }

  function resetCurrentBank() {
    const bank = state.settings.bank;
    const label = bankInfo(bank).short;
    const ok = window.confirm(
      `确定重置「${label}」的全部页面名称、槽位名称与颜色吗？\n\n只会清空本机浏览器里的命名配置，不会影响琴内的 Live Set。此操作不可撤销，建议先导出备份。`
    );
    if (!ok) return;

    delete state.banks[String(bank)];
    ensureBank(bank);
    persist();
    renderBankToolbar();
    renderTabs();
    renderPage();
    renderNow();
    showNotice(`已重置「${label}」的命名配置。`);
  }

  function updateSettingsForChannel() {
    const value = Number(els.channelSelect.value);
    state.settings.channel = Number.isInteger(value) && value >= 0 && value <= 15 ? value : 0;
    persist();
    renderFooter();
    showNotice(`MIDI 通道已设为通道 ${state.settings.channel + 1}。`, 'ok', 2200);
  }

  function updateSettingsForSysex() {
    const value = els.sysexSelect.value;
    state.settings.sysexMode = SYSEX_MODES[value] ? value : 'modxm';
    persist();
    updateSysexInfo();
    updateSyncControls();

    if (state.settings.sysexMode === 'none') {
      showNotice('已关闭 SysEx 库切换：切换「Live Set 库」只会切换网页配置。', 'ok', 2800);
    } else if (runtime.access && !runtime.sysexGranted) {
      showNotice('已保存，但当前连接未获得 SysEx 权限，无法发送库切换指令。请允许 SysEx 权限后重新连接。', 'error', 4400);
    } else {
      showNotice('SysEx 库切换设置已更新。', 'ok', 2200);
    }
  }

  /* ------------------------------------------------------------------------
     事件绑定
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // 顶栏
    els.connectBtn.addEventListener('click', () => {
      if (runtime.connecting) return;
      if (!runtime.access) connectMidi();
      else refreshOutputs({ initial: true });
    });

    els.deviceSelect.addEventListener('change', () => {
      const id = els.deviceSelect.value;
      const target = runtime.outputs.find((o) => o.id === id && o.state === 'connected');
      if (!target) {
        updateDeviceSelect();
        return;
      }
      runtime.activeOutputId = id;
      state.settings.outputId = id;
      persist();
      renderConnection();
      renderNow();
      showToast(`MIDI 输出：${deviceLabel(target)}`, 'success', 1600);
    });

    els.helpBtn.addEventListener('click', () => els.helpDialog.showModal());
    els.settingsBtn.addEventListener('click', openSettings);

    // 工具栏
    els.bankSelect.addEventListener('change', () => {
      const value = Number(els.bankSelect.value);
      state.settings.bank = BANK_MAP.has(value) ? value : 0;
      persist();

      const mode = SYSEX_MODES[state.settings.sysexMode];
      if (mode && mode.build && getActiveOutput()) {
        sendBankSysex({ announce: true });
      }

      renderBankToolbar();
      renderTabs();
      renderPage();
      renderNow();
      if (els.settingsDialog.open) updateSysexInfo();
    });

    els.syncBankBtn.addEventListener('click', () => sendBankSysex({ announce: true }));

    els.resendBtn.addEventListener('click', () => {
      const last = runtime.lastSent;
      if (!last) return;
      triggerSlot(last.slot, { page: last.page });
    });

    // 页面标签与翻页
    els.prevPageBtn.addEventListener('click', () => setPage(state.ui.page - 1));
    els.nextPageBtn.addEventListener('click', () => setPage(state.ui.page + 1));

    els.pageTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.ptab');
      if (!tab) return;
      setPage(Number(tab.dataset.page));
    });

    // 音色格
    els.padGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const slot = Number(btn.dataset.slot);
      if (btn.dataset.action === 'trigger') triggerSlot(slot);
      else if (btn.dataset.action === 'edit') openSlotEditor(state.ui.page, slot);
    });

    // 重命名页面
    els.renamePageBtn.addEventListener('click', openPageEditor);
    els.pageSaveBtn.addEventListener('click', savePageName);
    els.pageNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        savePageName();
      }
    });
    els.pageDialog.addEventListener('close', () => {
      pageEditing = null;
    });

    // 槽位编辑
    els.slotSaveBtn.addEventListener('click', () => saveSlotEdit(false));
    els.slotResetBtn.addEventListener('click', () => saveSlotEdit(true));
    els.slotNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        saveSlotEdit(false);
      }
    });
    els.colorPalette.addEventListener('click', (e) => {
      const swatch = e.target.closest('.swatch');
      if (!swatch || !slotEditing) return;
      slotEditing.color = swatch.dataset.color || '';
      els.colorPalette.querySelectorAll('.swatch').forEach((node) => {
        node.setAttribute('aria-pressed', node === swatch ? 'true' : 'false');
      });
    });
    els.slotDialog.addEventListener('close', () => {
      slotEditing = null;
    });

    // 设置
    els.channelSelect.addEventListener('change', updateSettingsForChannel);
    els.sysexSelect.addEventListener('change', updateSettingsForSysex);
    els.exportBtn.addEventListener('click', exportConfig);
    els.importBtn.addEventListener('click', () => els.importFile.click());
    els.importFile.addEventListener('change', handleImportFile);
    els.resetBankBtn.addEventListener('click', resetCurrentBank);
    els.clearLogBtn.addEventListener('click', () => {
      runtime.log = [];
      renderLog();
      showNotice('MIDI 发送记录已清空。', 'ok', 1600);
    });
    els.settingsDialog.addEventListener('close', hideNotice);

    // 通用：关闭按钮与点击遮罩
    document.addEventListener('click', (e) => {
      const closer = e.target.closest('[data-close-dialog]');
      if (closer) {
        const dialog = closer.closest('dialog');
        if (dialog) dialog.close();
      }
    });

    document.querySelectorAll('dialog.modal').forEach((dialog) => {
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
      });
    });

    // 全局快捷键
    document.addEventListener('keydown', handleGlobalKeydown);
  }

  function handleGlobalKeydown(e) {
    if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog.modal[open]')) return;

    const target = e.target;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
    ) {
      return;
    }

    const key = typeof e.key === 'string' ? (e.key.length === 1 ? e.key.toLowerCase() : e.key) : '';
    const slotIndex = KEY_MAP.indexOf(key);
    if (slotIndex !== -1) {
      e.preventDefault();
      triggerSlot(slotIndex);
      return;
    }
    if (key === '[' || key === 'PageUp') {
      e.preventDefault();
      setPage(state.ui.page - 1);
      return;
    }
    if (key === ']' || key === 'PageDown') {
      e.preventDefault();
      setPage(state.ui.page + 1);
    }
  }

  /* ------------------------------------------------------------------------
     PWA
     ------------------------------------------------------------------------ */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    });
  }

  /* ------------------------------------------------------------------------
     启动
     ------------------------------------------------------------------------ */

  function init() {
    cacheEls();
    buildStaticSelects();
    ensureBank(state.settings.bank);
    bindEvents();
    renderAll();
    registerServiceWorker();

    if (!midiSupported()) {
      renderConnection();
      return;
    }
    tryAutoConnect();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
