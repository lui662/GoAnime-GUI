async function getAnimeDetails(animeId) {
    try {
        const response = await fetch(`http://localhost:8080/api/anime/${animeId}`);
        if (!response.ok) throw new Error('Erro ao buscar detalhes do anime');
        const data = await response.json();
        console.log('Detalhes do anime:', data);
        return data;
    } catch (error) {
        console.error('Erro na requisição:', error);
    }
}

// Exemplo de uso
getAnimeDetails("1234");