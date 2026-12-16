---
name: pet-takeover
description: >-
  接手桌宠加强补丁（dsh-pet-extended）项目的第一步：只读摸底，分析 20 个补丁迁移到上游 dsh-pet 0.4.14 的可行性，然后停下等主人决定。
  主人输入 /pet-takeover，或说「接手」「开始接手」时使用。日常改补丁、调动作不要用它。
---

# 桌宠补丁接手：第一步（只读）

这一步只摸清情况、写一份迁移分析，然后停下来。**不改代码。**

## 步骤

1. 按顺序读：
   - `docs/HANDOFF_ANTIGRAVITY_2026-12-16.md`（全文，第 4 节的协作规矩要格外记住）
   - `README.md`
   - `docs/HANDBOOK.md`（全文）
   - `docs/GAP-加强版差距清单.md` 第五节
   - `docs/REVIEW-2026-11-22-fable5.2.md`
2. 跑迁移检查：
   ```
   pwsh -File tools\check-upstream-rebase.ps1 -NewVersion 0.4.14 -Keep
   ```
   这一步会联网下载两份上游包，在 `%TEMP%\dsh-pet-rebase-0.4.14` 里占约 700 MB，要跑几分钟。三方合并后的树会保留在那里，方便你看冲突。
3. 新建一份 `docs/REBASE-0.4.14-分析.md`，内容包括：
   - 开头用自己的话复述四件事：补丁结构、两步构建、三层结构、`/position` 的像素换算；
   - 20 个补丁逐个判断：「上游已修可删 / 原样还需要 / 需要改写」，每条附证据（0.4.14 里的文件和行号）；
   - 单独一节：0013 里主人肉眼校准的动作参数（HANDBOOK 第 12 节）在 0.4.14 上会落到哪里，有哪些冲突；
   - 单独一节：上游新增的内置语音（`src/host/voice/builtin-*.ts`、`speech-types.ts`）和我们 0005–0007 的关系；
   - 最后给主人两个选项：「留在 0.4.7」和「搬到 0.4.14」，各自写清工作量和风险。
4. 分析写完后，删掉 `%TEMP%\dsh-pet-rebase-0.4.14`，删之前先确认路径没错。

## 这一步的边界

- 只允许新建上面那**一个**文件。
- 不动 `upstream/`、`patches/`，不跑 `gen-patches.mjs`，不改 `VERSION.txt`。
- 不启动或重启桌宠，也不碰 `E:\DHS\dsh-pet-bridge`。
- 不 commit、不 push。

## 做完以后

用中文向主人汇报下面三件事，然后**停下等主人回复**，不要接着往下做：

1. 你理解的项目现状（5 行以内）；
2. 迁移分析的结论；
3. 需要主人拍板的问题。
