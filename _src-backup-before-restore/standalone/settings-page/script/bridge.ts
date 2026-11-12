/**
 * 设置页「连接 DSH」卡片的前端脚本。
 *
 * 用户看到的流程：
 *   本机  → 端口自动查出来（找不到可以手填）→ 点「连接」。**一个数字都不用抄。**
 *   远程  → 填地址 + 端口 + 6 位配对码 → 点「连接」。
 *
 * 两条路的差别为什么这么大：
 *   本机的配对码可以让桌宠自己去 127.0.0.1 上问桥要（同机可信）；
 *   远程自动取码等于把凭据公开，所以必须人抄一次。
 *
 * 注意：TOKEN 由 core.ts 在整页脚本最外层声明，这里**不能重复声明**（会遮蔽成空串 → 403）。
 * @module dsh-pet/src/standalone/settings-page/script/bridge
 */

/** 返回「连接 DSH」卡片的脚本源码（拼进整页脚本）。 */
export function bridgeScript(): string {
  return `
  /* ---- 连接 DSH -------------------------------------------------------- */
  (function bridgeCard() {
    var stateEl = document.getElementById('bridge-state');
    var dotEl = document.getElementById('bridge-dot');
    var toolDotEl = document.getElementById('bridge-tool-dot');
    var toolStateEl = document.getElementById('bridge-tool-state');
    var whereHost = document.getElementById('bridge-where-host');
    var localSourceField = document.getElementById('bridge-local-source');
    var localSourceHost = document.getElementById('bridge-local-source-host');
    var autoConnectHost = document.getElementById('bridge-autoconnect-host');
    var savePrefBtn = document.getElementById('bridge-save-pref');
    var hostField = document.getElementById('bridge-remote-host');
    var hostEl = document.getElementById('bridge-host');
    var portEl = document.getElementById('bridge-port');
    var codeEl = document.getElementById('bridge-code');
    var codeField = document.getElementById('bridge-code-field');

    var dialogModeEl = document.getElementById('dialog-mode');
    var codeLink = document.getElementById('bridge-code-link');
    var pairUrlEl = document.getElementById('bridge-pair-url');
    // 单个「连接 / 断开」按钮：文案随连接状态切换（2026-11-13 主人定）
    var toggleBtn = document.getElementById('bridge-toggle');
    var resultEl = document.getElementById('bridge-result');
    if (!stateEl || !whereHost || !hostField || !hostEl || !portEl || !codeEl || !toggleBtn || !resultEl) return;

    var where = 'local';
    var finding = false;
    /** 本机模式的地址来源：auto = 自动获取（端口只读且显示查到的值）/ manual = 手动获取 */
    var localSource = 'auto';
    /** 「每次自动连接」勾选（要配合「保存连接配置」才生效） */
    var autoConnect = false;
    /** 当前是否已连接：按钮文案与「切换即断开」的判据都用它 */
    var connectedNow = false;

    /**
     * 点灯：ok=绿(已就绪) / warn=黄(正在连、或自愈中) / bad=红(没连上)
     * 绿与黄带呼吸动画（CSS 里按 prefers-reduced-motion 自动降级）
     */
    /**
     * 第二条状态：工具通道（她调 pet_say / pet_action / pet_move 能不能成）。
     * 和上面那条不是同一件事：连接绿灯只说明"桥探得通"，
     * 写桌宠用的是 runtime token，两套凭据。
     */
    function paintToolChannel(kind) {
      if (!toolDotEl || !toolStateEl) return;
      if (kind === 'ok') {
        toolDotEl.className = 'statusDot isOk';
        toolStateEl.textContent = '工具通道正常 —— 她能让你看见气泡、演动作、走路';
      } else if (kind === 'token-rejected') {
        toolDotEl.className = 'statusDot isBad';
        toolStateEl.textContent = '工具通道不通：桌宠拒绝了令牌（她的 pet_say 会失败）—— 从桌面托盘菜单重新打开设置一次即可恢复';
      } else if (kind === 'no-bridge') {
        toolDotEl.className = 'statusDot';
        toolStateEl.textContent = '工具通道：连上桥之后自动检查';
      } else {
        toolDotEl.className = 'statusDot isBad';
        toolStateEl.textContent = '工具通道：桌宠没有响应';
      }
    }

    function setDot(kind) {
      if (!dotEl) return;
      dotEl.className = 'statusDot' + (kind === 'ok' ? ' isOk' : kind === 'warn' ? ' isWarn' : ' isBad');
    }

    function say(text, kind) {
      resultEl.textContent = text || '';
      resultEl.dataset.kind = kind || '';
    }

    /** 带令牌调本机接口（TOKEN 来自 core.ts 的最外层声明）。 */
    function api(method, body, path) {
      var init = { method: method, credentials: 'same-origin', cache: 'no-store', headers: {} };
      init.headers['X-DSH-Pet-Token'] = TOKEN;
      if (body) {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return fetch(path || '/standalone-ai/bridge', init).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (!res.ok) {
            if (res.status === 403) throw new Error('打开凭据已失效，请从桌宠菜单重新打开设置');
            throw new Error((data && (data.message || data.error)) || '本机接口出错');
          }
          return data;
        });
      });
    }

    var dialogMode = 'bridge';
    function paintDialogMode() {
      if (!dialogModeEl) return;
      var bs = dialogModeEl.querySelectorAll('button');
      for (var i = 0; i < bs.length; i += 1) {
        var on = bs[i].getAttribute('data-mode') === dialogMode;
        bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    if (dialogModeEl) {
      var mbs = dialogModeEl.querySelectorAll('button');
      for (var mi = 0; mi < mbs.length; mi += 1) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var next = btn.getAttribute('data-mode') === 'own' ? 'own' : 'bridge';
            api('POST', { mode: next }).then(function (d) {
              if (d && d.ok) { dialogMode = next; paintDialogMode(); say('对话方式已改成：' + (next === 'own' ? '桌宠自己的 AI' : '跟她聊（DSH 会话）'), 'ok'); }
              else say((d && d.message) || '切换失败', 'err');
            }).catch(function (e) { say('切换失败：' + (e && e.message ? e.message : ''), 'err'); });
          });
        })(mbs[mi]);
      }
      paintDialogMode();
    }

    function render(state) {
      if (state && state.connected) {
        setDot('ok');
        paintToolChannel(state.toolChannel);
        // repaired = DSH 端口变了、桌宠自己找到了新端口 —— 得让用户知道发生了什么
        stateEl.textContent =
          (state.repaired ? '已连接（端口变了，已自动重连）· ' : '已连接 · ') + state.url;
        stateEl.dataset.kind = 'ok';
        toggleBtn.textContent = '重新连接';
        if (toggleBtn) toggleBtn.hidden = false;
      } else {
        setDot('bad');
        // 没连桥时别提"桌宠没响应"——那会让人以为桌宠坏了。新用户第一眼看到的就是这句。
        paintToolChannel('no-bridge');
        stateEl.textContent = state && state.url
          ? '连接已断开（DSH 可能重启过、端口变了）—— 点「连接」重新找一次'
          : '未连接 —— 现在只有桌宠自己说话，接不到你的小鱼';
        stateEl.dataset.kind = '';
        toggleBtn.textContent = '连接';
        if (toggleBtn) toggleBtn.hidden = true;
      }
    }

    /** 本机：找不到就自己扫一遍端口（DSH 桌面端端口是动态的，用户不可能知道）。 */
    function autoFind() {
      if (finding) return;
      finding = true;
      say('正在查找本机的 DSH…');
      api('POST', null, '/standalone-ai/find-bridge')
        .then(function (d) {
          if (d && d.ok && d.port) {
            portEl.value = String(d.port);
            say('找到本机 DSH（端口 ' + d.port + '），点「连接」即可', 'ok');
          } else {
            say((d && d.message) || '没找到本机 DSH，可以手填端口', 'err');
          }
        })
        .catch(function (e) { say('查找失败：' + (e && e.message ? e.message : ''), 'err'); })
        .then(function () { finding = false; });
    }

    /** 用户是否手动切换过「这台电脑 / 另一台电脑」。切过之后轮询不再覆盖他的选择。 */
    var userTouchedWhere = false;

    function setWhere(next, fromUser) {
      var was = where;
      where = next === 'remote' ? 'remote' : 'local';
      if (fromUser === true) userTouchedWhere = true;
      const dots = whereHost.querySelectorAll('input[name="bridge-where"]');
      for (let i = 0; i < dots.length; i += 1) dots[i].checked = dots[i].value === where;
      hostField.hidden = where !== 'remote';
      // 从「这台电脑」切到「另一台电脑」时，端口要重置成桥的默认端口。
      // 为什么（2026-11-12 用户实测踩到）：本机端口是 autoFind() 自动查出来的
      // （这天是 7166），切到远程后那个值还留在框里 → 用户只改 IP 就点连接，
      // 实际去打 192.168.1.9:7166（DSH 默认在 3080）→ 必然连不上，
      // 而且提示语看不出来是端口的问题。
      if (where === 'remote' && was !== 'remote') {
        portEl.value = '3080';
      } else if (where === 'local' && was !== 'local') {
        // 切回本机：清掉远程端口，让 autoFind() 重新查
        portEl.value = '';
      }
      // 「这台电脑」与「另一台电脑」互斥：切换后当前连接必须断开，
      // 用户再点「连接」才会用新选的位置重新连（2026-11-12 主人定的行为）。
      // 已连接的判据用按钮文案（render 在已连接时把它改成「重新连接」）。
      if (fromUser === true && was !== where && connectedNow) {
        doDisconnect({ silent: true });
      }
      // 本机/内网不用抄码：服务端会自己去桥要（见 server/bridge-handler.ts 的 fetchShortCodeLocally）
      syncCodeVisibility();
      syncPortEditable();
      if (where === 'local' && localSource === 'auto' && !String(portEl.value || '').trim()) autoFind();
    }

    /** 内网地址（桥那边只对内网开放配对码，所以内网也能自动取码）。 */
    function isPrivateHost(raw) {
      // 不用正则：这段源码要穿过模板字符串，反斜杠会被吃掉（踩过一次）
      var h = String(raw || '').trim();
      if (h.indexOf('http://') === 0) h = h.slice(7);
      else if (h.indexOf('https://') === 0) h = h.slice(8);
      h = h.split('/')[0].split(':')[0];
      if (!h) return true;
      if (h === '127.0.0.1' || h === 'localhost' || h === '::1') return true;
      if (h.indexOf('10.') === 0) return true;
      if (h.indexOf('192.168.') === 0) return true;
      if (h.indexOf('172.') === 0) {
        var second = Number(h.split('.')[1]);
        if (second >= 16 && second <= 31) return true;
      }
      return false;
    }

    /**
     * 配对码什么时候显示：
     *   远程（公网/域名/内网）→ **一律显示**。
     *   本机 → 不用码（127.0.0.1 直连，桥对内网回环免码）。
     *
     * 为什么内网也必须显示（2026-11-12 修）：连接按钮校验远程模式要 6 位码；
     * 而旧逻辑把内网的输入框藏起来了，用户根本没法填 → 点连接必然报
     * "要填 6 位配对码"，且输入框看不见，卡死无解。
     * 「手动填配对码」开关保留：本机模式想强制填码时仍可展开。
     */
    function syncCodeVisibility() {
      var needsCode = where === 'remote';
      var show = needsCode;
      if (codeField) codeField.hidden = !show;
      if (!show && codeEl) codeEl.value = '';
      // 手动填码时，直接把人需要的那个页面地址给出来（不然他不知道去哪看）
      if (codeLink && pairUrlEl) {
        var baseForLink = buildBase();
        codeLink.hidden = !(show && baseForLink);
        if (show && baseForLink) {
          // base 可能已经带了 /pet-bridge，别拼两遍
          var hasPrefix = baseForLink.indexOf('/pet-bridge') >= 0;
          var href = baseForLink + (hasPrefix ? '' : '/pet-bridge') + '/pair';
          pairUrlEl.textContent = href;
          pairUrlEl.setAttribute('href', href);
        }
      }
    }


    function buildBase() {
      var port = String(portEl.value || '').trim() || '3080';
      if (where === 'local') return 'http://127.0.0.1:' + port;
      var raw = String(hostEl.value || '').trim().replace(/\\/+$/, '');
      if (!raw) return '';
      var hasExplicitScheme = /^https?:\\/\\//i.test(raw);
      if (hasExplicitScheme) {
        return /:\\d+$/.test(raw) ? raw : raw + ':' + port;
      }
      var isDomain = /[a-z]/i.test(raw);
      var scheme = isDomain ? 'https://' : 'http://';
      var hasPort = /:\\d+$/.test(raw);
      return scheme + raw + (hasPort ? '' : ':' + port);
    }

    // 二选一用单选按钮（空 心圆 / 选中实心点），复用上游 rowCheck 的 DOM 与类名
    whereHost.append(
      radioRow('bridge-where', 'local', '这台电脑', 'DSH 就在这台机器上，端口一般不用管。', true, function () { setWhere('local', true); }),
      radioRow('bridge-where', 'remote', '另一台电脑 / 服务器', '填内网 IP 或域名；端口自动查，查不到再手填。', false, function () { setWhere('remote', true); }),
    );

    // 本机模式的地址来源：自动获取 / 手动获取（2026-11-13 主人定）
    // 自动 -> 桌宠自己查端口，端口框只读并显示查到的值；手动 -> 端口可自填
    if (localSourceHost) {
      localSourceHost.append(
        radioRow('bridge-local-source', 'auto', '自动获取', '桌宠自己找本机 DSH 的端口。', true, function () {
          localSource = 'auto';
          syncPortEditable();
        }),
        radioRow('bridge-local-source', 'manual', '手动获取', '自己填端口（DSH 网页地址栏里那个数字）。', false, function () {
          localSource = 'manual';
          syncPortEditable();
        }),
      );
    }

    /**
     * 端口能不能改：只有「手动获取」时可改；已连接时也不让改（避免显示与实际不一致）。
     * 自动获取时它显示 autoFind 查到的值。
     */
    function syncPortEditable() {
      var autoOnly = where === 'local' && localSource === 'auto';
      portEl.readOnly = autoOnly || connectedNow;
      portEl.style.opacity = autoOnly ? '0.6' : '';
      if (localSourceField) localSourceField.hidden = where !== 'local';
    }

    // 「每次自动连接」：勾上 + 点「保存连接配置」才生效（原来的自愈）
    if (autoConnectHost) {
      autoConnectHost.append(
        toggleRow(
          'bridge-auto-connect',
          '每次自动连接',
          '勾上并保存后，下次启动桌宠会自动连这个配置（原来叫「自愈」）。',
          false,
          function (checked) { autoConnect = checked; },
        ),
      );
    }

    /**
     * 复查连接状态。
     *
     * 为什么要能重复调用：以前只在打开设置页时查一次，之后不再查 ——
     * DSH 重启换了端口，页面还停在旧的「已连接 · 老地址」上，绿灯也一直亮着，
     * 用户完全看不出来其实已经断了。现在：打开时查、窗口重新聚焦时查、每 30 秒查一次。
     * 查询期间一律黄灯（自愈扫描可能要十几秒）。
     */
    var checking = false;
    /** 上次触发完整自愈的时间（每分钟最多一次） */
    var lastRepairTry = 0;

    /** 用户正在这张卡里输入（端口/地址/配对码）—— 这时绝不能动他的输入框 */
    function isEditingBridgeInputs() {
      var a = document.activeElement;
      if (!a) return false;
      if (a === portEl || a === hostEl || a === codeEl) return true;
      // 下拉菜单展开时也算"正在操作"
      var cell = a.closest ? a.closest('#bridge-card') : null;
      return cell !== null && cell !== undefined;
    }

    /** 只在这两个条件下才自动复查，别在别人看不见的时候瞎忙 */
    function shouldAutoRefresh() {
      if (document.hidden) return false;
      var panel = document.getElementById('panel-config');
      if (panel && panel.hidden) return false;       // 在「对话」页就完全不查
      if (document.querySelector('.selectMenu')) return false; // 有下拉展开着
      if (isEditingBridgeInputs()) return false;     // 有人正在填东西
      return true;
    }

    function refreshBridgeStatus(force) {
      if (checking) return;
      if (force !== true && !shouldAutoRefresh()) return;
      checking = true;
      // 轮询只做轻探测（?repair=0）；force 时才做完整自愈（可能扫描十几秒）
      if (force === true) setDot('warn');
      api('GET', null, force === true ? '/standalone-ai/bridge' : '/standalone-ai/bridge?repair=0')
        .then(function (state) {
          render(state);
          // 探测到不通 → 触发一次完整自愈（黄灯 + 扫端口 + 改写配置）
          // 每分钟最多一次，避免 DSH 真的关着时每 4 秒扫一遍
          if (!(state && state.connected) && force !== true) {
            if (Date.now() - lastRepairTry > 60000) {
              lastRepairTry = Date.now();
              // 先让红灯亮够 2 秒（没连上要看得见），再进入黄灯自愈
              setTimeout(function () {
                stateEl.textContent = '正在重新连接（DSH 端口可能变了）…';
                refreshBridgeStatus(true);
              }, 2000);
              return;
            }
          }
          if (state && (state.mode === 'own' || state.mode === 'bridge')) { dialogMode = state.mode; paintDialogMode(); }
          // 回填「DSH 在哪台机器」与端口。
          //
          // ⚠️ 只在**用户还没手动切过**时回填（2026-11-12 用户实测踩到）：
          // 每 4 秒一次的轮询会按当前已连接地址把 where 改回去 ——
          // 用户点了「这台电脑」，下一次轮询看到 url 是远程又切回 remote，
          // 表现就是"怎么点都切不过去、切过去又跳回来"。
          // 用户手动选择优先；他点了「断开」后 userTouchedWhere 复位，回填重新生效。
          // 回填顺序：先按保存的偏好（最准），没有偏好再按当前连接地址推断。
          // 偏好存在 bridge-prefs.json，由「保存连接配置」写入。
          if (!userTouchedWhere && state && state.prefs) {
            var pf = state.prefs;
            localSource = pf.localSource === 'manual' ? 'manual' : 'auto';
            autoConnect = pf.autoConnect === true;
            if (pf.mode === 'remote') {
              setWhere('remote');
              if (typeof pf.host === 'string') hostEl.value = pf.host;
            } else {
              setWhere('local');
            }
            if (typeof pf.port === 'string' && pf.port) portEl.value = pf.port;
            // 把单选/勾选控件也画成保存时的样子
            var srcDots = document.querySelectorAll('input[name="bridge-local-source"]');
            for (var di = 0; di < srcDots.length; di += 1) {
              srcDots[di].checked = srcDots[di].value === localSource;
            }
            var acBox = document.getElementById('bridge-auto-connect');
            if (acBox && typeof acBox.checked === 'boolean') acBox.checked = autoConnect;
            syncPortEditable();
          } else if (!userTouchedWhere) {
            if (state && state.connected && state.url) {
              try {
                var u = new URL(state.url);
                if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
                  setWhere('local');
                } else {
                  setWhere('remote');
                  hostEl.value = u.hostname;
                }
                // 用户在填东西时绝不覆盖他的输入框（轮询会把手打的端口冲掉）
                if (force === true || !isEditingBridgeInputs()) {
                  if (u.port) portEl.value = u.port;
                }
              } catch (e) { /* 地址不合法就不回填 */ }
            } else {
              setWhere('local');
            }
          }
        })
        .catch(function (e) {
          stateEl.textContent = '读取连接状态失败：' + (e && e.message ? e.message : '');
          setDot('bad');
          if (!userTouchedWhere) setWhere('local');
        })
        .then(function () { checking = false; });
    }

    refreshBridgeStatus(true);
    // 窗口重新聚焦 / 标签页切回来时复查（最便宜、最对症：用户回来就能看到真实状态）
    window.addEventListener('focus', function () { refreshBridgeStatus(false); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshBridgeStatus(false);
    });
    // 兜底定时复查（30 秒一次；查询本身有 checking 互斥，不会叠加）
    setInterval(function () { refreshBridgeStatus(false); }, 4000);

    hostEl.addEventListener('input', function () { syncCodeVisibility(); });

    toggleBtn.addEventListener('click', function () {
      // 一个按钮管两件事：已连接 → 断开；未连接 → 连接（2026-11-13 主人定）
      if (connectedNow) { doDisconnect(); return; }
      var base = buildBase();
      var code = String(codeEl.value || '').trim();
      if (!base) { say('填一下 DSH 的地址', 'err'); hostEl.focus(); return; }
      // 只有公网/域名才强制必填 6 位码。
      // 内网（127./192.168./10./172.）留空即可 —— 宿主会调桥的 /pair?json=1 自动取码，
      // 用户一个数字都不用抄（这正是"内网简易配对"的设计）。
      // 内网也允许手动填码：自动取码失败时那是唯一的退路。
      var needCodeNow = where === 'remote' && !/^\\d{6}$/.test(code) && !isPrivateHost(hostEl.value);
      if (needCodeNow) {
        say('公网/域名连接要填 6 位配对码：在 DSH 上打开 <桥地址>/pair 页面能看到（5 分钟内有效）', 'err');
        codeEl.focus();
        return;
      }
      toggleBtn.disabled = true;
      setDot('warn');
      say('正在连接…');
      api('POST', { base: base, code: code })
        .then(function (data) {
          if (data && data.ok) {
            codeEl.value = '';
            say('连上了 ✓', 'ok');
            render({ connected: true, url: data.url || base });
          } else {
            say((data && data.message) || '连接失败', 'err');
          }
        })
        .catch(function (e) { say('连接失败：' + (e && e.message ? e.message : '地址或端口不通？'), 'err'); })
        .then(function () { toggleBtn.disabled = false; });
    });

    /**
     * 断开当前连接。
     * @param {{silent?: boolean}} [opt] silent=true 是"切换 DSH 位置"触发的自动断开，
     *   不把 userTouchedWhere 复位（那是用户刚做的选择，不能被断开动作抹掉）。
     */
    function doDisconnect(opt) {
      var silent = !!(opt && opt.silent);
      if (toggleBtn) toggleBtn.disabled = true;
      return api('DELETE')
        .then(function () {
          if (!silent) userTouchedWhere = false;
          say(silent ? '已断开（切换了 DSH 位置，点「连接」重新连）' : '已断开', 'ok');
          setDot('bad');
          render({ connected: false });
        })
        .catch(function (e) { say('断开失败：' + (e && e.message ? e.message : ''), 'err'); })
        .then(function () { if (toggleBtn) toggleBtn.disabled = false; });
    }


    /**
     * 「保存连接配置」：把当前模式/地址来源/地址/端口/自动连接存下来。
     * 它不建立连接（连接由「连接/断开」按钮负责），只决定下次启动要不要自动连。
     */
    if (savePrefBtn) {
      savePrefBtn.addEventListener('click', function () {
        savePrefBtn.disabled = true;
        var prefs = {
          action: 'prefs',
          mode: where,
          localSource: localSource,
          host: String(hostEl.value || '').trim(),
          port: String(portEl.value || '').trim(),
          autoConnect: autoConnect,
        };
        api('POST', prefs)
          .then(function (data) {
            if (data && data.ok) say('连接配置已保存', 'ok');
            else say((data && data.message) || '保存失败', 'err');
          })
          .catch(function (e) { say('保存失败：' + (e && e.message ? e.message : ''), 'err'); })
          .then(function () { savePrefBtn.disabled = false; });
      });
    }
  })();
`
}
