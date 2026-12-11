# 技术方案

## 背景与目标

当前由 `internal/users/service.go` 中的 `UserService.Create` 逐个创建用户。

## 证据与约束

数据库支持事务；请求体限制为 1 MB。

## 方案

FIXTURE-APPROACH：用一个数据库事务包裹整个批次，并对每个用户调用现有校验。

## 影响范围

`internal/users/service.go`、`internal/httpapi/users.go` 及其测试。

## 风险与对策

批次较大时事务持有时间更长；500 个用户的上限限制了影响。

## 回滚方案

回退提交即可；接口为新增，不涉及数据迁移。

## 验证策略

服务层单元测试和接口 HTTP 测试。
