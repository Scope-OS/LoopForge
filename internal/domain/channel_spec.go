package domain

import (
	"agentflow/internal/locale"
	"strings"
)

// ChannelSpec describes the behavioral capabilities of one IM channel.
type ChannelSpec struct {
	Kind                 string
	IsWebhook            bool
	SupportsInteraction  bool
	RequiresTenantLock   bool
	SupportsCards        bool
	SupportsGroupTargets bool
	SupportsMentions     bool
	MentionUsesMobiles   bool
	PushIdempotent       bool
	SupportsWriteAuto    bool
	ImmutableBotID       bool
	DefaultLocale        string
}

var channelSpecs = map[string]ChannelSpec{
	BotChannelWeCom: {
		Kind:                 BotChannelWeCom,
		SupportsInteraction:  true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		SupportsWriteAuto:    true,
		DefaultLocale:        "zh",
	},
	BotChannelFeishu: {
		Kind:                BotChannelFeishu,
		SupportsInteraction: true,
		RequiresTenantLock:  true,
		SupportsCards:       true,
		PushIdempotent:      true,
		ImmutableBotID:      true,
		DefaultLocale:       "zh",
	},
	BotChannelDingTalk: {
		Kind:                BotChannelDingTalk,
		SupportsInteraction: true,
		RequiresTenantLock:  true,
		SupportsCards:       true,
		ImmutableBotID:      true,
		DefaultLocale:       "zh",
	},
	BotChannelWeComWebhook: {
		Kind:               BotChannelWeComWebhook,
		IsWebhook:          true,
		SupportsMentions:   true,
		MentionUsesMobiles: true,
		ImmutableBotID:     true,
		DefaultLocale:      "zh",
	},
	BotChannelSlackWebhook: {
		Kind:             BotChannelSlackWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelDiscordWebhook: {
		Kind:             BotChannelDiscordWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelWebhook: {
		Kind:             BotChannelWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelTelegram: {
		Kind:                 BotChannelTelegram,
		SupportsInteraction:  true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		ImmutableBotID:       true,
		DefaultLocale:        "en",
	},
	BotChannelSlack: {
		Kind:                 BotChannelSlack,
		SupportsInteraction:  true,
		RequiresTenantLock:   true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		ImmutableBotID:       true,
		DefaultLocale:        "en",
	},
	BotChannelDiscord: {
		Kind:                 BotChannelDiscord,
		SupportsInteraction:  true,
		RequiresTenantLock:   true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		ImmutableBotID:       true,
		DefaultLocale:        "en",
	},
	BotChannelCustomBridge: {
		Kind:                 BotChannelCustomBridge,
		SupportsInteraction:  true,
		RequiresTenantLock:   false,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		ImmutableBotID:       true,
		DefaultLocale:        "en",
	},
}

// KnownChannelKind reports whether kind is a registered Bot channel identifier.
func KnownChannelKind(kind string) bool {
	_, ok := channelSpecs[strings.TrimSpace(kind)]
	return ok
}

// ChannelSpecFor returns the capability specification for kind, defaulting to WeCom for legacy rows.
func ChannelSpecFor(kind string) ChannelSpec {
	if spec, ok := channelSpecs[strings.TrimSpace(kind)]; ok {
		return spec
	}
	return channelSpecs[BotChannelWeCom]
}

func (b NotificationBot) Spec() ChannelSpec          { return ChannelSpecFor(b.ChannelKind()) }
func (b NotificationBot) IsWebhook() bool            { return b.Spec().IsWebhook }
func (b NotificationBot) RequiresTenantLock() bool   { return b.Spec().RequiresTenantLock }
func (b NotificationBot) SupportsInteraction() bool  { return b.Spec().SupportsInteraction }
func (b NotificationBot) SupportsCards() bool        { return b.Spec().SupportsCards }
func (b NotificationBot) SupportsGroupTargets() bool { return b.Spec().SupportsGroupTargets }
func (b NotificationBot) SupportsMentions() bool     { return b.Spec().SupportsMentions }
func (b NotificationBot) MentionUsesMobiles() bool   { return b.Spec().MentionUsesMobiles }
func (b NotificationBot) PushIdempotent() bool       { return b.Spec().PushIdempotent }

// EffectiveLocale resolves the response language from incoming text, bot override, or channel default.
func (b NotificationBot) EffectiveLocale(incomingText string) locale.Language {
	if strings.TrimSpace(incomingText) != "" {
		if locale.ContainsHan(incomingText) {
			return locale.Chinese
		}
		return locale.English
	}
	switch strings.TrimSpace(b.DefaultLanguage) {
	case string(locale.English):
		return locale.English
	case string(locale.Chinese):
		return locale.Chinese
	}
	if b.Spec().DefaultLocale == string(locale.English) {
		return locale.English
	}
	return locale.Chinese
}

// FixedWebhookTarget returns the non-secret target descriptor for send-only webhook channels.
func (b NotificationBot) FixedWebhookTarget(lang locale.Language) BotChat {
	switch b.ChannelKind() {
	case BotChannelSlackWebhook:
		return BotChat{ID: "webhook", Name: lang.Text("Slack 频道（Webhook）", "Slack channel (webhook)"), Type: "group"}
	case BotChannelDiscordWebhook:
		return BotChat{ID: "webhook", Name: lang.Text("Discord 频道（Webhook）", "Discord channel (webhook)"), Type: "group"}
	case BotChannelWebhook:
		name := lang.Text("自定义 Webhook", "Custom webhook")
		if b.Webhook != nil && strings.TrimSpace(b.Webhook.DisplayHost) != "" {
			name = b.Webhook.DisplayHost
		}
		return BotChat{ID: "webhook", Name: name, Type: "group"}
	default:
		return WeComWebhookTarget()
	}
}
