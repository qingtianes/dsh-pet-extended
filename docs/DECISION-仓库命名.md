# 决策：本地目录名与 GitHub 仓库名分开

> 日期：2026-11-10　状态：**已定**　提出人：主人

---

## 一、结论

```
本地目录     E:\DHS\dafeiyu-pet-047          ← 保持不变
GitHub 仓库  qingtianes/dsh-pet-extended     ← 名字
桥插件仓库   qingtianes/dsh-pet-bridge
```

**目录名里的 `047` 是有用的**：它标的是「这套补丁对应的上游 dsh-pet 版本 = 0.4.7」。
以后上游出 0.5.x，会并存一个 `dafeiyu-pet-050` 之类的目录，一眼就能分清谁对应谁。

**仓库名里不该有版本号**：`dafeiyu-pet-047` 当仓库名会被误读成"原版 0.4.7 的下载地址"，
而不是"一份加强补丁"。版本号应该放 git tag / release。

## 二、为什么本地目录不改

改目录会牵连一大片，收益却只是"看着整齐"：

- 补丁生成脚本 `tools/gen-patches.mjs`、自检脚本 `tools/selftest-features.mjs` 里的绝对路径
- `test-home`（`DSH_HOME`）与其中 `bridge.json` / `standalone-runtime.json`
- DSH 插件配置里那条 `petTokenFile: E:/DHS/dafeiyu-pet-047/test-home/dsh-pet/standalone-runtime.json`
- 桌面快捷方式、托盘、以及会话中所有已验证过的命令

原始意图（"以后好识别兼容的什么版本"）本身是对的 —— 那就让**目录**承担这个职责，
**仓库**承担对外命名的职责。两者不必一致。

## 三、改名怎么做的（可复现）

```bash
gh repo rename dsh-pet-extended --repo qingtianes/dafeiyu-pet-047 --yes
git remote set-url origin https://github.com/qingtianes/dsh-pet-extended.git
git push origin master
```

GitHub 会为旧名保留重定向，已有的 clone 不会断。
