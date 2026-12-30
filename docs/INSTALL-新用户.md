# 新用户完整安装与配对指南

> [!CAUTION]
> **仅适配官方 `dsh-pet` 独立版（绿色包 `dsh-pet.exe` / `.app` / `standalone`），不兼容 DSH 插件版（含网页端浏览器 overlay 与桌面应用内插件模式）！**
> 桥接插件（`dsh-pet-ext-bridge`）本身可装在 DSH `desktop` 或 `web` profile（例如 NAS），但它连接的桌宠端必须是打了本补丁的独立版。

> **直达下载（务必按匹配版本安装）**
> - ① 官方原版：**[PC2005-cloud/dsh-pet `v0.4.15` 绿色包](https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15)**
> - ② 加强补丁：**[qingtianes/dsh-pet-extended `v0.4.15-ext.3`](https://github.com/qingtianes/dsh-pet-extended/releases/tag/v0.4.15-ext.3)**
> - ③ DSH 桥插件：**[qingtianes/dsh-pet-ext-bridge](https://github.com/qingtianes/dsh-pet-ext-bridge)**

> 本指南覆盖 **Windows 绿色包一键打补丁（最推荐）**、**macOS / Linux 绿色包打补丁**、**开发者源码构建** 以及 **DSH 桥接插件安装与同机 / 跨机（NAS）配对**。
> 全程无硬编码路径与 IP，适合任何新环境。

---

## 一、先理清三个独立项目的搭配关系

整个系统由 **三个分开维护的仓库** 协作组成，装之前花 15 秒看懂它们各自负责什么：

| 项目 | 仓库地址 | 装在哪台机器 | 负责什么 |
|---|---|---|---|
| **① 官方原版桌宠** | [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)（`v0.4.15`） | **你的电脑**（任意目录） | 桌宠本体（Electron 运行时 + 全部原版动画素材） |
| **② 加强补丁** | [qingtianes/dsh-pet-extended](https://github.com/qingtianes/dsh-pet-extended) | **作用于 ① 的目录** | 给原版桌宠注入 DSH 桥接、13 家 TTS、6 选 STT、常驻聊天框、托盘复位等能力；**不改动也不分发素材** |
| **③ DSH 桥接插件** | [qingtianes/dsh-pet-ext-bridge](https://github.com/qingtianes/dsh-pet-ext-bridge) | **跑着会话的 DSH**（本机或 NAS/服务器） | 把桌宠连上你在 DSH / QQ 里养的同一个会话，并注册 7 个桌宠工具 |

![桌宠加强生态三件套分工与部署架构](images/architecture.png)

- **只想把桌宠当独立 AI 宠物用（想要 13 家克隆音色、语音输入、常驻聊天框、托盘复位）**：只需完成 **第二节（装 ① + ②）** 即可，不用装 DSH。
- **想让桌宠接入你正在跑的 DSH / QQBot 会话（同一份记忆 + 7 个桌面工具）**：按顺序完成 **第二节 → 第三节 → 第四节**。

---

## 二、安装加强版桌宠（电脑端）

### 方式 A：Windows 官方绿色包 + 单文件补丁器 EXE（最推荐 · 零环境依赖）

无需安装 Node.js、Git 或 Electron，网络再差只要下好两个文件就能离线完成，**自动备份官方原版，随时可一键还原**。

1. **下载官方原版绿色包（v0.4.15）**
   - 打开 [PC2005-cloud/dsh-pet v0.4.15 Release](https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15)，下载 **`dsh-pet-win-x64.zip`**（约 212 MB）。
   - 解压到你喜欢的任意目录（例如 `D:\dsh-pet-0.4.15-win-x64`），确认里面能看到 `dsh-pet.exe` 和 `resources\app.asar`。
2. **下载单文件补丁器 EXE**
   - 打开 [qingtianes/dsh-pet-extended Releases](https://github.com/qingtianes/dsh-pet-extended/releases)，下载 **`dsh-pet-extended-patcher-0.4.15.exe`**（仅 ~1.7 MB）。
3. **一键打上加强补丁**
   - 如果原版桌宠正在运行，先在右下角系统托盘右键 **「退出」**。
   - 双击 `dsh-pet-extended-patcher-0.4.15.exe`（若 Windows SmartScreen 弹出未签名提示，点「更多信息 → 仍要运行」即可；补丁器源码完全公开在 [`tools/patcher/Patcher.cs`](../tools/patcher/Patcher.cs)）。
   - 点击 **「选择目录…」**，选中第 1 步解压出来的目录（选到外层解压目录也会自动识别内层）。
   - 确认提示变为绿色的 `已识别官方原版 dsh-pet 0.4.15`。
   - **如果你要把桌宠连到 NAS / 另一台电脑的 DSH**：勾选 **「同时生成『启动桌宠-允许局域网桥接.cmd』」**（仅在本机用 DSH 则不用勾）。
   - 保持勾选 **「在桌面创建『dsh-pet 加强版』快捷方式」**（默认已勾；还原原版时会自动清理），点击蓝色按钮 **「安装 / 更新加强补丁」**，等待约 1 秒显示安装完成。

![Windows 图形界面补丁器](images/patcher-gui.png)

4. **启动加强版桌宠**
   - **单机使用 / 本机 DSH**：双击桌面上的 **`dsh-pet 加强版`** 快捷方式，或直接双击目录中的 **`dsh-pet.exe`**（补丁已写入 `resources\app.asar`，两种方式都生效）。
   - **跨机连接 NAS / 服务器上的 DSH**：双击桌面快捷方式（若安装时已同时勾选两项，它会自动指向局域网脚本）或目录中的 **`启动桌宠-允许局域网桥接.cmd`**（以 `DSH_PET_HOST=0.0.0.0`、`DSH_PET_PORT=18755` 启动，并对非本机请求强制校验令牌）。
   - **想退回官方原版？** 退出桌宠后再次打开补丁器，点击 **「还原官方原版」** 即可从 `resources\app.asar.orig` 逐字节恢复原版。

---

### 方式 B：macOS / Linux 官方绿色包补丁（Node ≥ 22）

1. 从 [PC2005-cloud/dsh-pet v0.4.15 Release](https://github.com/PC2005-cloud/dsh-pet/releases/tag/v0.4.15) 下载并解压对应平台绿色包（`dsh-pet-mac-arm64.zip` 或 `dsh-pet-linux-x64.tar.gz`）。
2. 按下方「方式 C」的步骤 1–3 在本地完成一次纯代码构建，再用零依赖脚本把代码层打进官方绿色包：

```bash
# 查看绿色包版本与补丁状态
node tools/patch-asar.mjs inspect /path/to/dsh-pet.app   # Linux 传解压目录

# 打补丁（自动备份 app.asar.orig，不改动任何原版素材）
node tools/patch-asar.mjs apply   /path/to/dsh-pet.app

# 随时还原官方原版
node tools/patch-asar.mjs restore /path/to/dsh-pet.app
```

---

### 方式 C：开发者源码打补丁（21 个 `.patch` + 两步构建）

适合需要二次开发或习惯 CLI 独立模式的用户：

```powershell
# 1. 取上游 0.4.15 源码（npm 包自带完整 TS 源码）
npm pack dsh-pet@0.4.15 --registry=https://registry.npmmirror.com
tar -xzf dsh-pet-0.4.15.tgz          # 得到 package/ 目录
cd package

# 2. 按序打 21 个补丁（请保持 LF 行尾，仓库 .gitattributes 已锁定）
Get-ChildItem <本仓库>\patches\00*.patch | Sort-Object Name | ForEach-Object {
  git apply --check $_.FullName
  if ($LASTEXITCODE -eq 0) { git apply $_.FullName }
  else { Write-Host "冲突: $($_.Name)" -ForegroundColor Red }
}

# 3. 两步构建（缺一不可！）
npm install --no-save --registry=https://registry.npmmirror.com
npx tsdown                      # 构建 Node 侧 lib/*.js
npm run build:desktop-core      # 构建 Electron 渲染端 runtime/electron-helper/shared-core.js

# 4. 启动独立模式（默认监听 127.0.0.1:18755；跨机桥接时加 $env:DSH_PET_HOST="0.0.0.0"）
$env:DSH_HOME = "<你的数据目录>"
node lib/standalone.js --port 18755
```

---

## 三、安装 DSH 桥接插件（DSH 侧，仅需接通 DSH / QQBot 时执行）

> 桥插件仓库：**[qingtianes/dsh-pet-ext-bridge](https://github.com/qingtianes/dsh-pet-ext-bridge)**
> 本机 DSH 与跨机 NAS / 服务器上的 DSH 安装方式完全相同。

### 1. 一键安装插件

- **图形界面（推荐）**：打开 DSH 网页端 → **插件管理** → 点击 **「添加插件」** → 输入：
  ```text
  https://github.com/qingtianes/dsh-pet-ext-bridge
  ```
  点击 **「安装」**，等待完成。
- **命令行（服务器 / NAS / 终端）**：`<profile>` 按你实际使用的模式填 `web` 或 `desktop`：
  ```bash
  dsh plugin --profile web add https://github.com/qingtianes/dsh-pet-ext-bridge
  ```
  *(如果目标机器访问 GitHub 较慢，可先 `git clone https://github.com/qingtianes/dsh-pet-ext-bridge.git ./dsh-pet-ext-bridge`，再执行 `dsh plugin --profile web add ./dsh-pet-ext-bridge`。)*

### 2. 重启 DSH 并验证加载

安装完后**重启一次 DSH**，在浏览器或终端检查桥接口是否就绪：

```bash
curl http://127.0.0.1:<DSH端口>/pet-bridge/health
# 期望返回：{"ok":true,"name":"dsh-pet-ext-bridge",...}
```

### 3. 在 DSH 中绑定目标会话

1. 打开 DSH 网页端 → **插件管理 / 设置 → `dsh-pet-ext-bridge`**。
2. 勾选你要绑定的会话（例如你的 QQBot 会话）并保存；若为**跨机部署**，把插件配置里的 `petUrl` 设为 `http://<你电脑的局域网IP>:18755/dsh-pet-7340`（同机填 `http://127.0.0.1:18755/dsh-pet-7340`）。
3. 改完配置后如未立即生效，重启一次 DSH 最稳妥。

---

## 四、把桌宠连上 DSH 桥（配对）

1. 启动加强版桌宠后，**右键桌宠（或系统托盘图标）→「打开 AI 设置」**，切到左侧 **「配置」**，向下滚动找到 **「连接 DSH 桥插件」** 卡片：

![桌宠设置页连接 DSH 桥插件卡片](images/settings-bridge.png)

2. 按你的部署形态选择：
   - **模式 A · 同机部署（DSH 就在这台电脑上）**：
     选择 **「这台电脑」** → 端口保持「自动查找」→ 直接点 **「连接」**。桌宠会自动发现本机 DSH 端口、完成配对并上报运行令牌。
   - **模式 B · 跨机部署（DSH 在 NAS / 局域网另一台电脑 / 服务器）**：
     1. 确保桌宠是通过 **`启动桌宠-允许局域网桥接.cmd`**（或设置了 `DSH_PET_HOST=0.0.0.0`）启动的，且 Windows 防火墙放行了 `18755` 端口（局域网内）。
     2. 选择 **「另一台电脑 / 服务器」** → 填写 DSH 地址（如 `192.168.x.x` 或域名）和端口（如 `3080`）→ 点 **「连接」**。
     3. 如果跨网段或反向代理导致自动配对失败，勾选 **「手动填配对码」**，在浏览器打开 `http://<DSH地址>:<端口>/pet-bridge/pair` 抄取 **6 位短期配对码** 填入再点 **「连接」**。

3. **验收**：卡片顶部两盏状态灯均变为绿色：
   - 🟢 **已连接**（桌宠 → 桥 对话通道正常）
   - 🟢 **工具通道正常**（桥 → 桌宠 气泡 / 动作 / 走路 / 截图通道正常）

> **令牌安全与重启自愈说明**
> - 桌宠每次启动都会随机生成新的 43 位能力令牌 `x-dsh-pet-token`。
> - 配对成功后，桌宠每次启动与心跳都会自动把新令牌注册给桥插件（保存在 DSH 侧的 `pet-token.json`），**桌宠重启不用重新配对，也不用重启 DSH**。
> - 非本机请求除 `/health` 外全部强制校验令牌，未携带令牌或伪造 `Host` 一律 `403` 拒绝。

---

## 五、如果绑定的是 QQBot 会话：必做配置

根据官方 `dsh-qqbot` 插件机制，强烈建议在 DSH 的 `cordis.patch.yml` 中给 `im-qqbot` 加上：

```yaml
- id: im-qqbot
  config:
    sessionIdleTimeout: 0       # <=0 表示永不回收空闲会话（默认 30 分钟回收）
```

说明：
- **为什么要加 `sessionIdleTimeout: 0`**：默认 30 分钟无 QQ 消息会回收会话，此时从桌宠发话会提示会话不活跃；设为 `0` 后 QQ 与桌宠可长期保持同一热态会话。
- **避免重复发两条**：保持 `proactiveDelivery.externalTurns: off`（默认靠常规出站即可），配合 `sessionIdleTimeout: 0`，桌面与 QQ 都能收到回复且不会重复。
- 改完 `cordis.patch.yml` 后**重启一次 DSH**。

---

## 六、日常小技巧与常见问题

- **桌宠拖丢了 / 拔掉副屏后找不到了**：右键系统托盘的桌宠图标 → 点击 **「回到初始位置」**，立刻把她召回主屏初始位置。
- **想换回官方原版 / 官方出了新版前清理**：退出桌宠后打开补丁器 EXE 点 **「还原官方原版」**（或 `node tools/patch-asar.mjs restore <目录>`）。

| 现象 | 常见原因 | 处理方式 |
|---|---|---|
| 补丁器提示「桌宠正在运行」 | `dsh-pet.exe` 占用着 `resources\app.asar` | 先右键系统托盘桌宠图标 → **「退出」**，再点安装或还原 |
| 补丁器提示「版本不匹配」 | 下载的不是官方 `v0.4.15` 绿色包 | 下载 `v0.4.15` 绿色包，或等本仓库发布对应新版的补丁器 |
| `/pet-bridge/health` 返回 404 | 桥插件装完未重启 DSH，或手工拷贝漏写 `dsh.profile.bundles` | 用 DSH 面板/命令重装并重启 DSH；手工安装需确认 `package.json` 的 `dsh.profile.bundles` 含 `"dsh-pet-ext-bridge"` |
| 桌宠能发话，但「工具通道」亮红灯 | 跨机场景下未用局域网脚本启动桌宠，或桥配置 `petUrl` IP/端口不对，或防火墙拦了 `18755` | 用 `启动桌宠-允许局域网桥接.cmd` 启动，核对桥侧 `petUrl` 为 `http://<PC局域网IP>:18755/dsh-pet-7340` 并放行局域网入站 18755 |
| 401 `pairing-required` | 桥侧更换了配对凭证或未完成握手 | 在桌宠设置页重新点一次「连接」（必要时勾手动填配对码，从 `/pet-bridge/pair` 抄 6 位码） |
