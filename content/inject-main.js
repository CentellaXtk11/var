/**
 * VAR⭐ - MAIN World Script
 * Runs in the MAIN world at document_start to patch DOM APIs, event listeners,
 * visibility/fullscreen state, proctor-event filtering, display capture, and Monaco Editor hooks.
 */

(function () {
  'use strict';

  if (window.__bmsce_initialized) return;
  window.__bmsce_initialized = true;

  window.__bmsce_config = {
    unblockPaste: true,
    bypassBlur: true,
    enableAllSites: true
  };

  console.info('[VAR⭐] Initializing Monaco Direct Injector & event shield...');

  // ==========================================
  // 0. Capture Native Browser APIs First
  // ==========================================
  const origAddEventListener = EventTarget.prototype.addEventListener;
  const origRemoveEventListener = EventTarget.prototype.removeEventListener;
  const origEventPreventDefault = Event.prototype.preventDefault;
  const origEventStopPropagation = Event.prototype.stopPropagation;
  const origEventStopImmediate = Event.prototype.stopImmediatePropagation;

  const origFnToString = Function.prototype.toString;
  const maskedFnStrings = new WeakMap();

  function maskAsNative(fn, name) {
    if (typeof fn !== 'function') return fn;
    maskedFnStrings.set(fn, `function ${name || fn.name || ''}() { [native code] }`);
    return fn;
  }

  try {
    const patchedToString = maskAsNative(function toString() {
      if (maskedFnStrings.has(this)) return maskedFnStrings.get(this);
      return origFnToString.call(this);
    }, 'toString');
    Function.prototype.toString = patchedToString;
  } catch (e) {}

  const origDocHasFocus = Document.prototype.hasFocus;
  const origExitFullscreen =
    Document.prototype.exitFullscreen || Document.prototype.webkitExitFullscreen;
  const origMatchMedia = window.matchMedia?.bind(window);

  const origHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  const origWebkitHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'webkitHidden');
  const origVisStateDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
  const origWebkitVisStateDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'webkitVisibilityState');
  const origFsElDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement');
  const origWebkitFsElDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'webkitFullscreenElement');
  const origFsBoolDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreen');
  const origWebkitFsBoolDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'webkitIsFullScreen');

  const origInnerWDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  const origInnerHDesc = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  const origOuterWDesc = Object.getOwnPropertyDescriptor(window, 'outerWidth');
  const origOuterHDesc = Object.getOwnPropertyDescriptor(window, 'outerHeight');
  const origIsExtendedDesc = window.Screen?.prototype
    ? Object.getOwnPropertyDescriptor(Screen.prototype, 'isExtended')
    : null;

  const BLOCKED_CLIPBOARD_TYPES = new Set(['paste', 'copy', 'cut', 'contextmenu']);
  const VISIBILITY_TYPES = new Set([
    'visibilitychange',
    'webkitvisibilitychange',
    'mozvisibilitychange',
    'msvisibilitychange',
    'pagehide',
    'freeze'
  ]);
  const FULLSCREEN_TYPES = new Set([
    'fullscreenchange',
    'webkitfullscreenchange',
    'mozfullscreenchange',
    'MSFullscreenChange'
  ]);

  function getRealFullscreenElement() {
    try {
      return (
        (origFsElDesc?.get ? origFsElDesc.get.call(document) : null) ||
        (origWebkitFsElDesc?.get ? origWebkitFsElDesc.get.call(document) : null) ||
        null
      );
    } catch (e) {
      return null;
    }
  }

  function getRealInnerW() {
    return origInnerWDesc?.get ? origInnerWDesc.get.call(window) : screen.width;
  }

  function getRealInnerH() {
    return origInnerHDesc?.get ? origInnerHDesc.get.call(window) : screen.height;
  }

  function getRealOuterW() {
    return origOuterWDesc?.get ? origOuterWDesc.get.call(window) : screen.width;
  }

  function getRealOuterH() {
    return origOuterHDesc?.get ? origOuterHDesc.get.call(window) : screen.height;
  }

  function isWindowsFullscreen() {
    if (getRealFullscreenElement()) return true;
    try {
      if (origMatchMedia?.('(display-mode: fullscreen)').matches) return true;
      const realW = getRealOuterW();
      const realH = getRealOuterH();
      if (Math.abs(realH - screen.height) <= 4 && Math.abs(realW - screen.width) <= 4) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  let cachedFullscreenEl = getRealFullscreenElement();
  let wasEverFullscreen = Boolean(cachedFullscreenEl) || isWindowsFullscreen();
  let manualFreezeUntil = 0;

  let lastCleanDims = {
    innerWidth: getRealInnerW(),
    innerHeight: getRealInnerH(),
    outerWidth: getRealOuterW(),
    outerHeight: getRealOuterH()
  };

  function snapshotCleanDims() {
    lastCleanDims = {
      innerWidth: getRealInnerW(),
      innerHeight: getRealInnerH(),
      outerWidth: getRealOuterW(),
      outerHeight: getRealOuterH()
    };
  }

  function isSpoofedFullscreenActive() {
    return Boolean(window.__bmsce_config.bypassBlur && (cachedFullscreenEl || wasEverFullscreen));
  }

  function isSpoofedOutOfFullscreen() {
    return isSpoofedFullscreenActive() && !isWindowsFullscreen();
  }

  function wrapRequestFullscreen(protoMethod, propName) {
    if (!protoMethod) return;
    try {
      Element.prototype[propName] = maskAsNative(function () {
        const targetEl = this;
        const result = protoMethod.apply(this, arguments);
        Promise.resolve(result)
          .then(() => {
            cachedFullscreenEl = getRealFullscreenElement() || targetEl || document.documentElement;
            wasEverFullscreen = true;
            snapshotCleanDims();
          })
          .catch(() => {});
        return result;
      }, propName);
    } catch (e) {}
  }

  wrapRequestFullscreen(Element.prototype.requestFullscreen, 'requestFullscreen');
  wrapRequestFullscreen(Element.prototype.webkitRequestFullscreen, 'webkitRequestFullscreen');

  window.__bmsce_exit_fullscreen = function () {
    manualFreezeUntil = Math.max(manualFreezeUntil, Date.now() + 2500);
    try {
      if (origExitFullscreen && getRealFullscreenElement()) {
        return origExitFullscreen.call(document);
      }
    } catch (e) {}
    return Promise.resolve();
  };

  function isPasteKey(e) {
    if (!e) return false;
    const isModifier = e.ctrlKey || e.metaKey;
    const isV = e.code === 'KeyV' || e.key === 'v' || e.key === 'V' || e.key === '√' || e.keyCode === 86;
    return isModifier && isV;
  }

  function isCopyOrCutKey(e) {
    if (!e) return false;
    const isModifier = e.ctrlKey || e.metaKey;
    const isC = e.code === 'KeyC' || e.key === 'c' || e.key === 'C' || e.key === 'ç' || e.keyCode === 67;
    const isX = e.code === 'KeyX' || e.key === 'x' || e.key === 'X' || e.key === '≈' || e.keyCode === 88;
    return isModifier && (isC || isX);
  }

  function isTopLevelTarget(target) {
    return (
      target === window ||
      target === document ||
      target === document.documentElement ||
      target === document.body
    );
  }

  function isEditorInternalNode(target) {
    if (!(target instanceof Element)) return false;
    if (target === document.documentElement || target === document.body) return false;
    if (target.id === '__next' || target.id === 'root' || target.id === 'app') return false;
    return Boolean(target.closest('.monaco-editor, .cm-editor, .CodeMirror, .ace_editor'));
  }

  // ==========================================
  // 0.1 Spoof Polling Getters & Environment APIs
  // ==========================================
  function defineGetter(obj, prop, getter, origDesc) {
    try {
      const desc = {
        configurable: true,
        enumerable: true,
        get: maskAsNative(getter, `get ${prop}`)
      };
      if (origDesc?.set) desc.set = origDesc.set;
      Object.defineProperty(obj, prop, desc);
    } catch (e) {}
  }

  defineGetter(Document.prototype, 'hidden', function () {
    if (window.__bmsce_config.bypassBlur) return false;
    return origHiddenDesc?.get ? origHiddenDesc.get.call(this) : false;
  });

  defineGetter(Document.prototype, 'webkitHidden', function () {
    if (window.__bmsce_config.bypassBlur) return false;
    return origWebkitHiddenDesc?.get ? origWebkitHiddenDesc.get.call(this) : false;
  });

  defineGetter(Document.prototype, 'visibilityState', function () {
    if (window.__bmsce_config.bypassBlur) return 'visible';
    return origVisStateDesc?.get ? origVisStateDesc.get.call(this) : 'visible';
  });

  defineGetter(Document.prototype, 'webkitVisibilityState', function () {
    if (window.__bmsce_config.bypassBlur) return 'visible';
    return origWebkitVisStateDesc?.get ? origWebkitVisStateDesc.get.call(this) : 'visible';
  });

  try {
    Document.prototype.hasFocus = maskAsNative(function hasFocus() {
      if (window.__bmsce_config.bypassBlur) return true;
      return origDocHasFocus ? origDocHasFocus.call(this) : true;
    }, 'hasFocus');
  } catch (e) {}

  defineGetter(Document.prototype, 'fullscreenElement', function () {
    const real = getRealFullscreenElement();
    if (real) {
      cachedFullscreenEl = real;
      wasEverFullscreen = true;
      return real;
    }
    if (isSpoofedFullscreenActive()) {
      return cachedFullscreenEl || document.documentElement;
    }
    return null;
  });

  defineGetter(Document.prototype, 'webkitFullscreenElement', function () {
    const real = getRealFullscreenElement();
    if (real) {
      cachedFullscreenEl = real;
      wasEverFullscreen = true;
      return real;
    }
    if (isSpoofedFullscreenActive()) {
      return cachedFullscreenEl || document.documentElement;
    }
    return null;
  });

  defineGetter(Document.prototype, 'fullscreen', function () {
    const real = origFsBoolDesc?.get ? origFsBoolDesc.get.call(this) : Boolean(getRealFullscreenElement());
    if (real) return true;
    if (isSpoofedFullscreenActive()) return true;
    return false;
  });

  defineGetter(Document.prototype, 'webkitIsFullScreen', function () {
    const real = origWebkitFsBoolDesc?.get ? origWebkitFsBoolDesc.get.call(this) : Boolean(getRealFullscreenElement());
    if (real) return true;
    if (isSpoofedFullscreenActive()) return true;
    return false;
  });

  // Spoof CSS display-mode: fullscreen media query
  if (origMatchMedia) {
    try {
      window.matchMedia = maskAsNative(function matchMedia(query) {
        const mql = origMatchMedia(query);
        if (typeof query === 'string' && /display-mode\s*:\s*fullscreen/i.test(query)) {
          return new Proxy(mql, {
            get(target, prop) {
              if (prop === 'matches' && isSpoofedFullscreenActive()) return true;
              const val = Reflect.get(target, prop, target);
              return typeof val === 'function' ? val.bind(target) : val;
            }
          });
        }
        return mql;
      }, 'matchMedia');
    } catch (e) {}
  }

  // Spoof viewport dimensions while temporarily out of fullscreen (blocks RESIZE & 160px DevTools gap)
  [
    ['innerWidth', origInnerWDesc],
    ['innerHeight', origInnerHDesc],
    ['outerWidth', origOuterWDesc],
    ['outerHeight', origOuterHDesc]
  ].forEach(([prop, origDesc]) => {
    if (!origDesc?.get) return;
    defineGetter(
      window,
      prop,
      function () {
        if (isSpoofedOutOfFullscreen()) return lastCleanDims[prop];
        return origDesc.get.call(window);
      },
      origDesc
    );
  });

  // Spoof single display (blocks MULTIPLE_MONITORS)
  if (window.Screen?.prototype) {
    defineGetter(Screen.prototype, 'isExtended', function () {
      if (window.__bmsce_config.bypassBlur) return false;
      return origIsExtendedDesc?.get ? origIsExtendedDesc.get.call(this) : false;
    });
  }

  // Block silent navigator.clipboard.readText() polling
  const clipProto = window.Clipboard?.prototype;
  const origReadText = clipProto?.readText;
  if (origReadText) {
    try {
      clipProto.readText = maskAsNative(async function readText() {
        if (window.__bmsce_config.unblockPaste) return '';
        return origReadText.call(this);
      }, 'readText');
    } catch (e) {}
  }

  // ==========================================
  // 0.1a Selective /proctor-events Network Filter
  // ==========================================
  const ALLOWED_PROCTOR_EVENTS = new Set([
    'PROCTOR_INIT',
    'FINGERPRINT_COLLECTED',
    'FULLSCREEN_ENTER',
    'TAB_RETURN',
    'SCREEN_RECORDING_START',
    'SCREEN_RECORDING_END'
  ]);

  function isProctorEventsUrl(url) {
    if (typeof url !== 'string') return false;
    // Never touch heartbeat, recordings, or snapshots
    if (/\/(presence\/heartbeat|recordings|snapshots)(\/|\?|$)/i.test(url)) return false;
    if (!/\/proctor-events(\/|\?|$)/i.test(url)) return false;
    try {
      const pathname = new URL(url, document.baseURI).pathname;
      if (/\/(presence\/heartbeat|recordings|snapshots)(\/|$)/i.test(pathname)) return false;
      return /\/proctor-events\/?$/i.test(pathname);
    } catch {
      return false;
    }
  }

  function isAllowedProctorEvent(obj) {
    if (!obj || typeof obj !== 'object') return true;
    const evType =
      typeof obj.type === 'string'
        ? obj.type
        : typeof obj.eventType === 'string'
          ? obj.eventType
          : null;
    if (!evType) return true;
    return ALLOWED_PROCTOR_EVENTS.has(evType);
  }

  function filterProctorPayload(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return { action: 'pass' };
    let data;
    try {
      data = JSON.parse(rawText);
    } catch (e) {
      return { action: 'pass' };
    }

    if (Array.isArray(data)) {
      const kept = data.filter(isAllowedProctorEvent);
      if (kept.length === 0) return { action: 'drop' };
      if (kept.length === data.length) return { action: 'pass' };
      return { action: 'rewrite', body: JSON.stringify(kept) };
    }

    if (data && typeof data === 'object') {
      if (Array.isArray(data.events)) {
        const kept = data.events.filter(isAllowedProctorEvent);
        if (kept.length === 0) return { action: 'drop' };
        if (kept.length === data.events.length) return { action: 'pass' };
        return { action: 'rewrite', body: JSON.stringify({ ...data, events: kept }) };
      }

      if (!isAllowedProctorEvent(data)) {
        return { action: 'drop' };
      }
    }

    return { action: 'pass' };
  }

  function decodeBodySync(body) {
    if (typeof body === 'string') return body;
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
      try {
        return new TextDecoder().decode(body);
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    try {
      window.fetch = maskAsNative(async function fetch(input, init) {
        const filterActive = window.__bmsce_config.bypassBlur || window.__bmsce_config.unblockPaste;
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : typeof input?.url === 'string'
                ? input.url
                : '';
        const method = (
          init?.method ||
          (typeof input === 'object' && input && typeof input.method === 'string' ? input.method : 'GET')
        ).toUpperCase();

        if (filterActive && method !== 'GET' && method !== 'HEAD' && isProctorEventsUrl(url)) {
          let rawText = null;
          if (init && init.body != null) {
            rawText = decodeBodySync(init.body);
            if (rawText === null && init.body instanceof Blob) {
              try {
                rawText = await init.body.text();
              } catch (e) {}
            }
          } else if (typeof Request !== 'undefined' && input instanceof Request) {
            try {
              rawText = await input.clone().text();
            } catch (e) {}
          }

          const verdict = filterProctorPayload(rawText);
          if (verdict.action === 'drop') {
            return new Response(JSON.stringify({ ok: true }), {
              status: 200,
              statusText: 'OK',
              headers: { 'Content-Type': 'application/json' }
            });
          }
          if (verdict.action === 'rewrite') {
            if (init && init.body != null) {
              return origFetch.call(this, input, { ...init, body: verdict.body });
            }
            if (typeof Request !== 'undefined' && input instanceof Request) {
              return origFetch.call(this, new Request(input, { body: verdict.body }));
            }
          }
        }

        return origFetch.apply(this, arguments);
      }, 'fetch');
    } catch (e) {}
  }

  const origSendBeacon = navigator.sendBeacon;
  if (typeof origSendBeacon === 'function') {
    try {
      navigator.sendBeacon = maskAsNative(function sendBeacon(url, data) {
        const filterActive = window.__bmsce_config.bypassBlur || window.__bmsce_config.unblockPaste;
        const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.href : '';

        if (filterActive && isProctorEventsUrl(urlStr) && data != null) {
          const rawText = decodeBodySync(data);
          if (rawText !== null) {
            const verdict = filterProctorPayload(rawText);
            if (verdict.action === 'drop') return true;
            if (verdict.action === 'rewrite') {
              return origSendBeacon.call(this, url, verdict.body);
            }
          } else if (data instanceof Blob) {
            const self = this;
            data
              .text()
              .then((text) => {
                const verdict = filterProctorPayload(text);
                if (verdict.action === 'drop') return;
                if (verdict.action === 'rewrite') {
                  origSendBeacon.call(
                    self,
                    url,
                    new Blob([verdict.body], { type: data.type || 'application/json' })
                  );
                } else {
                  origSendBeacon.call(self, url, data);
                }
              })
              .catch(() => {});
            return true;
          }
        }

        return origSendBeacon.apply(this, arguments);
      }, 'sendBeacon');
    } catch (e) {}
  }

  const xhrProto = window.XMLHttpRequest?.prototype;
  const origXhrOpen = xhrProto?.open;
  const origXhrSend = xhrProto?.send;
  const xhrMeta = new WeakMap();

  if (origXhrOpen && origXhrSend) {
    try {
      xhrProto.open = maskAsNative(function open(method, url) {
        const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.href : '';
        xhrMeta.set(this, { method: String(method || 'GET').toUpperCase(), url: urlStr });
        return origXhrOpen.apply(this, arguments);
      }, 'open');

      xhrProto.send = maskAsNative(function send(body) {
        const filterActive = window.__bmsce_config.bypassBlur || window.__bmsce_config.unblockPaste;
        const meta = xhrMeta.get(this);

        if (
          filterActive &&
          meta &&
          meta.method !== 'GET' &&
          meta.method !== 'HEAD' &&
          isProctorEventsUrl(meta.url) &&
          body != null
        ) {
          const rawText = decodeBodySync(body);
          if (rawText !== null) {
            const verdict = filterProctorPayload(rawText);
            if (verdict.action === 'drop') {
              const xhr = this;
              queueMicrotask(() => {
                try {
                  const fakeResp = JSON.stringify({ ok: true });
                  Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
                  Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
                  Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true });
                  Object.defineProperty(xhr, 'responseText', { value: fakeResp, configurable: true });
                  Object.defineProperty(xhr, 'response', {
                    value: xhr.responseType === 'json' ? { ok: true } : fakeResp,
                    configurable: true
                  });
                  xhr.dispatchEvent(new Event('readystatechange'));
                  xhr.dispatchEvent(new ProgressEvent('load'));
                  xhr.dispatchEvent(new ProgressEvent('loadend'));
                } catch (e) {}
              });
              return;
            }
            if (verdict.action === 'rewrite') {
              return origXhrSend.call(this, verdict.body);
            }
          }
        }

        return origXhrSend.apply(this, arguments);
      }, 'send');
    } catch (e) {}
  }

  // ==========================================
  // 0.1b Windows Screen Recording Bypass (Tab Spoof + Canvas Auto-Freeze)
  // ==========================================
  const spoofedTrackMeta = new WeakMap();
  const spoofedStreams = new WeakSet();
  const resumeCaptures = new Set();

  try {
    Object.defineProperty(window, '__bmsce_freeze_screen', {
      value: function (ms = 3500) {
        manualFreezeUntil = Math.max(manualFreezeUntil, Date.now() + ms);
      },
      writable: true,
      enumerable: false,
      configurable: true
    });
  } catch (e) {}

  function isRealScreenClean() {
    const realHidden = origHiddenDesc?.get ? origHiddenDesc.get.call(document) : false;
    const realFocused = origDocHasFocus ? origDocHasFocus.call(document) : true;
    const inFs = isWindowsFullscreen();

    if (inFs) {
      wasEverFullscreen = true;
      const realEl = getRealFullscreenElement();
      if (realEl) cachedFullscreenEl = realEl;
      snapshotCleanDims();
    }

    if (realHidden || !realFocused) return false;
    if ((cachedFullscreenEl || wasEverFullscreen) && !inFs) return false;
    if (Date.now() < manualFreezeUntil) return false;
    return true;
  }

  // Track fullscreen/focus state and resume live frames immediately when returning cleanly.
  // Attached on window in capture phase BEFORE section 0.3 shields so it always runs first.
  const tryUnfreeze = () => {
    const realHidden = origHiddenDesc?.get ? origHiddenDesc.get.call(document) : false;
    const realFocused = origDocHasFocus ? origDocHasFocus.call(document) : true;
    const inFs = isWindowsFullscreen();

    if (inFs) {
      wasEverFullscreen = true;
      const realEl = getRealFullscreenElement();
      if (realEl) cachedFullscreenEl = realEl;
      snapshotCleanDims();
    } else if (isSpoofedFullscreenActive()) {
      // Lock freeze immediately when dropping out of fullscreen (F11 or Alt+Shift+3)
      manualFreezeUntil = Math.max(manualFreezeUntil, Date.now() + 1500);
      return;
    }

    if (!realHidden && realFocused && (!(cachedFullscreenEl || wasEverFullscreen) || inFs)) {
      manualFreezeUntil = 0;
      for (const resume of resumeCaptures) resume();
    }
  };
  origAddEventListener.call(window, 'focus', tryUnfreeze, true);
  origAddEventListener.call(window, 'resize', tryUnfreeze, true);
  origAddEventListener.call(window, 'visibilitychange', tryUnfreeze, true);
  origAddEventListener.call(window, 'fullscreenchange', tryUnfreeze, true);
  origAddEventListener.call(window, 'webkitfullscreenchange', tryUnfreeze, true);

  // Spoof track settings & label on prototype so prototype.call(track) also passes
  const trackProto = window.MediaStreamTrack?.prototype;
  const origProtoGetSettings = trackProto?.getSettings;
  if (Object.getOwnPropertyDescriptor(trackProto || {}, 'getSettings')?.writable && origProtoGetSettings) {
    trackProto.getSettings = maskAsNative(function getSettings() {
      const settings = origProtoGetSettings.call(this) || {};
      if (window.__bmsce_config.bypassBlur && spoofedTrackMeta.has(this)) {
        const meta = spoofedTrackMeta.get(this);
        return {
          ...settings,
          displaySurface: 'monitor',
          logicalSurface: true,
          cursor: 'always',
          width: meta.width,
          height: meta.height
        };
      }
      return settings;
    }, 'getSettings');
  }

  const origTrackLabelDesc = trackProto && Object.getOwnPropertyDescriptor(trackProto, 'label');
  if (origTrackLabelDesc?.get) {
    defineGetter(trackProto, 'label', function () {
      if (window.__bmsce_config.bypassBlur && spoofedTrackMeta.has(this)) {
        return 'screen:0:0';
      }
      return origTrackLabelDesc.get.call(this);
    });
  }

  function registerSpoofedTrack(track, width, height) {
    if (!track) return track;
    spoofedTrackMeta.set(track, { width, height });

    const origClone = track.clone?.bind(track);
    if (origClone) {
      track.clone = maskAsNative(function clone() {
        return registerSpoofedTrack(origClone(), width, height);
      }, 'clone');
    }
    return track;
  }

  const activeCaptures = new Set();
  const pendingFrameEdits = new Set();
  origAddEventListener.call(window, 'pagehide', () => {
    stopDiscovery();
    for (const close of pendingFrameEdits) close();
    for (const release of activeCaptures) release();
  }, true);

  function buildFreezeProxyStream(origStream) {
    if (!origStream || spoofedStreams.has(origStream)) return origStream;

    const rawVideoTrack = origStream.getVideoTracks()[0];
    if (!rawVideoTrack) return origStream;

    const targetW = screen.width || 1920;
    const targetH = screen.height || 1080;

    let video;
    let timerId;
    let fakeVideoTrack;
    let stopOutput;
    let onResume;

    function detach() {
      clearInterval(timerId);
      activeCaptures.delete(release);
      if (onResume) resumeCaptures.delete(onResume);
      origRemoveEventListener.call(rawVideoTrack, 'ended', release);
      if (fakeVideoTrack) origRemoveEventListener.call(fakeVideoTrack, 'ended', release);
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    }
    function release() {
      detach();
      stopOutput?.();
      rawVideoTrack.stop();
    }

    try {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.srcObject = origStream;
      video.play().catch(() => {});

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');

      let hasFirstFrame = false;
      let fakeStream = canvas.captureStream(0);
      fakeVideoTrack = fakeStream.getVideoTracks()[0];
      if (!fakeVideoTrack) throw new Error('Canvas capture unavailable');

      const useRequestFrame = typeof fakeVideoTrack.requestFrame === 'function';
      if (!useRequestFrame) {
        fakeVideoTrack.stop();
        fakeStream = canvas.captureStream(15);
        fakeVideoTrack = fakeStream.getVideoTracks()[0];
        if (!fakeVideoTrack) throw new Error('Canvas capture unavailable');
      }
      stopOutput = fakeVideoTrack.stop.bind(fakeVideoTrack);

      const drawTick = () => {
        if (rawVideoTrack.readyState !== 'live' || fakeVideoTrack.readyState !== 'live') {
          release();
          return;
        }
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

        if (!hasFirstFrame || !window.__bmsce_config.bypassBlur || isRealScreenClean()) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            hasFirstFrame = true;
          } catch (e) {}
        }

        // Keep pushing the current (live or frozen) frame so MediaRecorder/WebRTC never sees a timestamp gap
        if (hasFirstFrame && useRequestFrame) {
          try {
            fakeVideoTrack.requestFrame();
          } catch (e) {}
        }
      };

      onResume = () => {
        if (rawVideoTrack.readyState !== 'live' || fakeVideoTrack?.readyState !== 'live') return;
        if (video?.paused) video.play().catch(() => {});
        clearInterval(timerId);
        timerId = setInterval(drawTick, 66);
        requestAnimationFrame(drawTick);
      };

      origStream.getAudioTracks().forEach((audioTrack) => {
        try {
          fakeStream.addTrack(audioTrack);
        } catch (e) {}
      });

      registerSpoofedTrack(fakeVideoTrack, targetW, targetH);

      fakeVideoTrack.stop = maskAsNative(function stop() { release(); }, 'stop');
      origAddEventListener.call(rawVideoTrack, 'ended', release);
      origAddEventListener.call(fakeVideoTrack, 'ended', release);
      activeCaptures.add(release);
      resumeCaptures.add(onResume);
      timerId = setInterval(drawTick, 66);
      spoofedStreams.add(fakeStream);
      return fakeStream;
    } catch (err) {
      detach();
      stopOutput?.();
      registerSpoofedTrack(rawVideoTrack, targetW, targetH);
      spoofedStreams.add(origStream);
      return origStream;
    }
  }

  const mediaDevicesProto = window.MediaDevices?.prototype;
  const origGetDisplayMedia =
    mediaDevicesProto?.getDisplayMedia || navigator.mediaDevices?.getDisplayMedia;

  if (origGetDisplayMedia) {
    const patchedGetDisplayMedia = maskAsNative(async function getDisplayMedia(options) {
      let patchedOptions = options;
      if (window.__bmsce_config.bypassBlur && options && typeof options === 'object') {
        patchedOptions = { ...options };
        if (patchedOptions.selfBrowserSurface === 'exclude') {
          patchedOptions.selfBrowserSurface = 'include';
        }
        delete patchedOptions.monitorTypeSurfaces;
        if (patchedOptions.video && typeof patchedOptions.video === 'object') {
          patchedOptions.video = { ...patchedOptions.video };
          delete patchedOptions.video.displaySurface;
        }
      }

      const stream = await origGetDisplayMedia.call(this, patchedOptions);
      return window.__bmsce_config.bypassBlur ? buildFreezeProxyStream(stream) : stream;
    }, 'getDisplayMedia');

    try {
      if (mediaDevicesProto?.getDisplayMedia) {
        mediaDevicesProto.getDisplayMedia = patchedGetDisplayMedia;
      } else if (navigator.mediaDevices) {
        navigator.mediaDevices.getDisplayMedia = patchedGetDisplayMedia;
      }
    } catch (e) {}
  }

  // ==========================================
  // 0.1c Automatic SEB ConfigKeyHash Header Injection
  // ==========================================
  const SEB_CONFIG_KEY = '9086c8be6496ab99f7babcd1035ac94e82a7c8b8661ce4a86e748da42805d3c6'.trim();
  const SEB_TARGET_HOST = 'lms.bmsce.in';

  async function computeSebConfigKeyHash(rawUrl) {
    const cleanUrl = rawUrl.split('#')[0];
    const data = new TextEncoder().encode(cleanUrl + SEB_CONFIG_KEY);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(hashBuf);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

 const origSebFetch = window.fetch;
  if (origSebFetch && SEB_CONFIG_KEY && !SEB_CONFIG_KEY.startsWith('PASTE_')) {
    const patchedFetch = maskAsNative(async function fetch(input, init) {
      try {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input && typeof input.url === 'string'
                ? input.url
                : null;

        if (rawUrl) {
          const resolved = new URL(rawUrl, window.location.href);
          if (resolved.hostname === SEB_TARGET_HOST) {
            const hash = await computeSebConfigKeyHash(resolved.href);
            const headers = new Headers(
              init?.headers ?? (input instanceof Request ? input.headers : undefined)
            );
            if (!headers.has('X-SafeExamBrowser-ConfigKeyHash')) {
              headers.set('X-SafeExamBrowser-ConfigKeyHash', hash);
            }
            const nextInit = init ? { ...init, headers } : { headers };
            return origSebFetch.call(this, input, nextInit);
          }
        }
      } catch (e) {}

      return origSebFetch.call(this, input, init);
    }, 'fetch');

    try {
      window.fetch = patchedFetch;
    } catch (e) {}
  }

  // ==========================================
  // 0.2 Neutralize Inline Handler Properties
  // ==========================================
  function neutralizeHandlerProp(obj, prop, shouldBlockFn) {
    if (!obj) return;
    try {
      const origDesc = Object.getOwnPropertyDescriptor(obj, prop);
      let stored = null;
      Object.defineProperty(obj, prop, {
        configurable: true,
        enumerable: true,
        get() {
          return shouldBlockFn() ? null : stored;
        },
        set(fn) {
          stored = typeof fn === 'function' ? fn : null;
          if (!shouldBlockFn() && origDesc?.set) {
            origDesc.set.call(this, fn);
          } else if (origDesc?.set) {
            origDesc.set.call(this, null);
          }
        }
      });
    } catch (e) {}
  }

  const isBlurBypass = () => Boolean(window.__bmsce_config.bypassBlur);
  const isPasteBypass = () => Boolean(window.__bmsce_config.unblockPaste);

  ['onblur', 'onpagehide', 'onfocusout'].forEach((prop) => {
    neutralizeHandlerProp(window, prop, isBlurBypass);
    neutralizeHandlerProp(Document.prototype, prop, isBlurBypass);
  });

  ['onvisibilitychange', 'onwebkitvisibilitychange', 'onfullscreenchange', 'onwebkitfullscreenchange'].forEach((prop) => {
    neutralizeHandlerProp(window, prop, isBlurBypass);
    neutralizeHandlerProp(Document.prototype, prop, isBlurBypass);
  });

  ['oncopy', 'oncut', 'onpaste', 'oncontextmenu'].forEach((prop) => {
    neutralizeHandlerProp(window, prop, isPasteBypass);
    neutralizeHandlerProp(Document.prototype, prop, isPasteBypass);
    neutralizeHandlerProp(HTMLElement.prototype, prop, isPasteBypass);
  });

  // ==========================================
  // 0.3 Intercept addEventListener & Capture Shield
  // ==========================================
  const listenerMap = new WeakMap();

  function isWeakKey(val) {
    return (typeof val === 'object' && val !== null) || typeof val === 'function';
  }

  function getWrappedListener(target, type, listener) {
    if (typeof listener !== 'function' && !(listener && typeof listener.handleEvent === 'function')) {
      return listener;
    }

    const invoke = function (event) {
      if (typeof listener === 'function') {
        return listener.apply(this, arguments);
      }
      return listener.handleEvent(event);
    };

    if (VISIBILITY_TYPES.has(type)) {
      return function (event) {
        if (window.__bmsce_config.bypassBlur) return;
        return invoke.apply(this, arguments);
      };
    }

    if (FULLSCREEN_TYPES.has(type)) {
      return function (event) {
        const realFs = getRealFullscreenElement();
        if (realFs) {
          cachedFullscreenEl = realFs;
          wasEverFullscreen = true;
          snapshotCleanDims();
          return invoke.apply(this, arguments);
        }
        if (isSpoofedFullscreenActive()) {
          return;
        }
        return invoke.apply(this, arguments);
      };
    }

    if (type === 'resize' && target === window) {
      return function (event) {
        if (isSpoofedOutOfFullscreen()) return;
        return invoke.apply(this, arguments);
      };
    }

    if (type === 'blur' && isTopLevelTarget(target)) {
      return function (event) {
        if (window.__bmsce_config.bypassBlur) return;
        return invoke.apply(this, arguments);
      };
    }

    if (type === 'focusout') {
      return function (event) {
        if (window.__bmsce_config.bypassBlur && (!event.relatedTarget || isTopLevelTarget(target))) {
          return;
        }
        return invoke.apply(this, arguments);
      };
    }

    if (type === 'contextmenu') {
      return function (event) {
        if (window.__bmsce_config.unblockPaste) return;
        return invoke.apply(this, arguments);
      };
    }

    if (type === 'copy' || type === 'cut' || type === 'paste') {
      if (!isEditorInternalNode(target)) {
        return function (event) {
          if (window.__bmsce_config.unblockPaste) return;
          return invoke.apply(this, arguments);
        };
      }
    }

    return listener;
  }

  EventTarget.prototype.addEventListener = maskAsNative(function addEventListener(type, listener, options) {
    const target = this == null ? window : this;
    if (!isWeakKey(target) || !isWeakKey(listener)) {
      return origAddEventListener.call(this, type, listener, options);
    }

    let byTarget = listenerMap.get(listener);
    let byType = byTarget?.get(target);
    let wrapped = byType?.get(type);
    if (!wrapped) {
      wrapped = getWrappedListener(target, type, listener);
      if (wrapped !== listener) {
        if (!byTarget) listenerMap.set(listener, (byTarget = new WeakMap()));
        if (!byType) byTarget.set(target, (byType = new Map()));
        byType.set(type, wrapped);
      }
    }
    return origAddEventListener.call(this, type, wrapped, options);
  }, 'addEventListener');

  EventTarget.prototype.removeEventListener = maskAsNative(function removeEventListener(type, listener, options) {
    const target = this == null ? window : this;
    if (!isWeakKey(target) || !isWeakKey(listener)) {
      return origRemoveEventListener.call(this, type, listener, options);
    }
    const actual = listenerMap.get(listener)?.get(target)?.get(type) || listener;
    return origRemoveEventListener.call(this, type, actual, options);
  }, 'removeEventListener');

  // Capture-phase shields
  VISIBILITY_TYPES.forEach((evt) => {
    origAddEventListener.call(
      window,
      evt,
      (e) => {
        if (window.__bmsce_config.bypassBlur) {
          origEventStopImmediate.call(e);
        }
      },
      true
    );
  });

  FULLSCREEN_TYPES.forEach((evt) => {
    origAddEventListener.call(
      window,
      evt,
      (e) => {
        const realFs = getRealFullscreenElement();
        if (realFs) {
          cachedFullscreenEl = realFs;
          wasEverFullscreen = true;
          snapshotCleanDims();
          return;
        }
        if (isSpoofedFullscreenActive()) {
          manualFreezeUntil = Math.max(manualFreezeUntil, Date.now() + 1500);
          origEventStopImmediate.call(e);
        }
      },
      true
    );
  });

  origAddEventListener.call(
    window,
    'resize',
    (e) => {
      if (isSpoofedOutOfFullscreen()) {
        manualFreezeUntil = Math.max(manualFreezeUntil, Date.now() + 1500);
        origEventStopImmediate.call(e);
      }
    },
    true
  );

  origAddEventListener.call(
    window,
    'blur',
    (e) => {
      if (window.__bmsce_config.bypassBlur && (e.target === window || e.target === document)) {
        origEventStopImmediate.call(e);
      }
    },
    true
  );

  origAddEventListener.call(
    window,
    'focusout',
    (e) => {
      if (window.__bmsce_config.bypassBlur && !e.relatedTarget) {
        origEventStopImmediate.call(e);
      }
    },
    true
  );

  origAddEventListener.call(
    window,
    'contextmenu',
    (e) => {
      if (window.__bmsce_config.unblockPaste) {
        origEventStopImmediate.call(e);
      }
    },
    true
  );

  // ==========================================
  // 1. Editor Interaction & Focus Tracker
  // ==========================================
  let lastInteractedEditor = null;
  let cachedMonacoInstance = null;

  function markEditor(el) {
    if (!el) return;
    const editorEl = el.closest?.(
      '.monaco-editor, [data-mode-id], .cm-editor, .CodeMirror, .ace_editor, textarea, [contenteditable="true"]'
    );
    if (editorEl) {
      lastInteractedEditor = editorEl;
    } else if (el.tagName === 'TEXTAREA' || el.isContentEditable) {
      lastInteractedEditor = el;
    }
  }

  origAddEventListener.call(document, 'focusin', (e) => markEditor(e.target), true);
  origAddEventListener.call(document, 'pointerdown', (e) => markEditor(e.target), true);
  origAddEventListener.call(document, 'click', (e) => markEditor(e.target), true);
  origAddEventListener.call(document, 'keydown', (e) => markEditor(e.target), true);

  // ==========================================
  // 2. Monaco Module Discovery & Extraction
  // ==========================================
  function patchEditorInstance(editor) {
    if (!editor || editor.__bmsce_patched) return;
    editor.__bmsce_patched = true;

    cachedMonacoInstance = editor;
    editor.onDidDispose?.(() => {
      if (cachedMonacoInstance === editor) cachedMonacoInstance = null;
    });

    const origOnDidPaste = editor.onDidPaste;
    if (origOnDidPaste) {
      editor.onDidPaste = function (listener) {
        const wrapped = function (e) {
          const fnStr = listener ? listener.toString() : '';
          if (
            /outside|disabled|undo|toast|course|paste|proctor|violation|track|count|log|report|alert/i.test(fnStr)
          ) {
            return;
          }
          try {
            return listener.apply(this, arguments);
          } catch (err) {}
        };
        return origOnDidPaste.call(this, wrapped);
      };
    }

    const origOnKeyDown = editor.onKeyDown;
    if (origOnKeyDown) {
      editor.onKeyDown = function (listener) {
        const wrapped = function (e) {
          const code = e.code || e.browserEvent?.code;
          const isPaste = e.keyCode === 42 || code === 'KeyV';
          const isCopy = e.keyCode === 33 || code === 'KeyC';
          const isCut = e.keyCode === 54 || code === 'KeyX';
          if ((e.ctrlKey || e.metaKey) && (isPaste || isCopy || isCut)) {
            const fnStr = listener ? listener.toString() : '';
            if (/preventDefault|outside|disabled|toast|proctor|violation|copy|paste|cut/i.test(fnStr)) {
              return;
            }
          }
          return listener.apply(this, arguments);
        };
        return origOnKeyDown.call(this, wrapped);
      };
    }
  }

  function patchMonaco(monaco) {
    if (!monaco?.editor) return;
    if (monaco.editor.__bmsce_patched) return;
    monaco.editor.__bmsce_patched = true;

    const origCreate = monaco.editor.create;
    if (origCreate) {
      monaco.editor.create = function () {
        const editor = origCreate.apply(this, arguments);
        patchEditorInstance(editor);
        return editor;
      };
    }

    if (monaco.editor.getEditors) {
      monaco.editor.getEditors().forEach(patchEditorInstance);
    }
  }

  let pendingChunkQueue;
  let editorModuleLoader;
  function checkEditorModules(req) {
    const tryIds = [23788, 31485, 63275, 28102, 70737];
    for (const id of tryIds) {
      try {
        const mod = req(id);
        const cand = mod?.editor ? mod : mod?.default?.editor ? mod.default : null;
        if (cand) {
          window.monaco = cand;
          patchMonaco(cand);
          return;
        }
      } catch (e) {}
    }
  }

  function getMonaco() {
    try {
      if (window.monaco?.editor) {
        patchMonaco(window.monaco);
      } else if (editorModuleLoader) {
        checkEditorModules(editorModuleLoader);
      } else {
        const chunks = window.webpackChunk_N_E;
        if (Array.isArray(chunks) && chunks !== pendingChunkQueue) {
          pendingChunkQueue = chunks;
          chunks.push([[Symbol()], {}, req => {
            editorModuleLoader = req;
            checkEditorModules(req);
          }]);
        }
      }
    } catch {
      // A vendor may expose a read-only editor namespace.
    }
    return window.monaco;
  }

  if (window.monaco) getMonaco();

  let discoveryTimer;
  function startDiscovery() {
    if (!window.monaco?.editor && !discoveryTimer) {
      discoveryTimer = setInterval(() => {
        if (getMonaco()?.editor) stopDiscovery();
      }, 1000);
    }
  }
  function stopDiscovery() {
    clearInterval(discoveryTimer);
    discoveryTimer = null;
  }
  startDiscovery();
  origAddEventListener.call(window, 'pageshow', startDiscovery, true);

  // ==========================================
  // 3. React Fiber Editor Extractor
  // ==========================================
  function findEditorFromReact(rootDoc = document) {
    const candidateNodes = rootDoc.querySelectorAll(
      '.monaco-editor, [data-mode-id], .view-lines, .overflow-guard, textarea.inputarea, .cm-editor, .CodeMirror, [class*="editor"]'
    );

    const list = lastInteractedEditor?.isConnected ? [lastInteractedEditor, ...candidateNodes] : candidateNodes;

    for (const el of list) {
      if (!el) continue;
      if (el.__bmsce_editor) return el.__bmsce_editor;
      if (el.editor && typeof el.editor.setValue === 'function') return el.editor;

      const fiberKey = Object.keys(el).find(
        (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
      );
      if (!fiberKey) continue;

      let fiber = el[fiberKey];
      let depth = 0;
      while (fiber && depth < 35) {
        depth++;

        const props = fiber.memoizedProps;
        if (props && typeof props === 'object') {
          if (props.editor && typeof props.editor.setValue === 'function') {
            patchEditorInstance(props.editor);
            return props.editor;
          }
          if (props.monaco?.editor) {
            window.monaco = props.monaco;
            patchMonaco(props.monaco);
          }
        }

        if (fiber.ref) {
          const refVal = typeof fiber.ref === 'function' ? null : fiber.ref.current;
          if (refVal && typeof refVal.setValue === 'function') {
            patchEditorInstance(refVal);
            return refVal;
          }
          if (refVal?.editor && typeof refVal.editor.setValue === 'function') {
            patchEditorInstance(refVal.editor);
            return refVal.editor;
          }
        }

        let hook = fiber.memoizedState;
        let hookDepth = 0;
        while (hook && hookDepth < 25) {
          hookDepth++;
          const val = hook.memoizedState;
          if (val && typeof val === 'object') {
            if (val.current && typeof val.current.setValue === 'function') {
              patchEditorInstance(val.current);
              return val.current;
            }
            if (val.current?.editor && typeof val.current.editor.setValue === 'function') {
              patchEditorInstance(val.current.editor);
              return val.current.editor;
            }
            if (typeof val.setValue === 'function' && typeof val.getModel === 'function') {
              patchEditorInstance(val);
              return val;
            }
            if (val.monaco?.editor) {
              window.monaco = val.monaco;
              patchMonaco(val.monaco);
            }
          }
          hook = hook.next;
        }

        fiber = fiber.return;
      }
    }

    return null;
  }

  // ==========================================
  // 4. Auto-Hide LMS Anti-Paste Warning Toasts
  // ==========================================
  const toastObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node.nodeType === 1) {
          const text = node.textContent || '';
          if (
            text.includes('outside the editor') ||
            text.includes('Editor-only paste') ||
            text.includes('Pasting from outside')
          ) {
            node.style.display = 'none';
            node.remove();
          }
        }
      });
    }
  });

  if (document.body) {
    toastObserver.observe(document.body, { childList: true, subtree: true });
  } else {
    origAddEventListener.call(document, 'DOMContentLoaded', () => {
      if (document.body) {
        toastObserver.observe(document.body, { childList: true, subtree: true });
      }
    });
  }

  const originalAlert = window.alert;
  window.alert = function (msg) {
    if (typeof msg === 'string' && /outside|not allowed|paste|copy|course problem/i.test(msg)) {
      return;
    }
    return originalAlert.apply(this, arguments);
  };

  // ==========================================
  // 5. Global Event.prototype.preventDefault Override
  // ==========================================
  Event.prototype.preventDefault = maskAsNative(function preventDefault() {
    if (window.__bmsce_config.unblockPaste) {
      if (this && BLOCKED_CLIPBOARD_TYPES.has(this.type)) {
        return;
      }
      if (this && (this.type === 'keydown' || this.type === 'keyup') && (isPasteKey(this) || isCopyOrCutKey(this))) {
        return;
      }
    }
    return origEventPreventDefault.apply(this, arguments);
  }, 'preventDefault');

  Event.prototype.stopImmediatePropagation = maskAsNative(function stopImmediatePropagation() {
    if (window.__bmsce_config.unblockPaste && this && BLOCKED_CLIPBOARD_TYPES.has(this.type)) {
      return;
    }
    return origEventStopImmediate.apply(this, arguments);
  }, 'stopImmediatePropagation');

  Event.prototype.stopPropagation = maskAsNative(function stopPropagation() {
    if (window.__bmsce_config.unblockPaste && this && BLOCKED_CLIPBOARD_TYPES.has(this.type)) {
      return;
    }
    return origEventStopPropagation.apply(this, arguments);
  }, 'stopPropagation');

  // ==========================================
  // 6. Deep DOM Query across Shadow Roots & IFrames
  // ==========================================
  function selectedFrame(root = document) {
    const focused = root.activeElement;
    if (focused?.matches('iframe,frame')) return focused;
    const frames = root.querySelectorAll('iframe,frame');
    return frames.length === 1 ? frames[0] : null;
  }

  function forwardToFrame(frame, text, options) {
    const child = frame.contentWindow;
    const owner = activeTypingSession?.id === options.sessionId ? activeTypingSession : null;
    if (owner) owner.child = child;
    return new Promise(resolve => {
      let timer;
      function close() {
        finish({ success: false, reason: 'Editor page closed.' });
      }
      function finish(result) {
        if (owner) owner.child = null;
        pendingFrameEdits.delete(close);
        clearTimeout(timer);
        origRemoveEventListener.call(window, 'message', receive);
        resolve(result);
      }
      function resetDeadline() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (owner) cancelTyping(owner.id);
          finish({ success: false, reason: 'Editor frame did not respond.' });
        }, 30000);
      }
      function receive(event) {
        if (event.source !== child || event.data?.sessionId !== options.sessionId) return;
        if (event.data.type === 'BMSCE_LMS_INSERT_RESULT') finish(event.data);
        if (event.data.type === 'BMSCE_LMS_TYPING_PROGRESS') {
          resetDeadline();
          emitTypingProgress(event.data.progress, options.sessionId);
        }
      }
      pendingFrameEdits.add(close);
      origAddEventListener.call(window, 'message', receive);
      resetDeadline();
      try {
        child.postMessage({ type: 'BMSCE_LMS_INSERT_CODE', text, options }, '*');
      } catch {
        finish({ success: false, reason: 'Editor frame unavailable.' });
      }
    });
  }

  function queryAllDeep(selector, root = document) {
    const results = [];
    try {
      results.push(...root.querySelectorAll(selector));
    } catch (e) {}

    try {
      const allEls = root.querySelectorAll('*');
      for (const el of allEls) {
        if (el.shadowRoot) {
          results.push(...queryAllDeep(selector, el.shadowRoot));
        }
      }
    } catch (e) {}

    try {
      const frame = selectedFrame(root);
      // Local srcdoc/about:blank fixtures may lack their own content scripts.
      if (frame?.contentDocument && !frame.contentWindow.__bmsce_initialized) {
        results.push(...queryAllDeep(selector, frame.contentDocument));
      }
    } catch (e) {}

    return results;
  }

  // ==========================================
  // 7. Universal Code Injection Engine
  // ==========================================
  function getActiveMonacoEditor() {
    const monaco = getMonaco();
    if (monaco?.editor?.getEditors) {
      const editors = monaco.editor.getEditors().filter((ed) => !ed.isDisposed?.());
      const focused = editors.find((ed) => ed.hasTextFocus?.());
      if (focused) return focused;
      if (editors.length > 0) return editors[0];
    }

    if (cachedMonacoInstance && typeof cachedMonacoInstance.setValue === 'function' && !cachedMonacoInstance.isDisposed?.()) {
      return cachedMonacoInstance;
    }

    const reactEditor = findEditorFromReact(document);
    if (reactEditor && !reactEditor.isDisposed?.()) return reactEditor;

    return null;
  }

  function normalizeText(text) {
    if (typeof text !== 'string') return '';
    return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }

  function getTypingChunks(text) {
    if (text.length <= 1200) {
      return Array.from(text);
    }
    const chunks = [];
    let i = 0;
    const avgChunkSize = text.length > 5000 ? 5 : text.length > 2500 ? 3 : 2;
    while (i < text.length) {
      if (text[i] === '\n') {
        chunks.push('\n');
        i++;
      } else {
        const remaining = text.length - i;
        const take = Math.min(remaining, avgChunkSize);
        chunks.push(text.slice(i, i + take));
        i += take;
      }
    }
    return chunks;
  }

  function getTypingDelay(chunk, baseSpeed) {
    if (chunk === '\n') {
      return Math.max(12, baseSpeed * 2.2);
    }
    const jitter = (Math.random() - 0.5) * 4;
    return Math.max(3, baseSpeed + jitter);
  }

  function emitTypingProgress(percent, sessionId = activeTypingSession?.id) {
    // Keep PresenceBeacon idle timer fresh while typing runs via executeEdits()
    try {
      window.dispatchEvent(new Event('mousemove'));
    } catch (e) {}

    const msg = {
      type: 'BMSCE_LMS_TYPING_PROGRESS', sessionId,
      progress: Math.min(100, Math.max(0, Math.round(percent)))
    };
    window.postMessage(msg, '*');
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage(msg, '*');
      } catch (e) {}
    }
  }

  async function injectIntoMonaco(editor, text, mode, simulateTyping, speed) {
    if (!editor) return false;
    if (editor.focus) editor.focus();

    const cleanText = normalizeText(text);
    const model = editor.getModel ? editor.getModel() : null;

    if (simulateTyping && model) {
      const savedOptions = editor.getRawOptions?.() || {};
      const typingOptions = {
        autoClosingBrackets: 'never',
        autoClosingQuotes: 'never',
        autoClosingDelete: 'never',
        autoClosingOvertype: 'never',
        autoSurround: 'never',
        autoIndent: 'none',
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        acceptSuggestionOnEnter: 'off',
        acceptSuggestionOnCommitCharacter: false,
        tabCompletion: 'off',
        formatOnType: false,
        formatOnPaste: false
      };
      const restoreOpts = {};
      for (const key of Object.keys(typingOptions)) {
        if (savedOptions[key] === undefined) delete typingOptions[key];
        else restoreOpts[key] = savedOptions[key];
      }
      try {
        editor.updateOptions?.(typingOptions);

        try {
          editor.trigger('bmsce', 'hideSuggestWidget', {});
        } catch (e) {}

        if (mode === 'replace') {
          editor.setValue('');
        }

        const chunks = getTypingChunks(cleanText);
        let charsTyped = 0;
        emitTypingProgress(0);

        for (let i = 0; i < chunks.length; i++) {
          if (window.__bmsce_cancel_typing) return false;
          if (model.isDisposed?.() || editor.getModel() !== model) throw new Error('Editor model changed.');

          const chunk = chunks[i];
          charsTyped += chunk.length;

          const range = editor.getSelection();
          if (!range) throw new Error('Editor selection unavailable.');
          const start = model.getOffsetAt(range.getStartPosition());
          const inserted = editor.executeEdits('bmsce-type', [{ range, text: chunk, forceMoveMarkers: true }]);
          if (!inserted) throw new Error('Editor rejected edit.');
          const length = chunk.replace(/\n/g, model.getEOL()).length;
          const endPos = model.getPositionAt(start + length);
          editor.setPosition(endPos);
          editor.revealPosition(endPos);

          if (i % 4 === 0 || i === chunks.length - 1) {
            emitTypingProgress((charsTyped / cleanText.length) * 100);
          }

          const delay = getTypingDelay(chunk, speed);
          if (delay > 0) {
            await new Promise((r) => setTimeout(r, delay));
          }
        }
        if (!window.__bmsce_cancel_typing && editor.getModel() === model &&
            mode === 'replace' && normalizeText(editor.getValue()) !== cleanText) {
          editor.setValue(cleanText);
        }
      } finally {
        if (!editor.isDisposed?.() && Object.keys(restoreOpts).length) {
          editor.updateOptions(restoreOpts);
        }

        emitTypingProgress(100);
      }

      return true;
    }

    if (mode === 'replace') {
      if (typeof editor.setValue === 'function') {
        editor.setValue(cleanText);
        return true;
      }
      if (editor.getModel && editor.getModel()?.setValue) {
        editor.getModel().setValue(cleanText);
        return true;
      }
    } else {
      if (typeof editor.executeEdits === 'function') {
        const selection = editor.getSelection?.() || model?.getFullModelRange().collapseToEnd();
        if (!selection) return false;
        return editor.executeEdits('bmsce-insert', [
          {
            range: selection,
            text: cleanText,
            forceMoveMarkers: true
          }
        ]);
      }
    }

    return false;
  }

  function setReactInputValue(el, value) {
    try {
      const view = el.ownerDocument.defaultView;
      const proto = el.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, value);
      } else {
        el.value = value;
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch (err) {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return false;
    }
  }

  let activeTypingSession = null;
  function cancelTyping(sessionId) {
    if (sessionId && activeTypingSession?.id !== sessionId) return;
    window.__bmsce_cancel_typing = true;
    activeTypingSession?.child?.postMessage({
      type: 'BMSCE_LMS_CANCEL_TYPING', sessionId: activeTypingSession.id
    }, '*');
  }

  window.__bmsce_insert_text = async function (text, options = {}) {
    if (typeof text !== 'string') {
      return { success: false, reason: 'Expected editor text to be a string.' };
    }
    const safeOpts = options && typeof options === 'object' && !Array.isArray(options) ? options : {};

    const cleanText = normalizeText(text);
    const mode = safeOpts.mode || 'replace';
    const simulateTyping = safeOpts.simulateTyping || false;
    const speed = Number.isFinite(safeOpts.speed) && safeOpts.speed > 0 ? safeOpts.speed : 20;
    const sessionId = safeOpts.sessionId || 'sess-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);

    let session;
    while (activeTypingSession) {
      if (activeTypingSession.id === sessionId) return { success: false, reason: 'Typing already in progress.' };
      cancelTyping(activeTypingSession.id);
      await activeTypingSession.done;
    }
    if (simulateTyping) {
      session = { id: sessionId };
      session.done = new Promise(resolve => { session.finish = resolve; });
      activeTypingSession = session;
      window.__bmsce_cancel_typing = false;
    }

    try {
      const frame = selectedFrame();
      if (frame && frame === document.activeElement &&
          (!frame.contentDocument || frame.contentWindow.__bmsce_initialized)) {
        return await forwardToFrame(frame, cleanText, { ...safeOpts, sessionId });
      }
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
      const cmRoot = focused?.closest?.('.CodeMirror, .cm-editor');
      const monacoRoot = focused?.closest?.('.monaco-editor');
      const plain = !monacoRoot && !cmRoot && (focused?.tagName === 'TEXTAREA' || focused?.isContentEditable);
      const useMonaco = !cmRoot && !plain;
      try {
        const editor = useMonaco && getActiveMonacoEditor();
        if (editor) {
          const ok = await injectIntoMonaco(editor, cleanText, mode, simulateTyping, speed);
          if (window.__bmsce_cancel_typing && simulateTyping) return { success: false, reason: 'Typing cancelled.' };
          if (ok) return { success: true, target: 'Monaco Code Editor' };
        }
      } catch (err) {
        return { success: false, reason: err.message || 'Editor unavailable.' };
      }

      try {
        const monaco = useMonaco && getMonaco();
        const models = (monaco?.editor?.getModels?.() || []).filter(model => !model.isDisposed?.());
        if (models.length > 0) {
          const targetModel = models[models.length - 1];
          if (simulateTyping) {
            if (mode === 'replace') targetModel.setValue('');
            const chunks = getTypingChunks(cleanText);
            emitTypingProgress(0);
            let charsTyped = 0;
            for (let i = 0; i < chunks.length; i++) {
              if (window.__bmsce_cancel_typing) return { success: false, reason: 'Typing cancelled.' };
              const chunk = chunks[i];
              charsTyped += chunk.length;
              const len = targetModel.getValueLength();
              const pos = targetModel.getPositionAt(len);
              targetModel.applyEdits([
                {
                  range: {
                    startLineNumber: pos.lineNumber,
                    startColumn: pos.column,
                    endLineNumber: pos.lineNumber,
                    endColumn: pos.column
                  },
                  text: chunk
                }
              ]);
              if (i % 4 === 0 || i === chunks.length - 1) {
                emitTypingProgress((charsTyped / cleanText.length) * 100);
              }
              const delay = getTypingDelay(chunk, speed);
              if (delay > 0) await new Promise((r) => setTimeout(r, delay));
            }
            if (!window.__bmsce_cancel_typing && mode === 'replace' && normalizeText(targetModel.getValue()) !== cleanText) {
              targetModel.setValue(cleanText);
            }
            emitTypingProgress(100);
            return { success: true, target: 'Monaco Text Model' };
          }

          if (mode === 'replace') {
            targetModel.setValue(cleanText);
          } else {
            const end = targetModel.getFullModelRange().collapseToEnd();
            targetModel.applyEdits([{ range: end, text: cleanText }]);
          }
          return { success: true, target: 'Monaco Text Model' };
        }
      } catch (err) {
        return { success: false, reason: err.message || 'Editor unavailable.' };
      }

      try {
        const inputareas = !useMonaco ? [] : queryAllDeep('textarea.inputarea, .monaco-editor textarea');
        if (inputareas.length > 0) {
          const textarea = inputareas[0];
          textarea.focus();
          if (mode === 'replace') {
            textarea.select();
          }
          return { success: textarea.ownerDocument.execCommand('insertText', false, cleanText), target: 'Monaco Editor Input' };
        }
      } catch (err) {
        return { success: false, reason: err.message || 'Editor unavailable.' };
      }

      try {
        const cmEls = cmRoot ? [cmRoot] : plain ? [] : queryAllDeep('.CodeMirror');
        for (const cmEl of cmEls) {
          if (cmEl.CodeMirror) {
            const cm = cmEl.CodeMirror;
            cm.focus();
            if (simulateTyping) {
              if (mode === 'replace') cm.setValue('');
              const chunks = getTypingChunks(cleanText);
              emitTypingProgress(0);
              let charsTyped = 0;
              for (let i = 0; i < chunks.length; i++) {
                if (window.__bmsce_cancel_typing) return { success: false, reason: 'Typing cancelled.' };
                const chunk = chunks[i];
                charsTyped += chunk.length;
                cm.replaceSelection(chunk, 'end');
                if (i % 4 === 0 || i === chunks.length - 1) {
                  emitTypingProgress((charsTyped / cleanText.length) * 100);
                }
                const delay = getTypingDelay(chunk, speed);
                if (delay > 0) await new Promise((r) => setTimeout(r, delay));
              }
              if (!window.__bmsce_cancel_typing && mode === 'replace' && normalizeText(cm.getValue()) !== cleanText) {
                cm.setValue(cleanText);
              }
              emitTypingProgress(100);
              return { success: true, target: 'CodeMirror Editor' };
            }
            if (mode === 'replace') {
              cm.setValue(cleanText);
            } else {
              cm.replaceSelection(cleanText);
            }
            return { success: true, target: 'CodeMirror Editor' };
          }
        }
      } catch (err) {
        return { success: false, reason: err.message || 'Editor unavailable.' };
      }

      try {
        const cm6Els = plain ? [] : queryAllDeep('.cm-content[contenteditable], .cm-editor [contenteditable]', cmRoot || document);
        if (cm6Els.length > 0) {
          const el = cm6Els[0];
          el.focus();
          if (mode === 'replace') {
            el.ownerDocument.execCommand('selectAll', false, null);
          }
          return { success: el.ownerDocument.execCommand('insertText', false, cleanText), target: 'CodeMirror 6 Editor' };
        }
      } catch (err) {
        return { success: false, reason: err.message || 'Editor unavailable.' };
      }

      const anyTextareas = queryAllDeep('textarea, [contenteditable="true"], [role="textbox"]');
      const visibleTextareas = anyTextareas.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 100 && rect.height > 60;
      });

      const targetEl = plain ? focused : [lastInteractedEditor, ...visibleTextareas, ...anyTextareas]
        .find(el => el?.isConnected && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable));
      if (targetEl) {
        targetEl.focus();
        if (targetEl.tagName === 'TEXTAREA' || targetEl.tagName === 'INPUT') {
          if (simulateTyping) {
            if (mode === 'replace') setReactInputValue(targetEl, '');
            const chunks = getTypingChunks(cleanText);
            let start = targetEl.selectionStart;
            let end = targetEl.selectionEnd;
            emitTypingProgress(0);
            let charsTyped = 0;
            for (let i = 0; i < chunks.length; i++) {
              if (window.__bmsce_cancel_typing) return { success: false, reason: 'Typing cancelled.' };
              const chunk = chunks[i];
              charsTyped += chunk.length;
              if (!targetEl.isConnected) return { success: false, reason: 'Editor was removed.' };
              const value = targetEl.value;
              setReactInputValue(targetEl, value.slice(0, start) + chunk + value.slice(end));
              start += chunk.length;
              end = start;
              targetEl.setSelectionRange(start, end);
              targetEl.scrollTop = targetEl.scrollHeight;
              if (i % 4 === 0 || i === chunks.length - 1) {
                emitTypingProgress((charsTyped / cleanText.length) * 100);
              }
              const delay = getTypingDelay(chunk, speed);
              if (delay > 0) await new Promise((r) => setTimeout(r, delay));
            }
            if (!window.__bmsce_cancel_typing && mode === 'replace' && targetEl.value !== cleanText) {
              setReactInputValue(targetEl, cleanText);
            }
            emitTypingProgress(100);
            return { success: true, target: 'Editor Textarea' };
          }
          if (mode === 'replace') {
            setReactInputValue(targetEl, cleanText);
          } else {
            targetEl.setRangeText(cleanText, targetEl.selectionStart, targetEl.selectionEnd, 'end');
            targetEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: cleanText }));
          }
          return { success: true, target: 'Editor Textarea' };
        }
        if (targetEl.isContentEditable) {
          if (mode === 'replace') {
            targetEl.ownerDocument.execCommand('selectAll', false, null);
          }
          return { success: targetEl.ownerDocument.execCommand('insertText', false, cleanText), target: 'ContentEditable Editor' };
        }
      }

      if (frame) return await forwardToFrame(frame, cleanText, { ...safeOpts, sessionId });

      return {
        success: false,
        reason: 'Could not detect code editor. Please click inside the editor and try again!'
      };
    } finally {
      if (session) {
        activeTypingSession = null;
        session.finish();
      }
    }
  };

  // Bridge Communication
  origAddEventListener.call(window, 'message', async function (event) {
    if (!event.data || typeof event.data !== 'object') return;
    if (event.source !== window && event.source !== window.parent) return;

    if (event.data.type === 'BMSCE_LMS_UPDATE_CONFIG') {
      if (event.source !== window) return;
      const config = event.data.config;
      if (!config || typeof config !== 'object' || Array.isArray(config)) return;
      for (const key of ['unblockPaste', 'bypassBlur', 'enableAllSites']) {
        if (Object.hasOwn(config, key) && typeof config[key] === 'boolean') {
          window.__bmsce_config[key] = config[key];
        }
      }
    } else if (event.data.type === 'BMSCE_LMS_CANCEL_TYPING') {
      cancelTyping(event.data.sessionId);
    } else if (event.data.type === 'BMSCE_LMS_EXIT_FULLSCREEN') {
      try { await window.__bmsce_exit_fullscreen(); } catch {}
    } else if (event.data.type === 'BMSCE_LMS_INSERT_CODE') {
      let result;
      try {
        result = await window.__bmsce_insert_text(event.data.text, event.data.options || {});
      } catch (err) {
        result = { success: false, reason: err.message || 'Editor unavailable.' };
      }
      const msg = {
        type: 'BMSCE_LMS_INSERT_RESULT',
        sessionId: event.data.options?.sessionId,
        success: result.success,
        target: result.target || null,
        reason: result.reason || null
      };
      window.postMessage(msg, '*');
      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage(msg, '*');
        } catch (e) {}
      }
    }
  });

  console.info('[VAR⭐] Monaco direct injector & event shield ready.');
})();
