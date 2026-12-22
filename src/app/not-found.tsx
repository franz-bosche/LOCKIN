import { ButtonLink, Page } from "@/components/ui";

export default function NotFound() {
  return (
    <Page>
      <h1 className="title mb-4">Qui non c&apos;è niente</h1>
      <p className="mb-8 text-soft">La pagina è stata eliminata o l&apos;indirizzo è sbagliato.</p>
      <ButtonLink href="/oggi">Vai a oggi</ButtonLink>
    </Page>
  );
}
