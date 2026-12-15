package botinteraction

import (
	"agentflow/internal/locale"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

func discordCardEmbedColor(card *PushCard) int {
	if strings.TrimSpace(card.Status) != "" {
		return 0x22C55E
	}
	tagLower := strings.ToLower(card.Tag)
	if strings.Contains(card.Tag, "失败") || strings.Contains(tagLower, "fail") || strings.Contains(tagLower, "error") {
		return 0xEF4444
	}
	if card.Required != "" || card.ClarifyID != "" || card.DraftID != "" || strings.Contains(card.Tag, "确认") || strings.Contains(tagLower, "wait") || strings.Contains(tagLower, "confirm") {
		return 0xF59E0B
	}
	return 0x5865F2
}

func discordCardPayload(card *PushCard, lang locale.Language) (embeds []map[string]any, components []map[string]any) {
	if card == nil {
		return nil, nil
	}
	embed := map[string]any{
		"color": discordCardEmbedColor(card),
	}
	title := strings.TrimSpace(card.Title)
	if card.Tag != "" && title != "" {
		title = "[" + card.Tag + "] " + title
	}
	if title != "" {
		embed["title"] = truncateUTF8(title, 256)
	}
	var descParts []string
	if strings.TrimSpace(card.Body) != "" {
		descParts = append(descParts, strings.TrimSpace(card.Body))
	}
	if strings.TrimSpace(card.Reason) != "" {
		descParts = append(descParts, strings.TrimSpace(card.Reason))
	}
	if len(descParts) > 0 {
		embed["description"] = truncateUTF8(strings.Join(descParts, "\n\n"), 4000)
	}
	var fields []map[string]any
	for _, row := range card.Rows {
		if strings.TrimSpace(row[0]) == "" && strings.TrimSpace(row[1]) == "" {
			continue
		}
		fields = append(fields, map[string]any{
			"name":   truncateUTF8(firstNonEmpty(row[0], "-"), 256),
			"value":  truncateUTF8(firstNonEmpty(row[1], "-"), 1024),
			"inline": len([]rune(row[1])) <= 40,
		})
		if len(fields) >= 24 {
			break
		}
	}
	if strings.TrimSpace(card.Required) != "" && len(fields) < 25 {
		lbl := card.RequiredLabel
		if lbl == "" {
			lbl = lang.Text("待处理", "Pending")
		}
		fields = append(fields, map[string]any{
			"name":   truncateUTF8(lbl, 256),
			"value":  truncateUTF8(card.Required, 1024),
			"inline": false,
		})
	}
	if len(fields) > 0 {
		embed["fields"] = fields
	}
	if strings.TrimSpace(card.Status) != "" {
		embed["footer"] = map[string]any{"text": truncateUTF8("✅ "+strings.TrimSpace(card.Status), 2048)}
	} else if strings.TrimSpace(card.Hint) != "" {
		embed["footer"] = map[string]any{"text": truncateUTF8(strings.TrimSpace(card.Hint), 2048)}
	}
	embeds = []map[string]any{embed}

	var validURL string
	if u, err := url.ParseRequestURI(card.DetailsURL); err == nil && (u.Scheme == "https" || u.Scheme == "http") {
		validURL = card.DetailsURL
	}
	detailsText := card.DetailsLabel
	if detailsText == "" {
		detailsText = lang.Text("查看详情", "View details")
	}

	if strings.TrimSpace(card.Status) != "" {
		if validURL != "" {
			components = []map[string]any{{
				"type": 1,
				"components": []map[string]any{{
					"type":  2,
					"style": 5,
					"label": truncateUTF8(detailsText, 80),
					"url":   validURL,
				}},
			}}
		} else {
			components = []map[string]any{}
		}
		return embeds, components
	}

	if card.DraftID != "" {
		for _, sel := range card.Selects {
			if !DraftSelectAction(sel.Key) || len(sel.Options) == 0 || len(components) >= 4 {
				continue
			}
			var opts []map[string]any
			for idx, opt := range sel.Options {
				if idx >= 25 {
					break
				}
				opts = append(opts, map[string]any{
					"label":   truncateUTF8(firstNonEmpty(opt.Text, opt.Value), 100),
					"value":   "#" + strconv.Itoa(idx),
					"default": opt.Value == sel.Initial,
				})
			}
			ph := firstNonEmpty(sel.Placeholder, sel.Label, lang.Text("请选择", "Select"))
			components = append(components, map[string]any{
				"type": 1,
				"components": []map[string]any{{
					"type":        3,
					"custom_id":   truncateUTF8(fmt.Sprintf("ds|%s|%s", card.DraftID, sel.Key), 100),
					"placeholder": truncateUTF8(ph, 150),
					"options":     opts,
				}},
			})
		}
	}

	var buttons []map[string]any
	for idx, a := range card.Actions {
		var customID string
		switch {
		case card.ClarifyID != "":
			if a.Ref == "" {
				customID = fmt.Sprintf("c|%s|%s|%d", card.ClarifyID, a.Key, idx)
			} else {
				customID = fmt.Sprintf("c|%s|%s|%s", card.ClarifyID, a.Key, a.Ref)
			}
		case card.DraftID != "":
			customID = fmt.Sprintf("d|%s|%s", card.DraftID, a.Key)
		case card.DeliveryID != "":
			customID = fmt.Sprintf("n|%s|%s", card.DeliveryID, a.Key)
		}
		if customID == "" {
			continue
		}
		style := 2
		if a.Danger {
			style = 4
		} else if idx == 0 {
			style = 1
		}
		buttons = append(buttons, map[string]any{
			"type":      2,
			"style":     style,
			"label":     truncateUTF8(a.Text, 80),
			"custom_id": truncateUTF8(customID, 100),
		})
	}
	if validURL != "" {
		buttons = append(buttons, map[string]any{
			"type":  2,
			"style": 5,
			"label": truncateUTF8(detailsText, 80),
			"url":   validURL,
		})
	}
	for i := 0; i < len(buttons) && len(components) < 5; i += 5 {
		end := i + 5
		if end > len(buttons) {
			end = len(buttons)
		}
		components = append(components, map[string]any{
			"type":       1,
			"components": buttons[i:end],
		})
	}
	return embeds, components
}

func decodeDiscordCustomID(customID string, values []string) (action, deliveryID, option string, ok bool) {
	selected := ""
	if len(values) > 0 {
		selected = values[0]
	}
	return decodeCompactCardAction(customID, "", selected)
}
