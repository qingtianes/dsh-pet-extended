# 事实校准：小鱼在哪、我们做的是什么（2026-11-11 04:55）

> 起因：2026-11-11 我把"本机沙盒"当成了真目标，绑错了会话还据此下结论。
> 这份文件是**取证结果**，不是推测。以后每次涉及"连哪个 DSH"先看这里。

---

## 一、DSH 实例（几个、各自是谁）

| 在哪 | 端口 | profile | 状态 |
|---|---|---|---|
| **本机（这台 PC）** | 12207 | `desktop` | 运行中（Electron 桌面版） |
| **NAS 192.168.1.9** | 3080 | `web` | 运行中 |

- 本机 `3080` **不是 DSH**（是 `svchost`）—— 曾误判。
- `E:\dsh-home\profiles\_backup-*` 那一堆是备份，不是实例。

```bash
# 取证命令
Get-NetTCPConnection -State Listen | ? LocalPort -in 3080,12207
ls E:\dsh-home\profiles
ssh -p 922 -i C:\Users\38947\.ssh\dsh_pc_to_nas qingtianes@192.168.1.9 \
  'ls /vol2/1000/dsh-home/profiles/'      # → acp / web / node_modules
```

## 二、QQBot 通道（几个、绑哪个实例）

| appId | 在哪 | cwd | 会话 |
|---|---|---|---|
| **1906080688** | **NAS / profiles/web** | `/vol2/1000/dsh-home/QQ大肥鱼` | **bbcb1dcc** ← 小鱼 |
| 1906177419 | 本机 / profiles/desktop | `C:\Users\38947\.dsh-qqbot\workspace` | 63279cec ← 不是她 |

**两个不同 appId、两个不同 bot。** 2026-11-11 全天我用的都是后者。

## 三、小鱼的会话

```
session id : bbcb1dcc-5766-4c67-9d1b-c0421f8e32e7
工作区     : /vol2/1000/dsh-home/QQ大肥鱼
会话目录   : /vol2/1000/dsh-home/sessions/--vol2-1000-dsh-home-QQ~5927~80A5~9C7C--/
             （QQ~5927~80A5~9C7C = QQ大肥鱼，U+5927 大 / U+80A5 肥 / U+9C7C 鱼）
所在实例   : NAS 192.168.1.9:3080 · profile web
绑她的 QQ  : appId 1906080688（NAS 上那个）
```

**失去这个会话会怎样**（`DECISION-绑定会话.md` 的原话）：

> 大部分养鱼插件都是从 QQBOT 或者别的对话通道开始的，这类 BOT 绝大多数
> **都是在单一会话里进行**的，**上下文就是记忆**，通过各种工具和插件实现多种功能。

所以：**换会话 = 换一条鱼**。她的记忆、人格、绑在会话上的插件状态全在那一份上下文里。
不能靠"注入最近 N 轮历史"糊弄 —— 那只是复制品。

**这个会话绑的 QQBot 和其他端一样吗**：不一样。
QQ 端走的是 NAS 的 1906080688；NAS 的 DSH 界面也在这个实例上；
**只有桌面桌宠是外挂**，靠桥接进去。本机 1906177419 是另一个 bot，与小鱼无关。

## 四、第一版加强版桌宠在哪

| 资产 | 路径 |
|---|---|
| 源码 | `E:\DHS\dafeiyu-pet-app`（**没有 node_modules**，源码直接跑不起来） |
| 打包版 | `E:\DHS\dafeiyu-pet-app\dist\DafeiyuPet\DafeiyuPet.exe`（215MB，靠这个运行） |
| 用户数据 | `C:\Users\38947\AppData\Local\dafeiyu-pet-app`（`tts\` 40 个 mp3、`logs\`） |
| 它的桥 | `chat.bridgeUrl = http://192.168.1.9:3080/pet-bridge/chat` ← **连 NAS，所以三端同步** |

## 五、我们现在做的桌宠是什么

| 项 | 值 |
|---|---|
| 是什么 | 打补丁的 `dsh-pet 0.4.7`，**独立模式** |
| 代码 | `E:\DHS\dafeiyu-pet-047\upstream` |
| 运行 | `node lib/standalone.js --port 18755`，`DSH_HOME=E:\DHS\dafeiyu-pet-047\test-home` |
| 桥 | 本机 `http://127.0.0.1:12207/pet-bridge`（本机 desktop DSH 里的插件） |
| 绑的会话 | **63279cec（本机 1906177419 那个 bot）** |
| 是不是小鱼 | **不是。** 这是沙盒：为了不改 NAS 而搭的本机测试环境 |

沙盒本身有价值（开发调试不用碰 NAS），**错在我把它当成了真目标**。

## 六、旧桌宠完整性（证实）

```
今天（11-11）被修改的文件数：0
config.json          11-09 01:43   ✓ 在
entry.js / server / tts / asr   11-10 12:22   ✓ 在
dist\DafeiyuPet\DafeiyuPet.exe  215MB         ✓ 在
用户数据 tts\ 40 个 mp3 + logs\               ✓ 在
```

**旧桌宠没有被新桌宠覆盖或破坏。** 两个项目目录完全分开：
`E:\DHS\dafeiyu-pet-app`（旧）与 `E:\DHS\dafeiyu-pet-047`（新）。
