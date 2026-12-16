export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="h-8 w-44 rounded bg-[#dfe5ee]" />
      <div className="mt-6 h-40 rounded-xl bg-[#e7ebf2]" />
      <div className="mt-4 h-64 rounded-xl bg-[#e7ebf2]" />
    </div>
  );
}
