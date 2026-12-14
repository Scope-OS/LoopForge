package botinteraction

import (
	"agentflow/internal/domain"
	"agentflow/internal/locale"
	"context"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"
)

type telegramInlineButton struct {
	Text         string `json:"text"`
	CallbackData string `json:"callback_data,omitempty"`
	URL          string `json:"url,omitempty"`
}

type telegramPickerIntent string

const (
	telegramPickerShowRepo telegramPickerIntent = "show_repo"
	telegramPickerShowSOP  telegramPickerIntent = "show_sop"
	telegramPickerBack     telegramPickerIntent = "back"
)

var telegramNotifyCodes = map[string]string{
	"approve": "ap",
	"retry":   "rt",
	"reject":  "rj",
	"pass":    "ps",
	"resume":  "rs",
	"decline": "dc",
}

var telegramNotifyDecode = map[string]string{
	"ap": "approve",
	"rt": "retry",
	"rj": "reject",
	"ps": "pass",
	"rs": "resume",
	"dc": "decline",
}

var telegramDraftCodes = map[string]string{
	DraftActionConfirm:      "cf",
	DraftActionConfirmStart: "cs",
	DraftActionCancel:       "cx",
}

var telegramDraftDecode = map[string]string{
	"cf": DraftActionConfirm,
	"cs": DraftActionConfirmStart,
	"cx": DraftActionCancel,
}

var telegramClarifyCodes = map[string]string{
	ClarifyActionNext:      "nx",
	ClarifyActionEnd:       "en",
	ClarifyActionSave:      "sv",
	ClarifyActionSaveStart: "ss",
	ClarifyActionYes:       "ys",
	ClarifyActionNo:        "no",
}

var telegramClarifyDecode = map[string]string{
	"nx": ClarifyActionNext,
	"en": ClarifyActionEnd,
	"sv": ClarifyActionSave,
	"ss": ClarifyActionSaveStart,
	"ys": ClarifyActionYes,
	"no": ClarifyActionNo,
}

func telegramCardHTML(card *PushCard, lang locale.Language) string {
	var lines []string
	if card.Tag != "" && card.Title != "" {
		lines = append(lines, fmt.Sprintf("<b>[%s] %s</b>", html.EscapeString(card.Tag), html.EscapeString(card.Title)))
	} else if card.Title != "" {
		lines = append(lines, fmt.Sprintf("<b>%s</b>", html.EscapeString(card.Title)))
	}
	if strings.TrimSpace(card.Body) != "" {
		lines = append(lines, html.EscapeString(card.Body))
	}
	if strings.TrimSpace(card.Reason) != "" {
		lines = append(lines, html.EscapeString(card.Reason))
	}
	for _, row := range card.Rows {
		if strings.TrimSpace(row[0]) == "" && strings.TrimSpace(row[1]) == "" {
			continue
		}
		lines = append(lines, fmt.Sprintf("<b>%s:</b> %s", html.EscapeString(row[0]), html.EscapeString(row[1])))
	}
	if strings.TrimSpace(card.Required) != "" {
		lbl := card.RequiredLabel
		if lbl == "" {
			lbl = lang.Text("待处理", "Pending")
		}
		lines = append(lines, fmt.Sprintf("<b>%s:</b> %s", html.EscapeString(lbl), html.EscapeString(card.Required)))
	}
	if strings.TrimSpace(card.Hint) != "" {
		lines = append(lines, "<i>"+html.EscapeString(card.Hint)+"</i>")
	}
	if strings.TrimSpace(card.Status) != "" {
		lines = append(lines, "", "✅ <b>"+html.EscapeString(card.Status)+"</b>")
	}
	return truncateUTF8(strings.Join(lines, "\n"), telegramTextLimit)
}

func telegramSelectValueLabel(sel *PushCardSelect) string {
	for _, opt := range sel.Options {
		if opt.Value == sel.Initial {
			return opt.Text
		}
	}
	if sel.Initial != "" {
		return sel.Initial
	}
	return sel.Placeholder
}

func telegramCardKeyboard(card *PushCard, picker string) [][]telegramInlineButton {
	if card == nil || strings.TrimSpace(card.Status) != "" {
		return nil
	}
	var rows [][]telegramInlineButton
	if card.DraftID != "" && (picker == DraftActionRepo || picker == DraftActionSOP) {
		for _, sel := range card.Selects {
			if sel.Key != picker {
				continue
			}
			prefix := "pr"
			if picker == DraftActionSOP {
				prefix = "pl"
			}
			for idx, opt := range sel.Options {
				data := fmt.Sprintf("d|%s|%s|%d", prefix, card.DraftID, idx)
				if len(data) <= 64 {
					label := opt.Text
					if opt.Value == sel.Initial {
						label = "✓ " + label
					}
					rows = append(rows, []telegramInlineButton{{Text: label, CallbackData: data}})
				}
			}
		}
		back := "d|bk|" + card.DraftID
		if len(back) <= 64 {
			rows = append(rows, []telegramInlineButton{{Text: "← Back", CallbackData: back}})
		}
		return rows
	}

	if card.DraftID != "" {
		for _, sel := range card.Selects {
			code := "sr"
			if sel.Key == DraftActionSOP {
				code = "ss"
			}
			data := fmt.Sprintf("d|%s|%s", code, card.DraftID)
			if len(data) <= 64 {
				rows = append(rows, []telegramInlineButton{{
					Text:         fmt.Sprintf("%s: %s ▾", sel.Label, telegramSelectValueLabel(sel)),
					CallbackData: data,
				}})
			}
		}
	}

	var actionRow []telegramInlineButton
	for _, act := range card.Actions {
		if act.Key == "answer" {
			continue
		}
		var cb string
		switch {
		case card.DraftID != "":
			if code, ok := telegramDraftCodes[act.Key]; ok {
				cb = fmt.Sprintf("d|%s|%s", code, card.DraftID)
			}
		case card.ClarifyID != "":
			if code, ok := telegramClarifyCodes[act.Key]; ok {
				if act.Key == ClarifyActionYes || act.Key == ClarifyActionNo {
					ref := truncate(act.Ref, 12)
					cb = fmt.Sprintf("c|%s|%s|%s", code, card.ClarifyID, ref)
				} else {
					cb = fmt.Sprintf("c|%s|%s", code, card.ClarifyID)
				}
			}
		case card.DeliveryID != "":
			if code, ok := telegramNotifyCodes[act.Key]; ok {
				cb = fmt.Sprintf("n|%s|%s", code, card.DeliveryID)
			}
		}
		if cb != "" && len(cb) <= 64 {
			actionRow = append(actionRow, telegramInlineButton{Text: act.Text, CallbackData: cb})
			if len(actionRow) == 2 {
				rows = append(rows, actionRow)
				actionRow = nil
			}
		}
	}
	if len(actionRow) > 0 {
		rows = append(rows, actionRow)
	}
	if strings.TrimSpace(card.DetailsURL) != "" {
		label := card.DetailsLabel
		if label == "" {
			label = "View details"
		}
		rows = append(rows, []telegramInlineButton{{Text: label, URL: card.DetailsURL}})
	}
	return rows
}

func decodeTelegramCallback(data string) (InboundEvent, telegramPickerIntent, bool) {
	parts := strings.Split(data, "|")
	if len(parts) < 3 {
		return InboundEvent{}, "", false
	}
	switch parts[0] {
	case "n":
		action, ok := telegramNotifyDecode[parts[1]]
		if !ok || parts[2] == "" {
			return InboundEvent{}, "", false
		}
		return InboundEvent{Action: action, DeliveryID: parts[2]}, "", true
	case "d":
		draftID := parts[2]
		if draftID == "" {
			return InboundEvent{}, "", false
		}
		switch parts[1] {
		case "sr":
			return InboundEvent{DeliveryID: draftID}, telegramPickerShowRepo, true
		case "ss":
			return InboundEvent{DeliveryID: draftID}, telegramPickerShowSOP, true
		case "bk":
			return InboundEvent{DeliveryID: draftID}, telegramPickerBack, true
		case "pr":
			if len(parts) != 4 {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: DraftActionRepo, DeliveryID: draftID, Option: "#" + parts[3]}, "", true
		case "pl":
			if len(parts) != 4 {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: DraftActionSOP, DeliveryID: draftID, Option: "#" + parts[3]}, "", true
		default:
			action, ok := telegramDraftDecode[parts[1]]
			if !ok {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: action, DeliveryID: draftID}, "", true
		}
	case "c":
		action, ok := telegramClarifyDecode[parts[1]]
		if !ok || parts[2] == "" {
			return InboundEvent{}, "", false
		}
		opt := ""
		if len(parts) >= 4 {
			opt = parts[3]
		}
		return InboundEvent{Action: action, DeliveryID: parts[2], Option: opt}, "", true
	default:
		return InboundEvent{}, "", false
	}
}

func (t *telegramChannel) sendCardMessage(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) SendResult {
	lang := bot.EffectiveLocale("")
	text := telegramCardHTML(msg.Card, lang)
	if text == "" {
		text = html.EscapeString(msg.Text)
	}
	body := map[string]any{
		"chat_id":    msg.ChatID,
		"text":       text,
		"parse_mode": "HTML",
	}
	if kb := telegramCardKeyboard(msg.Card, ""); len(kb) > 0 {
		body["reply_markup"] = map[string]any{"inline_keyboard": kb}
	}
	if replyID, err := strconv.ParseInt(strings.TrimSpace(msg.Route.MessageID), 10, 64); err == nil && replyID > 0 {
		body["reply_to_message_id"] = replyID
		body["allow_sending_without_reply"] = true
	}
	return t.postSendMessage(ctx, token, body, msg.Text)
}

func (c *telegramConn) handleCallback(ctx context.Context, cq *telegramCallbackQuery, sink InboundSink) error {
	if cq == nil || cq.Message == nil {
		return nil
	}
	ev, picker, ok := decodeTelegramCallback(cq.Data)
	chatID := strconv.FormatInt(cq.Message.Chat.ID, 10)
	msgID := strconv.FormatInt(cq.Message.MessageID, 10)
	if !ok {
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
			"callback_query_id": cq.ID,
			"text":              c.bot.EffectiveLocale("").Text("操作已失效", "Action expired"),
		})
		return nil
	}
	if picker != "" {
		card, _ := c.ch.draftCardForPicker(ctx, c.bot, ev.DeliveryID, cq.From.ID)
		if card != nil {
			pickerKey := ""
			if picker == telegramPickerShowRepo {
				pickerKey = DraftActionRepo
			} else if picker == telegramPickerShowSOP {
				pickerKey = DraftActionSOP
			}
			c.editCardMarkup(ctx, chatID, msgID, card, pickerKey)
		}
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{"callback_query_id": cq.ID})
		return nil
	}
	chatType := "single"
	if cq.Message.Chat.Type != "private" {
		chatType = "group"
	}
	ev.Channel = ChannelTelegram
	ev.AppID = c.bot.BotID
	ev.EventID = cq.ID
	ev.MessageID = "cb:" + cq.ID
	ev.SenderID = strconv.FormatInt(cq.From.ID, 10)
	ev.SenderName = telegramDisplayName(&cq.From)
	ev.ChatID = chatID
	ev.ChatType = chatType
	ev.CardChatID = chatID
	ev.Route = ReplyRoute{MessageID: msgID}

	ack, err := sink(ctx, ev)
	if err != nil {
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
			"callback_query_id": cq.ID,
			"text":              c.bot.EffectiveLocale("").Text("暂时无法处理，请稍后重试", "Temporarily unavailable; please try again"),
		})
		return err
	}
	_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
		"callback_query_id": cq.ID,
		"text":              ack.Toast,
	})
	if ack.Card != nil {
		c.editCardMarkup(ctx, chatID, msgID, ack.Card, "")
	}
	return nil
}

func (c *telegramConn) editCardMarkup(ctx context.Context, chatID, msgID string, card *PushCard, picker string) {
	mid, err := strconv.ParseInt(msgID, 10, 64)
	if err != nil {
		return
	}
	body := map[string]any{
		"chat_id":    chatID,
		"message_id": mid,
		"text":       telegramCardHTML(card, c.bot.EffectiveLocale("")),
		"parse_mode": "HTML",
	}
	if kb := telegramCardKeyboard(card, picker); len(kb) > 0 {
		body["reply_markup"] = map[string]any{"inline_keyboard": kb}
	}
	_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "editMessageText", body)
}

func (t *telegramChannel) draftCardForPicker(_ context.Context, bot domain.NotificationBot, draftID string, senderID int64) (*PushCard, error) {
	if t.svc == nil || t.svc.Store == nil {
		return nil, nil
	}
	draft, err := t.svc.Store.BotPendingDraft(draftID, time.Now().UTC())
	if err != nil || draft.ConfigID != bot.ID || draft.SenderID != strconv.FormatInt(senderID, 10) {
		return nil, err
	}
	return t.svc.draftCardByID(draft), nil
}
