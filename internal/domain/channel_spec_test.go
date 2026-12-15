package domain

import (
	"agentflow/internal/locale"
	"testing"
)

func TestChannelSpecRegistryAndLengthConstraint(t *testing.T) {
	all := []string{
		BotChannelWeCom,
		BotChannelWeComWebhook,
		BotChannelFeishu,
		BotChannelDingTalk,
		BotChannelTelegram,
		BotChannelSlackWebhook,
		BotChannelDiscordWebhook,
		BotChannelWebhook,
		BotChannelSlack,
		BotChannelDiscord,
		BotChannelCustomBridge,
	}
	for _, kind := range all {
		if len(kind) == 0 || len(kind) > 16 {
			t.Fatalf("channel kind %q length = %d, must be 1..16", kind, len(kind))
		}
		if !KnownChannelKind(kind) {
			t.Fatalf("KnownChannelKind(%q) = false", kind)
		}
		spec := ChannelSpecFor(kind)
		if spec.Kind != kind {
			t.Fatalf("ChannelSpecFor(%q).Kind = %q", kind, spec.Kind)
		}
	}
	if KnownChannelKind("unknown_channel") {
		t.Fatal("KnownChannelKind(unknown_channel) = true")
	}

	tg := NotificationBot{Channel: BotChannelTelegram}
	if tg.IsWebhook() || tg.RequiresTenantLock() || !tg.SupportsInteraction() || !tg.SupportsCards() || !tg.SupportsGroupTargets() || tg.SupportsMentions() {
		t.Fatalf("unexpected telegram spec: %+v", tg.Spec())
	}

	for _, wh := range []string{BotChannelSlackWebhook, BotChannelDiscordWebhook, BotChannelWebhook} {
		bot := NotificationBot{Channel: wh}
		if !bot.IsWebhook() || bot.SupportsInteraction() || !bot.SupportsMentions() || bot.MentionUsesMobiles() || bot.RequiresTenantLock() {
			t.Fatalf("unexpected webhook spec for %s: %+v", wh, bot.Spec())
		}
	}
	if !(NotificationBot{Channel: BotChannelWeComWebhook}).MentionUsesMobiles() {
		t.Fatal("wecom_webhook must allow mobile mentions")
	}

	slack := NotificationBot{Channel: BotChannelSlack}
	if slack.IsWebhook() || !slack.RequiresTenantLock() || !slack.SupportsInteraction() || !slack.SupportsCards() || !slack.SupportsGroupTargets() {
		t.Fatalf("unexpected slack spec: %+v", slack.Spec())
	}
	discord := NotificationBot{Channel: BotChannelDiscord}
	if discord.IsWebhook() || !discord.RequiresTenantLock() || !discord.SupportsInteraction() || !discord.SupportsCards() || !discord.SupportsGroupTargets() {
		t.Fatalf("unexpected discord spec: %+v", discord.Spec())
	}
	bridge := NotificationBot{Channel: BotChannelCustomBridge}
	if bridge.IsWebhook() || bridge.RequiresTenantLock() || !bridge.SupportsInteraction() || !bridge.SupportsCards() || !bridge.SupportsGroupTargets() {
		t.Fatalf("unexpected custom_bridge spec: %+v", bridge.Spec())
	}
}

func TestEffectiveLocaleResolution(t *testing.T) {
	tg := NotificationBot{Channel: BotChannelTelegram}
	if got := tg.EffectiveLocale(""); got != locale.English {
		t.Fatalf("telegram default = %q, want en", got)
	}
	if got := tg.EffectiveLocale("你好"); got != locale.Chinese {
		t.Fatalf("telegram chinese input = %q, want zh", got)
	}
	tgZh := NotificationBot{Channel: BotChannelTelegram, DefaultLanguage: "zh"}
	if got := tgZh.EffectiveLocale(""); got != locale.Chinese {
		t.Fatalf("telegram explicit zh = %q, want zh", got)
	}
	if got := tgZh.EffectiveLocale("hello world"); got != locale.English {
		t.Fatalf("telegram explicit zh with english input = %q, want en", got)
	}

	feishu := NotificationBot{Channel: BotChannelFeishu}
	if got := feishu.EffectiveLocale(""); got != locale.Chinese {
		t.Fatalf("feishu default = %q, want zh", got)
	}
	for _, ch := range []string{BotChannelSlack, BotChannelDiscord, BotChannelCustomBridge} {
		bot := NotificationBot{Channel: ch}
		if got := bot.EffectiveLocale(""); got != locale.English {
			t.Fatalf("%s default = %q, want en", ch, got)
		}
	}
}
