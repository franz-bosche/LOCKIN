import { AiError, toAiError } from "./errors";
import { PROVIDERS, type Provider } from "./providers";

/** Modelli da provare in ordine: quello scelto, poi le riserve del fornitore. */
export function candidates(provider: Provider, model: string): string[] {
  const p = PROVIDERS[provider];
  return [...new Set([model, ...("fallbacks" in p ? p.fallbacks : [])])];
}

/** Tempo massimo per tentativo. La somma resta sotto i 300 secondi concessi alla funzione, che altrimenti morirebbe senza salvare nulla. */
export const attemptMs = (models: string[]) => (models.length === 1 ? 240_000 : Math.floor(270_000 / models.length));

/** Il primo modello che risponde. Passa al successivo solo se il problema è del modello, non della chiave. */
export async function firstWorking<T>(models: string[], attempt: (model: string) => Promise<T>): Promise<{ model: string; result: T }> {
  let last = new AiError("irraggiungibile");
  for (const model of models) {
    try {
      return { model, result: await attempt(model) };
    } catch (error) {
      last = toAiError(error);
      if (!["lenta", "irraggiungibile", "limite", "modello"].includes(last.kind)) throw last;
    }
  }
  throw last;
}
