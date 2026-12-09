import React, { useEffect, useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './App.css';
import {
  AlternarAssistido,
  AlternarFavorito,
  AssistirEpisodio,
  BaixarEpisodioNaPastaComFonte,
  BaixarEpisodioNaPastaComFonteETemporada,
  BuscarAnime,
  BuscarAnimePorGenero,
  BuscarPopulares,
  CancelarDownload,
  CarregarDadosUsuario,
  ExcluirDownload,
  EscolherPastaDownload,
  ListarDownloads,
  AbrirDownload,
  PegarEpisodios,
  PegarEpisodiosDaTemporada,
  PegarTemporadas,
} from './wailsjs/go/gui/App';
import { EventsOn } from './wailsjs/runtime/runtime';

const emptyUserData = { favorites: [], watched: {} };
const genreOptions = [
  { value: 'Action', label: 'Ação' },
  { value: 'Adventure', label: 'Aventura' },
  { value: 'Comedy', label: 'Comédia' },
  { value: 'Drama', label: 'Drama' },
  { value: 'Ecchi', label: 'Ecchi' },
  { value: 'Fantasy', label: 'Fantasia' },
  { value: 'Horror', label: 'Terror' },
  { value: 'Mahou Shoujo', label: 'Mahou Shoujo' },
  { value: 'Mecha', label: 'Mecha' },
  { value: 'Music', label: 'Música' },
  { value: 'Mystery', label: 'Mistério' },
  { value: 'Psychological', label: 'Psicológico' },
  { value: 'Romance', label: 'Romance' },
  { value: 'Sci-Fi', label: 'Ficção científica' },
  { value: 'Slice of Life', label: 'Cotidiano' },
  { value: 'Sports', label: 'Esportes' },
  { value: 'Supernatural', label: 'Sobrenatural' },
  { value: 'Thriller', label: 'Suspense' },
];

function normalizeUserData(data) {
  const favorites = data?.favorites ?? data?.Favorites;
  const watched = data?.watched ?? data?.Watched;
  return {
    favorites: Array.isArray(favorites) ? favorites : [],
    watched: watched && typeof watched === 'object' ? watched : {},
  };
}

function errorMessage(error) {
  return error?.message || String(error);
}

function episodeKey(anime, episode) {
  return `${anime.URL}|${episode.URL}`;
}

function episodeNumber(episode, index) {
  return episode.Number || episode.Num || index + 1;
}

function normalizeAnimeTitle(title) {
  return String(title || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+\d+(?:[.,]\d+)?\s+A\d+\b/gi, '')
    .replace(/\s+\(\d{4}\)$/g, '')
    .replace(/\s*[\[(][^\])]*(?:dublado|legendado|dubbed|subbed|subtitled|pt[- ]?br|english sub|portuguese)[^\])]*[\])]\s*$/gi, '')
    .replace(/\s*(?:[-:]\s*)?(?:dublado|legendado|dubbed|subbed|subtitled|pt[- ]?br|english sub|portuguese)\s*$/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sourceLanguageFor(source) {
  switch (String(source || '').toLowerCase()) {
    case 'hianime':
    case 'miruro':
      return 'en';
    case 'animefire.io':
    case 'goyabu':
    case 'startflix':
    case 'topcine':
    case 'animesdigital':
    case 'animedrive':
    case 'animesroll':
    case 'animesfhd':
      return 'pt-br';
    default:
      return '';
  }
}

function isEpisodeDownloaded(files, anime, episode, index) {
  const number = String(episodeNumber(episode, index));
  const season = Number(episode?.Season) || 1;
  const title = normalizeAnimeTitle(anime?.Name);
  if (!title || !/^\d+$/.test(number)) return false;

  const episodeMarker = new RegExp(`(?:^|[^a-z0-9])s0*${season}e0*${Number(number)}(?:[^0-9]|$)`, 'i');
  return files.some((file) => {
    const path = normalizeAnimeTitle(file.path || file.name);
    return path.includes(title) && episodeMarker.test(file.name || file.path || '');
  });
}

function compareEpisodeEntries(left, right) {
  const leftNumber = String(episodeNumber(left.episode, left.index)).replace(',', '.');
  const rightNumber = String(episodeNumber(right.episode, right.index)).replace(',', '.');
  const leftValue = Number(leftNumber);
  const rightValue = Number(rightNumber);
  if (Number.isFinite(leftValue) && Number.isFinite(rightValue) && leftValue !== rightValue) {
    return leftValue - rightValue;
  }
  return leftNumber.localeCompare(rightNumber, 'pt-BR', { numeric: true, sensitivity: 'base' }) ||
    left.index - right.index;
}

function normalizeDownload(update) {
  return {
    ID: update?.id ?? update?.ID,
    Anime: update?.anime ?? update?.Anime ?? '',
    Episode: update?.episode ?? update?.Episode ?? '',
    Season: update?.season ?? update?.Season ?? 0,
    State: update?.state ?? update?.State ?? 'downloading',
    Bytes: update?.bytes ?? update?.Bytes ?? 0,
    Error: update?.error ?? update?.Error ?? '',
    Detail: update?.detail ?? update?.Detail ?? '',
    Output: update?.output ?? update?.Output ?? '',
  };
}

function cleanTerminalOutput(output) {
  return String(output || '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n?/g, '\n');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** unitIndex).toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function App() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [popularAnimes, setPopularAnimes] = useState([]);
  const [homeListMode, setHomeListMode] = useState('popular');
  const [userData, setUserData] = useState(emptyUserData);
  const [selectedAnime, setSelectedAnime] = useState(null);
  const [episodes, setEpisodes] = useState([]);
  const [seasons, setSeasons] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState(0);
  const [selectedAudio, setSelectedAudio] = useState('');
  const [episodeOrder, setEpisodeOrder] = useState(
    () => (window.localStorage.getItem('goanime-episode-order') === 'desc' ? 'desc' : 'asc'),
  );
  const [selectedGenre, setSelectedGenre] = useState('');
  const [genreCatalog, setGenreCatalog] = useState([]);
  const [genrePage, setGenrePage] = useState(1);
  const [genreHasNextPage, setGenreHasNextPage] = useState(false);
  const [genreLoading, setGenreLoading] = useState(false);
  const [catalogSearchTitle, setCatalogSearchTitle] = useState('');
  const [downloads, setDownloads] = useState([]);
  const [expandedDownloadLogs, setExpandedDownloadLogs] = useState({});
  const [cancellingDownloadId, setCancellingDownloadId] = useState('');
  const [activeTab, setActiveTab] = useState('search');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sourceLanguage, setSourceLanguage] = useState('all');
  const [downloadFolder, setDownloadFolder] = useState(
    () => window.localStorage.getItem('goanime-download-folder') || '',
  );
  const [downloadedFiles, setDownloadedFiles] = useState([]);
  const [downloadListVersion, setDownloadListVersion] = useState(0);
  const [downloadListLoading, setDownloadListLoading] = useState(false);
  const [downloadListError, setDownloadListError] = useState('');
  const [deleteConfirmPath, setDeleteConfirmPath] = useState('');
  const [deletingPath, setDeletingPath] = useState('');
  const [loading, setLoading] = useState(false);
  const [homeLoading, setHomeLoading] = useState(true);
  const [showFolderNotice, setShowFolderNotice] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    window.localStorage.setItem('goanime-episode-order', episodeOrder);
  }, [episodeOrder]);

  useEffect(() => {
    let active = true;
    CarregarDadosUsuario()
      .then((data) => {
        if (active) setUserData(normalizeUserData(data));
      })
      .catch((loadError) => {
        if (active) setError(`Não foi possível carregar seus dados: ${errorMessage(loadError)}`);
      });

    async function loadInitialList() {
      let popularError;
      try {
        const found = await BuscarPopulares();
        if (found?.length) {
          if (active) {
            setPopularAnimes(found.slice(0, 50));
            setHomeListMode('popular');
            setHomeLoading(false);
          }
          return;
        }
      } catch (loadError) {
        popularError = loadError;
      }

      try {
        const found = await BuscarAnime('');
        const sorted = (found || []).sort((a, b) =>
          (a.Name || '').localeCompare(b.Name || '', 'pt-BR'),
        );
        if (!sorted.length) throw new Error('as fontes não retornaram animes');
        if (active) {
          setPopularAnimes(sorted.slice(0, 10));
          setHomeListMode('alphabetical');
        }
      } catch (fallbackError) {
        if (active) {
          const popularMessage = popularError
            ? `Busca popular: ${errorMessage(popularError)}. `
            : '';
          setError(
            `${popularMessage}Não foi possível carregar a lista inicial: ${errorMessage(fallbackError)}`,
          );
        }
      } finally {
        if (active) setHomeLoading(false);
      }
    }

    loadInitialList();
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () =>
      EventsOn('download-progress', (update) => {
        const normalized = normalizeDownload(update);
        if (normalized.State !== 'downloading') {
          setDownloadListVersion((version) => version + 1);
          setCancellingDownloadId((current) => (current === normalized.ID ? '' : current));
        }
        setDownloads((current) => {
          const existing = current.some((download) => download.ID === normalized.ID);
          if (!existing) return [normalized, ...current];
          return current.map((download) =>
            download.ID === normalized.ID ? { ...download, ...normalized } : download,
          );
        });
      }),
    [],
  );

  useEffect(() => {
    if (activeTab !== 'downloads' && !selectedAnime) return undefined;

    let active = true;
    if (activeTab === 'downloads') setDownloadListLoading(true);
    setDownloadListError('');
    ListarDownloads(downloadFolder)
      .then((files) => {
        if (active) setDownloadedFiles(files || []);
      })
      .catch((listError) => {
        if (active) setDownloadListError(`Não foi possível listar os downloads: ${errorMessage(listError)}`);
      })
      .finally(() => {
        if (active && activeTab === 'downloads') setDownloadListLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeTab, downloadFolder, downloadListVersion, selectedAnime]);

  const sourceList =
    activeTab === 'favorites'
      ? userData.favorites
      : query.trim()
        ? results
        : popularAnimes;
  const baseList = sourceList.filter((anime) => anime?.URL);
  const sources = useMemo(
    () => [...new Set(baseList.map((anime) => anime.Source).filter(Boolean))].sort(),
    [baseList],
  );
  const visibleAnimes = useMemo(
    () =>
      baseList.filter(
        (anime) =>
          (sourceFilter === 'all' || anime.Source === sourceFilter) &&
          (sourceLanguage === 'all' || sourceLanguageFor(anime.Source) === sourceLanguage),
      ),
    [baseList, sourceFilter, sourceLanguage],
  );
  const activeDownloadCount = downloads.filter(
    (download) => download.State === 'downloading',
  ).length;
  const hasActiveDownload = activeDownloadCount > 0;
  const orderedEpisodes = useMemo(
    () =>
      episodes
        .map((episode, index) => ({ episode, index }))
        .sort((left, right) => {
          const order = compareEpisodeEntries(left, right);
          return episodeOrder === 'desc' ? -order : order;
        }),
    [episodes, episodeOrder],
  );
  const selectedSeasonInfo = seasons.find((season) => season.Number === selectedSeason);
  const showingGenreCatalog =
    activeTab === 'search' && Boolean(selectedGenre) && !query.trim();

  const isFavorite = (anime) =>
    userData.favorites.some((favorite) => favorite?.URL === anime.URL);

  async function handleSearch(event) {
    event.preventDefault();
    const searchTerm = query.trim();
    if (!searchTerm) return;

    setLoading(true);
    setError('');
    setNotice('');
    setSelectedAnime(null);
    setEpisodes([]);
    setActiveTab('search');
    setSourceFilter('all');
    setSelectedGenre('');
    setCatalogSearchTitle('');
    try {
      const found = await BuscarAnime(searchTerm);
      setResults(found || []);
    } catch (searchError) {
      setResults([]);
      setError(`Erro ao buscar anime: ${errorMessage(searchError)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectGenre(event) {
    const genre = event.target.value;
    setSelectedGenre(genre);
    setCatalogSearchTitle('');
    setQuery('');
    setResults([]);
    setGenreCatalog([]);
    setGenrePage(1);
    setGenreHasNextPage(false);
    setActiveTab('search');
    setSourceFilter('all');
    setError('');
    if (!genre) return;

    setGenreLoading(true);
    try {
      const page = await BuscarAnimePorGenero(genre, 1);
      setGenreCatalog(page?.anime ?? page?.Anime ?? []);
      setGenrePage(page?.page ?? page?.Page ?? 1);
      setGenreHasNextPage(page?.hasNextPage ?? page?.HasNextPage ?? false);
    } catch (genreError) {
      setError(`Erro ao carregar a categoria: ${errorMessage(genreError)}`);
    } finally {
      setGenreLoading(false);
    }
  }

  async function handleLoadMoreGenres() {
    if (!selectedGenre || genreLoading || !genreHasNextPage) return;
    setGenreLoading(true);
    setError('');
    try {
      const page = await BuscarAnimePorGenero(selectedGenre, genrePage + 1);
      const found = page?.anime ?? page?.Anime ?? [];
      setGenreCatalog((current) => [...current, ...found]);
      setGenrePage(page?.page ?? page?.Page ?? genrePage + 1);
      setGenreHasNextPage(page?.hasNextPage ?? page?.HasNextPage ?? false);
    } catch (genreError) {
      setError(`Erro ao carregar mais animes: ${errorMessage(genreError)}`);
    } finally {
      setGenreLoading(false);
    }
  }

  async function handleSelectCatalogAnime(anime) {
    const title = anime.name || anime.Name;
    setCatalogSearchTitle(title);
    setQuery(title);
    setActiveTab('search');
    setSourceFilter('all');
    setSourceLanguage('all');
    setResults([]);
    setLoading(true);
    setError('');
    try {
      const found = await BuscarAnime(title);
      setResults(found || []);
    } catch (searchError) {
      setError(`Erro ao procurar fontes para ${title}: ${errorMessage(searchError)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectAnime(anime) {
    setSelectedAnime(anime);
    setEpisodes([]);
    setSeasons([]);
    setSelectedSeason(0);
    setSelectedAudio('');
    setLoading(true);
    setError('');
    try {
      const foundSeasons = await PegarTemporadas(anime);
      const orderedSeasons = (foundSeasons || []).slice().sort((left, right) => left.Number - right.Number);
      if (orderedSeasons.length) {
        const season = orderedSeasons[0];
        const audio = season.Audios?.find((item) => item === 'Dublado') || season.Audios?.[0] || '';
        setSeasons(orderedSeasons);
        setSelectedSeason(season.Number);
        setSelectedAudio(audio);
        setEpisodes(await PegarEpisodiosDaTemporada(anime, season.Number, audio));
      } else {
        setEpisodes((await PegarEpisodios(anime.URL, anime.Source)) || []);
      }
    } catch (episodesError) {
      setError(`Erro ao carregar episódios: ${errorMessage(episodesError)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSeasonChange(event) {
    const seasonNumber = Number(event.target.value);
    const season = seasons.find((item) => item.Number === seasonNumber);
    const audio = season?.Audios?.find((item) => item === 'Dublado') || season?.Audios?.[0] || '';
    setSelectedSeason(seasonNumber);
    setSelectedAudio(audio);
    setEpisodes([]);
    setLoading(true);
    setError('');
    try {
      setEpisodes(await PegarEpisodiosDaTemporada(selectedAnime, seasonNumber, audio));
    } catch (episodesError) {
      setError(`Erro ao carregar episódios da temporada: ${errorMessage(episodesError)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleAudioChange(event) {
    const audio = event.target.value;
    setSelectedAudio(audio);
    setEpisodes([]);
    setLoading(true);
    setError('');
    try {
      setEpisodes(await PegarEpisodiosDaTemporada(selectedAnime, selectedSeason, audio));
    } catch (episodesError) {
      setError(`Erro ao carregar episódios no áudio selecionado: ${errorMessage(episodesError)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleFavorite(event, anime) {
    event.stopPropagation();
    setError('');
    setNotice('');
    try {
      const updated = await AlternarFavorito(anime);
      setUserData(normalizeUserData(updated));
    } catch (favoriteError) {
      setError(`Erro ao atualizar favoritos: ${errorMessage(favoriteError)}`);
    }
  }

  async function handleToggleWatched(episode, watched) {
    const key = episodeKey(selectedAnime, episode);
    setError('');
    try {
      await AlternarAssistido(key, !watched);
      setUserData((current) => {
        const nextWatched = { ...current.watched };
        if (watched) {
          delete nextWatched[key];
        } else {
          nextWatched[key] = true;
        }
        return { ...current, watched: nextWatched };
      });
    } catch (watchError) {
      setError(`Erro ao atualizar o progresso: ${errorMessage(watchError)}`);
    }
  }

  async function handleWatch(episode) {
    setError('');
    try {
      await AssistirEpisodio(selectedAnime, episode);
      const key = episodeKey(selectedAnime, episode);
      setUserData((current) => ({
        ...current,
        watched: { ...current.watched, [key]: true },
      }));
      setNotice('Episódio aberto no MPV.');
    } catch (watchError) {
      setError(`Erro ao abrir o episódio: ${errorMessage(watchError)}`);
    }
  }

  async function handleChooseFolder() {
    setError('');
    try {
      const folder = await EscolherPastaDownload();
      if (folder) {
        setDownloadFolder(folder);
        window.localStorage.setItem('goanime-download-folder', folder);
        setShowFolderNotice(true);
      }
    } catch (folderError) {
      setError(`Erro ao escolher a pasta: ${errorMessage(folderError)}`);
    }
  }

  async function handleDownload(episode) {
    setError('');
    setNotice('');
    try {
      const episodeName = String(episodeNumber(episode, episodes.indexOf(episode)));
      const season = Number(episode.Season) || 0;
      const id = season > 0
        ? await BaixarEpisodioNaPastaComFonteETemporada(
          selectedAnime.Name,
          episodeName,
          selectedAnime.Source,
          downloadFolder,
          season,
        )
        : await BaixarEpisodioNaPastaComFonte(
          selectedAnime.Name,
          episodeName,
          selectedAnime.Source,
          downloadFolder,
        );
      setDownloads((current) =>
        current.some((download) => download.ID === id)
          ? current
          : [
              {
                ID: id,
                Anime: selectedAnime.Name,
                Episode: episodeName,
                Season: season,
                State: 'downloading',
                Bytes: 0,
              },
              ...current,
            ],
      );
    } catch (downloadError) {
      setError(`Erro ao iniciar o download: ${errorMessage(downloadError)}`);
    }
  }

  async function handleCancelDownload(id) {
    setError('');
    setCancellingDownloadId(id);
    try {
      await CancelarDownload(id);
    } catch (cancelError) {
      setCancellingDownloadId('');
      setError(`Erro ao cancelar o download: ${errorMessage(cancelError)}`);
    }
  }

  function dismissDownload(id) {
    setDownloads((current) => current.filter((download) => download.ID !== id));
  }

  function toggleDownloadLog(id) {
    setExpandedDownloadLogs((current) => ({ ...current, [id]: !current[id] }));
  }

  async function handleOpenDownload(file) {
    setError('');
    try {
      await AbrirDownload(file.path);
    } catch (openError) {
      setError(`Erro ao abrir o arquivo: ${errorMessage(openError)}`);
    }
  }

  async function handleDeleteDownload(file) {
    setDeletingPath(file.path);
    setError('');
    try {
      await ExcluirDownload(file.path, downloadFolder);
      setDownloadedFiles((current) => current.filter((entry) => entry.path !== file.path));
      setDeleteConfirmPath('');
      setDownloadListVersion((version) => version + 1);
      setNotice(`Arquivo excluído: ${file.name}`);
    } catch (deleteError) {
      setError(`Erro ao excluir o arquivo: ${errorMessage(deleteError)}`);
    } finally {
      setDeletingPath('');
    }
  }

  function goBack() {
    setSelectedAnime(null);
    setEpisodes([]);
    setError('');
  }

  return (
    <main className="app-wrapper">
      <header className="topbar">
        <button
          className="brand"
          type="button"
          onClick={() => {
            goBack();
            setActiveTab('search');
          }}
        >
          <img className="brand-logo" src="/logo-dark.png" alt="" />
          <span>GoAnime</span>
        </button>

        <form className="search-bar" onSubmit={handleSearch}>
          <input
            aria-label="Buscar anime"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar anime..."
          />
          <button type="submit" disabled={loading}>
            {loading ? 'Aguarde...' : 'Buscar'}
          </button>
        </form>

        {!selectedAnime && activeTab === 'search' && (
          <div className="filters genre-filter">
            <select
              aria-label="Filtrar por categoria"
              value={selectedGenre}
              onChange={handleSelectGenre}
              disabled={genreLoading}
            >
              <option value="">Todas as categorias</option>
              {genreOptions.map((genre) => (
                <option key={genre.value} value={genre.value}>
                  {genre.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {!selectedAnime && activeTab !== 'downloads' && !showingGenreCatalog && (
          <div className="filters source-filter">
            <select
              aria-label="Filtrar por fonte"
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value)}
            >
              <option value="all">Todas as fontes</option>
              {sources.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </select>
          </div>
        )}

        {!selectedAnime && activeTab !== 'downloads' && !showingGenreCatalog && (
          <div className="filters language-filter">
            <select
              aria-label="Filtrar por idioma"
              value={sourceLanguage}
              onChange={(event) => setSourceLanguage(event.target.value)}
            >
              <option value="all">Todos os idiomas</option>
              <option value="pt-br">Português (PT-BR)</option>
              <option value="en">Inglês</option>
            </select>
          </div>
        )}

        <button
          className="download-nav"
          type="button"
          aria-label={`${activeDownloadCount} downloads em andamento; abrir biblioteca`}
          title="Abrir biblioteca de downloads"
          onClick={() => {
            goBack();
            setActiveTab('downloads');
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v11m0 0 4-4m-4 4-4-4M5 18v3h14v-3" />
          </svg>
          <span className="download-count">{activeDownloadCount}</span>
        </button>

        <button className="btn-folder" type="button" onClick={handleChooseFolder}>
          {downloadFolder ? 'Pasta selecionada' : 'Escolher pasta'}
        </button>
      </header>

      {downloadFolder && showFolderNotice && (
        <div className="folder-notice" title={downloadFolder}>
          <span>Downloads serão salvos em: {downloadFolder}</span>
          <button
            className="toast-close"
            type="button"
            aria-label="Fechar aviso da pasta de download"
            onClick={() => setShowFolderNotice(false)}
          >
            ×
          </button>
        </div>
      )}
      {notice && (
        <div className="toast-download" role="status">
          <span>{notice}</span>
          <button
            className="toast-close"
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setNotice('')}
          >
            ×
          </button>
        </div>
      )}
      {error && (
        <div role="alert" style={{ color: '#fecaca', marginBottom: 16 }}>
          {error}
        </div>
      )}

      {selectedAnime ? (
        <section className="details-view">
          <div className="details-header">
            <button className="btn-back" type="button" onClick={goBack}>
              Voltar
            </button>
            <h2>{selectedAnime.Name}</h2>
            <label className="episode-order">
              Ordem dos episódios
              <select
                aria-label="Ordem dos episódios"
                value={episodeOrder}
                onChange={(event) => setEpisodeOrder(event.target.value)}
              >
                <option value="asc">Início para o final</option>
                <option value="desc">Final para o início</option>
              </select>
            </label>
            <button
              className={`btn-fav ${isFavorite(selectedAnime) ? 'active' : ''}`}
              type="button"
              onClick={(event) => handleToggleFavorite(event, selectedAnime)}
            >
              {isFavorite(selectedAnime) ? '★ Favorito' : '☆ Favoritar'}
            </button>
          </div>

          {seasons.length > 0 && (
            <div className="season-controls">
              <label>
                Temporada
                <select value={selectedSeason} onChange={handleSeasonChange} disabled={loading}>
                  {seasons.map((season) => (
                    <option key={season.Number} value={season.Number}>
                      Temporada {season.Number}
                    </option>
                  ))}
                </select>
              </label>
              {(selectedSeasonInfo?.Audios?.length || 0) > 1 && (
                <label>
                  Áudio
                  <select value={selectedAudio} onChange={handleAudioChange} disabled={loading}>
                    {selectedSeasonInfo.Audios.map((audio) => (
                      <option key={audio} value={audio}>{audio}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {loading && <p>Carregando episódios...</p>}
          {downloadListError && <p role="alert">{downloadListError}</p>}
          {!loading && episodes.length === 0 && !error && <p>Nenhum episódio encontrado.</p>}

          <div className="episodes-container">
            {orderedEpisodes.map(({ episode, index }) => {
              const key = episodeKey(selectedAnime, episode);
              const watched = Boolean(userData.watched[key]);
              const downloaded = isEpisodeDownloaded(downloadedFiles, selectedAnime, episode, index);
              const activeEpisodeDownload = downloads.find(
                (download) =>
                  download.State === 'downloading' &&
                  download.Anime === selectedAnime.Name &&
                  download.Episode === String(episodeNumber(episode, index)) &&
                  (Number(download.Season) || 0) === (Number(episode.Season) || 0),
              );
              return (
                <article
                  className={`ep-row ${watched ? 'watched' : ''} ${downloaded ? 'downloaded' : ''}`}
                  key={key}
                >
                  <div className="ep-info">
                    <span>Episódio {episodeNumber(episode, index)}</span>
                    {episode.Title?.Romaji && <span>{episode.Title.Romaji}</span>}
                    {downloaded && <span className="badge-downloaded">✓ Baixado</span>}
                  </div>
                  <div className="ep-buttons">
                    <button
                      className={`badge-watched ${watched ? 'active' : ''}`}
                      type="button"
                      onClick={() => handleToggleWatched(episode, watched)}
                    >
                      {watched ? 'Assistido' : 'Marcar assistido'}
                    </button>
                    <button className="btn-watch" type="button" onClick={() => handleWatch(episode)}>
                      Assistir
                    </button>
                    {activeEpisodeDownload ? (
                      <button
                        className="btn-cancel-download"
                        type="button"
                        disabled={cancellingDownloadId === activeEpisodeDownload.ID}
                        onClick={() => handleCancelDownload(activeEpisodeDownload.ID)}
                      >
                        {cancellingDownloadId === activeEpisodeDownload.ID
                          ? 'Cancelando...'
                          : 'Cancelar download'}
                      </button>
                    ) : (
                      <button
                        className="btn-dl"
                        type="button"
                        disabled={hasActiveDownload}
                        onClick={() => handleDownload(episode)}
                      >
                        {hasActiveDownload ? 'Baixando...' : 'Baixar'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        <>
          <section className="controls-bar">
            <div className="tabs">
              <button
                className={`tab ${activeTab === 'search' ? 'active' : ''}`}
                type="button"
                onClick={() => setActiveTab('search')}
              >
                Explorar
              </button>
              <button
                className={`tab ${activeTab === 'favorites' ? 'active' : ''}`}
                type="button"
                onClick={() => setActiveTab('favorites')}
              >
                Favoritos ({userData.favorites.length})
              </button>
              <button
                className={`tab ${activeTab === 'downloads' ? 'active' : ''}`}
                type="button"
                onClick={() => setActiveTab('downloads')}
              >
                Biblioteca
              </button>
            </div>
          </section>

          {activeTab === 'downloads' ? (
            <section className="download-library">
              {downloads.length > 0 && (
                <section className="downloads-panel" aria-live="polite">
                  <h2>Atividade de download</h2>
                  {downloads.map((download) => {
                    const state = download.State || 'downloading';
                    const active = state === 'downloading';
                    const cancelling = cancellingDownloadId === download.ID;
                    const expanded = Boolean(expandedDownloadLogs[download.ID]);
                    const stateLabel =
                      state === 'completed'
                        ? 'Concluído'
                        : state === 'failed'
                          ? 'Falhou'
                          : state === 'cancelled'
                            ? 'Cancelado'
                            : cancelling
                              ? 'Cancelando...'
                              : 'Baixando';
                    return (
                      <article className={`download-item ${state}`} key={download.ID}>
                        <div className="download-item-heading">
                          <div>
                            <strong>{download.Anime}</strong>
                            <span>Episódio {download.Episode}</span>
                          </div>
                          <span className="download-state">{stateLabel}</span>
                        </div>
                        <div
                          className="download-progress"
                          role="progressbar"
                          aria-label={`Progresso do download de ${download.Anime}, episódio ${download.Episode}`}
                          aria-valuetext={
                            active
                              ? `${formatBytes(download.Bytes)} gravados; total desconhecido`
                              : stateLabel
                          }
                        >
                          <div className={`download-progress-bar ${active ? 'indeterminate' : state}`} />
                        </div>
                        <div className="download-item-footer">
                          <span>
                            {active
                              ? download.Bytes > 0
                                ? `${formatBytes(download.Bytes)} gravados`
                                : 'Preparando transferência...'
                              : state === 'completed'
                                ? `${formatBytes(download.Bytes)} baixados`
                                : state === 'cancelled'
                                  ? 'Download cancelado.'
                                  : download.Error || download.Detail || 'O processo de download falhou.'}
                          </span>
                          {download.Detail && state !== 'failed' && <span>{download.Detail}</span>}
                          {active && (
                            <button
                              className="btn-cancel-download"
                              type="button"
                              disabled={cancelling}
                              onClick={() => handleCancelDownload(download.ID)}
                            >
                              {cancelling ? 'Cancelando...' : 'Cancelar download'}
                            </button>
                          )}
                          {!active && (
                            <button
                              className="toast-close"
                              type="button"
                              aria-label="Remover download da lista"
                              onClick={() => dismissDownload(download.ID)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <button
                          className="download-details-toggle"
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => toggleDownloadLog(download.ID)}
                        >
                          {expanded ? 'Fechar terminal' : 'Exibir detalhes'}
                        </button>
                        {expanded && (
                          <div className="download-terminal">
                            <pre>
                              {cleanTerminalOutput(download.Output) || 'Aguardando saída do processo...'}
                            </pre>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              )}

              <div className="section-heading">
                <h2>Arquivos baixados</h2>
                <button
                  className="btn-folder"
                  type="button"
                  disabled={downloadListLoading}
                  onClick={() => setDownloadListVersion((version) => version + 1)}
                >
                  {downloadListLoading ? 'Atualizando...' : 'Atualizar'}
                </button>
              </div>
              {downloadListError && <p role="alert">{downloadListError}</p>}
              {downloadListLoading && downloadedFiles.length === 0 && <p>Carregando arquivos...</p>}
              {!downloadListLoading && !downloadListError && downloadedFiles.length === 0 && (
                <p>Nenhum vídeo encontrado na pasta de downloads.</p>
              )}
              {downloadedFiles.length > 0 && (
                <div className="download-library-list">
                  {downloadedFiles.map((file) => (
                    <article className="download-file" key={file.path}>
                      <div className="download-file-info">
                        <strong title={file.name}>{file.name}</strong>
                        <span className="download-file-path" title={file.path}>{file.path}</span>
                        <span>
                          {formatBytes(file.size)} ·{' '}
                          {new Date(file.modified).toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                      <button
                        className="btn-watch"
                        type="button"
                        onClick={() => handleOpenDownload(file)}
                      >
                        Abrir no MPV
                      </button>
                      {deleteConfirmPath === file.path ? (
                        <div className="delete-confirm">
                          <span>Excluir {file.name}?</span>
                          <button
                            className="btn-cancel-delete"
                            type="button"
                            disabled={deletingPath === file.path}
                            onClick={() => setDeleteConfirmPath('')}
                          >
                            Cancelar
                          </button>
                          <button
                            className="btn-delete"
                            type="button"
                            disabled={deletingPath === file.path || hasActiveDownload}
                            onClick={() => handleDeleteDownload(file)}
                          >
                            {deletingPath === file.path ? 'Excluindo...' : 'Confirmar exclusão'}
                          </button>
                        </div>
                      ) : (
                        <button
                          className="btn-delete"
                          type="button"
                          aria-label={`Excluir ${file.name}`}
                          disabled={Boolean(deletingPath) || hasActiveDownload}
                          onClick={() => setDeleteConfirmPath(file.path)}
                        >
                          Excluir
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {showingGenreCatalog ? (
                <section className="genre-catalog">
                  <div className="section-heading">
                    <div>
                      <h2>
                        Animes de {genreOptions.find((genre) => genre.value === selectedGenre)?.label}
                      </h2>
                      <span>Catálogo AniList · escolha um título para procurar fontes disponíveis</span>
                    </div>
                  </div>
                  {genreLoading && genreCatalog.length === 0 && <p>Carregando categoria...</p>}
                  {!genreLoading && genreCatalog.length === 0 && !error && (
                    <p>Nenhum anime encontrado nesta categoria.</p>
                  )}
                  {genreCatalog.length > 0 && (
                    <section className="anime-grid">
                      {genreCatalog.map((anime) => (
                        <article
                          className="anime-card"
                          key={anime.id ?? anime.ID}
                          onClick={() => handleSelectCatalogAnime(anime)}
                        >
                          <div className="card-cover">
                            {(anime.imageUrl || anime.ImageURL) ? (
                              <img
                                src={anime.imageUrl || anime.ImageURL}
                                alt={`Capa de ${anime.name || anime.Name}`}
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : (
                              <div className="cover-placeholder">
                                {(anime.name || anime.Name || '?').charAt(0).toUpperCase()}
                              </div>
                            )}
                            <span className="card-source">AniList</span>
                          </div>
                          <div className="card-title">{anime.name || anime.Name}</div>
                          <div className="genre-tags">
                            {(anime.genres || anime.Genres || []).map((genre) => (
                              <span key={genre}>{genre}</span>
                            ))}
                          </div>
                        </article>
                      ))}
                    </section>
                  )}
                  {genreHasNextPage && (
                    <button
                      className="load-more-genres"
                      type="button"
                      disabled={genreLoading}
                      onClick={handleLoadMoreGenres}
                    >
                      {genreLoading ? 'Carregando...' : 'Carregar mais'}
                    </button>
                  )}
                </section>
              ) : (
                <>
                  {catalogSearchTitle && query.trim() && activeTab === 'search' && (
                    <div className="section-heading catalog-source-heading">
                      <div>
                        <h2>Fontes para {catalogSearchTitle}</h2>
                        <span>Selecione uma fonte para abrir os episódios.</span>
                      </div>
                      <button
                        className="btn-folder"
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setCatalogSearchTitle('');
                          setResults([]);
                        }}
                      >
                        Voltar à categoria
                      </button>
                    </div>
                  )}
          {activeTab === 'search' && !query.trim() && (
            <div className="section-heading">
              <h2>{homeListMode === 'popular' ? 'Animes populares' : 'Animes em ordem alfabética'}</h2>
              {homeListMode === 'popular' && <span>Mais populares · até 10 títulos</span>}
            </div>
          )}

          {homeLoading && activeTab === 'search' && !query.trim() && (
            <p>Carregando animes populares...</p>
          )}

          {visibleAnimes.length > 0 ? (
            <section className="anime-grid">
              {visibleAnimes.map((anime) => (
                <article
                  className="anime-card"
                  key={`${anime.Source}:${anime.URL}`}
                  onClick={() => handleSelectAnime(anime)}
                >
                  <div className="card-cover">
                    {anime.ImageURL ? (
                      <img
                        src={anime.ImageURL}
                        alt={`Capa de ${anime.Name}`}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="cover-placeholder">
                        {(anime.Name || '?').charAt(0).toUpperCase()}
                      </div>
                    )}
                    <button
                      className={`fav-btn ${isFavorite(anime) ? 'active' : ''}`}
                      type="button"
                      aria-label={isFavorite(anime) ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
                      onClick={(event) => handleToggleFavorite(event, anime)}
                    >
                      {isFavorite(anime) ? '★' : '☆'}
                    </button>
                    <span className="card-source">{anime.Source}</span>
                  </div>
                  <div className="card-title">{anime.Name}</div>
                </article>
              ))}
            </section>
          ) : (
            <p>
              {loading
                ? 'Buscando animes...'
                : homeLoading && activeTab === 'search' && !query.trim()
                ? ''
                : activeTab === 'favorites'
                ? 'Você ainda não adicionou favoritos.'
                : query
                  ? 'Nenhum resultado para esta busca.'
                  : 'Não foi possível carregar animes para mostrar.'}
            </p>
          )}
                </>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
