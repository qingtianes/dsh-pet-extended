/**
 * 「桌宠配置」面板的全局部分：开关、语音、外观、物理、移动端、对话模型与落盘位置。
 *
 * 全部读写 state.globals（main 条目的全局字段），由 ./pets 的保存一并提交。
 * 卡片按 builder 数组返回，渲染时机由 ./pets 决定——这里不自己找容器。
 * @module dsh-pet/src/standalone/settings-page/script/globals
 */

import type { ProviderDef } from './provider-tables.ts'

/** 生成全局卡片片段。 */
export function globalsScript(tts: ReadonlyArray<ProviderDef>, stt: ReadonlyArray<ProviderDef>): string {
  return `
function globalCards() {
  return [globalFlagsCard, voiceCard, fontCard, physicsCard, motionCard, modelCard, advancedCard];
}

/** 红字提示行：沿用上游 .status[data-error=true] 的红色，不新增样式。 */
function warnLine(text) {
  const el = make('p', { class: 'status', text: text });
  el.dataset.error = 'true';
  return el;
}

function setGlobal(key, value) {
  state.globals[key] = value;
}

const TTS_TABLE = ${JSON.stringify(tts)};
const STT_TABLE = ${JSON.stringify(stt)};

/** 当前挂着的三个自定义下拉（createSelect 返回的对象，拿它才能 setValue） */
let ttsSelect = null;
let sttSelect = null;

/** 带令牌调本机接口（TOKEN 由 core.ts 在最外层声明）。 */
function providerApi(endpoint, method, body) {
  const init = { method: method, credentials: 'same-origin', cache: 'no-store', headers: {} };
  init.headers['X-DSH-Pet-Token'] = TOKEN;
  if (body) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return fetch(endpoint, init).then(function (r) {
    return r.json().catch(function () { return null; }).then(function (d) {
      if (!r.ok) throw new Error((d && (d.message || d.error)) || ('HTTP ' + r.status));
      return d;
    });
  });
}

function optionsOf(table) {
  return table.map(function (p) { return { value: p.id, label: p.name }; });
}

/** 把自定义下拉挂到宿主 div 上（与 boot.ts 里协议/余额两个下拉同一套做法）。 */
function mountSelect(hostId, table, value, onChange) {
  const host = document.getElementById(hostId);
  if (!host) return null;
  host.textContent = '';
  const sel = createSelect(optionsOf(table), value, onChange);
  host.append(sel.root);
  return sel;
}

/** 按当前服务商渲染它的字段（密钥是占位符，不动就沿用）。 */
function renderProviderFields(boxId, table, providerId, values) {
  const box = document.getElementById(boxId);
  if (!box) return;
  box.textContent = '';
  let def = null;
  for (let i = 0; i < table.length; i += 1) { if (table[i].id === providerId) def = table[i]; }
  if (!def || !def.fields || def.fields.length === 0) return;
  for (let j = 0; j < def.fields.length; j += 1) {
    const key = def.fields[j][0];
    const label = def.fields[j][1];
    const dflt = def.fields[j][2];
    const secret = def.fields[j][3] === 1;
    const input = make('input', { type: secret ? 'password' : 'text', id: 'pv-' + boxId + '-' + key });
    input.setAttribute('data-field', key);
    const shown = values && typeof values[key] === 'string' ? values[key] : dflt;
    if (typeof shown === 'string') input.value = shown;
    if (secret) {
      input.placeholder = values && values[key] ? '已保存（不动就沿用）' : '粘贴 API Key';
      input.autocomplete = 'new-password';
    }
    box.append(fieldRow(input.id, label, input));
  }
}

/** 收集某个容器里用户填的字段。 */
function collectProviderFields(boxId) {
  const box = document.getElementById(boxId);
  const out = {};
  if (!box) return out;
  const inputs = box.querySelectorAll('input[data-field]');
  for (let i = 0; i < inputs.length; i += 1) {
    const k = inputs[i].getAttribute('data-field');
    const v = String(inputs[i].value || '').trim();
    if (v !== '') out[k] = v;
  }
  return out;
}

/** 保存某一类（voice / speech）的服务商选择 + 当前填的字段。 */
function saveProvider(kind, providerId) {
  const isTts = kind === 'voice';
  const boxId = isTts ? 'g-tts-fields' : 'g-stt-fields';
  const table = isTts ? TTS_TABLE : STT_TABLE;
  providerApi('/standalone-ai/' + kind, 'POST', {
    providerId: providerId,
    fields: collectProviderFields(boxId),
  }).then(function (d) {
    if (!d || d.ok !== true) return;
    if (isTts) { state.ttsProvider = providerId; state.ttsFields = d.fields || {}; }
    else { state.sttProvider = providerId; state.sttFields = d.fields || {}; }
    renderProviderFields(boxId, table, providerId, d.fields || {});
  }).catch(function () {});
}

/**
 * 音色这一行只在"内置 edge"时显示。
 *
 * 依据（读源码得的，不是猜）：
 *   speak.ts 里 cacheKey(source, provider ? '' : voice, ...) —— 第三方 provider 生效时
 *   voice 参数被当空串丢掉，合成也走 provider 自己决定的嗓子。
 *   所以第三方下面是改不动声音的，留着这行只会误导。
 *   第三方的"音色"在它自己的字段里（如 OpenAI 的 voice、MiniMax 的 voiceId）。
 *
 * 音量（voiceVolume）不同：它进 shared/voice.ts 的 setVoiceConfig，是渲染端播放音量，
 * 内置与第三方共用 —— 那是真·全局，任何情况下都保留。
 */
function syncVoiceNameRow() {
  const el = document.getElementById('g-voice-name');
  if (!el) return;
  const row = el.closest('.field');
  if (!row) return;
  row.hidden = (state.ttsProvider || '') !== '';
}

/** 挂三张卡里的下拉（卡片刚被 append 后调用）。 */
function mountProviderSelects() {
  ttsSelect = mountSelect('tts-provider-host', TTS_TABLE, state.ttsProvider || '', function (v) {
    state.ttsProvider = v;
    renderProviderFields('g-tts-fields', TTS_TABLE, v, state.ttsFields || {});
    syncVoiceNameRow();
    saveProvider('voice', v);
  });
  sttSelect = mountSelect('stt-provider-host', STT_TABLE, state.sttProvider || 'dsh_local', function (v) {
    state.sttProvider = v;
    renderProviderFields('g-stt-fields', STT_TABLE, v, state.sttFields || {});
    saveProvider('speech', v);
  });
  renderProviderFields('g-tts-fields', TTS_TABLE, state.ttsProvider || '', state.ttsFields || {});
  renderProviderFields('g-stt-fields', STT_TABLE, state.sttProvider || 'dsh_local', state.sttFields || {});
  syncVoiceNameRow();
}

/** 把 state.dialogMode 同步到两个单选的勾选状态。 */
function syncDialogRadios() {
  const dots = document.querySelectorAll('input[name="dialog-mode"]');
  for (let i = 0; i < dots.length; i += 1) {
    dots[i].checked = dots[i].value === (state.dialogMode || 'bridge');
  }
}

/** 读回已存配置 → 存进 state → 刷新界面（下拉用 setValue，不碰 DOM 的 value）。 */
function loadProviderConfig() {
  return Promise.all([
    providerApi('/standalone-ai/voice', 'GET').then(function (d) {
      if (!d) return;
      state.ttsProvider = d.providerId || '';
      state.ttsFields = d.fields || {};
    }).catch(function () {}),
    providerApi('/standalone-ai/speech', 'GET').then(function (d) {
      if (!d) return;
      state.sttProvider = d.providerId || 'dsh_local';
      state.sttFields = d.fields || {};
    }).catch(function () {}),
    providerApi('/standalone-ai/bridge', 'GET').then(function (d) {
      if (!d) return;
      state.dialogMode = d.mode || 'bridge';
    }).catch(function () {}),
  ]).then(function () {
    if (ttsSelect) ttsSelect.setValue(state.ttsProvider || '');
    if (sttSelect) sttSelect.setValue(state.sttProvider || 'dsh_local');
    syncDialogRadios();
    renderProviderFields('g-tts-fields', TTS_TABLE, state.ttsProvider || '', state.ttsFields || {});
    renderProviderFields('g-stt-fields', STT_TABLE, state.sttProvider || 'dsh_local', state.sttFields || {});
    syncVoiceNameRow();
  });
}

function globalFlagsCard() {
  const g = state.globals;
  return card('全局开关', '对所有宠物生效；保存后立即写盘。', [
    toggleRow('g-notify', '系统通知', '对话完成、生成失败、权限申请等事件弹出系统通知。', g.notificationsEnabled, (value) => setGlobal('notificationsEnabled', value)),
    toggleRow('g-click', '点击音效', '点击宠物时播放内置音效。', g.clickSoundEnabled, (value) => setGlobal('clickSoundEnabled', value)),
    toggleRow('g-whisper-image', '碎碎念配图', '碎碎念时允许模型挑一张表情包。', g.whisperImageEnabled, (value) => setGlobal('whisperImageEnabled', value)),
    toggleRow('g-chat-image', '对话配图', '对话时把表情包清单交给模型按语境选图。', g.chatImageEnabled, (value) => setGlobal('chatImageEnabled', value)),
    toggleRow('g-chat-anim', '对话动作联动', '对话时让模型挑一个动作当场表演。', g.chatAnimationEnabled, (value) => setGlobal('chatAnimationEnabled', value)),
    toggleRow('g-confine', '锁定在当前屏幕', '抛掷与自主漫游只在当前所在的这块屏幕里活动。', g.confineToScreen, (value) => setGlobal('confineToScreen', value)),
    toggleRow('g-tray', '系统托盘图标', '桌面模式常驻托盘；关掉后只能从任务栏找回。', g.trayEnabled, (value) => setGlobal('trayEnabled', value)),
    // [PATCH] 截图范围：聊天弹窗「截取屏幕」截多大（全局偏好，跟默认对话对象同一张卡）
    (function () {
      const f = selectField('g-shot-scope', '截图范围', g.screenshotScope || 'all', [
        { value: 'all', label: '所有显示器（拼成一张）' },
        { value: 'current', label: '仅当前显示器' },
      ], (value) => setGlobal('screenshotScope', value));
      // 主人 2026-11-12：这一项的小标题要黑色（默认 .fieldLabel 是次要灰）
      const lab = f.querySelector('.fieldLabel');
      if (lab) lab.style.color = '#000';
      return f;
    })(),
    // [PATCH] 默认对话：只切"对话走哪边"，不影响别的功能。
    // 自定义下拉要挂到宿主 div 上（createSelect 才有 setValue，直接改 DOM 的 value 无效）。
    make('div', { class: 'field' }, [
      make('span', { class: 'fieldLabelStrong', text: '默认对话对象' }),
      make('div', { id: 'dialog-mode-host' }, [
        radioRow('dialog-mode', 'bridge', '走 DSH 绑定会话', '桌面上的她就是 QQ/DSH 里那个她，同一份记忆。', (state.dialogMode || 'bridge') === 'bridge', function (v) {
          state.dialogMode = v;
          providerApi('/standalone-ai/bridge', 'POST', { mode: v }).catch(function () {});
        }),
        radioRow('dialog-mode', 'own', '走桌宠自己的 LLM 模型', '原作者方案：桌宠自己存记忆、自己调模型，是一个全新角色。', state.dialogMode === 'own', function (v) {
          state.dialogMode = v;
          providerApi('/standalone-ai/bridge', 'POST', { mode: v }).catch(function () {});
        }),
      ]),
      make('p', { class: 'fieldHint', text: '只切「对话」走哪边。碎碎念、余额查询、任务通知依赖桌宠自己的模型配置 —— 要用它们请把下面「模型连接」完整填好。' }),
    ]),
    (setTimeout(function () { mountProviderSelects(); }, 0), null),
  ]);
}

function voiceCard() {
  const g = state.globals;
  return card('语音', '分三段：输出用哪家嗓子、输出的全局设置、以及她怎么听见你。', [
    // ===== 输出 =====
    make('div', { class: 'groupTitle', text: '输出' }),
    make('div', { class: 'field' }, [
      make('label', { for: 'tts-provider-host', text: '语音服务商' }),
      make('div', { id: 'tts-provider-host' }),
      make('p', { class: 'fieldHint', text: '内置 edge 免费、不用填任何东西。想换成她真正的声音就选一家（克隆音色只有阿里云百炼那类服务提供）。改完要重启桌宠才生效。' }),
    ]),
    make('div', { id: 'g-tts-fields' }),
    // 音色属于「输出」：它是「选哪家嗓子」的一部分（且只对内置 edge 有效，
    // 选第三方时这一行会被 syncVoiceNameRow 隐藏）。
    selectField('g-voice-name', '音色', g.voiceName, VOICES.map((voice) => ({ value: voice.id, label: voice.name + ' · ' + voice.tag })), (value) => setGlobal('voiceName', value)),

    make('hr', { class: 'groupSep' }),

    // ===== 输出全局设置 =====
    make('div', { class: 'groupTitle', text: '输出 - 全局设置' }),
    rangeField('g-voice-volume', '音量', g.voiceVolume, (value) => setGlobal('voiceVolume', value), '只管语音播报：手动播报 / 碎碎念 / 待办 / 通知四类共用，换第三方服务商也照样生效。点击音效是另一个固定音量，不受这里影响。'),
    toggleRow('g-voice', '手动播报', '右键菜单与斜杠命令触发的碎碎念、对话回复念出来。', g.voiceEnabled, (value) => setGlobal('voiceEnabled', value)),
    toggleRow('g-voice-whisper', '周期碎碎念也念出来', '定时生成的那句碎碎念念出来。', g.voiceWhisperEnabled, (value) => setGlobal('voiceWhisperEnabled', value)),
    toggleRow('g-voice-todo', '待办提醒也念出来', '到点的待办提醒念出来。', g.voiceTodoEnabled, (value) => setGlobal('voiceTodoEnabled', value)),
    toggleRow('g-voice-notify', '通知播报', '任务完成、出错、等你确认时念一句配置的工作状态文案；页面被藏起来也照样念。', g.voiceNotifyEnabled, (value) => setGlobal('voiceNotifyEnabled', value)),

    make('hr', { class: 'groupSep' }),

    // ===== 输入 =====
    make('div', { class: 'groupTitle', text: '输入' }),
    make('div', { class: 'field' }, [
      make('label', { for: 'stt-provider-host', text: '语音识别' }),
      make('div', { id: 'stt-provider-host' }),
      make('p', { class: 'fieldHint', text: '默认用你本机 DSH 里已经开好的识别（不用另配 Key）。只有想换云端或离线方案时才选下面那些。' }),
    ]),
    make('div', { id: 'g-stt-fields' }),
  ]);
}

function fontCard() {
  const g = state.globals;
  return card('外观与字体', '气泡、悬浮提示与对话窗共用的字体。', [
    selectField('g-font-family', '字体', g.font.family, FONT_IDS.map((id) => ({ value: id, label: id })), (value) => { g.font = Object.assign({}, g.font, { family: value }); }),
    numberField('g-font-size', '字号（px）', g.font.size, (value) => { g.font = Object.assign({}, g.font, { size: clampNumber(value, 4, 200, 21) }); }, { min: 4, max: 200, step: 1, hint: '只影响气泡与悬浮提示，对话窗字号不变。' }),
    toggleRow('g-font-follow', '字号随宠物大小缩放', '关掉后恒为上面的字号，不随窗口尺寸变化。', g.font.followPet, (value) => { g.font = Object.assign({}, g.font, { followPet: value }); }),
  ]);
}

function physicsCard() {
  const g = state.globals;
  return card('拖拽与抛掷手感', '所有宠物共用；数值改动保存后生效。', [
    make('div', { class: 'grid2' }, [
      numberField('g-gravity', '重力加速度（px/s²）', g.physics.gravity, (value) => { g.physics = Object.assign({}, g.physics, { gravity: clampNumber(value, 0, 10000, 1400) }); }, { min: 0, max: 10000, step: 10 }),
      numberField('g-restitution', '碰壁弹性（0–1）', g.physics.restitution, (value) => { g.physics = Object.assign({}, g.physics, { restitution: clampNumber(value, 0, 1, 0.78) }); }, { min: 0, max: 1, step: 0.01 }),
    ]),
    make('div', { class: 'grid2' }, [
      numberField('g-friction', '接触面摩擦（/s）', g.physics.groundFriction, (value) => { g.physics = Object.assign({}, g.physics, { groundFriction: clampNumber(value, 0, 30, 2.5) }); }, { min: 0, max: 30, step: 0.1 }),
      numberField('g-power', '总力度', g.physics.throwPower, (value) => { g.physics = Object.assign({}, g.physics, { throwPower: clampNumber(value, 0.1, 5, 1) }); }, { min: 0.1, max: 5, step: 0.1 }),
    ]),
    toggleRow('g-ceiling', '顶部反弹', '关掉后上方没有边界，抛掷可以飞出屏幕顶部。', g.physics.ceilingBounce !== false, (value) => { g.physics = Object.assign({}, g.physics, { ceilingBounce: value }); }),
    toggleRow('g-collide', '宠物互相碰撞', '飞行中的宠物撞到其它宠物时按动量弹开。', g.physics.petCollision !== false, (value) => { g.physics = Object.assign({}, g.physics, { petCollision: value }); }),
  ]);
}

function motionCard() {
  const g = state.globals;
  const weights = g.animationWeights;
  const actionId = 'g-motion-action';
  const actionValue = () => String(Math.max(0, 100 - weights.idle - weights.turn - weights.move));
  const syncAction = () => {
    const node = byId(actionId);
    if (node) node.value = actionValue();
  };
  const weightField = (key, label) =>
    numberField('g-motion-' + key, label, weights[key], (value) => {
      const others = weights.idle + weights.turn + weights.move - weights[key];
      const max = Math.max(0, 100 - others);
      weights[key] = Math.round(Math.min(Math.max(value, 0), max));
      syncAction();
    }, { min: 0, max: 100, step: 1 });
  return card('动作频率', '四个框：待机 / 转向 / 移动可改，随机动作自动算（= 100 − 其余三项）。所有宠物共用；pet pack 可在自己种类文件里覆盖。', [
    make('div', { class: 'grid2' }, [
      weightField('idle', '待机（%）'),
      weightField('turn', '转向（%）'),
      weightField('move', '移动（%）'),
      numberField(actionId, '随机动作（%，自动）', actionValue(), () => {}, { min: 0, max: 100, step: 1, readOnly: true }),
    ]),
  ]);
}

function modelCard() {
  const g = state.globals;
  return card('对话上下文', '模型与接入方式在「AI 服务商」页配置；这里只管对话保留多少上下文。', [
    make('div', { class: 'grid2' }, [
      numberField('g-memory', '对话记忆轮数', g.chatMemoryRounds, (value) => setGlobal('chatMemoryRounds', Math.round(clampNumber(value, 0, 100, 0))), { min: 0, max: 100, step: 1, hint: '0 表示不带历史。' }),
      numberField('g-image-limit', '配图张数上限', g.chatImageLimit, (value) => setGlobal('chatImageLimit', Math.round(clampNumber(value, 0, 50, 0))), { min: 0, max: 50, step: 1, hint: '0 表示不限制。' }),
    ]),
  ]);
}

function pathRows() {
  const meta = state.meta || {};
  const rows = [];
  const pairs = [['用户配置', meta.user], ['内置默认', meta.default], ['动画配置', meta.animations], ['表情包', meta.memes], ['待办数据', meta.todos], ['日志', meta.logs]];
  for (const pair of pairs) {
    if (!pair[1]) continue;
    rows.push(make('div', { class: 'pathRow' }, [
      make('span', { class: 'pathKey', text: pair[0] }),
      make('span', { class: 'pathValue', text: String(pair[1]), title: String(pair[1]) }),
    ]));
  }
  if (Array.isArray(meta.storage)) {
    for (const item of meta.storage) {
      if (!item || !item.path) continue;
      rows.push(make('div', { class: 'pathRow' }, [
        make('span', { class: 'pathKey', text: item.exists === false ? '未生成' : '已存在' }),
        make('span', { class: 'pathValue', text: String(item.path), title: String(item.path) }),
      ]));
    }
  }
  return rows.length ? rows : [make('p', { class: 'empty', text: '读不到落盘位置信息。' })];
}

function advancedCard() {
  return card('高级', '手改配置文件时可以从这里找到位置；「同步」会用内置默认覆盖用户配置。', [
    make('div', {}, pathRows()),
    make('div', { class: 'testRow' }, [button('用内置默认覆盖用户配置', syncFromDefault)]),
    // [PATCH] 明确标注：这个按钮我们没测过，别让人以为它是安全的
    warnLine('⚠ 此功能未做测试，请谨慎使用。'),
  ]);
}

async function syncFromDefault() {
  const confirmed = await confirmDialog({
    title: '用内置默认覆盖用户配置',
    text: '现有的用户配置会被整份替换，这个操作不能撤销。',
    confirmLabel: '覆盖',
    danger: true,
  });
  if (!confirmed) return;
  const status = byId('pet-status');
  setStatus(status, '正在同步…');
  try {
    const merged = await callApi('POST', '/config');
    initDrafts(merged);
    markDirty(false);
    renderPetsPanel();
    setStatus(status, '已用内置默认覆盖用户配置。', 'ok');
  } catch (error) {
    setStatus(status, error && error.message ? error.message : String(error), 'error');
  }
}
`;
}
