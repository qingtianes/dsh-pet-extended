# 新用户安装指南（跨环境验证过）

> 目标：新用户在自己的机器上（本地 / 局域网 / 服务器域名）都能装好、连上、用起来。
> 本文每一条都对应代码里的自动发现或配置项，**没有硬编码路径**。

---

## 一、两个组件

| 组件 | 跑在哪 | 作用 |
|---|---|---|
| **桌宠**（dsh-pet 独立模式） | 用户自己的电脑 | 桌面上的她（气泡 / 动作 / 语音） |
| **桥**（dsh-pet-bridge 插件） | 跑着小鱼会话的那个 DSH 里 | 把你的话投进会话、把回复送回桌面 |

> 两个可以在同一台机器，也可以一个在本地一个在服务器 —— **靠配对码握对，不靠文件路径**。

---

## 二、装桌宠（补丁 + 构建）

桌宠本体 = 上游 `dsh-pet` 0.4.14 源码 + 本仓库的 19 个补丁。**不 fork、不改上游仓库**。

```powershell
# 1. 取上游源码（npm 包里自带完整 TS 源码，不用 clone GitHub）
npm pack dsh-pet@0.4.14 --registry=https://registry.npmmirror.com
tar -xzf dsh-pet-0.4.14.tgz          # 得到 package/ 目录

# 2. 进源码目录
cd package

# 3. 按顺序打 19 个补丁（顺序不能乱）
Get-ChildItem <本仓库>\patches\*.patch | Sort-Object Name | ForEach-Object {
  git apply --check $_.FullName
  if ($LASTEXITCODE -eq 0) { git apply $_.FullName }
  else { Write-Host "冲突: $($_.Name) —— 上游可能改过这个文件" -ForegroundColor Red }
}

# 4. 构建（两步都必须跑，缺一不可）
npm install --no-save --registry=https://registry.npmmirror.com
npx tsdown                      # 构建 lib/（node 侧）
npm run build:desktop-core      # 构建 runtime/electron-helper/shared-core.js（渲染端）

# 5. 起独立模式
$env:DSH_HOME = "<你的数据目录>"
node lib/standalone.js --port 18755
```

> ⚠️ **第 4 步的 `build:desktop-core` 不能省。**
> `shared-core.js` 是 `src/shared` 打包出的 classic script，Electron **直接加载它**，不经过 tsdown。
> 只跑 `tsdown` 的话渲染端还是旧产物：`pet_move` 的 `{dx,dy}` 会被旧 `readPosition` 拒绝而**静默无效**、
> `noMove`/`loop` 被忽略、对话超时还是 60 秒会误报。上游 npm 包漏发了这个构建脚本，由补丁 0018 补上。
>
> ⚠️ **补丁必须是 LF 行尾。** 仓库已用 `.gitattributes` 锁死；
> 如果你在 Windows 上 `git clone` 后补丁变成 CRLF，`git apply` 会报 trailing whitespace 甚至打不上。

装好之后继续下面「装桥」——两个组件都要装，缺一个她就连不上你的鱼。

---

## 三、装桥（DSH 侧）

> ⚠️ **最容易漏的一步**：只把包放进 `node_modules` + 写 `cordis.patch.yml` **不够**，
> 还必须在 profile 的 `package.json` 里登记到 **`dsh.profile.bundles`**（不是 `dependencies`）。
> 漏了这一步，DSH 会安静地不加载它 —— 表现为 `/pet-bridge/health` 一直 404，日志一个字都没有。
> （这个坑我们踩过：配置条目、依赖、node_modules 全都对，就是不起来。）

```powershell
# 1. 放进 profile 的 node_modules
copy dsh-pet-bridge  <DSH_HOME>\profiles\<profile>\node_modules\dsh-pet-bridge -Recurse

# 2. package.json：两处都要加
#    dependencies 里：         "dsh-pet-bridge": "0.1.0"
#    dsh.profile.bundles 里：  "dsh-pet-bridge"        ← 关键，决定"加载不加载"

# 3. profile 的 cordis.patch.yml 末尾加：
```

```yaml
- id: dsh-pet-bridge
  name: dsh-pet-bridge
  config:
    petUrl: "http://127.0.0.1:18740/dsh-pet-7340"
    scope: session
    sessionIds: [ "<你要绑定的会话 id 前 8 位>" ]
    dispatch: true
    logPath: <DSH_HOME>/pet-bridge/bridge.log
    pairingRequired: true
    # petTokenFile 留空 = 自动发现（见第四节）
```

**改完不用重启 DSH** —— DSH 会热加载 profile 配置（实测：改完约 10~20 秒日志里就出现
`bridge loaded`）。装完验证：

```powershell
curl http://127.0.0.1:<DSH端口>/pet-bridge/health
# 期望：{"ok":true,"name":"dsh-pet-bridge","routes":[...]}
```

### 怎么找会话 id

```powershell
# 看 sessions 目录，或用桥的 /pet-bridge/sessions 路由
dir <DSH_HOME>\sessions
```

`sessionIds` 填**前 8 位**就够（插件用「包含」匹配）。

---

## 四、配对（关键一步，拓扑无关）

重启后，浏览器打开：

```
http://<桥的地址>/pet-bridge/pair
```

页面会给你两样东西：

```
① 桥地址   http://<host>:<port>/pet-bridge
② 配对码   XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
```

把这两样抄进桌宠的「桥连接」（我们的补丁加的界面）。

- **本机**：地址可能是 `http://127.0.0.1:3080/pet-bridge`
- **局域网**：`http://192.168.x.x:3080/pet-bridge`
- **服务器域名**：`https://your-domain.com/pet-bridge`

> 配对码存在 `pairing.json`（和 `binding.json` 同目录），**重启不变**。
> 想换就打开 `/pet-bridge/pair?regenerate=1`，换完桌宠那边要重新填。

---

## 五、令牌（只影响桥 → 桌宠的写操作）

dsh-pet 独立模式对**写操作**要求 `x-dsh-pet-token`，这个令牌**每次启动随机生成**，
所以不能用固定值。桥按下面顺序**自动找**：

```
1. 配置里手填的 petTokenFile（填了但文件不存在时，仍会退回下面自动找）
2. <DSH_HOME 环境变量>/dsh-pet/standalone-runtime.json
3. <用户主目录>/.dsh/dsh-pet/standalone-runtime.json      ← dsh-pet 默认位置
4. <LOCALAPPDATA>/dsh-pet/standalone-runtime.json
```

**同机安装：什么都不用配。**
**跨机安装：** 桥读不到对面机器的令牌文件 → 这时靠配对码那条链路（桌宠主动连桥），
桥不需要反向调用桌宠的写接口；或者由我们的补丁提供"固定外部令牌"字段（见 PATCH-NOTES）。

> 令牌会随桌宠重启变化，桥按 mtime 自动重读，**不需要重启 DSH**。

---

## 六、自测（不重启 DSH 也能跑）

```powershell
cd <dsh-pet-bridge>
node test/routes.test.mjs    # 配对页 / 鉴权 / 换码 —— 起临时端口，不碰真服务
node test/apply.test.mjs     # 用假 ctx 跑一遍 apply，验证不会把 DSH 弄挂
```

两个都是**纯 Node**，不依赖 DSH、不依赖 electron。装之前先跑一遍，
两边都绿就基本可以放心重启。

---

## 七、常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `/pet-bridge/pair` 打不开 | 桥没加载 / webServer 不可用（headless 模式） | 看日志有没有「webServer 不可用」 |
| 桌宠说「已连上桥」但没反应 | 会话 id 填错 | 用 `/pet-bridge/sessions` 对照 |
| 回复出不来 | `dispatch: false` 或 petUrl 不对 | 检查配置；看 bridge.log |
| 桥在服务器、桌宠在本地 | 令牌文件读不到 | 属正常；写操作走配对码链路 |
| 401 pairing-required | 桌宠没带配对码 | 把配对码重新抄一次 |

---

## 八、可移植性检查表（改代码时对照）

- [ ] 不写死任何绝对路径（`E:\DHS\...` 这类）
- [ ] 不写死任何 IP（`192.168.x.x`）
- [ ] 不假设 `<DSH_HOME>` 就是某个固定位置 —— 用环境变量 + 主目录候选
- [ ] 令牌 / 配对码这类敏感值不写进日志
- [ ] 默认值对所有用户都成立（`127.0.0.1`、空字符串、`true`）

---

*最后更新：2026-11-10*


---

## 装完 QQBot 必做的两项配置（否则会遇到两个"怪毛病"）

官方文档（tencent-connect/dsh-qqbot，配置项表）明写：

| 配置 | 默认 | 说明 |
|---|---|---|
| `sessionIdleTimeout` | `1800000`（30 分钟） | 会话闲置超时(ms)；**`<=0` 表示不回收** |
| `proactiveDelivery.externalTurns` | `c2c` | 非 QQ 输入（如桌面续聊）的回合是否也推送到 QQ |

### 1. 会话"不活跃就消失"

现象：过一阵子再发 QQ，她像不在了；DSH 界面里那个会话也找不到了。
原因：插件默认 30 分钟回收 Agent（并被 GUI 隐藏）。
处理：

```yaml
- id: im-qqbot
  config:
    sessionIdleTimeout: 0     # 永不回收
```

### 2. 桌宠发的话 QQ 收不到 / 或收到两遍

- 想让"从桌宠发起"的回合也出现在 QQ → `proactiveDelivery.externalTurns: all`
- 但**如果 QQ 侧已经有活跃会话记录（record）**，常规出站会发一次、externalTurns 再发一次
  → **同一句出现两遍**
- 所以推荐：**保持 `externalTurns: off`**，靠常规出站；配合 `sessionIdleTimeout: 0`
  让记录一直有效，桌宠和 QQ 都能收到、且只收一次。

### 3. 改完要重启 DSH 才生效

实测：改 `cordis.patch.yml` 后，插件**不一定热重载**（日志里不会出现新的 `bridge loaded`）。
这类配置改动**重启一次 DSH** 最稳。
