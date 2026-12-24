import "server-only";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { APICallError } from "ai";
import { PROVIDERS } from "./providers";

/**
 * AI finta per sviluppo e test: riconosce la richiesta dalle istruzioni.
 * La chiave decide il comportamento: "finita" simula le richieste esaurite, "rotta" una chiave rifiutata.
 * "satura" simula il modello principale di Gemini sovraccarico: rispondono solo le riserve.
 * Nella verifica è giusta ogni risposta che contiene "giusto".
 */
export function fakeModel(key: string, model: string) {
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  const finishReason = { unified: "stop" as const, raw: undefined };
  const guard = () => {
    const statusCode = key.includes("finita") ? 429 : key.includes("rotta") ? 401 : key.includes("satura") && model === PROVIDERS.google.model ? 503 : 0;
    if (statusCode) throw new APICallError({ message: "finta", url: "", requestBodyValues: {}, statusCode, isRetryable: false });
  };
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      guard();
      return { content: [{ type: "text", text: reply(JSON.stringify(prompt)) }], finishReason, usage, warnings: [] };
    },
    doStream: async () => {
      guard();
      const words = "Parti dalla base: un algoritmo è una ricetta. Ogni passo è chiaro e prima o poi finisce.".split(/(?<= )/);
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: 15,
          chunks: [
            { type: "text-start" as const, id: "1" },
            ...words.map((delta) => ({ type: "text-delta" as const, id: "1", delta })),
            { type: "text-end" as const, id: "1" },
            { type: "finish" as const, finishReason, usage },
          ],
        }),
      };
    },
  });
}

function reply(prompt: string) {
  if (prompt.includes("Dividi i materiali")) {
    const titles = ["Algoritmi e complessità", "Ordinamento", "Liste e pile", "Alberi binari", "Grafi e visite"];
    // Pigra apposta: di ogni materiale copre solo le prime cinque pagine.
    const [, material, from, to] = (prompt.match(/Materiale (\d+): .*?, da pagina (\d+) a pagina (\d+)/) ?? []).map(Number);
    return JSON.stringify({
      topics: titles.map((title, i) => ({ title, material, from: from! + i, to: from! + i, minutes: 45 + i * 10 })).filter((t) => t.to <= to!),
    });
  }
  if (prompt.includes("Prepara il materiale")) {
    return JSON.stringify({
      summary:
        "## L'idea\n\nUn **algoritmo** è una sequenza finita di passi che trasforma un input in un output. Conta quanto lavoro fa al crescere dell'input, non quanti secondi impiega sul tuo computer.\n\n## La notazione O\n\nCon **O(n)** il lavoro cresce in proporzione ai dati. Con **O(n²)** raddoppi i dati e quadruplichi il lavoro.\n\n- La ricerca lineare è O(n)\n- La ricerca binaria è O(log n), ma vuole dati ordinati\n\n## In formule\n\n$$\nT(n) = 2T\\left(\\frac{n}{2}\\right) + n\n$$\n\n| Algoritmo | Costo |\n| --- | --- |\n| Merge sort | $O(n \\log n)$ |\n| Bubble sort | $O(n^2)$ |",
      outline: "- Algoritmo\n  - passi finiti\n  - input e output\n- Complessità\n  - caso peggiore\n  - notazione O",
      cards: Array.from({ length: 8 }, (_, i) => ({ front: `Che cosa misura la complessità? (${i + 1})`, back: "Come cresce il lavoro al crescere dell'input." })),
      questions: [
        "Spiega perché la ricerca binaria richiede dati ordinati.",
        "Che differenza c'è tra caso medio e caso peggiore?",
        "Raddoppi l'input di un algoritmo $O(n^2)$: cosa succede?",
        "Quando conviene la ricerca lineare?",
        "Perché si ignorano le costanti nella notazione O?",
        "Fai un esempio di algoritmo O(n log n).",
        "Un algoritmo che non termina è un algoritmo?",
        "Come confronti due algoritmi con la stessa complessità?",
      ].map((question) => ({ question, answer: "Risposta attesa di esempio." })),
    });
  }
  if (prompt.includes("Correggi una simulazione d'esame")) {
    const given = [...prompt.matchAll(/<risposta_\d+>(.*?)<\/risposta_\d+>/g)].map((m) => m[1]!);
    return JSON.stringify({
      results: given.map((g) =>
        /giusto/i.test(g)
          ? { verdict: "giusta", note: "Risposta chiara e completa." }
          : /parziale/i.test(g)
            ? { verdict: "parziale", note: "Manca un dettaglio importante." }
            : { verdict: "sbagliata", note: "Risposta incompleta o fuori tema." },
      ),
    });
  }
  if (prompt.includes("Correggi come un professore")) {
    const given = [...prompt.matchAll(/<risposta_\d>(.*?)<\/risposta_\d>/g)].map((m) => m[1]!);
    return JSON.stringify({
      results: given.map((g) => (/giusto/i.test(g) ? { ok: true, note: "Il concetto centrale c'è." } : { ok: false, note: "Hai girato intorno al punto: manca il perché." })),
      photo: "pertinente",
      photoNote: "Appunti scritti a mano.",
    });
  }
  if (prompt.includes("Dividi il traguardo"))
    return JSON.stringify({ stages: [{ title: "Suonare tre accordi senza fermarsi", hours: 4 }, { title: "Suonare la strofa a tempo", hours: 6 }] });
  if (prompt.includes("Crea una scheda"))
    return JSON.stringify({
      workouts: [
        { name: "Giorno A", exercises: [{ name: "Panca piana", sets: 2, reps: "8", note: "recupero 2 minuti" }, { name: "Plank", sets: 1, reps: "30 s", note: "" }] },
        { name: "Giorno B", exercises: [{ name: "Squat", sets: 3, reps: "6-8", note: "" }] },
      ],
    });
  if (prompt.includes("Trascrivi la scheda")) return JSON.stringify({ workouts: [{ name: "Dalla foto", exercises: [{ name: "Trazioni", sets: 3, reps: "max", note: "" }] }] });
  if (prompt.includes("Trascrivi fedelmente")) return JSON.stringify({ pages: ["Appunti trascritti dalla foto."] });
  return "ok";
}
