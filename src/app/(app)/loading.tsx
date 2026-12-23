import { Page } from "@/components/ui";

export default function Loading() {
  return (
    <Page>
      <div aria-busy="true" aria-label="Caricamento" className="animate-pulse space-y-6">
        <div className="h-12 w-2/3 bg-slab" />
        <div className="h-5 w-1/2 bg-slab" />
        <div className="mt-10 space-y-4 border-t-2 border-line pt-6">
          <div className="h-16 w-full bg-slab" />
          <div className="h-16 w-full bg-slab" />
          <div className="h-16 w-5/6 bg-slab" />
        </div>
      </div>
    </Page>
  );
}
