# TRT Questões — Analista Judiciário (TI) · TRT-MG

Sistema de questões de concursos inspirado no **QConcursos**, feito sob medida para o concurso de **Analista Judiciário — Tecnologia da Informação do TRT da 3ª Região (Minas Gerais)**, com foco em um **banco de questões seu, separado dos sites de banca**.

Funciona **100% como site estático** (HTML, CSS e JavaScript puros, sem etapa de build), pronto para **GitHub Pages**, e opcionalmente se conecta ao **Supabase** (gratuito) para **login, nuvem e sincronização automática entre dispositivos** (celular, PC, notebook).

---

## 1. Rodar no seu computador agora (localhost)

> **Importante:** não abra o arquivo `index.html` dando duplo clique (`file:///...`). Navegadores bloqueiam carregar os JSONs (`fetch`) e módulos ES via `file://`. Use um servidor HTTP local.

### Jeito mais fácil
Dê duplo clique em **`iniciar-local.bat`** (abre o navegador em `http://localhost:8000` e sobe o servidor Python).

### Pelo terminal
```bash
cd C:\Rafa\Projetos\TRT
python -m http.server 8000
# ou: npm start
```
Depois acesse: **http://localhost:8000**

---

## 2. O que já vem pronto

- **Dashboard de desempenho**:
  - Cartões de respostas no período, questões acertadas, questões erradas e taxa de acerto.
  - Filtro de período (7 dias, 30 dias, 90 dias, tudo).
  - Gráfico de barras diário/semanal (com tooltip ao passar o mouse) e gráfico de rosca acertos × erros.
  - **Histórico semanal** (últimas 8 semanas, segunda a domingo) e **histórico dos dias anteriores** (últimos 14 dias).
  - **Menu de estudo por tema / desempenho por matéria e assunto**: clique na matéria para expandir os assuntos, filtre por texto, grupo (Gerais / Específicos TI) ou ordenação (menor taxa de acerto, mais estudadas). Botão **Treinar** direto na matéria ou assunto.
  - **Botão "Gerar demonstração"**: gera respostas fictícias nos últimos 28 dias **apenas para você visualizar os gráficos** (ficam marcadas como demonstração e **nunca** são enviadas à nuvem; um clique em "Remover demonstração" apaga todas).
- **Treinar Questões** (estilo caderno de questões):
  - Árvore de temas com checkbox de matéria e de assuntos individuais (seleção parcial suportada), atalhos "Só Gerais" e "Só Específicas TI".
  - Filtros por **banca**, **ano**, **tipo** (Múltipla escolha, Certo/Errado ou ambos), **situação** (todas, não respondidas, erradas na última tentativa, acertadas na última tentativa), **ordem** (aleatória ou do banco), **quantidade** e **busca** por palavra (ignora acentos).
  - Resolução com feedback imediato: destaca alternativa correta (verde) e sua marcação errada (vermelho), mostra **gabarito e comentário**.
  - Anterior / Pular / Próxima / Encerrar sessão / **Resumo da sessão** (acertos, erros, taxa, tempo, refazer só as erradas da sessão e revisar questão).
  - Atalhos de teclado: **A–E** ou **1–5** para responder (no Certo/Errado, **C** ou **E**) e **Enter** para ir para a próxima.
  - A sessão em andamento **não se perde** se você clicar no Dashboard e voltar ao menu Treinar.
  - Cada resposta salva: `question_id`, letra marcada, `correct` (acertou/errou), data/hora, matéria e assunto.
- **Meu Banco de Questões**:
  - **Explorar**: busque, filtre por origem/matéria/tipo, veja gabarito e comentário, edite/exclua as suas, ou copie uma do projeto para o seu banco.
  - **Cadastrar**: formulário completo (MC ou Certo/Errado) com **"Salvar e cadastrar próxima"** que mantém matéria, assunto, banca e ano para entrada rápida em lote.
  - **Importar / Exportar JSON**: importe lotes colando JSON ou subindo arquivo `.json` (mostra quais itens falharam e por quê), exporte por matéria já no nome/formato de `data/questoes/` + `manifest.json` pronto.
  - Se algum arquivo do banco tiver erro de JSON ou questão inválida, o app **mostra um aviso explicando exatamente qual arquivo e qual questão**, sem quebrar as demais.
- **Banco inicial de exemplo (49 questões autorais)**:
  - Para você poder testar tudo imediatamente, incluí **49 questões autorais de exemplo** (`exemplo: true`) cobrindo as **17 matérias** do edital de referência (Edital 01/2022 TRT-MG, banca FUMARC), misturando MC e Certo/Errado.
  - Elas aparecem com a etiqueta laranja **"Exemplo"** — **não são questões oficiais de provas passadas**.
  - Para esconder todas quando começar a colocar suas questões reais, marque **"Ocultar questões de exemplo"** em *Treinar Questões* (ou "Ocultar exemplos iniciais" no Dashboard).

---

## 3. Colocar SUAS questões no banco (o diferencial do projeto)

Você tem duas formas (podem ser usadas juntas):

### Opção A — Arquivos JSON no GitHub (recomendado para o banco fixo do site)
Funciona mesmo sem login, para qualquer pessoa que acessar seu GitHub Pages.

1. Crie/edite arquivos `.json` dentro de **`data/questoes/`** (ex.: `banco-de-dados.json`, `crase-2026.json`).
2. Cada arquivo contém uma **lista `[ ... ]`** de objetos no formato:

**Múltipla escolha (`MC`)**
```json
[
  {
    "id": "java-001",
    "materia": "Linguagens de Programação",
    "assunto": "Java",
    "banca": "FUMARC",
    "ano": 2022,
    "concurso": "TRT-MG Analista Judiciário TI",
    "tipo": "MC",
    "enunciado": "Em Java, qual palavra-chave impede que uma classe seja estendida?",
    "alternativas": ["static", "final", "abstract", "private", "volatile"],
    "gabarito": "B",
    "comentario": "A palavra-chave final em uma classe impede herança..."
  }
]
```

**Certo ou Errado (`CE`)**
```json
[
  {
    "materia": "Banco de Dados",
    "assunto": "Linguagem SQL",
    "banca": "FUMARC",
    "ano": 2024,
    "tipo": "CE",
    "enunciado": "A cláusula HAVING filtra linhas individuais antes do agrupamento.",
    "gabarito": "E",
    "comentario": "Errado. HAVING filtra grupos após o GROUP BY; quem filtra linhas antes é o WHERE."
  }
]
```

**Campos e regras:**
| Campo | Obrigatório? | Observação |
|---|---|---|
| `materia` | Sim | Use preferencialmente um nome de `data/catalogo.json` (ou crie matéria nova, aparece automaticamente). |
| `assunto` | Não | Padrão `"Geral"` se omitido. |
| `tipo` | Sim | `"MC"` (ou omitido se tiver `alternativas`) ou `"CE"`. |
| `enunciado` | Sim | Texto da questão (aceita quebras de linha `\n`). |
| `alternativas` | MC: sim | Lista de strings (`["...","..."]`), 2 a 8 itens. No MC também aceita objeto `{"A":"...","B":"..."}`. No CE não precisa. |
| `gabarito` | Sim | No MC: `"A"` até a última letra da lista. No CE: `"C"` (Certo) ou `"E"` (Errado) — também aceita `true`/`false` e `"Certo"`/`"Errado"`. |
| `banca` / `ano` / `concurso` | Não | Usados nos filtros de banca e ano. |
| `comentario` | Não | Explicação exibida após responder (muito recomendado). |
| `id` | Não | Se omitido, o sistema gera um ID estável a partir de matéria+assunto+enunciado. Se uma questão sua tiver **o mesmo `id`** de uma do projeto, a sua tem prioridade (ótimo para corrigir comentário de questão existente). |
| `exemplo` | Não | `true` marca como exemplo inicial (respeita a chave "Ocultar exemplos"). |

3. Liste o nome do arquivo novo no array `arquivos` de **`data/questoes/manifest.json`**:
   ```json
   {
     "arquivos": [
       "banco-de-dados.json",
       "meu-arquivo-novo.json"
     ]
   }
   ```
4. Valide pelo terminal (opcional, mas recomendado):
   ```bash
   npm run validate:banco
   ```
5. Faça commit e push no GitHub — o site atualiza automaticamente em ~1 minuto.

### Opção B — Pelo próprio site (sem mexer em arquivos)
Na aba **Meu Banco → Importar / Exportar JSON** ou **+ Cadastrar questão**:
- As questões ficam salvas no navegador e, se você estiver logado no Supabase, **sincronizam na nuvem automaticamente** (`custom_questions`) — aparecem em qualquer dispositivo com seu login.
- Você também pode exportar tudo para arquivo `.json` e mover para `data/questoes/` se quiser torná-las públicas no GitHub.

### Dica para transformar seus PDFs de `C:\Concursos` em JSON com IA
Abra seu assistente de IA preferido (ChatGPT, Claude, Gemini etc.), anexe o PDF das questões e cole este pedido:
> "Converta as questões deste PDF em um array JSON válido no seguinte formato, sem comentários fora do JSON. Para múltipla escolha: `{"materia":"...","assunto":"...","banca":"...","ano":2022,"tipo":"MC","enunciado":"...","alternativas":["...","...","...","...","..."],"gabarito":"B","comentario":"explique a resposta correta e por que as outras estão erradas"}`. Para questões de Certo/Errado: `tipo:"CE"`, sem `alternativas`, `gabarito:"C"` (Certo) ou `"E"` (Errado), e escreva a afirmação no `enunciado`. Use como `materia` exatamente uma destas: [cole a lista de nomes em data/catalogo.json]. Não invente gabarito: use o gabarito oficial do gabarito comentado do PDF."

Depois importe o JSON na aba **Meu Banco → Importar / Exportar JSON** (ou salve em `data/questoes/` e rode `npm run validate:banco` para conferir tudo de uma vez).

---

## 4. Ativar Login e Nuvem (Supabase) — grátis

Sem configurar o Supabase, o site já funciona em **Modo Local** (salva tudo no navegador). Para que seus treinos acompanhem você do PC para o celular:

1. Crie uma conta gratuita em **https://supabase.com** → **New project**.
2. Espere o projeto ficar **Active** (~2 min). No menu lateral, abra **SQL Editor** → **New query**.
3. Abra o arquivo **`supabase/schema.sql`** deste projeto, copie **todo** o conteúdo, cole no SQL Editor e clique em **Run** (também há botão para copiar esse SQL dentro da página *Conta e Nuvem* do app).
4. **(Recomendado para uso pessoal)** Vá em **Authentication → Providers → Email** e **desative "Confirm email"**. Assim você cria conta com e-mail e senha e já entra na hora, sem precisar configurar envio de e-mails.
5. Vá em **Project Settings → API** e copie:
   - **Project URL** (ex.: `https://xyzabc.supabase.co`)
   - **anon public** key
   > **Segurança:** use **somente** a chave `anon public` / publishable. **Nunca** coloque a chave `service_role` ou `secret` no código do site — ela ignora as travas de segurança (RLS).
6. Configure em um destes dois lugares:
   - **Para deixar fixo no site (funciona em qualquer navegador, inclusive celular):** edite **`js/config.js`** e preencha `supabaseUrl` e `supabaseAnonKey`. Pode commitar essas duas no GitHub — são públicas por natureza e cada usuário só enxerga os próprios dados graças às policies RLS.
   - **Só neste navegador:** abra no app **Conta e Nuvem**, cole URL e chave e clique em **Salvar e conectar**.
7. Na aba **Conta e Nuvem**, clique em **Criar conta** (use seu e-mail e uma senha ≥ 6 caracteres). A partir daí:
   - Suas respostas sobem automaticamente (e também funcionam offline e sincronizam quando voltar a internet).
   - Suas questões personalizadas também sincronizam.
   - Respostas que você fez no **Modo Visitante (sem login)** não somem: aparece um botão **"Importar para minha conta"** para trazê-las para dentro do seu perfil logado.
   - Para usar em outro PC ou celular, basta abrir o mesmo site e clicar em **Entrar** com o mesmo e-mail e senha.

---

## 5. Publicar no GitHub Pages (site no ar com link público)

O projeto usa **roteamento por hash (`#dashboard`, `#treinar`, etc.)** e **caminhos relativos** — não precisa de `.htaccess`, servidor Node nem configuração de SPA rewrite no GitHub Pages.

1. Crie um repositório no GitHub (ex.: `trt-questoes`). Pode ser privado ou público (para GitHub Pages gratuito em conta comum, o repositório precisa ser **público**, salvo se você tiver GitHub Pro).
2. Envie os arquivos:
   ```bash
   git add .
   git commit -m "Sistema TRT Questões"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/trt-questoes.git
   git push -u origin main
   ```
   *(O `.gitignore` já ignora `node_modules/`.)*
3. No GitHub, vá em **Settings → Pages**:
   - Em **Build and deployment → Source**, escolha **Deploy from a branch**.
   - Em **Branch**, escolha **`main`** e pasta **`/ (root)`** e clique em **Save**.
4. Aguarde 1–2 minutos. Seu site estará em:
   **`https://SEU-USUARIO.github.io/trt-questoes/`**
5. **(Só se usar Supabase)** No painel do Supabase, vá em **Authentication → URL Configuration**:
   - **Site URL:** `https://SEU-USUARIO.github.io/trt-questoes/`
   - **Redirect URLs:** adicione `https://SEU-USUARIO.github.io/trt-questoes/` (e `http://localhost:8000` se quiser testar login local também).
6. Abra a URL no celular e no computador, faça login na aba **Conta e Nuvem** — seu histórico e suas questões personalizadas estarão nos dois lugares.

---

## 6. Backup, privacidade e segurança dos dados

- **RLS (Row Level Security)** ativada nas tabelas `answers` e `custom_questions`: cada usuário autenticado só consegue ler, gravar, atualizar ou apagar linhas onde `user_id = auth.uid()`.
- **Backup manual:** em *Conta e Nuvem → Baixar backup* você exporta suas respostas (sem dados fictícios de demonstração) e suas questões personalizadas num JSON e pode restaurar em qualquer navegador com *Restaurar backup*.
- **Limpeza:** o botão *Zerar meu histórico* apaga as respostas do perfil atual (no local e na nuvem, se logado), pedindo confirmação antes.

---

## 7. Estrutura do projeto

```
TRT/
├── index.html                  # Página única (SPA)
├── iniciar-local.bat           # Sobe servidor local na porta 8000 e abre o navegador
├── css/style.css               # Layout estilo QConcursos (sidebar, cards, gráficos, responsivo)
├── js/
│   ├── app.js                  # Roteador hash, menu lateral, cabeçalho e eventos globais
│   ├── config.js               # Nome do concurso e chaves Supabase (opcionais)
│   ├── questions.js            # Parser, validação, normalização e filtros de questões (puro)
│   ├── stats.js                # Cálculos de acertos, séries diárias/semanais (datas locais) (puro)
│   ├── store.js                # Estado, localStorage, sessão, sync Supabase, demo, backup
│   ├── supabase.js             # Cliente Supabase carregado sob demanda via CDN + Auth
│   ├── ui.js                   # Escape de HTML (anti-XSS), formatação, toasts, downloads
│   └── views/
│       ├── dashboard.js        # Cards, gráficos SVG, histórico diário/semanal, temas
│       ├── treinar.js          # Árvore de temas, filtros, sessão MC/CE, gabarito, resumo
│       ├── banco.js            # Explorar, Cadastrar, Importar/Exportar JSON
│       └── conta.js            # Config Supabase, login, sync, backup, zerar histórico
├── data/
│   ├── catalogo.json           # 17 matérias e assuntos do edital de referência TRT-MG TI
│   └── questoes/
│       ├── manifest.json       # Lista dos arquivos JSON que o site carrega
│       └── *.json              # Questões em JSON (49 autorais de exemplo no seed)
├── supabase/schema.sql         # Tabelas + RLS prontas para colar no SQL Editor
└── tests/                      # Testes unitários e validador do banco (node:test)
```

## 8. Testes

Requer Node.js 18+ (sem `npm install`, zero dependências externas de dev):

```bash
npm test                 # roda testes de estatísticas/datas, parser/filtros e integridade do seed
npm run validate:banco   # valida todos os arquivos listados no manifest.json contra o schema
```

---

### Contexto do edital
- Último concurso realizado: **Edital 01/2022 — TRT 3ª Região (MG)**, banca **FUMARC**.
- Novo concurso **autorizado em 2026** (RA 204/2026); edital e banca para o próximo certame ainda não foram publicados/escolhidos na data de criação. Por isso os filtros de banca são totalmente abertos (aceita FUMARC, FCC, Cespe, Cebraspe, IBFC ou qualquer outra) e o catálogo segue o conteúdo programático de TI do edital de referência.
