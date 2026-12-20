export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true">
      <div className="h-8 w-64 rounded bg-stone-200" />
      <div className="h-96 rounded-xl bg-stone-200" />
    </div>
  );
}
