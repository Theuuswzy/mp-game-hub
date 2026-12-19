# 🎮 MP Ports — Catálogo de Ports Mobile

Site estático pronto para **GitHub Pages** para catalogar ports de jogos de **PC**, **Console** e **Indie** para Android, com links diretos, filtros e tutoriais de instalação.

## 📁 Estrutura do projeto

- `index.html` — Página principal do catálogo
- `styles.css` — Visual dark mode responsivo (otimizado para celular e PC)
- `app.js` — Busca, filtros, ordenação e modal de tutorial/downloads
- `data/games.json` — Lista de jogos (edite só este arquivo para adicionar novos ports!)

## ➕ Como adicionar um novo jogo

Abra `data/games.json` e adicione um novo item dentro da lista `[ ... ]`:

```json
{
  "id": "nome-unico-do-jogo",
  "title": "Nome do Jogo",
  "origin": "PC",
  "genre": "Ação / Aventura",
  "engine": "Nome da Engine ou Port",
  "author": "Autor do Port",
  "version": "1.0",
  "size": "~50 MB (APK)",
  "androidMin": "Android 8.0+",
  "requiresFiles": false,
  "gamepad": true,
  "featured": true,
  "updatedAt": "2026-12-18",
  "cover": "https://link-da-imagem-de-capa.jpg",
  "accent": "#22c55e",
  "summary": "Descrição curta do port.",
  "downloads": [
    {
      "label": "Baixar APK (Link Direto)",
      "url": "https://seu-link-de-download-aqui",
      "primary": true
    }
  ],
  "tutorial": [
    "Passo 1 da instalação.",
    "Passo 2 da instalação."
  ]
}
```

- `origin`: `"PC"`, `"Console"` ou `"Indie"`
- `requiresFiles`: `false` para **Pronto pra jogar**, `true` para **Requer arquivos**
- `cover`: pode deixar vazio `""` que o site gera um banner colorido usando `accent`

## 🚀 Como publicar no GitHub Pages (grátis)

1. Crie um repositório público no GitHub (ex.: `porthub-br`).
2. Envie todos os arquivos desta pasta para o repositório (`index.html`, `styles.css`, `app.js`, `data/games.json`).
3. No GitHub, vá em **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` e pasta `/ (root)`
   - Clique em **Save**
4. Em cerca de 1 minuto seu site estará no ar em `https://SEU-USUARIO.github.io/porthub-br/`.

## 💻 Testando no seu computador

Como o site carrega `data/games.json` via `fetch`, abra com um servidor local simples:

```powershell
python -m http.server 8080
```

Depois acesse `http://localhost:8080` no navegador.
