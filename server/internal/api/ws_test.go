package api

import "testing"

func TestOrigineHote(t *testing.T) {
	for o, want := range map[string]string{
		"https://shhdrop.app": "shhdrop.app", "http://127.0.0.1:8080": "127.0.0.1:8080",
		"": "", "shhdrop.app": "", "ftp://x": "", "https://*.app": "", "https://a[b": "", "https://": "",
	} {
		if got := origineHote(o); got != want {
			t.Errorf("origineHote(%q) = %q, attendu %q", o, got, want)
		}
	}
}
