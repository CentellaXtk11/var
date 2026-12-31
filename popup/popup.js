/**
 * VAR⭐ - Popup Script
 * Manages user settings, solution injection, and tab communication.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const toggleUnblock = document.getElementById('toggle-unblock');
  const toggleBypassBlur = document.getElementById('toggle-bypass-blur');
  const btnInjectPaste = document.getElementById('btn-inject-paste');
  const btnInjectType = document.getElementById('btn-inject-type');
  const btnClearScratchpad = document.getElementById('btn-clear-scratchpad');
  const scratchpadText = document.getElementById('scratchpad-text');
  const siteStatus = document.getElementById('site-status');
  const statusText = document.getElementById('status-text');
  const popupToast = document.getElementById('popup-toast');

  let toastTimer = null;
  document.getElementById('manage-shortcuts').addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => showToast('Could not open shortcut settings.', true));
  });
  const shortcuts = document.getElementById('command-shortcuts');
  const commands = await chrome.commands.getAll().catch(() => {
    shortcuts.textContent = 'Shortcuts unavailable';
    return [];
  });
  for (const command of commands) {
    if (command.name === '_execute_action') continue;
    const label = document.createElement('dt');
    label.textContent = command.description;
    const binding = document.createElement('dd');
    if (command.shortcut) {
      const keycap = document.createElement('kbd');
      keycap.textContent = command.shortcut;
      binding.append(keycap);
    } else {
      binding.textContent = 'Unassigned';
    }
    shortcuts.append(label, binding);
  }

  const DEFAULTS = {
    unblockPaste: true,
    bypassBlur: true,
    showFloatingWidget: false,
    typingSpeed: 20,
    enableAllSites: true
  };

  function showToast(msg, isError = false) {
    if (!popupToast) return;
    popupToast.textContent = msg;
    popupToast.style.display = 'block';
    popupToast.style.background = isError ? 'rgba(239, 68, 68, 0.25)' : 'rgba(183, 117, 235, 0.12)';
    popupToast.style.borderColor = isError ? 'rgba(239, 68, 68, 0.5)' : 'rgba(183, 117, 235, 0.28)';
    popupToast.style.color = isError ? '#fca5a5' : '#e6c8ff';

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      popupToast.style.display = 'none';
    }, 2800);
  }

  // 1. Get active tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  const ping = tab?.id == null ? null : await chrome.tabs.sendMessage(tab.id, { action: 'PING' },
    { frameId: 0 }).catch(() => null);
  siteStatus.className = 'status-badge ' + (ping?.active ? 'status-active' : 'status-inactive');
  statusText.textContent = ping?.active ? (ping.isBmsce ? 'Active on Tab' : 'Global Active') : 'Unavailable on tab';

  // 2. Load stored settings
  const stored = await chrome.storage.local.get(DEFAULTS).catch(() => {
    showToast('Could not load settings.', true);
    return DEFAULTS;
  });
  const settings = { ...DEFAULTS, ...stored };

  toggleUnblock.checked = settings.unblockPaste;
  toggleBypassBlur.checked = settings.bypassBlur;

  // 3. Save settings
  function bindSetting(control, key, successMessage) {
    control.addEventListener('change', async () => {
      control.disabled = true;
      try {
        await chrome.storage.local.set({ [key]: control.checked });
        showToast(successMessage);
      } catch {
        control.checked = !control.checked;
        showToast('Could not save setting.', true);
      } finally {
        control.disabled = false;
      }
    });
  }
  bindSetting(toggleUnblock, 'unblockPaste', 'Paste unblock setting updated');
  bindSetting(toggleBypassBlur, 'bypassBlur', 'Tab-switch protection updated');

  // 4. Send action to tab (Clean single-path dispatch)
  async function sendTabAction(action, payload = {}) {
    if (tab?.id == null) {
      showToast('No active tab detected', true);
      return;
    }

    const sessionId = 'sess-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const finalOptions = {
      mode: payload.options?.mode || 'replace',
      sessionId: sessionId
    };

    const message = { action, text: payload.text, options: finalOptions };
    try {
      // Probe before dispatch. Retrying a write after losing its response can
      // insert the snippet twice. Only bootstrap when the receiver is absent.
      const ready = await chrome.tabs.sendMessage(tab.id, { action: 'PING' }, { frameId: 0 }).catch(() => null);
      if (!ready) {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id }, world: 'MAIN', files: ['content/inject-main.js']
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id }, files: ['content/content.js']
        });
      }
      const response = await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
      showToast(response?.success ? 'Snippet inserted.' : response?.reason || 'Editor unavailable.', !response?.success);
    } catch {
      showToast('Editor unavailable on this tab. Refresh the editor and try again.', true);
    }
  }

  // 5. Button Actions
  btnInjectPaste.addEventListener('click', async () => {
    const text = scratchpadText.value;
    if (!text) {
      showToast('Paste a snippet in the code buffer first.', true);
      return;
    }
    const mode = document.querySelector('input[name="popup-mode"]:checked')?.value || 'replace';
    await sendTabAction('FORCE_PASTE', { text, options: { mode } });
  });

  btnInjectType.addEventListener('click', async () => {
    const text = scratchpadText.value || await navigator.clipboard?.readText?.().catch(() => '');
    const mode = document.querySelector('input[name="popup-mode"]:checked')?.value || 'replace';
    await sendTabAction('SIMULATE_TYPE', { text: text || undefined, options: { mode } });
  });

  btnClearScratchpad.addEventListener('click', () => {
    scratchpadText.value = '';
    showToast('Cleared');
  });
});
