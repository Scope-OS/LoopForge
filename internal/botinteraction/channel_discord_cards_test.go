package botinteraction

import (
	"agentflow/internal/locale"
	"testing"
)

func TestDiscordCardPayloadAndCustomIDs(t *testing.T) {
	card := &PushCard{
		DraftID:      "dr-42",
		Tag:          "Confirm",
		Title:        "Start Workflow",
		Body:         "Create issue and launch LOOP",
		Rows:         [][2]string{{"Repo", "LoopForge"}, {"LOOP", "Backend"}},
		Required:     "Choose Confirm or Cancel",
		Hint:         "Pick options first",
		DetailsURL:   "https://loopforge.example/#/drafts/dr-42",
		DetailsLabel: "Open web",
		Selects: []*PushCardSelect{
			{
				Key:         DraftActionRepo,
				Placeholder: "Pick repo",
				Initial:     "LoopForge",
				Options: []PushCardOption{
					{Value: "LoopForge", Text: "LoopForge"},
					{Value: "Docs", Text: "Docs"},
				},
			},
		},
		Actions: []PushCardAction{
			{Key: DraftActionConfirm, Text: "Confirm"},
			{Key: DraftActionCancel, Text: "Cancel", Danger: true},
		},
	}

	embeds, components := discordCardPayload(card, locale.English)
	if len(embeds) != 1 {
		t.Fatalf("embeds = %d, want 1", len(embeds))
	}
	if embeds[0]["color"] != 0xF59E0B {
		t.Fatalf("color = %v, want amber 0xF59E0B", embeds[0]["color"])
	}
	if len(components) != 2 {
		t.Fatalf("components rows = %d, want 2 (select + buttons)", len(components))
	}
	for _, row := range components {
		children, _ := row["components"].([]map[string]any)
		for _, ch := range children {
			if cid, ok := ch["custom_id"].(string); ok && len(cid) > 100 {
				t.Fatalf("custom_id exceeds 100 chars: %q", cid)
			}
		}
	}

	act, id, opt, ok := decodeDiscordCustomID("ds|dr-42|draft_repo", []string{"#1"})
	if !ok || act != DraftActionRepo || id != "dr-42" || opt != "#1" {
		t.Fatalf("decode select = %q %q %q %v", act, id, opt, ok)
	}
	act, id, _, ok = decodeDiscordCustomID("n|dlv-9|approve", nil)
	if !ok || act != "approve" || id != "dlv-9" {
		t.Fatalf("decode notify = %q %q %v", act, id, ok)
	}

	card.Done("Confirmed by Bob")
	settledEmbeds, settledComps := discordCardPayload(card, locale.English)
	if settledEmbeds[0]["color"] != 0x22C55E {
		t.Fatalf("settled color = %v, want green", settledEmbeds[0]["color"])
	}
	if len(settledComps) != 1 {
		t.Fatalf("settled components = %+v, want link row only", settledComps)
	}
	rowComps, _ := settledComps[0]["components"].([]map[string]any)
	if len(rowComps) != 1 || rowComps[0]["style"] != 5 {
		t.Fatalf("settled link button = %+v", rowComps)
	}
}
