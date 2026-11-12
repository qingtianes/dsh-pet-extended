/**
 * 独立模式「对话」分区的浏览器入口：把 DSH 右侧栏那套面板挂到设置页上。
 *
 * 组件、状态与渲染树全部来自 client/chat，这里只补宿主那一侧：react 运行时由本包自己
 * 打包（独立环境没有 DSH 注入），样式走外链 CSS（页面 CSP 是 style-src 'self'，内联
 * style 会被拦掉）。平台 UI 原语在独立模式没有，面板按既有分支自行降级。
 *
 * [PATCH 0001] 补上上游漏掉的 `t`（文案翻译）。
 * 上游 ChatPanelRuntime 声明了 h/useState/useEffect/useRef/**t** 五个成员，
 * 这里原先只注入了前四个，面板首次渲染调 `rt.t()` 就抛 `t is not a function`，
 * React 整棵树崩掉 —— 表现为设置页「对话」永远空白（消息其实都存进了 memory.json）。
 * 这里从 client/chat/locales 的字典里按浏览器语言挑一份，实现最小 t。
 * @module dsh-pet/src/standalone/settings-page/chat-mount
 */
import { createElement, useEffect, useRef, useState, type FC } from 'react';
import { createRoot } from 'react-dom/client';
import { jsx } from 'react/jsx-runtime';
import { makePetChatPanel } from '../../client/chat/panel.ts';
import type { ChatTranslate } from '../../client/chat/runtime.ts';
import type { ChatPanelRuntime } from '../../client/chat/runtime.ts';
import { dicts, type Key } from '../../client/chat/locales/index.ts';

/** 设置页里对话面板的挂载点 id，与 chrome.ts 的容器一致。 */
const HOST_ID = 'pet-chat-root';

/** 按浏览器语言挑一份文案字典；认不出就用英文。 */
function pickDict(): Record<string, string> {
  const lang =
    typeof navigator !== 'undefined' && typeof navigator.language === 'string'
      ? navigator.language.toLowerCase()
      : 'zh';
  const table: Array<[string, Record<string, string>]> = [
    ['zh', dicts.zh],
    ['ja', dicts.ja],
    ['de', dicts.de],
    ['fr', dicts.fr],
    ['es', dicts.es],
    ['ru', dicts.ru],
    ['pt', dicts.pt],
  ];
  for (const [prefix, dict] of table) {
    if (lang.startsWith(prefix)) return dict;
  }
  return dicts.en;
}

const dict = pickDict();

/**
 * 文案翻译：找不到的键原样返回，`{name}` 占位符按 params 替换。
 * 与 DSH 宿主注入的 t 保持同一语义（见 client/chat/runtime.ts 的 ChatTranslate）。
 */
const t: ChatTranslate = (key: Key, params?: Record<string, unknown>): string => {
  const raw = dict[key] ?? String(key);
  if (params === undefined) return raw;
  return raw.replace(/\{(\w+)\}/g, (m: string, name: string) =>
    params[name] === undefined ? m : String(params[name]),
  );
};

/** 注入给面板的 react 能力；独立模式没有宿主可注入，用本包打进来的那份 react。 */
const runtime = { h: jsx, useState, useEffect, useRef, t } as unknown as ChatPanelRuntime;

const host = document.getElementById(HOST_ID);
if (host !== null) {
  const Panel = makePetChatPanel(runtime) as unknown as FC;
  createRoot(host).render(createElement(Panel));
}
