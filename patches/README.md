# 补丁包（对 dsh-pet 上游源码的改动）

**原则：原版 + 补丁。** 不 fork、不改上游仓库；每处改动都是一份可重打的 `.patch`。

---

## 现有补丁

| 文件 | 内容 | 上游版本 | 状态 |
|---|---|---|---|
| `0001-chat-panel-missing-t.patch` | 修「对话」面板空白（漏注入 `t`） | 0.4.7 | ✅ 已验证（构建 + 页面渲染） |
| `0002-bridge-chat.patch` | 把对话交给「绑定的那个会话」（桥） | 0.4.7 | ✅ 已验证（假桥 e2e 12/12） |
| `0003-bridge-ui.patch` | 设置页「连接 DSH」：本机一键 / 内网自动 / 公网填码 + **端口自愈** | 0.4.7 | ✅ 已验证（人操作 + 注入死端口自愈） |
| `0004-http-tts.patch` | 11 家第三方 TTS（含 `setup.ts` 里 TTS/STT 的接线） | 0.4.7 | ✅ 已验证（假 TTS 服务返回 audio/mpeg） |
| `0005-voice-ui.patch` | 设置页「语音朗读」「语音识别」：选服务商→填字段→保存→试一下 | 0.4.7 | ✅ 已验证（接口 + 界面渲染） |
| `0006-http-stt.patch` | 3 家第三方 STT（whisper / xinference / mimo） | 0.4.7 | ✅ 已验证（假 STT 服务返回文字） |

> 规则：**同一个文件只出现在最早那个补丁里**（如 `setup.ts` 在 0004、`listener.ts` 在 0003），
> 后面新增功能的补丁只带新文件。这样按序 `git apply` 才不会冲突。
> 6 个补丁在干净 0.4.7 源码上按序全部通过，21 个文件与源码逐字一致。

---

## 怎么用（在新版上游上重打）

```powershell
# 1. 取上游源码（npm 包自带 src/，不用 clone 仓库）
npm pack dsh-pet@0.4.8 --registry=https://registry.npmmirror.com
tar -xzf dsh-pet-0.4.8.tgz            # 得到 package/

# 2. 进源码目录
cd package

# 3. 按顺序打补丁
git apply ..\patches\0001-chat-panel-missing-t.patch
# 冲突时：
#   git apply --check 先看能不能打
#   git apply --3way 或 patch -p1 < ...  人工解冲突

# 4. 重新构建（tsdown 已在包内 devDependencies）
npm install --no-save --registry=https://registry.npmmirror.com
npx tsdown          # 约 0.6 秒/入口，产出 lib/

# 5. 验收
node lib/standalone.js --port 18755
#   打开设置页 →「对话」，应看到标签/工具条/输入框，控制台无 t is not a function
```

---

## 上游更新后，怎么知道补丁还能不能打

```powershell
cd package
git apply --check ..\patches\0001-chat-panel-missing-t.patch
```

- **exit 0** → 直接打
- **失败** → 上游动过这个文件，看 `.rej` 或手动比对：
  ```powershell
  git apply --reject ..\patches\0001-chat-panel-missing-t.patch
  # 生成 *.rej，按里面的 hunk 手工合
  ```

改完后**重新导出补丁**（让补丁始终对得上最新上游）：

```powershell
# 在干净的 package/ 里
git diff --no-index a\src\... b\src\... > ..\patches\0001-xxx.patch
# 或直接把新的 package/src 里的目标文件和我们打过补丁的版本比
node ..\tools\gen-patch.mjs      # 见 dafeiyu-pet-047\tools\
```

---

## 补丁写作规范（保证"打下去有效"）

1. **只改必要行**，`--unified=6` 上下文足够但不臃肿
2. **不依赖绝对路径**、不写死机器名 / IP / 用户名
3. **落点单一**：一个补丁只改一个文件（冲突好定位）
4. **头部写清**：上游版本、现象、原因、修法、应用命令、验证方法
5. **必须实测**：构建通过 + 运行时行为验证（截图/日志），把结论写进头部

---

## 为什么能这么干（关键事实，实测）

| 事实 | 值 |
|---|---|
| npm 包带 **完整 TS 源码** | `src/` 597 个文件，3.5MB |
| 自带构建配置 | `tsdown.config.mjs` + `tsconfig.json` |
| 构建工具在 devDependencies | `tsdown@0.8.1` + `rolldown` |
| 构建耗时 | **约 0.6 秒/入口**（5 个入口） |
| 构建要联网吗 | 不要（首次 `npm install` 装 devDeps 需要，之后可离线） |
| 需要 clone GitHub 吗 | **不需要**，npm 包够 |

---

## 补丁清单（规划）

| # | 内容 | 落点 | 状态 |
|---|---|---|---|
| 0001 | 对话面板漏注入 `t` | `src/standalone/settings-page/chat-mount.ts` | ✅ 完成 |
| 0002 | 桥连接：`/chat` 转调桥 | `src/host/bridge-client.ts`（新增）+ `src/host/plugin/chat-memory.ts` | ✅ 后端完成 |
| 0002b | 桥连接的设置页 UI（桥地址 + 配对码 + 测试连接） | `src/standalone/settings-page/` | 待做 |
| 0003 | TTS 13 家 | `src/host/voice/registry.ts` + 设置页 | 待做 |
| 0004 | STT 5 家 | `src/host/voice/speech-registry.ts` + 设置页 | 待做 |
| 0005 | 戳一下反馈 | `runtime/electron-helper/sprite.js` | 待做 |

---

## 桥连接的配置怎么放（0002）

写 `<DSH_HOME>/dsh-pet/bridge.json`：

```json
{
  "url": "http://127.0.0.1:3080/pet-bridge",
  "pairingCode": "从 /pet-bridge/pair 页面抄来的 43 位码"
}
```

- `url` 写 `<base>`、`<base>/pet-bridge`、`<base>/pet-bridge/chat` 三种都认
- 文件不存在 / JSON 坏 / 字段缺 → **当作没配桥**，走原来的模型（未配置用户零影响）
- 配对码由桥生成，与网络拓扑无关（本机 / 局域网 / 域名都可以）

验证（不需要真 DSH，起假桥即可）：

```powershell
node plugin/test/bridge-e2e.mjs     # 12/12
```

---

*最后更新：2026-11-10*
