export default function Leaderboard({ items = [], title = 'Top Players', subtitle = 'Live HUD', showRoom = false }) {
  const rankStyles = [
    'text-yellow-300 border-yellow-400/50 bg-yellow-400/10',
    'text-slate-200 border-slate-300/40 bg-slate-300/10',
    'text-amber-500 border-amber-500/40 bg-amber-500/10'
  ];

  return (
    <aside className="hud-panel fixed right-4 top-4 z-20 w-80 rounded-2xl p-4 text-sm shadow-2xl">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-cyan-300">{title}</h2>
          <div className="mt-1 text-[11px] uppercase tracking-[0.3em] text-cyan-200">{subtitle}</div>
        </div>
      </div>
      <div className="space-y-2">
        {items.length === 0 ? (
          <p className="text-slate-400">No scores yet. Be the first legend.</p>
        ) : (
          items.map((player, index) => (
            <div
              key={player.username}
              className={`flex items-center justify-between rounded-xl border px-3 py-2 ${rankStyles[index] || 'border-slate-700 bg-slate-900/80 text-slate-300'}`}
            >
              <div>
                <div className="text-xs uppercase tracking-[0.25em] text-slate-400">#{index + 1}</div>
                <div className={`font-semibold ${index === 0 ? 'text-xl text-yellow-300' : ''}`}>{player.display_name}</div>
                {showRoom && player.room_display_name ? (
                  <div className="mt-1 text-xs text-slate-400">({player.room_display_name})</div>
                ) : null}
              </div>
              <div className="text-right">
                <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Score</div>
                <div className="text-lg font-black">{player.total_score}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
