(function () {
  'use strict';
  var API = '/companion/engines';
  function mountWidget() {
  var ID = 'qwen-kernel-switch-root';
  if (document.getElementById(ID)) return;

  var STORE_KEY = 'qwen.kernelSwitch.collapsed';

  var host = document.createElement('div');
  host.id = ID;

  // 挂在界面右下角：标题栏只留窗口按钮，把它挤在那里会让那条黑边显得更厚。
  host.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483000;';
  document.documentElement.appendChild(host);

  var root = host.attachShadow({ mode: 'open' });

  var state = {
    online: false,
    current: null,
    kernels: [],
    open: false,
    busy: false,
    message: '',
  };
  var picked = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // CSS variables inherit through the shadow root and switch with the page.
  var theme = {
    fg: 'var(--chan-ink,#e9e9ec)',
    dim: 'var(--chan-muted,#8a8a92)',
    surface: 'var(--chan-popover,#17171a)',
    surface2: 'var(--chan-quiet,rgba(255,255,255,.05))',
    border: 'var(--chan-line,rgba(255,255,255,.10))',
    accent: 'var(--chan-blue,#8b8aff)',
    hover: 'var(--chan-hover,rgba(255,255,255,.07))',
    ok: 'var(--chan-success,#4ade80)',
    warn: 'var(--chan-gold,#e0a33c)',
  };

  function css(t) {
    return (
      '*{box-sizing:border-box;margin:0;padding:0;font-family:inherit}' +
      '.wrap{position:relative;display:flex;flex-direction:column;align-items:flex-end;gap:8px}' +
      '.pill{display:flex;align-items:center;gap:6px;padding:4px 9px;border-radius:3px;' +
      'background:' +
      t.surface +
      ';border:1px solid ' +
      t.border +
      ';color:' +
      t.fg +
      ';font-size:11.5px;line-height:1.4;cursor:pointer;user-select:none;' +
      'box-shadow:0 6px 20px var(--chan-shadow,rgba(0,0,0,.35));' +
      'transition:background .12s ease,border-color .12s ease}' +
      '.pill:hover{background:' +
      t.hover +
      ';border-color:' +
      t.border +
      '}' +
      '.dot{width:6px;height:6px;border-radius:50%;background:' +
      t.dim +
      ';flex:none}' +
      '.dot.on{background:' +
      t.ok +
      ';box-shadow:0 0 0 2px rgba(74,222,128,.16)}' +
      '.dot.off{background:' +
      t.warn +
      '}' +
      '.k{font-weight:600;letter-spacing:.2px;white-space:nowrap}' +
      '.panel{position:absolute;right:0;width:min(326px,calc(100vw - 28px));background:' +
      t.surface +
      ';border:1px solid ' +
      t.border +
      ';border-radius:5px;color:' +
      t.fg +
      ';box-shadow:0 16px 44px var(--chan-shadow,rgba(0,0,0,.45));padding:13px;display:none;z-index:10}' +
      ".panel.show{display:block;max-height:calc(100dvh - 68px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;border-radius:12px}\n.updates{padding:6px 10px 11px 32px}\n.updates+.opt{margin-top:4px}\n.update-controls,.auto{display:flex;align-items:center;gap:7px}\n.update-controls{justify-content:space-between}\n.update-controls button{font-size:12px;cursor:pointer;color:inherit;border:0;background:none;line-height:23px}\n.update-controls .manual{color:var(--chan-blue);padding:1px 8px;border-radius:6px;background:var(--chan-hover)}\n.update-controls button:disabled{cursor:wait;opacity:.7}\n.update-controls .manual:enabled:hover{background:var(--chan-nav)}\n.auto .track{display:flex;align-items:center;width:26px;height:15px;padding:2px;border-radius:20px;background:color-mix(in srgb,var(--chan-muted) 58%,transparent)}\n.auto .track:after{content:\"\";width:11px;height:11px;background:white;box-shadow:0 1px 3px #10152c38;border-radius:50%}\n.auto[aria-checked=true] .track{background:var(--chan-blue)}\n.auto[aria-checked=true] .track:after{margin-inline-start:auto}\n.update-note{margin-top:5px;color:var(--chan-muted);font-size:11px;line-height:1.55}\n.update-note.error{color:var(--chan-gold)}\n.panel .hd h4{font-size:14px}\n.panel .ft{border-top:1px solid var(--chan-line);padding-top:11px;margin-top:3px}\n" +
      '.panel{bottom:calc(100% + 9px);top:auto}' +
      '.hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:9px}' +
      '.hd h4{font-size:12.5px;font-weight:650;letter-spacing:.2px}' +
      '.x{border:0;background:transparent;color:' +
      t.dim +
      ';font-size:14px;cursor:pointer;padding:1px 5px;border-radius:5px;line-height:1}' +
      '.x:hover{background:' +
      t.hover +
      ';color:' +
      t.fg +
      '}' +
      '.opt{display:flex;gap:9px;padding:8px 9px;border-radius:9px;cursor:pointer;' +
      'border:1px solid transparent;transition:background .12s ease}' +
      '.opt:hover{background:' +
      t.hover +
      '}' +
      '.opt.cur{background:' +
      t.surface2 +
      ';border-color:' +
      t.border +
      '}' +
      '.opt .rad{width:13px;height:13px;border-radius:50%;border:1.5px solid ' +
      t.dim +
      ';flex:none;margin-top:2px;position:relative}' +
      '.opt.cur .rad{border-color:' +
      t.accent +
      '}' +
      // 选中的项（可能是还没应用的内核）把圆点填实 —— 不然点了别处会毫无反馈
      '.opt.sel .rad{border-color:' +
      t.accent +
      '}' +
      '.opt.sel .rad:after{content:"";position:absolute;inset:2px;border-radius:50%;background:' +
      t.accent +
      '}' +
      '.opt .body{flex:1;min-width:0}' +
      '.opt .nm{font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px}' +
      '.opt .tag{font-size:9.5px;font-weight:500;color:' +
      t.accent +
      ';border:1px solid ' +
      t.accent +
      ';border-radius:4px;padding:0 4px;line-height:13px;opacity:.8}' +
      '.opt .ds{font-size:11px;color:' +
      t.dim +
      ';margin-top:3px;line-height:1.55}' +
      '.ft{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;' +
      'padding-top:9px;border-top:1px solid ' +
      t.border +
      '}' +
      '.hint{font-size:10.5px;color:' +
      t.dim +
      ';line-height:1.5;flex:1}' +
      '.btn{border:1px solid transparent;background:var(--chan-primary,#5257e8);' +
      'color:var(--chan-on-primary,#fff);font-size:11.5px;padding:5px 11px;border-radius:3px;cursor:pointer;' +
      'font-weight:600;white-space:nowrap}' +
      '.btn[disabled]{opacity:.45;cursor:default}' +
      '.msg{margin-top:8px;font-size:11px;line-height:1.55;color:' +
      t.warn +
      '}' +
      ".wrap{font-family:var(--chan-ui,system-ui);font-variant-numeric:tabular-nums}\n.wrap .panel{border-radius:7px;width:min(350px,calc(100vw - 28px));border-color:var(--qq-stroke)}\n.wrap .panel .hd{padding:1px 4px 10px;border-bottom:1px solid var(--qq-thin)}\n.wrap .panel .hd h4{font:700 17px/1.45 var(--chan-display);letter-spacing:.055em}\n.hd h4::after{content:\"\";display:inline-block;width:5px;height:5px;margin:0 0 4px 10px;transform:rotate(45deg);background:var(--chan-gold)}\n.panel .opt{border-radius:3px}\n.panel .opt.cur{background:linear-gradient(90deg,var(--qq-chosen),transparent);border-color:transparent;box-shadow:inset 2px 0 var(--chan-blue)}\n.panel .opt .nm{font-size:13px;font-weight:500}\n.panel .opt .ds,.panel .hint,.panel .update-note{font-size:12px}\n.panel .opt .tag{font-size:11px;border:0;background:var(--qq-chosen);padding:2px 6px}\n.panel .btn{background:var(--qq-action);color:var(--qq-action-text);border-radius:4px;font-weight:500;font-size:13px;padding:6px 14px}\n.panel .update-controls .manual{border-radius:4px;background:var(--qq-wash);border:1px solid var(--qq-stroke)}\n.wrap .pill{border-radius:4px;font-size:12px}\n" + '.msg.ok{color:' +
      t.ok +
      '}'
    );
  }

  function fetchJson(path, opt, timeout) {
    var ctl = new AbortController();
    var timer = setTimeout(function () {
      ctl.abort();
    }, timeout || 35000);
    return fetch(API + path, Object.assign({ signal: ctl.signal, cache: 'no-store' }, opt || {}))
      .then(function (r) {
        clearTimeout(timer);
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      })
      .catch(function (e) {
        clearTimeout(timer);
        throw e;
      });
  }

  function label() {
    if (!state.online) return '内核未连接';
    var k = null;
    for (var i = 0; i < state.kernels.length; i++) {
      if (state.kernels[i].id === state.current) k = state.kernels[i];
    }
    if (!k) return '内核 ' + state.current;
    return k.id === '10' ? (k.version && !k.version.includes('preview') ? k.version : '1.0 Preview') : (k.version || '0.29');
  }

  function updateRow(k) {
    if (typeof k.autoUpdate !== 'boolean') return '';
    var when = k.checkedAt ? new Date(k.checkedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '';
    var id=esc(k.id), name=esc(k.short);
    return '<div class="updates"><div class="update-controls">' +
      '<button class="auto" type="button" role="switch" aria-label="'+name+'自动更新" aria-checked="'+k.autoUpdate+'" data-act="auto" data-kernel="'+id+'">' +
      '<span class="track" aria-hidden="true"></span>自动更新</button>' +
      '<button class="manual" type="button" data-act="update" data-kernel="'+id+'" aria-label="'+name+'检查并更新"'+(k.checking?' disabled':'')+'>' +
      (k.checking?'更新中…':'检查并更新')+'</button></div>' +
      (k.updateMessage?'<div class="update-note'+(k.updateError?' error':'')+'" role="status" title="'+(when?'上次检查 '+esc(when):'')+'">'+
        esc(k.updateMessage)+(when&&!k.checking&&!k.updateError&&k.updateMessage==='已是最新版本'?' · '+esc(when):'')+'</div>':'')+'</div>';
  }
  var savingUpdate=false;
  function updateKernel(el,act){
    if(savingUpdate)return;
    savingUpdate=true;
    var op={action:act,id:el.getAttribute('data-kernel')};
    if(act==='auto')op.enabled=el.getAttribute('aria-checked')!=='true';
    state.message='';
    fetchJson('/kernel/update',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(op)})
      .then(function(){return load(false)})
      .catch(function(){state.message='内核更新服务暂不可用，请重试。';render()})
      .finally(function(){savingUpdate=false});
  }

  function render() {
    var dotCls = !state.online ? 'dot off' : 'dot on';
    var html =
      '<style>' + css(theme) + '</style><div class="wrap">';
    if (state.open && state.online) {
      html += '<div class="panel show">';
      html +=
        '<div class="hd"><h4>Agent 内核</h4><button class="x" data-act="close" title="收起">✕</button></div>';
      for (var i = 0; i < state.kernels.length; i++) {
        var k = state.kernels[i];
        var cur = k.id === state.current;
        var sel = k.id === picked;
        html +=
          '<div class="opt' +
          (cur ? ' cur' : '') +
          (sel ? ' sel' : '') +
          '" data-act="pick" data-id="' +
          esc(k.id) +
          '"><div class="rad"></div><div class="body"><div class="nm">' +
          esc(k.label.replace(/^Qwen Code(?= |$)/, '千千')) +
          (cur ? '<span class="tag">当前</span>' : '') +
          '</div><div class="ds">' +
          esc(k.desc) +
          '</div></div></div>' + updateRow(k);
      }
      html +=
        '<div class="ft"><div class="hint">切换会重连内核，正在执行的轮次会中断。</div>' +
        '<button class="btn" data-act="apply"' +
        (state.busy ? ' disabled' : '') +
        '>' +
        (state.busy ? '切换中…' : '切换') +
        '</button></div>';
      if (state.message) html += '<div class="msg">' + esc(state.message) + '</div>';
      html += '</div>';
    }
    html +=
      '<div class="pill" data-act="toggle" title="切换 Agent 内核"><span class="' +
      dotCls +
      '"></span><span class="k">' +
      esc(label()) +
      '</span></div>';
    html += '</div>';
    var previous=root.querySelector('.panel');
    var top=previous?previous.scrollTop:0;
    var focused=root.activeElement;
    root.innerHTML = html;
    var current=root.querySelector('.panel');
    if(current&&top)current.scrollTop=top;
    if(current&&focused&&focused.dataset.kernel){
      var same=current.querySelector('[data-kernel="'+focused.dataset.kernel+'"][data-act="'+focused.dataset.act+'"]');
      if(same)same.focus({preventScroll:true});
    }
  }

  function load(initial) {
    return fetchJson('/status', {}, initial ? 1200 : 2500)
      .then(function (d) {
        state.online = !!d.ok;
        state.current = d.current;
        state.kernels = d.kernels || [];
        if (initial || !picked) picked = d.current;
        if (!state.open) state.message = '';
      })
      .catch(function () {
        state.online = false;
        if (initial) state.message = '本机内核服务未启动，暂时不能在这里切换。';
      })
      .then(render);
  }

  function apply() {
    if(state.busy)return;
    if(state.kernels.find(k=>k.id===picked)?.installed===false){state.message='请先点「检查并更新」安装此内核。';render();return;}
    if (!picked || picked === state.current) {
      state.message = '当前已经是这个内核了。';
      state.open = true;
      render();
      return;
    }
    state.busy = true;
    document.dispatchEvent(new Event('qq-kernel-warm'));
    state.message = '';
    render();
    fetchJson('/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: picked }),
    })
      .then(function (d) {
        if(!d.ok || d.current!==picked)throw new Error('控制服务未确认所选内核');
        state.current = d.current;
        state.message = '已切换，正在重载界面…';
        render();
        if(document.dispatchEvent(new CustomEvent('qq-kernel-complete',{cancelable:true})))location.reload();
      })
      .catch(function (e) {
        state.busy = false;
        state.message = '切换失败：' + (e && e.message ? e.message : '未知错误');
        render();
      });
  }

  root.addEventListener('click', function (ev) {
    // 往上找带 data-act 的那一层。之前只在「元素本身没有 getAttribute」时
    // 才往上走，等于只认胶囊的留白区域 —— 点在文字或状态圆点上就毫无反应。
    var el = ev.target;
    var act = null;
    while (el && el !== root) {
      if (el.getAttribute && el.getAttribute('data-act')) {
        act = el.getAttribute('data-act');
        break;
      }
      el = el.parentNode;
    }
    if (!act || !el || state.busy) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (act === 'toggle') {
      state.open = !state.open;
      if (state.open) load(false);
      else render();
      return;
    }
    if (act === 'close') {
      state.open = false;
      state.message = '';
      render();
      return;
    }
    if (act === 'auto' || act === 'update') {updateKernel(el,act);return;}
    if (act === 'pick') {
      picked = el.getAttribute('data-id');
      state.message = '';
      render();
      return;
    }
    if (act === 'apply') apply();
  });

  render();
  load(true);
  setInterval(function () {
    if (!state.open && !state.busy) load(false);
  }, 15000);
  var checking=false;
  setInterval(function(){
    if(!state.open||state.busy||checking||savingUpdate||!state.kernels.some(function(k){return k.checking}))return;
    checking=true;
    load(false).finally(function(){checking=false});
  },1400);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountWidget, { once: true });
  } else {
    mountWidget();
  }
})();
