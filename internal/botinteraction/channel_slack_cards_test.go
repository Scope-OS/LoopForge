package botinteraction

import (
	"agentflow/internal/locale"
	"testing"
)

func TestSlackCardBlocksPendingSelectsAndSettled(t *testing.T) {
	card := &PushCard{
		DraftID:      "dr-1",
		Tag:          "Confirm",
		Title:        "Create Requirement",
		Body:         "Create a requirement in repo-a",
		Rows:         [][2]string{{"Project", "LoopForge"}, {"LOOP", "Bug Fix"}},
		Required:     "Choose confirm",
		Hint:         "Pick options first",
		DetailsURL:   "https://loopforge.example/#/drafts/dr-1",
		DetailsLabel: "Open web",
		Selects: []*PushCardSelect{
			{
				Key:         DraftActionSOP,
				Placeholder: "Select LOOP",
				Initial:     "bugfix",
				Options: []PushCardOption{
					{Value: "bugfix", Text: "Bug Fix"},
					{Value: "feat", Text: "Feature"},
				},
			},
		},
		Actions: []PushCardAction{
			{Key: DraftActionConfirm, Text: "Confirm"},
			{Key: DraftActionCancel, Text: "Cancel", Danger: true},
		},
	}

	blocks := slackCardBlocks(card, locale.English)
	if len(blocks) < 6 {
		t.Fatalf("expected header+section+fields+context+selects+actions, got %d blocks: %+v", len(blocks), blocks)
	}
	if blocks[0]["type"] != "header" {
		t.Fatalf("first block = %+v, want header", blocks[0])
	}

	// Verify static_select and button action_ids decode cleanly.
	var foundSelect, foundBtn, foundLink bool
	for _, b := range blocks {
		if b["type"] != "actions" {
			continue
		}
		els, _ := b["elements"].([]map[string]any)
		for _, el := range els {
			switch el["type"] {
			case "static_select":
				foundSelect = true
				act, id, opt, ok := decodeSlackCardAction(el["action_id"].(string), "", "#1")
				if !ok || act != DraftActionSOP || id != "dr-1" || opt != "#1" {
					t.Fatalf("decode static_select = %q %q %q %v", act, id, opt, ok)
				}
			case "button":
				if el["url"] != nil {
					foundLink = true
					continue
				}
				foundBtn = true
				act, id, opt, ok := decodeSlackCardAction(el["action_id"].(string), el["value"].(string), "")
				if !ok || id != "dr-1" || (act != DraftActionConfirm && act != DraftActionCancel) {
					t.Fatalf("decode button = %q %q %q %v", act, id, opt, ok)
				}
			}
		}
	}
	if !foundSelect || !foundBtn || !foundLink {
		t.Fatalf("missing elements select=%v btn=%v link=%v", foundSelect, foundBtn, foundLink)
	}

	// Settled card removes interactive buttons/selects and keeps link only.
	card.Done("Confirmed by Alice")
	settled := slackCardBlocks(card, locale.English)
	for _, b := range settled {
		if b["type"] == "actions" {
			els, _ := b["elements"].([]map[string]any)
			for _, el := range els {
				if el["url"] == nil {
					t.Fatalf("settled card still has interactive element: %+v", el)
				}
			}
		}
	}

	// Notification & clarify action decoding.
	act, id, _, ok := decodeSlackCardAction("n|deliv-9|approve", "approve", "")
	if !ok || act != "approve" || id != "deliv-9" {
		t.Fatalf("decode notification = %q %q %v", act, id, ok)
	}
	act, id, opt, ok := decodeSlackCardAction("c|clr-2|clarify_yes|opt-a", "opt-a", "")
	if !ok || act != ClarifyActionYes || id != "clr-2" || opt != "opt-a" {
		t.Fatalf("decode clarify = %q %q %q %v", act, id, opt, ok)
	}
	if _, _, _, ok := decodeSlackCardAction("n|deliv-9|bogus", "", ""); ok {
		t.Fatal("accepted bogus notification action")
	}
}
