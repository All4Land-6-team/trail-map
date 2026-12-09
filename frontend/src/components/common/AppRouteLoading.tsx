export function AppRouteLoading({ label }: { label: string }) {
  return <main className="app-route-loading" role="status" aria-busy="true" aria-label={label}>
    <div className="app-route-loading__content">
      <span className="app-route-loading__spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  </main>
}
