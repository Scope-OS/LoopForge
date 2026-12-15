package domain

import "testing"

func TestSlackCredentialEncodeDecodeMergeAndValidate(t *testing.T) {
	botTok := "xoxb-" + "111111111111-" + "222222222222-" + "abcdefghijklmnop"
	appTok := "xapp-" + "1-A1111111111-" + "333333333333-" + "qrstuvwxyz012345"

	orig := SlackCredential{BotToken: " " + botTok + " ", AppToken: " " + appTok + " "}
	validated, err := ValidateSlackCredential(orig)
	if err != nil {
		t.Fatalf("ValidateSlackCredential failed: %v", err)
	}
	if validated.BotToken != botTok || validated.AppToken != appTok {
		t.Fatalf("trimmed = %+v", validated)
	}

	encoded, err := EncodeSlackCredential(validated)
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := DecodeSlackCredential(encoded)
	if err != nil || decoded != validated {
		t.Fatalf("DecodeSlackCredential = %+v, err=%v", decoded, err)
	}

	nextBotTok := "xoxb-" + "999999999999-" + "888888888888-" + "zyxwvutsrqponmlk"
	merged := MergeSlackCredential(validated, SlackCredential{BotToken: nextBotTok})
	if merged.BotToken != nextBotTok || merged.AppToken != appTok {
		t.Fatalf("MergeSlackCredential = %+v", merged)
	}

	if _, err := ValidateSlackCredential(SlackCredential{BotToken: "bad", AppToken: appTok}); err == nil {
		t.Fatal("accepted invalid bot token")
	}
	if _, err := ValidateSlackCredential(SlackCredential{BotToken: botTok, AppToken: "bad"}); err == nil {
		t.Fatal("accepted invalid app token")
	}
}
