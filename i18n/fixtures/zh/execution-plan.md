# 执行计划

## 目标与完成定义

管理员可以一次创建最多 500 个用户，任一用户无效时整个批次回滚。

## 上下文与范围

修改 `internal/users/service.go` 和 `internal/httpapi/users.go`；不修改表结构。

## 执行任务

### 任务 T1：新增批量创建服务方法

- 状态：`pending`
- 依赖：无
- 目标文件：`internal/users/service.go`
- 具体动作：新增 `CreateMany`，逐个校验后在一个事务中插入全部用户。
- 完成证据：单元测试证明无效用户不会改变数据表。

## 验证与验收

现有测试能力：`internal/` 下的 Go 单元测试。

在 `.` 运行：

```bash
go test ./internal/users/...
```

预期观察：全部测试通过。

## 风险、恢复与回滚

改动为新增功能；回退提交即可回滚。
