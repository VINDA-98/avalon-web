package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
)

// Public checkouts contain only the checksum. Never embed the source recording.
//
//go:embed media/zhufeng.[A-Es]*
var voiceFiles embed.FS

const recordingProtocol = "zhufeng-packs-v1"

type track struct {
	data   []byte
	digest string
}
type grant struct {
	Digest string
	Key    []byte
	Size   int
}

func loadTracks() map[string]track {
	file, err := voiceFiles.ReadFile("media/zhufeng.sums")
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	var sums map[string]string
	if err != nil || json.Unmarshal(file, &sums) != nil || len(sums) != 5 {
		log.Fatal("音频包清单无效")
	}
	parts := map[string]track{}
	for _, id := range []string{"A", "B", "C", "D", "E"} {
		b, err := voiceFiles.ReadFile("media/zhufeng." + id + ".mp3")
		if err != nil || len(b) == 0 || fmt.Sprintf("%x", sha256.Sum256(b)) != sums[id] {
			log.Fatal("音频包校验失败 ", id)
		}
		parts[id] = track{b, sums[id]}
	}
	return parts
}

// Use a separate deployment secret. The random cache namespace is not a
// credential. Reuse across rooms is only allowed after a fresh seat check.
func (a *App) audioGrant(id, cache string) grant {
	t := a.tracks[id]
	key, err := hkdf.Key(sha256.New, a.audioKey, []byte(cache), recordingProtocol+"/"+id+"/"+t.digest, 32)
	if err != nil {
		panic(err)
	}
	return grant{t.digest, key, len(t.data)}
}

func (a *App) audio(w http.ResponseWriter, c Command, sid string) {
	ns, err := base64.RawURLEncoding.Strict().DecodeString(c.CacheID)
	if err != nil || len(ns) != 24 || len(c.CacheID) != 32 || len(a.tracks) == 0 {
		fail(w, 403, "播放授权无效")
		return
	}
	if c.Kind == recordingProtocol {
		if !a.permit("listen:"+sid, 24) {
			w.Header().Set("Retry-After", "60")
			fail(w, 429, "请稍后再试")
			return
		}
		result := map[string]grant{}
		for id := range a.tracks {
			result[id] = a.audioGrant(id, c.CacheID)
		}
		reply(w, result)
		return
	}
	id := strings.TrimPrefix(c.Kind, recordingProtocol+":")
	t, ok := a.tracks[id]
	if !ok || c.Kind != recordingProtocol+":"+id {
		fail(w, 403, "音频版本已失效")
		return
	}
	if !a.permit("audio:"+sid, 40) {
		w.Header().Set("Retry-After", "60")
		fail(w, 429, "加载过于频繁，请稍后再试")
		return
	}
	g := a.audioGrant(id, c.CacheID)
	block, err := aes.NewCipher(g.Key)
	if err != nil {
		fail(w, 503, "声音暂不可用")
		return
	}
	// Go prefixes the randomly generated 96-bit nonce to the sealed data.
	box, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		fail(w, 503, "声音暂不可用")
		return
	}
	sealed := box.Seal(nil, nil, t.data, []byte(id+":"+g.Digest))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(len(sealed)))
	w.Write(sealed)
}
