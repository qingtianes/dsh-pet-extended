# Agent Instructions — dsh-pet-extended

开工前按顺序读：

1. `docs/HANDOFF_REVIEW_2026-12-16.md`：0.4.14 搬迁版审查结果、当前现状与待办（协作规矩见 `docs/HANDOFF_ANTIGRAVITY_2026-12-16.md` 第 4 节）
2. `docs/HANDBOOK.md`：技术操作手册（三层结构、两步构建、像素换算、补丁工作流、已知的坑）

最要紧的五条（细节见 `docs/HANDOFF_ANTIGRAVITY_2026-12-16.md` 第 4 节）：

- 主人说停就立刻停，只报告当前状态。
- 一次只改主人点名的那一处，不顺手改共用的代码。
- 动作参数是主人肉眼校准的，禁止用帧差法、公式或自动微调去「优化」。
- 验收标准是主人眼睛看见了，不是 `playback=ended`。
- 不对任何盘根或 `E:\dsh-home` 做 ACL 或属主改动。

改 `upstream/` 后要跑 `node tools/gen-patches.mjs`，整树自检必须全绿。上游出新版时，用 `tools/check-upstream-rebase.ps1` 检查补丁能不能打上。
