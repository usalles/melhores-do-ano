# Melhores do Ano 2026

Site de votação (público, com código individual) + área restrita das 3 administradoras (login, edição, códigos e apuração).
Rotas: `/` votação · `/admin` administração.

## Como funciona
- **Quem já votou:** você gera um código por convidado em `/admin` > Convidados. Cada código vale 1 voto e fica marcado como usado.
- **Login:** 3 contas, definidas por variáveis de ambiente (nada de senha no código).
- **Votos e imagens:** ficam no PostgreSQL (as fotos também), então não somem quando o Render reinicia.

## Subir no GitHub
```
git init && git add . && git commit -m "primeira versão"
git branch -M main && git remote add origin SEU_REPOSITORIO && git push -u origin main
```
(O arquivo `.gitignore` já impede o envio de `node_modules` e `.env`.)

## Render
1. **New > PostgreSQL**: crie o banco. Copie a *Internal Database URL*.
2. **New > Web Service**: conecte o repositório. Build: `npm install` · Start: `npm start`.
3. Em *Environment* do Web Service, crie:
   - `DATABASE_URL` = a Internal Database URL
   - `SESSION_SECRET` = texto longo e aleatório
   - `NODE_ENV` = `production`
   - `ADMIN1_EMAIL`, `ADMIN1_PASSWORD` (você), `ADMIN2_EMAIL`, `ADMIN2_PASSWORD` (sua amiga), `ADMIN3_EMAIL`, `ADMIN3_PASSWORD` (Letícia). Use senhas fortes e diferentes.
4. Abra `/admin`, entre, cadastre categorias, indicados e fotos, gere os códigos e envie os links.

Para trocar uma senha, altere a variável no Render e reinicie o serviço.

## Teste local
`npm install` e depois `PGSSL=off DATABASE_URL=postgres://... SESSION_SECRET=x ADMIN1_EMAIL=a@a.com ADMIN1_PASSWORD=senha npm start`

## Atenção
- Planos gratuitos do Render podem hibernar o site e limitar a validade do banco: confira as regras atuais deles antes da cerimônia.
- Fotos: PNG, JPG, WEBP ou GIF, até 4 MB cada.
