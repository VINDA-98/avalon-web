package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

// Uses synthetic, non-audio bytes and a fresh secret. No private package required.
func TestAudioCacheProtocol(t *testing.T) {
	raw := []byte("synthetic track")
	app := newApp(nil, "http://127.0.0.1", "", "")
	app.audioKey = []byte(token(32))
	app.tracks = map[string]track{"A": {raw, fmt.Sprintf("%x", sha256.Sum256(raw))}}
	id := token(24)
	get := func(kind, namespace string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		app.audio(w, Command{Kind: kind, CacheID: namespace}, "seat")
		return w
	}
	if get(recordingProtocol, "").Code != 403 || get(recordingProtocol+":Z", id).Code != 403 || get("legacy", id).Code != 403 {
		t.Fatal("invalid request accepted")
	}
	auth := get(recordingProtocol, id)
	var licenses map[string]grant
	if auth.Code != 200 || json.Unmarshal(auth.Body.Bytes(), &licenses) != nil {
		t.Fatal("grant failed")
	}
	g := licenses["A"]
	if len(g.Key) != 32 || g.Size != len(raw) || bytes.Equal(g.Key, app.audioGrant("A", token(24)).Key) {
		t.Fatal("incorrect scope")
	}
	a, b := get(recordingProtocol+":A", id), get(recordingProtocol+":A", id)
	if a.Code != 200 || !strings.HasPrefix(a.Header().Get("Content-Type"), "application/octet-stream") || bytes.Equal(a.Body.Bytes(), b.Body.Bytes()) {
		t.Fatal("bad sealed response")
	}
	block, err := aes.NewCipher(g.Key)
	if err != nil {
		t.Fatal(err)
	}
	box, err := cipher.NewGCM(block)
	if err != nil {
		t.Fatal(err)
	}
	data := a.Body.Bytes()
	plain, err := box.Open(nil, data[:12], data[12:], []byte("A:"+g.Digest))
	if err != nil || !bytes.Equal(plain, raw) {
		t.Fatal("client format mismatch")
	}
}
