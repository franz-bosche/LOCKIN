# Lock In

App web installabile (iPhone, iPad, Android, Windows) che porta gli universitari all'esame: legge i materiali, fa il piano, prepara riassunti, schemi, flashcard e quiz, poi controlla che lo studio sia stato fatto davvero.

Il lavoro lo fa l'AI che ogni utente collega: OpenRouter con un clic, oppure una chiave API di OpenAI, Anthropic o Google.

## Come funziona

- **Piano:** l'AI divide i materiali in argomenti, il codice (`src/lib/planner.ts`) li distribuisce sui giorni.
- **Verifica:** timer minimo, foto degli appunti e 3 domande. Servono 2 risposte giuste, e decide il codice.
- **Salti:** a fine giornata ciò che manca torna il giorno dopo e la serie riparte da zero (`src/lib/streak.ts`). Se si blocca l'AI, non conta come salto.
- **Libretto:** dopo la data dell'esame si segna voto e CFU, oppure si sposta al prossimo appello tenendo il lavoro fatto (`src/lib/libretto.ts`).
- **Promemoria:** ogni 15 minuti `/api/tick` chiude i giorni e manda push ed email, con testi già scritti (`src/lib/notify/reminders.ts`).
- **Privacy:** i PDF si leggono nel browser, le foto non vengono salvate, le chiavi AI sono cifrate.

## In locale

Servono Node 22 e Postgres. Copia `.env.example` in `.env.local` e compila i valori. Con `LOCKIN_FAKE_AI=1` l'AI è finta; con `LOCKIN_MAIL_DIR=.dev/mail` le email finiscono in quella cartella, link di accesso compreso.

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

`db:migrate` legge `DATABASE_URL` dall'ambiente, non da `.env.local`.

## Test

I test **svuotano** il database `lockin_test`, o quello in `TEST_DATABASE_URL`.

```bash
npm test
```

```bash
npm run test:e2e
```
