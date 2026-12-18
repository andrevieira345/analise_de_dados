# Asteroides Próximos da Terra: análise de dados da NASA NeoWs

Análise de dados dos asteroides próximos da Terra (NEOs) com pandas, e visualização 3D do Sistema Solar interior.

## Ficheiros

| Ficheiro | O que faz |
|---|---|
| `notebook.ipynb` | O relatório: aquisição, limpeza, filtros, agregação, análise uni e multivariada, séries temporais, limitações e conclusões |
| `fetch.py` | Descarrega todas as páginas da API NeoWs para `data/raw/` (JSON) |
| `clean.py` | Limpa o JSON e cria as tabelas `asteroids.parquet` e `approaches.parquet` em `data/filtered/` |
| `filters.py` | Funções de filtragem, junção e agregação usadas no notebook e na visualização |
| `orbits.py` | Mecânica orbital: posição de cada asteroide numa data (equação de Kepler) e validação com os dados da NASA |
| `export_scene.py` | Exporta os asteroides filtrados para `scene.js`, usado pela visualização |
| `serve.py` | Abre a visualização 3D no browser |
| `index.html`, `style.css`, `main.js` | A visualização 3D (Three.js): estrutura, aspeto e código |

## Como usar

```
pip install -r requirements.txt

python fetch.py           # 1. descarregar os dados (precisa de NASA_API_KEY no ficheiro .env)
python clean.py           # 2. criar as tabelas limpas
                          # 3. abrir e correr o notebook.ipynb
python export_scene.py    # 4. preparar os dados para a visualização
python serve.py           # 5. abrir a visualização 3D
```

## Fonte dos dados

NASA *Near Earth Object Web Service* (NeoWs), [api.nasa.gov](https://api.nasa.gov/).
