# Painel Estratégico BB — V5 / integração Supabase em desenvolvimento

**Status:** banco DEV criado na região de São Paulo, migração aplicada e perfis testados em transações revertidas. A demonstração pública da V4 permanece disponível em <https://gabisv.github.io/painel-faturamento-bb/>. Não use esta versão com dados da empresa ou de clientes.

## Estrutura

- `001_painel_bb.sql`: migração inicial para um projeto Supabase DEV novo, com tabelas privadas, RLS e funções RPC para leitura, importação e metas. Sem dados reais ou credenciais.
- `operacional/`: interface de login por e-mail e senha, painel e motor de cálculo. A configuração DEV usa somente a chave publishable, pública e protegida pelas permissões do banco.
- `test_database.sql`: testes transacionais no Postgres real para perfis, acesso direto negado, importação, metas, conflitos e leitura compartilhada. Executar exclusivamente em ambiente DEV; a transação é revertida.
- `test_adapter.js`: testa o adaptador com respostas de API simuladas; executar com `node test_adapter.js`.
- `test_frontend.py`: teste complementar em navegador com API simulada; exige Python, Playwright e Chromium compatível. O navegador local não estava disponível na preparação.
- O cálculo usa NPJ normalizado e FATURA, remove a necessidade de importar fórmulas de Excel, classifica as categorias CRM e permite inspecionar divergências.

## Projeto DEV atual

- Área operacional: https://gabisv.github.io/painel-faturamento-bb/operacional/
- Administração de contas: https://supabase.com/dashboard/project/nybserbaizwbbkqscsjx/auth/users
- A primeira base consiste em 120 NPJs e 110 registros CRM inventados. Nenhum dado de cliente foi inserido.
- A conta administradora do painel deve ser criada em Authentication > Users e vinculada ao perfil admin. Não existem senhas padrão. A autorização é definida no banco e não pelo HTML.
- Verificação do banco: testes de acesso por perfil, concorrência e atualização compartilhada passaram. A autenticação do usuário final ainda depende de criação da sua conta e teste no navegador.

## Ativação inicial de outro projeto (somente ambiente de teste)

1. Conectar e autorizar a integração Supabase na conta proprietária. Criar um projeto novo no plano gratuito/DEV, caso ainda não exista. Manter qualquer projeto pessoal exclusivamente com registros sintéticos.
2. Aplicar o SQL uma vez pelo SQL Editor do projeto DEV. Não reaplicar sobre um banco já existente nem alterar schemas de outros projetos.
3. Em Authentication, configurar o login por e-mail e senha e desabilitar o cadastro público. Criar usuários de teste individuais pelo painel administrativo. Não incluir a senha de nenhum usuário no código.
4. Atribuir perfis aos usuários criados (copiar UUID do usuário em Authentication > Users):
   ```sql
   -- Substitua o UUID pelo UUID real do usuário DEV autorizado.
   INSERT INTO painel_private.profiles (user_id, role)
   VALUES ('UUID-DO-USUARIO', 'admin');
   ```
   Perfis válidos: `admin`, `assistente`, `visualizador`. O administrador do painel não é administrador do banco. Para revogar acesso, alterar `active` para `false` pelo administrador do banco.
5. Preencher `operacional/config.js` com a URL HTTPS do projeto (sem barra final) e a chave pública do tipo **publishable** (`sb_publishable_...`). Jamais usar chave secret, service_role, senha do banco ou token pessoal.
6. Executar em um servidor estático (por exemplo, `python -m http.server 8000`, na pasta que contém `operacional/`, e abrir `http://localhost:8000/operacional/`).
7. Testar de verdade os acessos por perfil: anônimo ou usuário sem perfil não deve ler; visualizador não deve importar nem mudar metas; assistente deve poder importar duas bases sintéticas, mas não cadastrar metas; admin deve poder importar e cadastrar metas. Testar as chamadas RPC diretamente, incluindo tentativas não autorizadas, concorrência, perfil desativado e cadastro desabilitado. Confirmar que a carga anterior permanece em caso de erro.
8. Depois dos testes no novo ambiente, publicar o código operacional no GitHub Pages, mantendo demonstração pública no endereço principal. A versão operacional exigirá login e guardará dados no banco (não no GitHub).

## Rotina diária do assistente

Entrar com sua conta, abrir Importação & critérios, selecionar os dois analíticos sintéticos completos (BB e Gecobi) no layout original XLSX/CSV/TSV e confirmar. Se o importador reconhecer ambas as bases, o motor recalcula os indicadores. A publicação é atômica, substituindo a última carga e incrementando a revisão. Outros usuários autenticados consultam a versão a cada 30 segundos enquanto a aba está ativa; atualizam se houver nova carga. A meta é persistida separadamente e só pode ser alterada pelo perfil admin. Em propósito de demonstração, há limite de 100.000 linhas no total (no mínimo uma linha em cada base) e 20 MiB de JSON processado. Nenhum registro é cortado para caber no limite. Confira a contagem antes de confirmar a substituição da carga anterior. Testes com volumes reais precisam de aprovação e dimensionamento.

A autenticação usa tokens em memória, sem salvar tokens em localStorage; recarregar a página exige novo login. Ações privilegiadas são validadas no SQL, além de serem ocultadas conforme o perfil na interface.

## Migração para a empresa

Manter a demonstração pública apenas com dados inventados. Em um ambiente corporativo aprovado, provisionar banco e autenticação sob controle de TI, aplicar a migração após revisão, testar acesso, dimensionar volume, recriar contas autorizadas (não copiar credenciais pessoais) e ajustar a configuração da implantação. Não conectar dados reais ao projeto DEV pessoal. A adoção precisa de avaliação de controles, segurança, retenção, acesso e privacidade pela empresa. As planilhas atuais não comprovam receita/honorários faturados; o relatório de performance mede sinais operacionais na última base, e não produtividade histórica nem faturamento consolidado.
