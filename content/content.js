/**
 * VAR⭐
 * Isolated world content script handling clipboard interactions,
 * stealth Cmd+V interception, and background communication.
 */

(async function () {
  'use strict';

  if (globalThis.__varContentInstalled) return;
  globalThis.__varContentInstalled = true;

  const DEFAULT_CONFIG = {
    unblockPaste: true,
    bypassBlur: true,
    showFloatingWidget: false,
    typingSpeed: 20,
    enableAllSites: true
  };

  let config = { ...DEFAULT_CONFIG };
  let typingInProgress = null;

  try {
    const stored = await chrome.storage.local.get(DEFAULT_CONFIG);
    config = { ...DEFAULT_CONFIG, ...stored, showFloatingWidget: false };
  } catch (err) {
    console.warn('[VAR⭐] Failed to load settings:', err);
  }

  const isBmsce =
    (window.location.hostname === 'bmsce.in' || window.location.hostname.endsWith('.bmsce.in')) ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.protocol === 'file:';

  const enabledHere = () => isBmsce || config.enableAllSites;

  function syncConfigToMain() {
    window.postMessage(
      {
        type: 'BMSCE_LMS_UPDATE_CONFIG',
        config: {
          unblockPaste: enabledHere() && config.unblockPaste,
          bypassBlur: enabledHere() && config.bypassBlur,
          enableAllSites: config.enableAllSites
        }
      },
      '*'
    );
  }

  syncConfigToMain();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in config) {
        config[key] = newValue ?? DEFAULT_CONFIG[key];
      }
    }
    syncConfigToMain();
  });

  const oldWidget = document.getElementById('bmsce-floating-widget');
  if (oldWidget) oldWidget.remove();

  // ==========================================
  // Direct Solution Insertion Bridge (Stealth)
  // ==========================================
  async function readClipboardText() {
    // 1. Try native Clipboard API first
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) return text;
      }
    } catch (err) {}

    // 2. Fallback to background offscreen reader (works without page user gesture)
    try {
      const res = await chrome.runtime.sendMessage({ action: 'READ_CLIPBOARD' });
      if (typeof res?.text === 'string' && res.text.length > 0) {
        return res.text;
      }
    } catch (err) {}

    return '';
  }

  // Each request owns its listener and inactivity timer. Progress from a slow
  // editor extends only that request's deadline.
  function insertText(providedText, options, simulateTyping) {
    if (simulateTyping && typingInProgress) {
      return Promise.resolve({ success: false, reason: 'Typing already in progress.' });
    }
    const safeOptions = options && typeof options === 'object' ? options : {};
    const sessionId = safeOptions.sessionId || crypto.randomUUID?.() || 'type-' + Date.now() + Math.random();
    if (simulateTyping) typingInProgress = sessionId;

    return new Promise(resolve => {
      let timer;
      let finished = false;
      function finish(result) {
        finished = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        window.removeEventListener('pagehide', onPageHide);
        if (typingInProgress === sessionId) typingInProgress = null;
        resolve(result);
      }
      function onPageHide() {
        finish({ success: false, reason: 'Editor page closed.' });
      }
      function resetDeadline() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (simulateTyping) window.postMessage({ type: 'BMSCE_LMS_CANCEL_TYPING', sessionId }, '*');
          finish({ success: false, reason: 'Editor did not respond.' });
        }, 30000);
      }
      function onMessage(event) {
        if (event.source !== window || event.data?.sessionId !== sessionId) return;
        if (event.data.type === 'BMSCE_LMS_TYPING_PROGRESS') resetDeadline();
        if (event.data.type === 'BMSCE_LMS_INSERT_RESULT') finish(event.data);
      }
      window.addEventListener('message', onMessage);
      window.addEventListener('pagehide', onPageHide);
      resetDeadline();
      (async () => {
        const text = typeof providedText === 'string' ? providedText : await readClipboardText();
        if (finished) return;
        if (!text) return finish({ success: false, reason: 'No clipboard text available.' });
        resetDeadline();
        const speed =
          Number.isFinite(safeOptions.speed) && safeOptions.speed > 0
            ? safeOptions.speed
            : Number.isFinite(config.typingSpeed) && config.typingSpeed > 0
              ? config.typingSpeed
              : DEFAULT_CONFIG.typingSpeed;
        window.postMessage({
          type: 'BMSCE_LMS_INSERT_CODE',
          text,
          options: { ...safeOptions, speed, simulateTyping, sessionId }
        }, '*');
      })().catch(err => finish({ success: false, reason: err.message }));
    });
  }

  // ==========================================
  // Stealth Keyboard Shortcuts
  // ==========================================
  window.addEventListener(
    'keydown',
    async (e) => {
      if (!e.isTrusted || !enabledHere()) return;
      const isKeyV = e.code === 'KeyV' || e.key === 'v' || e.key === 'V' || e.key === '√';
      const isKeyT = e.code === 'KeyT' || e.key === 't' || e.key === 'T' || e.key === '†';

      const pageShortcut = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      if (pageShortcut && isKeyV) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) await insertText(null, { mode: 'replace' }, false);
        return;
      }

      if (pageShortcut && isKeyT) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) await insertText(null, { mode: 'replace' }, true);
        return;
      }

      if (config.unblockPaste && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && isKeyV) {
        let focused = document.activeElement;
        while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
        if (focused?.closest?.('.monaco-editor, .cm-editor, .CodeMirror, textarea') || focused?.isContentEditable) {
          e.preventDefault();
          e.stopPropagation();
          await insertText(null, { mode: 'insert' }, false);
          return;
        }
      }
    },
    true
  );

  // ==========================================
  // Background Service Worker Message Handler
  // ==========================================
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target === 'offscreen') return;

    (async () => {
      try {
        if (message.action === 'FORCE_PASTE' || message.action === 'SIMULATE_TYPE') {
          if (!enabledHere()) return sendResponse({ success: false, reason: 'Disabled on this site.' });
          sendResponse(await insertText(message.text, message.options || { mode: 'replace' },
            message.action === 'SIMULATE_TYPE'));
        } else if (message.action === 'PING') {
          sendResponse({ active: enabledHere(), isBmsce });
        } else {
          sendResponse({ error: 'Unknown action' });
        }
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  });

  console.info('[VAR⭐] Content script ready.');
})();
