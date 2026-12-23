import { AiError, toAiError } from "./errors";
import { PROVIDERS, type Provider } from "./providers";

/** Modelli da provare in ordine: quello scelto, poi le riserve del fornitore. */
export function candidates(provider: Provider, model: string): string[] {
  const p = PROVIDERS[provider];
  return [...new Set([model, ...("fallbacks" in p ? p.fallbacks : [])])];
}

/** Il primo modello che risponde. Passa al successivo solo se il problema è del modello, non della chiave. */
export async function firstWorking(models: string[], attempt: (model: string) => Promise<unknown>): Promise<string> {
  let last = new AiError("irraggiungibile");
  for (const model of models) {
    try {
      await attempt(model);
      return model;
    } catch (error) {
      last = toAiError(error);
      if (!["lenta", "irraggiungibile", "limite"].includes(last.kind)) throw last;
    }
  }
  throw last;
}
