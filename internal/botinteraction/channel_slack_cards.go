package botinteraction

import (
	"agentflow/internal/locale"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

func slackCardFallbackText(card *PushCard, lang locale.Language) string {
	if card == nil {
		return ""
	}
	var parts []string
	if card.Tag != "" && card.Title != "" {
		parts = append(parts, fmt.Sprintf("[%s] %s", card.Tag, card.Title))
	} else if card.Title != "" {
		parts = append(parts, card.Title)
	}
	if strings.TrimSpace(card.Body) != "" {
		parts = append(parts, strings.TrimSpace(card.Body))
	}
	if strings.TrimSpace(card.Reason) != "" {
		parts = append(parts, strings.TrimSpace(card.Reason))
	}
	if strings.TrimSpace(card.Status) != "" {
		parts = append(parts, "✅ "+card.Status)
	}
	if len(parts) == 0 {
		return lang.Text("平台通知", "LoopForge notification")
	}
	return truncateUTF8(strings.Join(parts, "\n"), 3000)
}

func slackCardBlocks(card *PushCard, lang locale.Language) []map[string]any {
	if card == nil {
		return nil
	}
	var blocks []map[string]any
	headerTitle := strings.TrimSpace(card.Title)
	if card.Tag != "" && headerTitle != "" {
		headerTitle = "[" + card.Tag + "] " + headerTitle
	}
	if headerTitle != "" {
		blocks = append(blocks, map[string]any{
			"type": "header",
			"text": map[string]any{
				"type":  "plain_text",
				"text":  truncateUTF8(headerTitle, 150),
				"emoji": true,
			},
		})
	}
	var bodyParts []string
	if strings.TrimSpace(card.Body) != "" {
		bodyParts = append(bodyParts, strings.TrimSpace(card.Body))
	}
	if strings.TrimSpace(card.Reason) != "" {
		bodyParts = append(bodyParts, strings.TrimSpace(card.Reason))
	}
	if len(bodyParts) > 0 {
		blocks = append(blocks, map[string]any{
			"type": "section",
			"text": map[string]any{
				"type": "mrkdwn",
				"text": truncateUTF8(strings.Join(bodyParts, "\n\n"), 2900),
			},
		})
	}
	var fields []map[string]any
	for _, row := range card.Rows {
		if strings.TrimSpace(row[0]) == "" && strings.TrimSpace(row[1]) == "" {
			continue
		}
		fields = append(fields, map[string]any{
			"type": "mrkdwn",
			"text": truncateUTF8("*"+strings.TrimSpace(row[0])+"*\n"+strings.TrimSpace(row[1]), 1900),
		})
		if len(fields) >= 10 {
			break
		}
	}
	if strings.TrimSpace(card.Required) != "" && len(fields) < 10 {
		lbl := card.RequiredLabel
		if lbl == "" {
			lbl = lang.Text("待处理", "Pending")
		}
		fields = append(fields, map[string]any{
			"type": "mrkdwn",
			"text": truncateUTF8("*"+lbl+"*\n"+strings.TrimSpace(card.Required), 1900),
		})
	}
	if len(fields) > 0 {
		blocks = append(blocks, map[string]any{
			"type":   "section",
			"fields": fields,
		})
	}
	if strings.TrimSpace(card.Hint) != "" {
		blocks = append(blocks, map[string]any{
			"type": "context",
			"elements": []map[string]any{{
				"type": "mrkdwn",
				"text": truncateUTF8(card.Hint, 2900),
			}},
		})
	}
	if strings.TrimSpace(card.Status) != "" {
		blocks = append(blocks, map[string]any{
			"type": "context",
			"elements": []map[string]any{{
				"type": "mrkdwn",
				"text": "✅ *" + strings.TrimSpace(card.Status) + "*",
			}},
		})
		if u, err := url.ParseRequestURI(card.DetailsURL); err == nil && (u.Scheme == "https" || u.Scheme == "http") {
			detailsText := card.DetailsLabel
			if detailsText == "" {
				detailsText = lang.Text("查看详情", "View details")
			}
			blocks = append(blocks, map[string]any{
				"type": "actions",
				"elements": []map[string]any{{
					"type":      "button",
					"action_id": "details_link",
					"text":      map[string]any{"type": "plain_text", "text": truncateUTF8(detailsText, 75), "emoji": true},
					"url":       card.DetailsURL,
				}},
			})
		}
		return blocks
	}

	if card.DraftID != "" && len(card.Selects) > 0 {
		var selectEls []map[string]any
		for _, sel := range card.Selects {
			if !DraftSelectAction(sel.Key) || len(sel.Options) == 0 {
				continue
			}
			var opts []map[string]any
			var initialOpt map[string]any
			for idx, opt := range sel.Options {
				if idx >= 100 {
					break
				}
				entry := map[string]any{
					"text":  map[string]any{"type": "plain_text", "text": truncateUTF8(opt.Text, 75)},
					"value": "#" + strconv.Itoa(idx),
				}
				opts = append(opts, entry)
				if opt.Value == sel.Initial && initialOpt == nil {
					initialOpt = entry
				}
			}
			ph := sel.Placeholder
			if ph == "" {
				ph = sel.Label
			}
			if ph == "" {
				ph = lang.Text("请选择", "Select")
			}
			el := map[string]any{
				"type":        "static_select",
				"action_id":   fmt.Sprintf("ds|%s|%s", card.DraftID, sel.Key),
				"placeholder": map[string]any{"type": "plain_text", "text": truncateUTF8(ph, 75)},
				"options":     opts,
			}
			if initialOpt != nil {
				el["initial_option"] = initialOpt
			}
			selectEls = append(selectEls, el)
		}
		if len(selectEls) > 0 {
			blocks = append(blocks, map[string]any{
				"type":     "actions",
				"elements": selectEls,
			})
		}
	}

	var actionEls []map[string]any
	for idx, a := range card.Actions {
		var actionID, value string
		switch {
		case card.ClarifyID != "":
			if a.Ref == "" {
				actionID = fmt.Sprintf("c|%s|%s|%d", card.ClarifyID, a.Key, idx)
			} else {
				actionID = fmt.Sprintf("c|%s|%s|%s", card.ClarifyID, a.Key, a.Ref)
			}
			value = a.Ref
		case card.DraftID != "":
			actionID = fmt.Sprintf("d|%s|%s", card.DraftID, a.Key)
			value = a.Key
		case card.DeliveryID != "":
			actionID = fmt.Sprintf("n|%s|%s", card.DeliveryID, a.Key)
			value = a.Key
		}
		if actionID == "" {
			continue
		}
		btn := map[string]any{
			"type":      "button",
			"action_id": truncateUTF8(actionID, 255),
			"text":      map[string]any{"type": "plain_text", "text": truncateUTF8(a.Text, 75), "emoji": true},
			"value":     truncateUTF8(value, 2000),
		}
		if a.Danger {
			btn["style"] = "danger"
		} else if idx == 0 {
			btn["style"] = "primary"
		}
		actionEls = append(actionEls, btn)
	}
	if u, err := url.ParseRequestURI(card.DetailsURL); err == nil && (u.Scheme == "https" || u.Scheme == "http") {
		detailsText := card.DetailsLabel
		if detailsText == "" {
			detailsText = lang.Text("查看详情", "View details")
		}
		actionEls = append(actionEls, map[string]any{
			"type":      "button",
			"action_id": "details_link",
			"text":      map[string]any{"type": "plain_text", "text": truncateUTF8(detailsText, 75), "emoji": true},
			"url":       card.DetailsURL,
		})
	}
	if len(actionEls) > 0 {
		blocks = append(blocks, map[string]any{
			"type":     "actions",
			"elements": actionEls,
		})
	}
	return blocks
}

func decodeSlackCardAction(actionID, value, selectedValue string) (action, deliveryID, option string, ok bool) {
	return decodeCompactCardAction(actionID, value, selectedValue)
}

func decodeCompactCardAction(encodedID, value, selectedValue string) (action, deliveryID, option string, ok bool) {
	parts := strings.SplitN(strings.TrimSpace(encodedID), "|", 4)
	if len(parts) < 3 {
		return "", "", "", false
	}
	kind, id, key := parts[0], strings.TrimSpace(parts[1]), strings.TrimSpace(parts[2])
	if id == "" || key == "" {
		return "", "", "", false
	}
	switch kind {
	case "ds":
		if !DraftSelectAction(key) || strings.TrimSpace(selectedValue) == "" {
			return "", "", "", false
		}
		return key, id, strings.TrimSpace(selectedValue), true
	case "n":
		if !pushCardKey(key) {
			return "", "", "", false
		}
		return key, id, strings.TrimSpace(value), true
	case "d":
		if !DraftAction(key) {
			return "", "", "", false
		}
		return key, id, strings.TrimSpace(value), true
	case "c":
		if !ClarifyAction(key) {
			return "", "", "", false
		}
		opt := strings.TrimSpace(value)
		if opt == "" && len(parts) == 4 {
			opt = strings.TrimSpace(parts[3])
		}
		return key, id, opt, true
	default:
		return "", "", "", false
	}
}
