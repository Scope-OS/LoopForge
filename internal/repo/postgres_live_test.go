package repo

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"agentflow/internal/domain"
)

func TestPostgresStoreRoundTripAndQueries(t *testing.T) {
	dsn := os.Getenv("AGENTFLOW_TEST_POSTGRES_DSN")
	if dsn == "" {
		t.Skip("AGENTFLOW_TEST_POSTGRES_DSN is not set")
	}
	s, err := Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()

	if driver := s.StorageInfo()["driver"]; driver != "postgres" {
		t.Fatalf("expected postgres driver, got %v", driver)
	}

	now := time.Now().UTC().Truncate(time.Millisecond)
	suffix := now.UnixNano()
	login := fmt.Sprintf("pguser-%d", suffix)
	ruleID := fmt.Sprintf("pg-rule-%d", suffix)
	wfID := fmt.Sprintf("pg-wf-%d", suffix)
	projectID := fmt.Sprintf("pg-proj-%d", suffix)
	runID := fmt.Sprintf("pg-run-%d", suffix)
	sessionID := fmt.Sprintf("pg-sess-%d", suffix)
	genID := fmt.Sprintf("pg-gen-%d", suffix)
	notifID := fmt.Sprintf("pg-notif-%d", suffix)

	var userID int64
	t.Cleanup(func() {
		_ = s.DB.Exec(`DELETE FROM notification_deliveries WHERE id = ?`, notifID)
		_ = s.DB.Exec(`DELETE FROM assistant_activity_chunks WHERE session_id = ?`, sessionID)
		_ = s.DB.Exec(`DELETE FROM assistant_diagnostics WHERE session_id = ?`, sessionID)
		_ = s.DB.Exec(`DELETE FROM assistant_generations WHERE session_id = ?`, sessionID)
		_ = s.DB.Exec(`DELETE FROM assistant_sessions WHERE id = ?`, sessionID)
		_ = s.DB.Exec(`DELETE FROM run_artifacts WHERE run_id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM run_logs WHERE run_id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM run_telemetry WHERE run_id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM run_events WHERE run_id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM run_nodes WHERE run_id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM runs WHERE id = ?`, runID)
		_ = s.DB.Exec(`DELETE FROM project_members WHERE project_id = ?`, projectID)
		_ = s.DB.Exec(`DELETE FROM projects WHERE id = ?`, projectID)
		_ = s.DB.Exec(`DELETE FROM workflows WHERE id = ?`, wfID)
		_ = s.DB.Exec(`DELETE FROM rules WHERE id = ?`, ruleID)
		if userID > 0 {
			_ = s.DB.Exec(`DELETE FROM local_accounts WHERE user_id = ?`, userID)
			_ = s.DB.Exec(`DELETE FROM users WHERE id = ?`, userID)
		}
	})

	// 1. Users + local password + case-insensitive lookup
	if err := s.PutUser(domain.User{
		LoginName:    login,
		ChineseName:  "Postgres Tester",
		PlatformRole: "admin",
	}); err != nil {
		t.Fatalf("PutUser: %v", err)
	}
	u, ok := s.UserByLoginName(strings.ToUpper(login))
	if !ok || u.ID <= 0 {
		t.Fatalf("UserByLoginName failed: ok=%v u=%+v", ok, u)
	}
	userID = u.ID
	if err := s.SetLocalPassword(userID, "test-pass-123"); err != nil {
		t.Fatalf("SetLocalPassword: %v", err)
	}

	// 2. Catalog (Rule, Workflow, Project)
	if err := s.PutRule(domain.RuleDefinition{ID: ruleID, Name: "pg-rule", Content: "rule content"}); err != nil {
		t.Fatalf("PutRule: %v", err)
	}
	wf := domain.WorkflowDefinition{
		ID:                wfID,
		Name:              "pg-workflow",
		ProjectID:         projectID,
		Status:            "published",
		Version:           1,
		Revision:          1,
		PublishedRevision: 1,
		CollaborationMode: "pipeline",
		SandboxSnapshot:   &domain.RunnerSandboxSpec{Profile: domain.SandboxProfile{ID: "sb-1", Name: "sb"}, Dockerfile: &domain.DockerfileDefinition{Content: "FROM alpine:3.20"}},
	}
	if err := s.PutWorkflow(wf); err != nil {
		t.Fatalf("PutWorkflow: %v", err)
	}
	if err := s.PutProject(domain.Project{
		ID:      projectID,
		Key:     fmt.Sprintf("PG%d", suffix%10000),
		Name:    "PG Project",
		OwnerID: userID,
		Members: []domain.ProjectMember{{UserID: userID, Role: "maintainer"}},
	}); err != nil {
		t.Fatalf("PutProject: %v", err)
	}

	// 3. Runs, RunSummaries, RunView (including OutputTail on failed node), Logs/Telemetry/Analytics
	longOutput := strings.Repeat("A", domain.RunOutputPreviewChars+50) + "TAIL_MARKER_XYZ"
	run := domain.Run{
		ID:               runID,
		WorkflowID:       wfID,
		Status:           "failed",
		WorkflowSnapshot: wf,
		ExecutionContext: domain.TelemetryContext{ProjectID: projectID, ResponsibleUserID: userID},
		WorkspaceHost:    "test-host",
		WorkspaceRoot:    "/tmp/ws",
		Nodes: map[string]*domain.NodeRun{
			"node-1": {
				NodeID: "node-1",
				Status: "failed",
				Output: longOutput,
				Error:  "node failed error message",
			},
		},
		Telemetry: []domain.TelemetryEvent{
			{
				ID:        "tel-1",
				RunID:     runID,
				NodeID:    "node-1",
				Sequence:  1,
				Timestamp: now,
				Category:  "tool",
				Name:      "tool.call",
				Phase:     "finish",
				Source:    domain.TelemetrySource{Adapter: "live-pg"},
				Attributes: map[string]any{
					"tool": map[string]any{"success": true},
				},
			},
		},
		TelemetrySequence: 1,
		Logs: []domain.LogRecord{
			{
				ID:        "log-1",
				Sequence:  1,
				Timestamp: now,
				Level:     "warn",
				Stream:    "stdout",
				Body:      "warn log line",
				Context:   domain.TelemetryContext{NodeID: "node-1"},
			},
		},
		LogSequence: 1,
		Artifacts: []domain.Artifact{
			{ID: "art-1", RunID: runID, NodeID: "node-1", Name: "report", Path: "report.md", Content: "ok"},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.PutRun(run); err != nil {
		t.Fatalf("PutRun: %v", err)
	}
	if gotProj, err := s.RunWorkflowProjectID(runID); err != nil || gotProj != projectID {
		t.Fatalf("RunWorkflowProjectID=%q err=%v want %q", gotProj, err, projectID)
	}
	if statuses := s.RunStatuses(); statuses[runID] != "failed" {
		t.Fatalf("RunStatuses[%q]=%q", runID, statuses[runID])
	}
	if runs := s.Runs(); len(runs) == 0 {
		t.Fatalf("Runs returned empty")
	}
	summaries, err := s.RunSummaries()
	if err != nil {
		t.Fatalf("RunSummaries: %v", err)
	}
	var foundSummary bool
	for _, sm := range summaries {
		if sm.ID == runID {
			foundSummary = true
			if sm.Nodes["node-1"] == nil || sm.Nodes["node-1"].Status != "failed" {
				t.Fatalf("RunSummaries missing node status: %+v", sm)
			}
		}
	}
	if !foundSummary {
		t.Fatalf("RunSummaries missing %s", runID)
	}
	view, ok := s.RunView(runID)
	if !ok {
		t.Fatalf("RunView missing %s", runID)
	}
	if !strings.Contains(view.Nodes["node-1"].OutputTail, "TAIL_MARKER_XYZ") {
		t.Fatalf("RunView OutputTail missing marker: %q", view.Nodes["node-1"].OutputTail)
	}
	if dockerfiles, err := s.LiveSandboxDockerfiles(); err != nil || len(dockerfiles) == 0 {
		t.Fatalf("LiveSandboxDockerfiles: len=%d err=%v", len(dockerfiles), err)
	}
	if !s.TelemetryEventExists(runID, "tel-1") {
		t.Fatalf("TelemetryEventExists returned false")
	}
	if logPage, err := s.QueryRunLogs(runID, "node-1", 0, 0, true, false, 10); err != nil || len(logPage.Logs) != 1 {
		t.Fatalf("QueryRunLogs: len=%d err=%v", len(logPage.Logs), err)
	}
	if telPage, err := s.QueryRunTelemetry(runID, "node-1", "live-pg", 0, 0, true, false, 10); err != nil || len(telPage.Events) != 1 {
		t.Fatalf("QueryRunTelemetry: len=%d err=%v", len(telPage.Events), err)
	}
	analytics := s.Analytics(domain.AnalyticsFilter{WorkflowID: wfID})
	if analytics.Coverage.AdapterEvents["live-pg"] != 1 || analytics.Coverage.LogLevels["warn"] != 1 {
		t.Fatalf("Analytics coverage mismatch: %+v", analytics.Coverage)
	}

	// 4. Assistant session, activity chunks, generations, search
	longActivity := make([]domain.AssistantActivityEvent, 0, 400)
	for i := 0; i < 400; i++ {
		longActivity = append(longActivity, domain.AssistantActivityEvent{
			Kind:   "tool",
			ID:     fmt.Sprintf("evt-%d", i),
			Tool:   "read",
			Detail: strings.Repeat("x", 400),
		})
	}
	sess := domain.AssistantSession{
		ID:        sessionID,
		UserID:    userID,
		ProjectID: projectID,
		Title:     "PG Chat",
		Messages: []domain.AssistantMessage{
			{Role: "user", Content: "needle-postgres-query", AuthorID: userID, AuthorName: "PG"},
			{Role: "assistant", Content: "reply", Activity: longActivity, Usage: &domain.TokenUsage{InputTokens: 10, OutputTokens: 20}},
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.PutAssistantSession(userID, sess); err != nil {
		t.Fatalf("PutAssistantSession: %v", err)
	}
	if list := s.ListAssistantSessions(userID); len(list) == 0 {
		t.Fatalf("ListAssistantSessions empty")
	}
	if meta, ok := s.AssistantSessionMetadata(sessionID); !ok || len(meta.Messages) != 0 {
		t.Fatalf("AssistantSessionMetadata unexpected: ok=%v msgs=%d", ok, len(meta.Messages))
	}
	if err := s.SetAssistantSessionTitle(userID, sessionID, projectID, "PG Chat Renamed"); err != nil {
		t.Fatalf("SetAssistantSessionTitle: %v", err)
	}
	if counts := s.AssistantSessionMessageCounts([]string{sessionID}); counts[sessionID] != 2 {
		t.Fatalf("AssistantSessionMessageCounts=%v want 2", counts[sessionID])
	}
	if matches, err := s.MatchAssistantMessages(context.Background(), []domain.AssistantSession{sess}, "needle-postgres"); err != nil || !matches[sessionID] {
		t.Fatalf("MatchAssistantMessages=%v err=%v", matches, err)
	}
	if msg, ok := s.AssistantActivityMessage(userID, sessionID, 1); !ok || msg.ActivityRef == "" {
		t.Fatalf("AssistantActivityMessage unexpected: ok=%v ref=%q", ok, msg.ActivityRef)
	} else if page, err := s.AssistantActivityPage(sessionID, msg.ActivityRef, 0, ""); err != nil || len(page.Events) == 0 {
		t.Fatalf("AssistantActivityPage: len=%d err=%v", len(page.Events), err)
	}
	if err := s.BeginAssistantGeneration(domain.AssistantGeneration{
		ID:        genID,
		SessionID: sessionID,
		UserID:    userID,
		ProjectID: projectID,
		Status:    "running",
		StartedAt: now,
	}); err != nil {
		t.Fatalf("BeginAssistantGeneration: %v", err)
	}
	if err := s.CheckpointAssistantGeneration(domain.AssistantGeneration{
		ID:        genID,
		SessionID: sessionID,
		UserID:    userID,
		ProjectID: projectID,
		Status:    "completed",
		StartedAt: now,
	}); err != nil {
		t.Fatalf("CheckpointAssistantGeneration: %v", err)
	}
	if gen, _, ok := s.CompletedAssistantGeneration(userID, sessionID, genID); !ok || gen.Status != "completed" {
		t.Fatalf("CompletedAssistantGeneration: ok=%v status=%q", ok, gen.Status)
	}

	// 5. Advisory integration lock, dbNowUS, notifications, SOP detections
	unlock, err := s.LockIntegration(context.Background(), fmt.Sprintf("repo-%d", suffix), 2*time.Second)
	if err != nil {
		t.Fatalf("LockIntegration: %v", err)
	}
	unlock()

	if us, err := s.dbNowUS(s.DB); err != nil || us <= 0 {
		t.Fatalf("dbNowUS=%d err=%v", us, err)
	}

	if err := s.CreateNotificationDelivery(domain.NotificationDelivery{
		ID:            notifID,
		ProjectID:     projectID,
		BotID:         "bot-1",
		EventType:     "run.succeeded",
		TargetName:    "target",
		Status:        "pending",
		NextAttemptAt: now.Add(-time.Second),
		CreatedAt:     now,
	}); err != nil {
		t.Fatalf("CreateNotificationDelivery: %v", err)
	}
	if claimed, err := s.ClaimNotification(now, "claim-tok"); err != nil || claimed == nil || claimed.ID != notifID {
		t.Fatalf("ClaimNotification=%+v err=%v", claimed, err)
	}

	if pending, err := s.PendingSOPDetectionsForWorkflows(projectID, []string{wfID}, now.Add(-time.Hour), now.Add(-time.Minute), 10); err != nil || len(pending) != 1 || pending[0] != runID {
		t.Fatalf("PendingSOPDetectionsForWorkflows=%v err=%v", pending, err)
	}
	if _, err := s.SOPDetectionProjects(); err != nil {
		t.Fatalf("SOPDetectionProjects: %v", err)
	}
}
