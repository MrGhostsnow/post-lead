/** Shown instantly while the client page loads its data. */
export default function Loading() {
  return (
    <main className="page" aria-busy="true" aria-label="Carregando">
      <div className="progress" />
      <div className="skeleton sk-crumb" />
      <div className="skeleton sk-title" />
      <div className="skeleton sk-sub" />
      <div className="sk-strip">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="skeleton sk-cell" />
        ))}
      </div>
      <div className="sk-rows">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="skeleton sk-row" />
        ))}
      </div>
    </main>
  );
}
