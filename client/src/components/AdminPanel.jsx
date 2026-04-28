import { useEffect, useRef, useState } from 'react';

export default function AdminPanel({ onImported }) {
  const fileRef = useRef(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [sources, setSources] = useState([]);
  const [deletingSource, setDeletingSource] = useState('');
  const [togglingSource, setTogglingSource] = useState('');
  const [renamingSource, setRenamingSource] = useState('');

  const loadSources = async () => {
    try {
      const res = await fetch('/api/admin/sources');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load sources.');
      setSources((data.sources || []).map((item) => ({ ...item, draftName: item.display_name })));
    } catch (error) {
      setStatus(error.message);
    }
  };

  useEffect(() => {
    loadSources();
  }, []);

  const handleUpload = async (event) => {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setStatus('Choose a file before importing.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    try {
      setLoading(true);
      setStatus('Importing questions...');
      const res = await fetch('/api/admin/import', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed');
      setStatus(`Imported ${data.imported} questions from ${file.name}.`);
      fileRef.current.value = '';
      await loadSources();
      onImported?.();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSource = async (room) => {
    try {
      setTogglingSource(String(room.id));
      const res = await fetch(`/api/admin/sources/${room.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !Boolean(room.is_active) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setStatus(`${data.room.is_active ? 'Enabled' : 'Disabled'} room ${data.room.display_name}.`);
      await loadSources();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setTogglingSource('');
    }
  };

  const handleRenameSource = async (room) => {
    const nextName = (room.draftName || '').trim();
    if (!nextName) {
      setStatus('Room name cannot be empty.');
      return;
    }

    try {
      setRenamingSource(String(room.id));
      const res = await fetch(`/api/admin/sources/${room.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: nextName })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rename failed');
      setStatus(`Renamed room to ${data.room.display_name}.`);
      await loadSources();
      onImported?.();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setRenamingSource('');
    }
  };

  const handleDeleteSource = async (room) => {
    const confirmed = window.confirm(`Delete room ${room.display_name} and all questions inside it?`);
    if (!confirmed) return;

    try {
      setDeletingSource(String(room.id));
      const res = await fetch(`/api/admin/sources/${room.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setStatus(`Deleted room ${room.display_name}.`);
      await loadSources();
      onImported?.();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setDeletingSource('');
    }
  };

  return (
    <section className="hud-panel rounded-3xl p-6">
      <div className="mb-4">
        <h2 className="text-2xl font-bold text-cyan-300">Admin Import</h2>
        <p className="mt-2 text-sm text-slate-300">
          Each imported file becomes one room. You can rename it, enable or disable it, and delete it later.
        </p>
      </div>
      <form className="flex flex-col gap-4" onSubmit={handleUpload}>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.doc,.docx,.pdf"
          className="rounded-2xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-slate-100"
        />
        <button
          disabled={loading}
          className="rounded-2xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50"
        >
          {loading ? 'Importing...' : 'Import Questions'}
        </button>
      </form>
      {status && <p className="mt-4 text-sm text-slate-200">{status}</p>}
      <div className="mt-5 text-sm text-slate-400">
        <a href="/docs/import-template.md" target="_blank" className="text-cyan-300 underline">
          Open import template and parsing rules
        </a>
      </div>

      <div className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xl font-bold text-slate-100">Rooms from imported files</h3>
          <span className="text-xs uppercase tracking-[0.3em] text-slate-400">{sources.length} rooms</span>
        </div>

        {sources.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-sm text-slate-400">
            No imported room yet.
          </div>
        ) : (
          <div className="space-y-3">
            {sources.map((room) => (
              <div key={room.id} className="rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="flex-1">
                    <div className="text-xs uppercase tracking-[0.3em] text-slate-400">Source file</div>
                    <div className="text-sm text-slate-300">{room.source_name}</div>
                    <div className="mt-3 text-xs uppercase tracking-[0.3em] text-slate-400">Room name</div>
                    <input
                      value={room.draftName || ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setSources((current) => current.map((item) => (item.id === room.id ? { ...item, draftName: value } : item)));
                      }}
                      className="mt-2 w-full rounded-2xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-slate-100 outline-none"
                    />
                    <div className="mt-3 text-sm text-slate-400">
                      {room.question_count} questions • last import {room.last_imported_at || 'unknown'}
                    </div>
                    <div className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${room.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>
                      {room.is_active ? 'Active room' : 'Disabled room'}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 md:w-[260px] md:justify-end">
                    <button
                      onClick={() => handleRenameSource(room)}
                      disabled={renamingSource === String(room.id)}
                      className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-sm font-semibold text-cyan-200 disabled:opacity-50"
                    >
                      {renamingSource === String(room.id) ? 'Saving...' : 'Rename room'}
                    </button>
                    <button
                      onClick={() => handleToggleSource(room)}
                      disabled={togglingSource === String(room.id)}
                      className={`rounded-2xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${room.is_active ? 'border border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}
                    >
                      {togglingSource === String(room.id) ? 'Updating...' : room.is_active ? 'Disable room' : 'Enable room'}
                    </button>
                    <button
                      onClick={() => handleDeleteSource(room)}
                      disabled={deletingSource === String(room.id)}
                      className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-semibold text-rose-200 disabled:opacity-50"
                    >
                      {deletingSource === String(room.id) ? 'Deleting...' : 'Delete room'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
