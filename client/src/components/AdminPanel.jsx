import { useEffect, useRef, useState } from 'react';

export default function AdminPanel({ onImported }) {
  const fileRef = useRef(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [sources, setSources] = useState([]);
  const [deletingSource, setDeletingSource] = useState('');
  const [togglingSource, setTogglingSource] = useState('');

  const loadSources = async () => {
    try {
      const res = await fetch('/api/admin/sources');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load sources.');
      setSources(data.sources || []);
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

  const handleToggleSource = async (sourceName, isActive) => {
    try {
      setTogglingSource(sourceName);
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(sourceName)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !isActive })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setStatus(`${data.isActive ? 'Enabled' : 'Disabled'} source ${sourceName}.`);
      await loadSources();
    } catch (error) {
      setStatus(error.message);
    } finally {
      setTogglingSource('');
    }
  };

  const handleDeleteSource = async (sourceName) => {
    const confirmed = window.confirm(`Delete all questions imported from ${sourceName}?`);
    if (!confirmed) return;

    try {
      setDeletingSource(sourceName);
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(sourceName)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setStatus(`Deleted ${data.deleted} questions from source ${sourceName}.`);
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
          Upload TXT directly. DOC, DOCX, and PDF need Apache Tika through TIKA_URL or the local tika CLI.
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
          <h3 className="text-xl font-bold text-slate-100">Imported sources</h3>
          <span className="text-xs uppercase tracking-[0.3em] text-slate-400">{sources.length} files</span>
        </div>

        {sources.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 px-4 py-6 text-sm text-slate-400">
            No imported source files yet.
          </div>
        ) : (
          <div className="space-y-3">
            {sources.map((source) => (
              <div key={source.source_name} className="flex flex-col gap-3 rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-4 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="text-base font-semibold text-slate-100">{source.source_name}</div>
                  <div className="mt-1 text-sm text-slate-400">
                    {source.question_count} questions • last import {source.last_imported_at || 'unknown'}
                  </div>
                  <div className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${source.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>
                    {source.is_active ? 'Active' : 'Disabled'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleToggleSource(source.source_name, Boolean(source.is_active))}
                    disabled={togglingSource === source.source_name}
                    className={`rounded-2xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${source.is_active ? 'border border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}
                  >
                    {togglingSource === source.source_name ? 'Updating...' : source.is_active ? 'Disable source' : 'Enable source'}
                  </button>
                  <button
                    onClick={() => handleDeleteSource(source.source_name)}
                    disabled={deletingSource === source.source_name}
                    className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-sm font-semibold text-rose-200 disabled:opacity-50"
                  >
                    {deletingSource === source.source_name ? 'Deleting...' : 'Delete source'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
