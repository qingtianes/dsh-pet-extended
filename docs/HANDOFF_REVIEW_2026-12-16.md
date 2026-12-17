# 交接：0.4.14 搬迁版审查结果与待办（2026-12-16 晚）

> 审查对象：`6d9d039 feat: 适配上游 dsh-pet@0.4.14`（Antigravity 做的搬迁）。
> 审查方式：只读。没改代码，没碰正在运行的桌宠，构建和测试都在临时目录里跑。
> 本文件**取代** `docs/HANDOFF_ANTIGRAVITY_2026-12-16.md` 里「现状」和「待拍板」两节（那份写的还是 0.4.7，已经过时）。协作规矩照旧以那份第 4 节为准。

---

## 一、给主人看的（三句话）

1. **搬迁本身是好的**：补丁能打上、能构建、能跑，主人肉眼校准过的走/跑参数原样带过去了。
2. **还差收尾**：有 11 个自动测试因为补丁变红，文档还写着旧版本。这两件不改运行逻辑，下一个代理可以直接做。
3. **有一处要主人拍板**：桌宠现在对局域网开放，局域网里别的设备**不用密码就能读到桌宠的整份设置**。现在里面没有密钥，所以暂时没泄漏；但以后填了「长期记忆（PowerContext）」的令牌，就会被读到。怎么改见第四节，选 A 或 B。

另有一处小事要主人点头：第五节「走路代码有一行不是原样搬的」，建议保留。

---

## 二、已经核实没问题的（不用再查）

| 项目 | 结果 |
|---|---|
| 补丁与开发树一致 | 19 个补丁重新生成后与仓库里提交的逐字节相同；`node tools/gen-patches.mjs` 整树自检全绿（src 759 / runtime 39 / scripts 2 / 顶层 3 个配置，差异 0） |
| 构建 | 临时目录里 `npx tsdown`（5 个入口）+ `node scripts/build-desktop-core.mjs` 都通过；产出的 `shared-core.js` 与补丁 0021 完全相同 |
| 类型检查 | `npx tsc --noEmit` 只有 1 个错，在上游自己的 `src/host/voice/builtin-deepseek-asr.ts(36,37)`；纯净 0.4.14 同样报，不是我们的 |
| 0013 动作参数 | `motion.js` 中补丁新增的 264 行，与旧 0.4.7 版只差 1 行（见第五节）；`CROSS_POOL_WINDOW` / `CROSS_POOL_TIMING` 的数字、竖直分支的 `cutAtEnd` 都原样 |
| 回退 | tag `v0.4.7`（= `b351d61`）在；旧目录 `E:\DHS\dafeiyu-pet-047` 是 0.4.7 |

当前 git 状态：`master` = `origin/master` = `6d9d039`；分支 `rebase/0.4.14` 指向同一提交。现网桌宠进程跑的是 `F:\dsh-pet-extended\upstream`（0.4.14），端口 18755。

---

## 三、待办（按顺序做，每项做完单独汇报）

### T1　修好补丁弄红的 11 个测试（不改运行逻辑，可直接做）

**怎么跑测试**：tarball 里没有 `scripts/test-register.mjs`，直接用 Node 24 自带的类型剥离跑：

```powershell
cd F:\dsh-pet-extended\upstream
$files = Get-ChildItem src -Recurse -Filter *.test.ts | ForEach-Object FullName
node --test @files
```

**基线**：纯净 0.4.14 本身就有 3 个失败（`src/host/dpi-linearization.test.ts` 1 个、`src/host/host-liveness.test.ts` 2 个），原因是 tarball 缺 `scripts/prepack-check.js` 和 `scripts/start-desktop.mjs`。**这 3 个不用管。**

**补丁新增的 11 个失败与修法**：

| 测试文件 | 失败数 | 原因 | 修法 | 归入补丁 |
|---|---|---|---|---|
| `src/host/config-concurrency.test.ts` | 7 | 0004 的 `http-tts-impl.ts` 里有 `await import('ws')`，测试用 rolldown 打包 `host/index.ts` 时会多出一个分块，而 `output.file` 只能出单文件；测试的 external 列表（第 52 行）没有 `'ws'` | 在第 52 行数组里加 `'ws'`。**已在临时副本实测：加上后 7/7 通过** | 0004 |
| `src/client/settings/global-card.test.ts` | 2 | 开关从 7 个变 8 个（新增 `alwaysShowChatBox`），测试仍断言 7 个 | 断言里补上 `alwaysShowChatBox` | 0016 |
| `src/client/settings/config/http.test.ts` | 1 | `buildSaveBody` 键名清单多了 `alwaysShowChatBox` | 断言里补上 | 0016 |
| `src/host/storage-paths.test.ts` | 1 | 存储条目多了 `shotCache`（0014） | 断言末尾补 `'shotCache'` | 0014 |

这 4 个测试文件目前不属于任何补丁（一个文件只能进一个补丁，这里不冲突）。改完后要在 `tools/gen-patches.mjs` 对应补丁的 `files` 里加上这些路径。

**验收**：
- `node tools/gen-patches.mjs` 自检全绿；
- 全量测试只剩上面基线的 3 个失败。

### T2　同步文档和补丁头（不改运行逻辑，可直接做）

| 位置 | 问题 | 改成 |
|---|---|---|
| `AGENTS.md` | 让人先读 `HANDOFF_ANTIGRAVITY_2026-12-16.md`（已过时） | 先读本文件，再读 HANDBOOK |
| `docs/HANDOFF_ANTIGRAVITY_2026-12-16.md` 第 12–14 行、第 35–61 行 | 还写「打到纯净 0.4.7、共 20 个补丁、拍板前不动 upstream/」 | 文件顶部加一行「已被 HANDOFF_REVIEW_2026-12-16.md 取代，现状以新文件为准」，正文不必重写 |
| `docs/HANDBOOK.md` 第 13–14 行 | 写 0.4.7、20 个补丁 | 0.4.14、19 个补丁，纯净源码在 `_work/pristine-0.4.14` |
| `tools/gen-patches.mjs` 第 400–404 行（0013 补丁头） | 写的是旧参数「起势 0.5s、150px/s、螃蟹 2s/2s/6s、原地左转奔跑 1.75/4.8/3.45」，与代码里主人校准的数字**矛盾**，以后有人照着改就会把校准弄坏 | 删掉这几行数字，改成一句「参数以 `runtime/electron-helper/sprite/motion.js` 和 HANDBOOK 第 12 节为准，补丁头不抄数字」。**只改注释，代码里的数字一个都不许动** |
| `tools/gen-patches.mjs` 0005 补丁头 | 提到补丁里根本没有的 `voice-tts.ts` | 按实际 3 个文件写 |
| `tools/gen-patches.mjs` 0016 补丁头 | 还写「hear.ts 加 viaBridge」「0002 bridge-client 加 hearViaBridge」，0.4.14 已改成多槽注册（`bridge-stt.ts`），不再这么做 | 改成现在的做法 |

**验收**：重新生成补丁后，`git diff patches/` 里**只有补丁头注释行**变化，补丁正文一行不变；自检全绿。

### T3　局域网免密读设置（⏸ 等主人选 A 或 B，选之前不要动）

**事实（2026-12-16 实测）**：
- `tools/start-pet.ps1` 第 6 行设了 `DSH_PET_HOST=0.0.0.0`，桌宠对局域网开放。
- `src/standalone/request-security.ts` 第 36 行是**黑名单**：`/dsh-pet-<n>/` 下的 GET 请求，除 `whisper|chat|cursor|state|pose|notes|todos|attachment|menu/events|config/meta` 外都不要令牌。
- 从 `192.168.1.21:18755` 不带令牌请求：`GET /dsh-pet-7340/config` 返回 200，内容是整份配置（252 个字段，含人设提示词和 `main.memory.powercontext.token`，这个令牌目前为空）。`memory/providers`、`voice/voices` 也返回 200。
- 0.4.7 时就是这样（当时黑名单更短），不是这次搬迁引入的；但 0.4.14 往配置里加了令牌字段，后果变重。

**两个选项**：

| | 做法 | 代价 | 回退 |
|---|---|---|---|
| **A（更稳）** | 请求不是来自本机回环（127.0.0.1）时，除 `/health` 外一律要令牌 | 必须先确认桥插件 `E:\DHS\dsh-pet-bridge` 访问桌宠时都带了 `x-dsh-pet-token`；若有不带的，要改桥，**改桥先问主人**。改完要实测桥推气泡、pet_hug、截图 | 还原 `request-security.ts` 一个文件，重新生成补丁 |
| **B（最小）** | 黑名单里加 `config` | 改一个词；以后上游再加新的 GET 接口，可能又漏 | 同上 |

两种都要先查桥有没有不带令牌读 `/config`，再改。

### T4　主人亲眼验收（代理不能代替）

以下没有任何人在 0.4.14 上实机验过，验收标准是主人眼睛看见：

- 8 方向正方形走/跑（`node tools\test-square-8dir.mjs`，先把桌宠挪到主屏中央）
- `toward` 原地踏步（noMove）
- 百炼克隆音色出声、桥接语音识别
- 常驻对话框：发图 / 截图 / 按住说话
- 右键「对话」回车后输入框立刻消失
- 长回复气泡不出框、三连戳、`pet_hug`、桥断开后自动重连

### T5　小问题（主人不点名就不做）

- 配了 `voice.json`（如百炼）后，设置页上游的音色下拉会被**静默覆盖**：选 Edge 也念百炼（`src/host/index.ts` 的 voice 段，约 237 行起）。代码注释说是有意的，但界面上看不出来。
- `src/host/bridge-client.ts` 第 95 行的 `hearViaBridge` 已无人调用（死代码）。删代码要先问主人。
- `src/host/routes/chat.ts` 的 `admitImage`（约 150 行）不管走不走桥，都先把图片转一遍 base64。
- 现网 `upstream/lib/app.js`、`lib/chat-panel.js` 和临时目录重建的结果大小不同（差约 12KB / 0.5KB），`index.js`、`standalone.js`、`client.js` 相同。原因没查。

---

## 四、需要主人拍板的事（汇总）

1. **T3 选 A 还是 B。**
2. **第五节那一行：保留还是改回旧写法**（建议保留）。
3. 验收通过后，回退版本只留 1 个：现在有 tag `v0.4.7`、`E:\DHS\dafeiyu-pet-047`、`upstream-0.4.7.bak`、`_src-backup-before-restore` 四份。按规矩等主人亲口确认新版能用后再删，**删哪几个由主人定**。

---

## 五、走路代码里唯一不是原样搬的一行

`runtime/electron-helper/sprite/motion.js` 第 66 行：

```js
// 旧（0.4.7）：
this.moveToCenter(pm.targetRatio, pm.targetYRatio, 'line', 900);
// 新（0.4.14）：
this.moveToCenter(pm.targetRatio, targetYRatio, 'line', 900);
```

- 只在「动画素材的元数据 3 秒都没加载出来」时才会走到这一行（兜底路径），正常走/跑不经过它。
- 旧写法横向移动时会传 `undefined` 当 Y 坐标；新写法用同一函数第 49 行已经算好的值（缺省取起点 Y），是修 bug。
- 不涉及任何校准数字（起势、窗口、收势、速度都没变）。
- 交接规矩要求 `motion.js` 原样照搬，所以列出来请主人确认。**建议保留新写法。**

---

## 六、做事时别忘

- 一次只做一项，做完汇报再做下一项；主人说停就停。
- 改了 `upstream/` 一定要跑 `node tools/gen-patches.mjs`，自检必须全绿。
- 改了 `src/shared/` 要重跑两步构建，`shared-core.js` 才会更新（HANDBOOK 第 2 节）。
- 桥插件、动作参数、任何 ACL 都不许擅自动。
