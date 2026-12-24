export default function Loading() {
  return (
    <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-16">
      <p className="text-sm tracking-[0.2em] text-primary uppercase">CarterWare</p>
      <h1 className="mt-3 text-3xl font-medium tracking-tight">Loading your key vault</h1>
      <p className="mt-3 text-muted-foreground">Reading local providers, priority, and workspace.</p>
    </main>
  );
}
