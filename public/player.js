// TrienChanger Low-Latency WebCodecs Player & Input Relay
(function () {
  'use strict';

  const hex2 = (n) => n.toString(16).padStart(2, '0');

  function codecFromConfig(buf) {
    for (let i = 0; i + 4 < buf.length; i++) {
      let sc = 0;
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) sc = 3;
      else if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 0 && buf[i + 3] === 1) sc = 4;
      if (!sc) continue;
      const h = i + sc;
      if ((buf[h] & 0x1f) === 7 && h + 3 < buf.length) {
        return 'avc1.' + hex2(buf[h + 1]) + hex2(buf[h + 2]) + hex2(buf[h + 3]);
      }
      i = h;
    }
    return null;
  }

  function concat(a, b) {
    const r = new Uint8Array(a.length + b.length);
    r.set(a, 0);
    r.set(b, a.length);
    return r;
  }

  // Binary control opcodes (big-endian)
  const T_KEY = 0, T_TEXT = 1, T_TOUCH = 2, T_SCROLL = 3, T_BACK = 4;
  const T_GET_CLIP = 8, T_SET_CLIP = 9, CLIP_MAX = 200000;
  const A_DOWN = 0, A_UP = 1, A_MOVE = 2;
  const KEY = {
    BACK: 4, HOME: 3, APP_SWITCH: 187, ENTER: 66, DEL: 67,
    TAB: 61, FORWARD_DEL: 112, UP: 19, DOWN: 20, LEFT: 21, RIGHT: 22,
  };
  const K_CTRL = 113, K_A = 29, K_C = 31, K_V = 50, K_X = 52, META_CTRL = 0x3000;

  function msgTouch(action, x, y, w, h) {
    const b = new ArrayBuffer(32), v = new DataView(b);
    v.setUint8(0, T_TOUCH); v.setUint8(1, action);
    v.setUint32(2, 0); v.setUint32(6, 0x12345678);
    v.setInt32(10, x); v.setInt32(14, y);
    v.setUint16(18, w); v.setUint16(20, h);
    v.setUint16(22, action === A_UP ? 0 : 0xffff);
    v.setInt32(24, 0); v.setInt32(28, 0);
    return b;
  }

  function msgScroll(x, y, w, h, notches) {
    const b = new ArrayBuffer(21), v = new DataView(b);
    v.setUint8(0, T_SCROLL);
    v.setInt32(1, x); v.setInt32(5, y);
    v.setUint16(9, w); v.setUint16(11, h);
    v.setInt16(13, 0);
    v.setInt16(15, Math.max(-32768, Math.min(32767, Math.round((notches / 16) * 32768))));
    v.setInt32(17, 0);
    return b;
  }

  function msgKey(action, keycode, meta = 0) {
    const b = new ArrayBuffer(14), v = new DataView(b);
    v.setUint8(0, T_KEY); v.setUint8(1, action);
    v.setInt32(2, keycode); v.setInt32(6, 0); v.setInt32(10, meta);
    return b;
  }

  function msgText(s) {
    const u = new TextEncoder().encode(s).slice(0, 300);
    const b = new Uint8Array(5 + u.length);
    b[0] = T_TEXT;
    new DataView(b.buffer).setInt32(1, u.length);
    b.set(u, 5);
    return b.buffer;
  }

  function msgBack(action) {
    return new Uint8Array([T_BACK, action]).buffer;
  }

  function msgGetClip(copyKey) {
    return new Uint8Array([T_GET_CLIP, copyKey]).buffer;
  }

  function msgSetClip(s, paste) {
    let u = new TextEncoder().encode(s);
    if (u.length > CLIP_MAX) u = u.slice(0, CLIP_MAX);
    const b = new Uint8Array(14 + u.length), v = new DataView(b.buffer);
    b[0] = T_SET_CLIP;
    v.setUint32(1, 0); v.setUint32(5, 0);
    b[9] = paste ? 1 : 0;
    v.setInt32(10, u.length);
    b.set(u, 14);
    return b.buffer;
  }

  function start(opt) {
    const canvas = opt.canvas;
    const ctx2d = canvas.getContext('2d', { alpha: false, desynchronized: true }) || canvas.getContext('2d');
    const stat = opt.onStat || (() => {});
    const onEnd = opt.onEnd || (() => {});
    const onPing = opt.onPing || (() => {});
    const onClip = opt.onClip || (() => {});
    const onLink = opt.onLink || (() => {});
    const onFocus = opt.onFocus || (() => {});
    const isFocused = opt.isFocused || (() => true);

    if (!('VideoDecoder' in window)) {
      onEnd('Trình duyệt chưa hỗ trợ WebCodecs — hãy dùng Chrome hoặc Edge phiên bản mới');
      return null;
    }

    let buf = new Uint8Array(0), off = 0;
    let gotHeader = false, frameW = 0, frameH = 0;
    let decoder = null, codec = null, pendingConfig = null, needKey = true, ts = 0;
    let frames = 0, bytes = 0, lastStat = performance.now(), lastVideoAt = performance.now();
    let closed = false;
    let cws = null, pingT = null, keepT = null, watchT = null, ctrlRetryT = null;
    let lastPing = null;

    function configureDecoder(c) {
      const cfg = { codec: c, optimizeForLatency: true, hardwareAcceleration: 'prefer-hardware' };
      try {
        decoder.configure(cfg);
      } catch {
        decoder.configure({ codec: c, optimizeForLatency: true });
      }
    }

    function ensureDecoder(cfgBytes) {
      const c = codecFromConfig(cfgBytes);
      if (!c) return;
      if (decoder && c === codec && decoder.state === 'configured') return;
      try { if (decoder) decoder.close(); } catch {}
      codec = c;
      decoder = new VideoDecoder({
        output: (f) => {
          if (canvas.width !== f.displayWidth || canvas.height !== f.displayHeight) {
            canvas.width = f.displayWidth;
            canvas.height = f.displayHeight;
          }
          frameW = f.displayWidth;
          frameH = f.displayHeight;
          ctx2d.drawImage(f, 0, 0);
          f.close();
          frames++;
        },
        error: () => {
          needKey = true;
          codec = null;
        },
      });
      configureDecoder(c);
      needKey = true;
    }

    function onPacket(isConfig, isKey, data) {
      if (isConfig) {
        pendingConfig = data;
        ensureDecoder(data);
        return;
      }
      if (!decoder || decoder.state !== 'configured') {
        if (pendingConfig) ensureDecoder(pendingConfig);
        if (!decoder || decoder.state !== 'configured') return;
      }

      // Queue-drop guard: prevent latency drift when decode queue backs up
      if (decoder.decodeQueueSize > 8 && !isKey) {
        needKey = true;
        return;
      }
      if (isKey && decoder.decodeQueueSize > 10 && codec) {
        try {
          decoder.reset();
          configureDecoder(codec);
        } catch {}
      }

      if (needKey && !isKey) return;
      if (isKey && pendingConfig) data = concat(pendingConfig, data);

      try {
        decoder.decode(new EncodedVideoChunk({
          type: isKey ? 'key' : 'delta',
          timestamp: (ts += 16666),
          data,
        }));
        if (isKey) needKey = false;
      } catch {
        needKey = true;
      }
    }

    function parse() {
      for (;;) {
        const avail = buf.length - off;
        if (!gotHeader) {
          if (avail < 13) return;
          const v = new DataView(buf.buffer, buf.byteOffset + off + 1, 12);
          frameW = v.getUint32(4);
          frameH = v.getUint32(8);
          off += 13;
          gotHeader = true;
          continue;
        }
        if (avail < 12) return;
        const h = new DataView(buf.buffer, buf.byteOffset + off, 12);
        const flags = h.getUint8(0);
        const size = h.getUint32(8);
        if (avail < 12 + size) return;
        const data = buf.slice(off + 12, off + 12 + size);
        off += 12 + size;
        onPacket((flags & 0x80) !== 0, (flags & 0x40) !== 0, data);
      }
    }

    let cbuf = new Uint8Array(0);
    let pendingCopy = false, pendingRead = false;

    function writeClip(text) {
      const done = (ok) => onClip(ok ? 'copied' : 'copyfail', text);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
      } else {
        done(false);
      }
    }

    function ctrlIn(chunk) {
      cbuf = cbuf.length ? concat(cbuf, chunk) : chunk;
      for (;;) {
        if (cbuf.length < 1) return;
        const t = cbuf[0];
        if (t === 0) {
          if (cbuf.length < 5) return;
          const n = new DataView(cbuf.buffer, cbuf.byteOffset + 1, 4).getInt32(0);
          if (n < 0 || n > CLIP_MAX) { cbuf = new Uint8Array(0); return; }
          if (cbuf.length < 5 + n) return;
          const text = new TextDecoder().decode(cbuf.subarray(5, 5 + n));
          cbuf = cbuf.slice(5 + n);
          if (pendingCopy) { pendingCopy = false; writeClip(text); }
          else if (pendingRead) { pendingRead = false; onClip('read', text); }
        } else if (t === 1) {
          if (cbuf.length < 9) return;
          cbuf = cbuf.slice(9);
        } else {
          cbuf = new Uint8Array(0);
          return;
        }
      }
    }

    function sendPing() {
      if (cws && cws.readyState === 1) {
        try { cws.send('p' + performance.now().toFixed(1)); } catch {}
      }
    }

    function openControlWs() {
      if (closed) return;
      clearTimeout(ctrlRetryT);
      cws = new WebSocket(opt.ctrlUrl);
      cws.binaryType = 'arraybuffer';
      cws.onopen = () => {
        onLink('ctrl', 'up');
        sendPing();
        clearInterval(pingT);
        pingT = setInterval(sendPing, 2000);
      };
      cws.onmessage = (e) => {
        if (typeof e.data === 'string') {
          if (e.data[0] === 'p') {
            const ms = Math.round(performance.now() - parseFloat(e.data.slice(1)));
            if (Number.isFinite(ms)) { lastPing = ms; onPing(ms); }
          }
          return;
        }
        ctrlIn(new Uint8Array(e.data));
      };
      cws.onclose = () => {
        onLink('ctrl', 'down');
        clearInterval(pingT);
        if (!closed && vws.readyState === 1) {
          ctrlRetryT = setTimeout(openControlWs, 600);
        }
      };
      cws.onerror = () => {};
    }

    const vws = new WebSocket(opt.wsUrl);
    vws.binaryType = 'arraybuffer';
    onLink('video', 'connecting');

    vws.onopen = () => {
      onLink('video', 'up');
      lastVideoAt = performance.now();
      keepT = setInterval(() => {
        if (vws.readyState === 1) {
          try { vws.send('k'); } catch {}
        }
      }, 10000);

      // Watchdog: detect silent frozen video sockets early
      watchT = setInterval(() => {
        if (closed) return;
        if (performance.now() - lastVideoAt > 18000) {
          onEnd('Luồng video bị treo — tự động kết nối lại');
          stop();
        }
      }, 3000);

      setTimeout(openControlWs, 250);
    };

    vws.onmessage = (e) => {
      lastVideoAt = performance.now();
      if (typeof e.data === 'string') return;
      const chunk = new Uint8Array(e.data);
      bytes += chunk.length;

      if (off === buf.length) {
        buf = chunk;
        off = 0;
      } else {
        const remaining = off > 0 ? buf.subarray(off) : buf;
        buf = concat(remaining, chunk);
        off = 0;
      }
      parse();

      const now = performance.now();
      if (now - lastStat >= 1000) {
        const dt = now - lastStat;
        stat({
          fps: Math.round((frames * 1000) / dt),
          kbps: Math.round(((bytes * 8) / 1000) * (1000 / dt)),
          w: frameW,
          h: frameH,
          queue: decoder ? decoder.decodeQueueSize : 0,
        });
        frames = 0;
        bytes = 0;
        lastStat = now;
      }
    };

    vws.onclose = (ev) => {
      onLink('video', 'down');
      if (!closed) {
        onEnd(ev.code === 4401 ? 'Phiên làm mới — đang nối lại' : 'Mất kết nối luồng video');
        stop();
      }
    };
    vws.onerror = () => {};

    function send(b) {
      if (cws && cws.readyState === 1) {
        try { cws.send(b); } catch {}
      }
    }

    function toFrame(e) {
      const r = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(frameW, Math.round(((e.clientX - r.left) / r.width) * frameW)));
      const y = Math.max(0, Math.min(frameH, Math.round(((e.clientY - r.top) / r.height) * frameH)));
      return [x, y];
    }

    let down = false;
    const onDown = (e) => {
      onFocus();
      try { canvas.focus({ preventScroll: true }); } catch {}
      if (e.button === 2) {
        send(msgBack(A_DOWN));
        send(msgBack(A_UP));
        return;
      }
      if (e.button !== 0 || !frameW) return;
      down = true;
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = toFrame(e);
      send(msgTouch(A_DOWN, x, y, frameW, frameH));
    };

    const onMove = (e) => {
      if (!down || !cws || cws.bufferedAmount > 8192) return;
      const [x, y] = toFrame(e);
      send(msgTouch(A_MOVE, x, y, frameW, frameH));
    };

    const onUp = (e) => {
      if (!down) return;
      down = false;
      const [x, y] = toFrame(e);
      send(msgTouch(A_UP, x, y, frameW, frameH));
    };

    const onWheel = (e) => {
      e.preventDefault();
      if (!frameW) return;
      const [x, y] = toFrame(e);
      send(msgScroll(x, y, frameW, frameH, e.deltaY < 0 ? 1 : -1));
    };

    const onCtx = (e) => e.preventDefault();

    const special = {
      Backspace: KEY.DEL, Enter: KEY.ENTER, Tab: KEY.TAB,
      Delete: KEY.FORWARD_DEL, ArrowUp: KEY.UP, ArrowDown: KEY.DOWN,
      ArrowLeft: KEY.LEFT, ArrowRight: KEY.RIGHT, Escape: KEY.BACK,
    };

    function ctrlCombo(code) {
      send(msgKey(A_DOWN, K_CTRL, META_CTRL));
      send(msgKey(A_DOWN, code, META_CTRL));
      send(msgKey(A_UP, code, META_CTRL));
      send(msgKey(A_UP, K_CTRL, 0));
    }

    function pasteText(t) {
      if (!t) return;
      send(msgSetClip(t, false));
      ctrlCombo(K_V);
      onClip('pasted', t);
    }

    function copyFromPhone(code) {
      ctrlCombo(code || K_C);
      setTimeout(() => {
        pendingCopy = true;
        send(msgGetClip(0));
      }, 350);
    }

    const onKey = (e) => {
      if (!isFocused()) return;
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'c' || k === 'x') { e.preventDefault(); copyFromPhone(k === 'c' ? K_C : K_X); return; }
        if (k === 'a') { e.preventDefault(); ctrlCombo(K_A); return; }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (special[e.key] !== undefined) {
        e.preventDefault();
        send(msgKey(A_DOWN, special[e.key]));
        send(msgKey(A_UP, special[e.key]));
      } else if (e.key.length === 1) {
        e.preventDefault();
        if (e.key.charCodeAt(0) > 126) {
          send(msgSetClip(e.key, false));
          ctrlCombo(K_V);
        } else {
          send(msgText(e.key));
        }
      }
    };

    const onPaste = (e) => {
      if (!isFocused()) return;
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      const t = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (!t) return;
      e.preventDefault();
      pasteText(t);
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onCtx);
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);

    function stop() {
      if (closed) return;
      closed = true;
      clearInterval(pingT);
      clearInterval(keepT);
      clearInterval(watchT);
      clearTimeout(ctrlRetryT);
      try { vws.close(); } catch {}
      try { if (cws) cws.close(); } catch {}
      try { if (decoder) decoder.close(); } catch {}
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onCtx);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    }

    return {
      stop,
      key: (code) => { send(msgKey(A_DOWN, code)); send(msgKey(A_UP, code)); },
      pasteText,
      copyFromPhone,
      readClip: () => { pendingRead = true; send(msgGetClip(0)); },
      back: () => { send(msgBack(A_DOWN)); send(msgBack(A_UP)); },
      KEY,
      wsPingAlive: () => !!(cws && cws.readyState === 1 && lastPing !== null),
    };
  }

  window.CRPlayer = { start, codecFromConfig };
})();
