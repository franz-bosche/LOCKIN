"use client";

export async function postJson<T = unknown>(url: string, body: unknown): Promise<{ data?: T; error?: string; status?: number }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) return { error: data?.error ?? "Il server non ha risposto. Riprova.", status: response.status };
    return { data };
  } catch {
    return { error: "Sei senza rete. Riprova quando torna." };
  }
}

/** Rimpicciolisce la foto nel browser: parte più in fretta e perde posizione e altri dati nascosti. */
export async function shrinkPhoto(file: File): Promise<{ mediaType: "image/jpeg"; base64: string }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Non riesco ad aprire questa foto. Usa un JPG o un PNG.");
  }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { mediaType: "image/jpeg", base64: canvas.toDataURL("image/jpeg", 0.78).split(",")[1]! };
}

/** Legge il testo del PDF nel browser: il file non lascia mai il dispositivo. */
export async function readPdf(file: File, onPage: (done: number, total: number) => void): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const loading = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const doc = await loading.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : "")).join("").replace(/[ \t]+/g, " ").trim());
      page.cleanup();
      onPage(n, doc.numPages);
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}
