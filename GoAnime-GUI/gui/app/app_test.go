package gui

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alvarorichard/Goanime/v2/pkg/goanime/types"
)

func TestPegarTemporadasReturnsEmptyForAnimeSources(t *testing.T) {
	seasons, err := (&App{}).PegarTemporadas(&types.Anime{Source: types.SourceAnimeFire.String()})
	if err != nil {
		t.Fatalf("PegarTemporadas() error = %v", err)
	}
	if len(seasons) != 0 {
		t.Fatalf("PegarTemporadas() = %v, want no seasons for an anime source", seasons)
	}
}

func TestPegarTemporadasRejectsNilAnime(t *testing.T) {
	if _, err := (&App{}).PegarTemporadas(nil); err == nil {
		t.Fatal("PegarTemporadas() accepted a nil anime")
	}
}

func TestPegarEpisodiosDaTemporadaRequiresPositiveSeason(t *testing.T) {
	anime := &types.Anime{Source: types.SourceStartFlix.String()}
	if _, err := (&App{}).PegarEpisodiosDaTemporada(anime, 0, "Dublado"); err == nil {
		t.Fatal("PegarEpisodiosDaTemporada() accepted season zero")
	}
}

func TestDownloadBytesWrittenCountsNewAndGrowingFiles(t *testing.T) {
	dir := t.TempDir()
	existingPath := filepath.Join(dir, "episode.partial")
	beforeContent := []byte("start")
	if err := os.WriteFile(existingPath, beforeContent, 0600); err != nil {
		t.Fatal(err)
	}

	before, err := scanDownloadFiles(dir)
	if err != nil {
		t.Fatal(err)
	}

	updatedContent := []byte("start plus more bytes")
	if err := os.WriteFile(existingPath, updatedContent, 0600); err != nil {
		t.Fatal(err)
	}
	newContent := []byte("new episode")
	if err := os.WriteFile(filepath.Join(dir, "episode.mp4"), newContent, 0600); err != nil {
		t.Fatal(err)
	}

	got, err := downloadBytesWritten(dir, before)
	if err != nil {
		t.Fatal(err)
	}
	want := int64(len(updatedContent) - len(beforeContent) + len(newContent))
	if got != want {
		t.Fatalf("downloadBytesWritten() = %d, want %d", got, want)
	}
}

func TestListarDownloadsReturnsVideosNewestFirst(t *testing.T) {
	dir := t.TempDir()
	oldPath := filepath.Join(dir, "old.mp4")
	newPath := filepath.Join(dir, "new.mkv")
	textPath := filepath.Join(dir, "notes.txt")
	for _, path := range []string{oldPath, newPath, textPath} {
		if err := os.WriteFile(path, []byte("content"), 0600); err != nil {
			t.Fatal(err)
		}
	}

	oldTime := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
	newTime := oldTime.Add(time.Hour)
	if err := os.Chtimes(oldPath, oldTime, oldTime); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(newPath, newTime, newTime); err != nil {
		t.Fatal(err)
	}

	files, err := (&App{}).ListarDownloads(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 2 {
		t.Fatalf("ListarDownloads() returned %d files, want 2", len(files))
	}
	if files[0].Path != newPath || files[1].Path != oldPath {
		t.Fatalf("ListarDownloads() order = [%s, %s], want [%s, %s]",
			files[0].Path, files[1].Path, newPath, oldPath)
	}
}

func TestCLISourceSelectorNormalizesGUIProviderNames(t *testing.T) {
	tests := map[string]string{
		"Animefire.io": "animefire",
		"AnimesROLL":   "anroll",
		"HiAnime":      "hianime",
	}
	for input, want := range tests {
		if got := cliSourceSelector(input); got != want {
			t.Errorf("cliSourceSelector(%q) = %q, want %q", input, got, want)
		}
	}

}

func TestDownloadOutputBufferKeepsRecentOutputWithinLimit(t *testing.T) {
	var output downloadOutputBuffer
	input := strings.Repeat("x", maxDownloadOutputBytes+10)
	if written, err := output.Write([]byte(input)); err != nil || written != len(input) {
		t.Fatalf("Write() = %d, %v; want %d bytes and no error", written, err, len(input))
	}
	if got := output.String(); len(got) != maxDownloadOutputBytes || got != input[10:] {
		t.Fatalf("stored output length/content does not retain the most recent %d bytes", maxDownloadOutputBytes)
	}
}

func TestExcluirDownloadRemovesVideoInsideSelectedFolder(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "Naruto", "Season 01", "Naruto - S01E01.mp4")
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}

	if err := (&App{}).ExcluirDownload(path, dir); err != nil {
		t.Fatalf("ExcluirDownload() error = %v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("file still exists or stat failed unexpectedly: %v", err)
	}
}

func TestExcluirDownloadRejectsFilesOutsideSelectedFolder(t *testing.T) {
	dir := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.mp4")
	if err := os.WriteFile(outside, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}

	if err := (&App{}).ExcluirDownload(outside, dir); err == nil {
		t.Fatal("ExcluirDownload() accepted a file outside the selected folder")
	}
	if _, err := os.Stat(outside); err != nil {
		t.Fatalf("outside file was removed: %v", err)
	}
}

func TestExcluirDownloadRejectsSymlink(t *testing.T) {
	dir := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.mp4")
	if err := os.WriteFile(outside, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(dir, "link.mp4")
	if err := os.Symlink(outside, link); err != nil {
		t.Skipf("symlinks are unavailable: %v", err)
	}

	if err := (&App{}).ExcluirDownload(link, dir); err == nil {
		t.Fatal("ExcluirDownload() accepted a symlink")
	}
	if _, err := os.Stat(outside); err != nil {
		t.Fatalf("symlink target was removed: %v", err)
	}
}

func TestExcluirDownloadRejectsDuringActiveDownload(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "episode.mp4")
	if err := os.WriteFile(path, []byte("video"), 0600); err != nil {
		t.Fatal(err)
	}
	app := &App{}
	app.downloadMu.Lock()
	err := app.ExcluirDownload(path, dir)
	app.downloadMu.Unlock()

	if err == nil {
		t.Fatal("ExcluirDownload() accepted a request during an active download")
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("file was removed during a download: %v", err)
	}
}

func TestCancelarDownloadOnlyCancelsMatchingActiveDownload(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	app := &App{
		activeDownloadID:     "download-1",
		cancelActiveDownload: cancel,
	}

	if err := app.CancelarDownload("download-2"); err == nil {
		t.Fatal("CancelarDownload() accepted a different download ID")
	}
	if ctx.Err() != nil {
		t.Fatal("CancelarDownload() cancelled a different download")
	}
	if err := app.CancelarDownload("download-1"); err != nil {
		t.Fatalf("CancelarDownload() error = %v", err)
	}
	if ctx.Err() != context.Canceled {
		t.Fatalf("context error = %v, want context.Canceled", ctx.Err())
	}
}

func TestCancelarDownloadRequiresActiveDownload(t *testing.T) {
	if err := (&App{}).CancelarDownload("download-1"); err == nil {
		t.Fatal("CancelarDownload() succeeded without an active download")
	}
}

func TestBuscarAnimePorGeneroFiltersAdultEntries(t *testing.T) {
	var request struct {
		Variables struct {
			Genre string
			Page  int
		}
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %s, want POST", r.Method)
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Errorf("decode request: %v", err)
		}
		_, _ = io.WriteString(w, `{"data":{"Page":{"pageInfo":{"hasNextPage":true},"media":[
			{"id":11,"isAdult":false,"title":{"romaji":"Example","english":"Example Anime"},"coverImage":{"large":"https://img.test/11.jpg"},"genres":["Ecchi","Comedy"]},
			{"id":12,"isAdult":true,"title":{"romaji":"Adult","english":"Adult Anime"},"coverImage":{"large":"https://img.test/12.jpg"},"genres":["Ecchi"]}
		]}}}`)
	}))
	defer server.Close()

	got, err := buscarAnimePorGenero(context.Background(), "Ecchi", 2, server.Client(), server.URL)
	if err != nil {
		t.Fatalf("buscarAnimePorGenero() error = %v", err)
	}
	if request.Variables.Genre != "Ecchi" || request.Variables.Page != 2 {
		t.Fatalf("query variables = %+v, want Ecchi page 2", request.Variables)
	}
	if len(got.Anime) != 1 || got.Anime[0].Name != "Example Anime" {
		t.Fatalf("catalog anime = %+v, want only the non-adult result", got.Anime)
	}
	if got.Page != 2 || !got.HasNextPage {
		t.Fatalf("page info = %+v, want page 2 with another page", got)
	}
}

func TestBuscarAnimePorGeneroRejectsUnknownGenre(t *testing.T) {
	_, err := buscarAnimePorGenero(context.Background(), "not-a-genre", 1, http.DefaultClient, "http://example.test")
	if err == nil || !strings.Contains(err.Error(), "gênero não suportado") {
		t.Fatalf("error = %v, want unsupported genre", err)
	}
}
