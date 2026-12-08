package gui

import (
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/alvarorichard/Goanime/v2/pkg/goanime"
	"github.com/alvarorichard/Goanime/v2/pkg/goanime/types"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed all:frontend/dist
var assets embed.FS

type App struct {
	ctx                  context.Context
	client               *goanime.Client
	downloadMu           sync.Mutex
	downloadStateMu      sync.Mutex
	activeDownloadID     string
	cancelActiveDownload context.CancelFunc
	downloadSequence     atomic.Uint64
	folderMu             sync.RWMutex
	downloadFolder       string
}

type UserData struct {
	Favorites []*types.Anime  `json:"favorites"`
	Watched   map[string]bool `json:"watched"`
}

type DownloadProgress struct {
	ID      string `json:"id"`
	Anime   string `json:"anime"`
	Episode string `json:"episode"`
	Season  int    `json:"season,omitempty"`
	State   string `json:"state"`
	Bytes   int64  `json:"bytes"`
	Error   string `json:"error,omitempty"`
	Detail  string `json:"detail,omitempty"`
	Output  string `json:"output,omitempty"`
}

const maxDownloadOutputBytes = 16 * 1024

type downloadOutputBuffer struct {
	mu   sync.Mutex
	data []byte
}

func (b *downloadOutputBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data = append(b.data, p...)
	if len(b.data) > maxDownloadOutputBytes {
		start := len(b.data) - maxDownloadOutputBytes
		b.data = append([]byte(nil), b.data[start:]...)
	}
	return len(p), nil
}

func (b *downloadOutputBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return string(b.data)
}

type DownloadedFile struct {
	Name     string    `json:"name"`
	Path     string    `json:"path"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

type GenreCatalogAnime struct {
	ID       int      `json:"id"`
	Name     string   `json:"name"`
	ImageURL string   `json:"imageUrl"`
	Genres   []string `json:"genres"`
}

type GenreCatalogPage struct {
	Anime       []GenreCatalogAnime `json:"anime"`
	HasNextPage bool                `json:"hasNextPage"`
	Page        int                 `json:"page"`
}

const aniListGraphQLEndpoint = "https://graphql.anilist.co"

var aniListGenreHTTPClient = &http.Client{Timeout: 20 * time.Second}

var supportedAniListGenres = map[string]struct{}{
	"Action": {}, "Adventure": {}, "Comedy": {}, "Drama": {}, "Ecchi": {},
	"Fantasy": {}, "Horror": {}, "Mahou Shoujo": {}, "Mecha": {}, "Music": {},
	"Mystery": {}, "Psychological": {}, "Romance": {}, "Sci-Fi": {},
	"Slice of Life": {}, "Sports": {}, "Supernatural": {}, "Thriller": {},
}

func NewApp() *App {
	return &App{
		client: goanime.NewClient(),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

func StartupHandler(app *App) func(context.Context) {
	return app.startup
}

func (a *App) getDataFilePath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("obter diretório pessoal: %w", err)
	}
	dir := filepath.Join(home, ".local", "share", "goanime-gui")
	return filepath.Join(dir, "userdata.json"), nil
}

func (a *App) CarregarDadosUsuario() (UserData, error) {
	data := UserData{
		Favorites: []*types.Anime{},
		Watched:   make(map[string]bool),
	}
	path, err := a.getDataFilePath()
	if err != nil {
		return data, err
	}
	bytes, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return data, nil
	}
	if err != nil {
		return data, fmt.Errorf("ler dados do usuário: %w", err)
	}
	if err := json.Unmarshal(bytes, &data); err != nil {
		return UserData{}, fmt.Errorf("decodificar dados do usuário: %w", err)
	}
	if data.Watched == nil {
		data.Watched = make(map[string]bool)
	}
	if data.Favorites == nil {
		data.Favorites = []*types.Anime{}
	}
	return data, nil
}

func (a *App) salvarDadosUsuario(data UserData) error {
	bytes, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return err
	}
	path, err := a.getDataFilePath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return fmt.Errorf("criar diretório de dados: %w", err)
	}
	if err := os.WriteFile(path, bytes, 0644); err != nil {
		return fmt.Errorf("salvar dados do usuário: %w", err)
	}
	return nil
}

// 1. Buscar animes
func (a *App) BuscarAnime(nome string) ([]*types.Anime, error) {
	return a.client.SearchAnime(nome, nil)
}

func (a *App) BuscarPopulares() ([]*types.Anime, error) {
	source := types.SourceAnimesFHD
	return a.client.SearchAnime("", &source)
}

// BuscarAnimePorGenero carrega uma página de títulos populares do gênero no AniList.
func (a *App) BuscarAnimePorGenero(genre string, page int) (GenreCatalogPage, error) {
	if a.ctx == nil {
		return GenreCatalogPage{}, errors.New("contexto do Wails ainda não foi inicializado")
	}
	ctx, cancel := context.WithTimeout(a.ctx, 25*time.Second)
	defer cancel()
	return buscarAnimePorGenero(ctx, genre, page, aniListGenreHTTPClient, aniListGraphQLEndpoint)
}

func buscarAnimePorGenero(ctx context.Context, genre string, page int, client *http.Client, endpoint string) (GenreCatalogPage, error) {
	if _, ok := supportedAniListGenres[genre]; !ok {
		return GenreCatalogPage{}, fmt.Errorf("gênero não suportado: %q", genre)
	}
	if page < 1 {
		return GenreCatalogPage{}, errors.New("a página deve ser maior que zero")
	}
	if client == nil {
		return GenreCatalogPage{}, errors.New("cliente do catálogo AniList não configurado")
	}

	const query = `query ($genre: String!, $page: Int!) {
  Page(page: $page, perPage: 24) {
    pageInfo { hasNextPage }
    media(type: ANIME, genre: $genre, sort: POPULARITY_DESC) {
      id
      title { romaji english }
      coverImage { large }
      genres
      isAdult
    }
  }
}`
	payload, err := json.Marshal(map[string]any{
		"query":     query,
		"variables": map[string]any{"genre": genre, "page": page},
	})
	if err != nil {
		return GenreCatalogPage{}, fmt.Errorf("codificar consulta do catálogo: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return GenreCatalogPage{}, fmt.Errorf("criar consulta do catálogo AniList: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return GenreCatalogPage{}, fmt.Errorf("consultar catálogo AniList: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return GenreCatalogPage{}, fmt.Errorf("AniList respondeu com HTTP %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20+1))
	if err != nil {
		return GenreCatalogPage{}, fmt.Errorf("ler resposta do catálogo AniList: %w", err)
	}
	if len(body) > 4<<20 {
		return GenreCatalogPage{}, errors.New("resposta do catálogo AniList excede o limite permitido")
	}

	var result struct {
		Data struct {
			Page struct {
				PageInfo struct {
					HasNextPage bool `json:"hasNextPage"`
				} `json:"pageInfo"`
				Media []struct {
					ID      int      `json:"id"`
					IsAdult bool     `json:"isAdult"`
					Genres  []string `json:"genres"`
					Title   struct {
						Romaji  string `json:"romaji"`
						English string `json:"english"`
					} `json:"title"`
					CoverImage struct {
						Large string `json:"large"`
					} `json:"coverImage"`
				} `json:"media"`
			} `json:"Page"`
		} `json:"data"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return GenreCatalogPage{}, fmt.Errorf("decodificar resposta do catálogo AniList: %w", err)
	}
	if len(result.Errors) > 0 {
		return GenreCatalogPage{}, fmt.Errorf("consulta do catálogo AniList: %s", result.Errors[0].Message)
	}
	if result.Data.Page.Media == nil {
		return GenreCatalogPage{}, errors.New("AniList não retornou a lista de animes")
	}
	items := make([]GenreCatalogAnime, 0, len(result.Data.Page.Media))
	for _, anime := range result.Data.Page.Media {
		if anime.IsAdult {
			continue
		}
		name := strings.TrimSpace(anime.Title.English)
		if name == "" {
			name = strings.TrimSpace(anime.Title.Romaji)
		}
		if anime.ID <= 0 || name == "" {
			continue
		}
		items = append(items, GenreCatalogAnime{
			ID:       anime.ID,
			Name:     name,
			ImageURL: anime.CoverImage.Large,
			Genres:   anime.Genres,
		})
	}
	return GenreCatalogPage{
		Anime:       items,
		HasNextPage: result.Data.Page.PageInfo.HasNextPage,
		Page:        page,
	}, nil
}

// 2. Listar episódios
func (a *App) PegarEpisodios(animeURL string, sourceName string) ([]*types.Episode, error) {
	source, err := types.ParseSource(sourceName)
	if err != nil {
		return nil, err
	}
	return a.client.GetAnimeEpisodes(animeURL, source)
}

func (a *App) PegarTemporadas(anime *types.Anime) ([]*types.Season, error) {
	if anime == nil {
		return nil, errors.New("anime inválido")
	}
	source, err := types.ParseSource(anime.Source)
	if err != nil {
		return nil, err
	}
	if !source.IsCatalog() {
		return []*types.Season{}, nil
	}
	return a.client.GetSeasons(anime)
}

func (a *App) PegarEpisodiosDaTemporada(anime *types.Anime, season int, audio string) ([]*types.Episode, error) {
	if anime == nil {
		return nil, errors.New("anime inválido")
	}
	if season < 1 {
		return nil, errors.New("a temporada deve ser maior que zero")
	}
	return a.client.GetSeasonEpisodes(anime, season, audio)
}

// 3. Assistir no MPV e marcar automaticamente como assistido
func (a *App) AssistirEpisodio(anime *types.Anime, episodio *types.Episode) error {
	streamURL, _, err := a.client.GetEpisodeStreamURL(anime, episodio, nil)
	if err != nil {
		return err
	}
	cmd := exec.Command("mpv", streamURL)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("iniciar MPV: %w", err)
	}
	if err := a.AlternarAssistido(chaveEpisodio(anime, episodio), true); err != nil {
		return fmt.Errorf("MPV foi iniciado, mas não foi possível salvar o progresso: %w", err)
	}
	return nil
}

// 4. Escolher pasta de download nativa do Linux
func (a *App) EscolherPastaDownload() (string, error) {
	if a.ctx == nil {
		return "", errors.New("contexto do Wails ainda não foi inicializado")
	}
	folder, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Selecione a pasta para salvar os animes",
	})
	if err != nil {
		return "", err
	}
	if folder != "" {
		a.setDownloadFolder(folder)
	}
	return folder, nil
}

// 5. Baixar episódio direto na pasta selecionada
func (a *App) BaixarEpisodioNaPasta(nome string, numeroEp string, pasta string) (string, error) {
	return a.BaixarEpisodioNaPastaComFonteETemporada(nome, numeroEp, "", pasta, 0)
}

func (a *App) BaixarEpisodioNaPastaComFonte(nome string, numeroEp string, fonte string, pasta string) (string, error) {
	return a.BaixarEpisodioNaPastaComFonteETemporada(nome, numeroEp, fonte, pasta, 0)
}

func (a *App) BaixarEpisodioNaPastaComFonteETemporada(nome string, numeroEp string, fonte string, pasta string, season int) (string, error) {
	if nome == "" || numeroEp == "" {
		return "", errors.New("anime e episódio são obrigatórios")
	}
	if season < 0 {
		return "", errors.New("a temporada não pode ser negativa")
	}
	if a.ctx == nil {
		return "", errors.New("contexto do Wails ainda não foi inicializado")
	}
	if !a.downloadMu.TryLock() {
		return "", errors.New("já existe um download em andamento")
	}

	outputDir, err := a.resolveDownloadFolder(pasta)
	if err != nil {
		a.downloadMu.Unlock()
		return "", err
	}
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		a.downloadMu.Unlock()
		return "", fmt.Errorf("preparar pasta de download: %w", err)
	}
	a.setDownloadFolder(outputDir)
	before, err := scanDownloadFiles(outputDir)
	if err != nil {
		a.downloadMu.Unlock()
		return "", fmt.Errorf("verificar pasta de download: %w", err)
	}

	args := []string{"-d", "-o", outputDir}
	if season > 0 {
		args = []string{"-dm", "--type", "tv", "-o", outputDir}
	}
	if fonte != "" {
		args = append(args, "--source", cliSourceSelector(fonte))
	}
	if season > 0 {
		args = append(args, nome, fmt.Sprint(season), numeroEp)
	} else {
		args = append(args, nome, numeroEp)
	}
	downloadCtx, cancel := context.WithCancel(a.ctx)
	cmd, err := newGoAnimeCommand(downloadCtx, args)
	if err != nil {
		cancel()
		a.downloadMu.Unlock()
		return "", err
	}
	configureCancelableCommand(cmd)
	var output downloadOutputBuffer
	cmd.Stdout = &output
	cmd.Stderr = &output
	if err := cmd.Start(); err != nil {
		cancel()
		a.downloadMu.Unlock()
		return "", fmt.Errorf("iniciar download: %w", err)
	}

	progress := DownloadProgress{
		ID:      fmt.Sprintf("download-%d", a.downloadSequence.Add(1)),
		Anime:   nome,
		Episode: numeroEp,
		Season:  season,
		State:   "downloading",
	}
	a.downloadStateMu.Lock()
	a.activeDownloadID = progress.ID
	a.cancelActiveDownload = cancel
	a.downloadStateMu.Unlock()
	a.emitDownloadProgress(progress)
	go a.monitorDownload(downloadCtx, cancel, cmd, outputDir, before, progress, &output)
	return progress.ID, nil
}

func (a *App) CancelarDownload(id string) error {
	if id == "" {
		return errors.New("identificador de download é obrigatório")
	}

	a.downloadStateMu.Lock()
	if id != a.activeDownloadID || a.cancelActiveDownload == nil {
		a.downloadStateMu.Unlock()
		return errors.New("download não está ativo")
	}
	cancel := a.cancelActiveDownload
	a.downloadStateMu.Unlock()

	cancel()
	return nil
}

func (a *App) BaixarEpisodio(nome string, numeroEp string) (string, error) {
	return a.BaixarEpisodioNaPasta(nome, numeroEp, "")
}

func (a *App) ListarDownloads(pasta string) ([]DownloadedFile, error) {
	dir, err := a.resolveDownloadFolder(pasta)
	if err != nil {
		return nil, err
	}
	a.setDownloadFolder(dir)

	info, err := os.Stat(dir)
	if errors.Is(err, os.ErrNotExist) {
		return []DownloadedFile{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("acessar pasta de downloads: %w", err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("o caminho de downloads não é uma pasta: %s", dir)
	}

	files := make([]DownloadedFile, 0)
	err = filepath.Walk(dir, func(path string, fileInfo os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !fileInfo.Mode().IsRegular() || !isVideoFile(path) {
			return nil
		}
		files = append(files, DownloadedFile{
			Name:     fileInfo.Name(),
			Path:     path,
			Size:     fileInfo.Size(),
			Modified: fileInfo.ModTime(),
		})
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("listar arquivos baixados: %w", err)
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].Modified.After(files[j].Modified)
	})
	return files, nil
}

func (a *App) AbrirDownload(path string) error {
	if path == "" {
		return errors.New("caminho do arquivo é obrigatório")
	}
	dir, err := a.resolveDownloadFolder("")
	if err != nil {
		return err
	}
	a.folderMu.RLock()
	if a.downloadFolder != "" {
		dir = a.downloadFolder
	}
	a.folderMu.RUnlock()

	absolutePath, err := filepath.Abs(path)
	if err != nil {
		return fmt.Errorf("resolver caminho do arquivo: %w", err)
	}
	relativePath, err := filepath.Rel(dir, absolutePath)
	if err != nil {
		return fmt.Errorf("validar caminho do arquivo: %w", err)
	}
	if relativePath == "." || relativePath == ".." ||
		strings.HasPrefix(relativePath, ".."+string(os.PathSeparator)) {
		return errors.New("o arquivo não está dentro da pasta de downloads")
	}
	if !isVideoFile(absolutePath) {
		return errors.New("formato de vídeo não suportado")
	}
	info, err := os.Lstat(absolutePath)
	if err != nil {
		return fmt.Errorf("acessar arquivo baixado: %w", err)
	}
	if !info.Mode().IsRegular() {
		return errors.New("o caminho selecionado não é um arquivo")
	}
	cmd := exec.Command("mpv", absolutePath)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("iniciar MPV: %w", err)
	}
	return nil
}

func (a *App) ExcluirDownload(path string, pasta string) error {
	if path == "" {
		return errors.New("caminho do arquivo é obrigatório")
	}
	if !a.downloadMu.TryLock() {
		return errors.New("não é possível excluir arquivos enquanto há um download em andamento")
	}
	defer a.downloadMu.Unlock()

	dir, err := a.resolveDownloadFolder(pasta)
	if err != nil {
		return err
	}
	root, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return fmt.Errorf("resolver pasta de downloads: %w", err)
	}
	absolutePath, err := filepath.Abs(path)
	if err != nil {
		return fmt.Errorf("resolver caminho do arquivo: %w", err)
	}
	info, err := os.Lstat(absolutePath)
	if err != nil {
		return fmt.Errorf("acessar arquivo baixado: %w", err)
	}
	if !info.Mode().IsRegular() {
		return errors.New("o caminho selecionado não é um arquivo regular")
	}
	if !isVideoFile(absolutePath) {
		return errors.New("formato de vídeo não suportado")
	}
	resolvedPath, err := filepath.EvalSymlinks(absolutePath)
	if err != nil {
		return fmt.Errorf("resolver destino do arquivo: %w", err)
	}
	if err := ensurePathWithin(root, resolvedPath); err != nil {
		return err
	}
	resolvedInfo, err := os.Lstat(resolvedPath)
	if err != nil {
		return fmt.Errorf("acessar destino do arquivo: %w", err)
	}
	if !resolvedInfo.Mode().IsRegular() {
		return errors.New("o caminho selecionado não é um arquivo regular")
	}
	if err := os.Remove(resolvedPath); err != nil {
		return fmt.Errorf("excluir arquivo baixado: %w", err)
	}
	return nil
}

func ensurePathWithin(root, path string) error {
	relativePath, err := filepath.Rel(root, path)
	if err != nil {
		return fmt.Errorf("validar caminho do arquivo: %w", err)
	}
	if relativePath == "." || relativePath == ".." ||
		strings.HasPrefix(relativePath, ".."+string(os.PathSeparator)) {
		return errors.New("o arquivo não está dentro da pasta de downloads")
	}
	return nil
}

func (a *App) resolveDownloadFolder(folder string) (string, error) {
	if folder == "" {
		a.folderMu.RLock()
		folder = a.downloadFolder
		a.folderMu.RUnlock()
	}
	if folder == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("obter diretório pessoal: %w", err)
		}
		folder = filepath.Join(home, ".local", "goanime", "downloads", "anime")
	}
	absoluteFolder, err := filepath.Abs(folder)
	if err != nil {
		return "", fmt.Errorf("resolver pasta de downloads: %w", err)
	}
	return filepath.Clean(absoluteFolder), nil
}

func (a *App) setDownloadFolder(folder string) {
	a.folderMu.Lock()
	a.downloadFolder = folder
	a.folderMu.Unlock()
}

func isVideoFile(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".avi", ".m4v", ".mkv", ".mov", ".mp4", ".ts", ".webm":
		return true
	default:
		return false
	}
}

func cliSourceSelector(source string) string {
	switch strings.ToLower(strings.TrimSpace(source)) {
	case "animefire.io":
		return "animefire"
	case "animesroll":
		return "anroll"
	default:
		return strings.ToLower(strings.TrimSpace(source))
	}
}

func newGoAnimeCommand(ctx context.Context, args []string) (*exec.Cmd, error) {
	if binary, err := exec.LookPath("goanime"); err == nil {
		return exec.CommandContext(ctx, binary, args...), nil
	}

	root, err := findGoAnimeRepository()
	if err != nil {
		return nil, fmt.Errorf("GoAnime CLI não encontrado no PATH e o código-fonte do projeto não foi localizado; instale o executável goanime ou rode o app dentro do projeto: %w", err)
	}
	goBinary, err := exec.LookPath("go")
	if err != nil {
		return nil, fmt.Errorf("goanime não está no PATH e o comando go não está disponível para executar ./cmd/goanime: %w", err)
	}
	commandArgs := append([]string{"run", "./cmd/goanime"}, args...)
	cmd := exec.CommandContext(ctx, goBinary, commandArgs...)
	cmd.Dir = root
	return cmd, nil
}

func findGoAnimeRepository() (string, error) {
	starts := make([]string, 0, 2)
	if currentDir, err := os.Getwd(); err == nil {
		starts = append(starts, currentDir)
	}
	if executable, err := os.Executable(); err == nil {
		starts = append(starts, filepath.Dir(executable))
	}

	for _, start := range starts {
		dir, err := filepath.Abs(start)
		if err != nil {
			continue
		}
		for {
			moduleFile, moduleErr := os.ReadFile(filepath.Join(dir, "go.mod"))
			cliFile := filepath.Join(dir, "cmd", "goanime", "main.go")
			if moduleErr == nil && strings.Contains(string(moduleFile), "module github.com/alvarorichard/Goanime/v2") {
				if _, cliErr := os.Stat(cliFile); cliErr == nil {
					return dir, nil
				}
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	return "", errors.New("não encontrei a raiz do repositório GoAnime")
}

func (a *App) emitDownloadProgress(progress DownloadProgress) {
	runtime.EventsEmit(a.ctx, "download-progress", progress)
}

func (a *App) clearActiveDownload(id string) {
	a.downloadStateMu.Lock()
	defer a.downloadStateMu.Unlock()
	if a.activeDownloadID == id {
		a.activeDownloadID = ""
		a.cancelActiveDownload = nil
	}
}

func (a *App) monitorDownload(
	downloadCtx context.Context,
	cancel context.CancelFunc,
	cmd *exec.Cmd,
	outputDir string,
	before map[string]os.FileInfo,
	progress DownloadProgress,
	output *downloadOutputBuffer,
) {
	defer a.downloadMu.Unlock()
	defer a.clearActiveDownload(progress.ID)
	defer cancel()

	done := make(chan error, 1)
	go func() {
		done <- cmd.Wait()
	}()
	ticker := time.NewTicker(700 * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			bytesWritten, err := downloadBytesWritten(outputDir, before)
			if err != nil {
				progress.Detail = fmt.Sprintf("Progresso indisponível: %v", err)
			} else {
				progress.Bytes = bytesWritten
				progress.Detail = ""
			}
			progress.Output = output.String()
			a.emitDownloadProgress(progress)
		case err := <-done:
			bytesWritten, scanErr := downloadBytesWritten(outputDir, before)
			if scanErr != nil {
				progress.Detail = fmt.Sprintf("Não foi possível ler o tamanho baixado: %v", scanErr)
			} else {
				progress.Bytes = bytesWritten
			}
			progress.Output = strings.TrimSpace(output.String())
			if downloadCtx.Err() != nil && err != nil {
				progress.State = "cancelled"
			} else if err != nil {
				progress.State = "failed"
				progress.Error = err.Error()
			} else {
				progress.State = "completed"
			}
			a.emitDownloadProgress(progress)
			return
		}
	}
}

func scanDownloadFiles(root string) (map[string]os.FileInfo, error) {
	files := make(map[string]os.FileInfo)
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if !info.IsDir() {
			files[path] = info
		}
		return nil
	})
	return files, err
}

func downloadBytesWritten(root string, before map[string]os.FileInfo) (int64, error) {
	current, err := scanDownloadFiles(root)
	if err != nil {
		return 0, err
	}
	var written int64
	for path, info := range current {
		previous, existed := before[path]
		if !existed {
			written += info.Size()
		} else if info.Size() > previous.Size() {
			written += info.Size() - previous.Size()
		} else if info.ModTime().After(previous.ModTime()) {
			written += info.Size()
		}
	}
	return written, nil
}

// 6. Adicionar ou remover dos favoritos
func (a *App) AlternarFavorito(anime *types.Anime) (UserData, error) {
	if anime == nil || anime.URL == "" {
		return UserData{}, errors.New("anime inválido")
	}
	data, err := a.CarregarDadosUsuario()
	if err != nil {
		return UserData{}, err
	}
	idx := -1
	for i, fav := range data.Favorites {
		if fav != nil && fav.URL == anime.URL {
			idx = i
			break
		}
	}
	if idx >= 0 {
		data.Favorites = append(data.Favorites[:idx], data.Favorites[idx+1:]...)
	} else {
		data.Favorites = append(data.Favorites, anime)
	}
	if err := a.salvarDadosUsuario(data); err != nil {
		return UserData{}, err
	}
	return data, nil
}

// 7. Marcar ou desmarcar episódio como assistido
func (a *App) AlternarAssistido(chaveEp string, status bool) error {
	if chaveEp == "" {
		return errors.New("identificador do episódio é obrigatório")
	}
	data, err := a.CarregarDadosUsuario()
	if err != nil {
		return err
	}
	if status {
		data.Watched[chaveEp] = true
	} else {
		delete(data.Watched, chaveEp)
	}
	return a.salvarDadosUsuario(data)
}

func chaveEpisodio(anime *types.Anime, episodio *types.Episode) string {
	return anime.URL + "|" + episodio.URL
}
