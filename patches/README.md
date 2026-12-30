# 补丁包（对 dsh-pet 上游源码的改动）

**原则：原版 + 补丁。** 不 fork、不改上游仓库；每处改动都是一份可重打的 `.patch`。

---

## 现有补丁（22 个，适配 `dsh-pet@0.4.15`，按序 apply）

| 文件 | 内容 |
|---|---|
| `0002-bridge-chat.patch` | 把对话交给「绑定的那个会话」（桥），桥接模式下跳过本地记忆召回 |
| `0003-bridge-ui.patch` | 设置页「连接 DSH」：本机一键 / 内网自动 / 公网填码 + 端口自愈 + 局域网安全边界 |
| `0004-http-tts.patch` | 11 家第三方 TTS（含阿里云百炼克隆音色、`setup.ts` 接线、`ws` 依赖），融合 0.4.14 多槽注册表 |
| `0005-voice-ui.patch` | 设置页「语音朗读」「语音识别」后端接口（按服务商分槽存盘、防串 Key、保存即热生效） |
| `0006-http-stt.patch` | 3 家第三方 STT（whisper / xinference / mimo），融合 0.4.14 多槽注册表 |
| `0007-bridge-stt-and-dialog-mode.patch` | 桥 STT（`bridge-dsh` 多槽实现）+ 对话方式选择 |
| `0008-settings-integration.patch` | 把语音/对话选项并入上游既有设置卡片，保留 0.4.14 余额/环境/长期记忆卡 |
| `0009-ready-beacon.patch` | 渲染端就绪信号 + 启动自愈连桥 + 多槽语音/识别路由接线 |
| `0010-renderer-chat-timeout.patch` | 提高渲染端 `/chat` 超时（60s → 185s） |
| `0012-poke.patch` | 三连戳 + `/poke` 代理 + 异步跨机 `/cursor` 与 `/screenshot` |
| `0013-move-anim-timeline.patch` | 移动改由动画时间轴驱动 + 右键对话发完即收窗 |
| `0014-shot-cache-storage.patch` | 截图缓存在「卸载与存储」页可见 |
| `0015-screenshot-scope.patch` | 新增 `screenshotScope` 与 `alwaysShowChatBox` 全局配置项 |
| `0016-persistent-chat-box.patch` | 常驻聊天框独立窗口 + DSH 插件设置页多语言开关（不再侵入修改 `hear.ts`） |
| `0017-bubble-long-text-wrap.patch` | 长回复/长链接折行 + 按可用高度限行（`--pet-bub-lines`） |
| `0018-build-desktop-core-script.patch` | 补齐上游缺失的 `scripts/build-desktop-core.mjs` |
| `0019-missed-runtime-fixes.patch` | 补回 `constants.js`（错误日志上限 50）+ `main/displays.js`（换屏后聊天框挪回屏内） |
| `0020-missing-build-configs.patch` | 补齐上游 tarball 漏发的 `tsdown.config.mjs`（含 `app` 入口内联 `ws`）+ `tsconfig.json` |
| `0021-shared-core-bundle.patch` | 把 `shared-core.js`（Electron 实际加载的打包产物）纳入补丁 |
| `0022-tray-reset-position.patch` | 系统托盘驻留图标新增「回到初始位置」入口（防桌宠走丢找不到） |
| `0023-app-mode-support.patch` | 独立应用模式（官方绿色包 `dsh-pet.exe`）挂载全部加强路由、首选端口 18755、`DSH_PET_HOST` 与运行状态文件 |
| `0024-position-picker-multimonitor-bounds.patch` | 修复 Windows 多屏下「指定位置」选点窗被钳制到主屏尺寸导致点击坐标偏移与下沿不可点 |

> **编号说明**：`0001` 已由上游 `0.4.14` 修复并移除；`0011` 不存在，其内容已合并进 `0013`（见 `docs/HANDBOOK.md`）。
>
> **规则**：同一个文件只出现在最早那个补丁里（如 `setup.ts` 在 0004、`listener.ts` 在 0003），
> 后面新增功能的补丁只带新文件。这样按序 `git apply` 才不会冲突。
>
> **当前覆盖**：22 个补丁覆盖全部 100 个改动/新增文件，整树自检校验 `src/`、`runtime/`、`scripts/` 与顶层配置 0 差异。

---

## 怎么用（在新版上游上重打）

```powershell
# 1. 取上游源码（npm 包自带 src/，不用 clone 仓库）
npm pack dsh-pet@0.4.15 --registry=https://registry.npmmirror.com
tar -xzf dsh-pet-0.4.15.tgz            # 得到 package/

# 2. 进源码目录
cd package

# 3. 按顺序打补丁（22 个）
Get-ChildItem ..\patches\*.patch | Sort-Object Name | ForEach-Object {
  git apply --check $_.FullName
  if ($LASTEXITCODE -eq 0) { git apply $_.FullName } else { Write-Host "冲突: $($_.Name)" -ForegroundColor Red }
}

# 4. 重新构建（两步都不能省）
npm install --no-save --registry=https://registry.npmmirror.com
npx tsdown                      # 构建 lib/（TS 入口）
npm run build:desktop-core      # 构建 shared-core.js（classic script，Electron 直接加载）

# 5. 验收
node lib/standalone.js --port 18755
#   打开设置页 →「对话」，应看到标签/工具条/输入框，控制台无 t is not a function
```

> ⚠️ **第 4 步的 `build:desktop-core` 不能省。** `runtime/electron-helper/shared-core.js`
> 是 `src/shared` 打包出的 classic script，不构建就还是旧产物（缺 noMove/loop 支持、
> 对话超时还是 60s）→ `pet_move` 静默无效、设置不生效。

---

## 上游更新后，怎么知道补丁还能不能打

```powershell
cd package
git apply --check ..\patches\0002-bridge-chat.patch
```

- **exit 0** → 直接打
- **失败** → 上游动过这个文件，用 `pwsh -File tools\check-upstream-rebase.ps1 -NewVersion <新版本>` 摸底，或看 `.rej` 手工合：
  ```powershell
  git apply --reject ..\patches\0002-bridge-chat.patch
  # 生成 *.rej，按里面的 hunk 手工合
  ```

改完后**重新生成补丁**（让补丁始终对得上最新上游）：

```powershell
# 在本项目根目录（不是 package/）
node tools\gen-patches.mjs
# 会做：逐补丁生成 + 重复归属校验 + 全目录整树自检（src/、runtime/、scripts/ 与顶层配置）
# 全部通过会打印「✓ 完全一致（能 apply 就等于能用）」
```

---

## 补丁写作规范（保证"打下去有效"）

1. **只改必要行**，`--unified=6` 上下文足够但不臃肿
2. **不依赖绝对路径**、不写死机器名 / IP / 用户名
3. **行尾必须 LF** —— 仓库已用 `.gitattributes` 锁死；CRLF 会让 `git apply` 报
   trailing whitespace 甚至打不上
4. **头部写清**：上游版本、现象、原因、修法、应用命令、验证方法
5. **必须实测**：构建通过 + 运行时行为验证（截图/日志），把结论写进头部
6. **全树自检自动覆盖 `src/`、`runtime/`、`scripts/` 与顶层配置**（`tools/gen-patches.mjs`），
   任意改动只要没归属进某个补丁就会立刻报错退出，不会再出现历史上的漏网文件。

---

## 为什么能这么干（关键事实，实测）

| 事实 | 值 |
|---|---|
| npm 包带 **完整 TS 源码** | `src/` 615 个文件，3.5MB |
| 自带构建配置 | `tsdown.config.mjs` + `tsconfig.json` |
| 构建工具在 devDependencies | `tsdown@0.8.1` + `rolldown` |
| 构建耗时 | **约 0.6 秒/入口**（5 个入口） |
| 构建要联网吗 | 不要（首次 `npm install` 装 devDeps 需要，之后可离线） |
| 需要 clone GitHub 吗 | **不需要**，npm 包够 |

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

*最后更新：2026-12-30（适配 0.4.15 共 22 个补丁，新增 `0024` 修复 Windows 多屏「指定位置」选点窗钳制）*
