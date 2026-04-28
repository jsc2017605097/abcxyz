import { useEffect, useMemo, useRef, useState } from 'react';
import Leaderboard from './components/Leaderboard';
import AdminPanel from './components/AdminPanel';

const QUESTION_TIME = 15;

function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

function useSoundEngine(enabled) {
  const ctxRef = useRef(null);
  const loopRef = useRef(null);

  const ensureContext = async () => {
    if (!ctxRef.current) {
      ctxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (ctxRef.current.state === 'suspended') {
      await ctxRef.current.resume();
    }
    return ctxRef.current;
  };

  const playTone = async (frequency, duration, type = 'sine', volume = 0.08) => {
    if (!enabled) return;
    const ctx = await ensureContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.value = volume;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  };

  const stopBackground = () => {
    if (loopRef.current) {
      clearInterval(loopRef.current);
      loopRef.current = null;
    }
  };

  const scheduleFunnyLoop = async () => {
    const ctx = await ensureContext();
    const beat = 0.32;
    const now = ctx.currentTime;
    const notes = [220, 277.18, 329.63, 277.18];

    notes.forEach((note, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();

      osc.type = index % 2 === 0 ? 'triangle' : 'square';
      osc.frequency.setValueAtTime(note, now + index * beat);
      filter.type = 'lowpass';
      filter.frequency.value = 1400;

      gain.gain.setValueAtTime(0.0001, now + index * beat);
      gain.gain.linearRampToValueAtTime(0.028, now + index * beat + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * beat + 0.22);

      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now + index * beat);
      osc.stop(now + index * beat + 0.24);
    });

    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(110, now);
    bassGain.gain.setValueAtTime(0.0001, now);
    bassGain.gain.linearRampToValueAtTime(0.018, now + 0.01);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    bass.connect(bassGain).connect(ctx.destination);
    bass.start(now);
    bass.stop(now + 0.2);
  };

  const playBackground = async () => {
    if (!enabled || loopRef.current) return;
    await scheduleFunnyLoop();
    loopRef.current = setInterval(() => {
      scheduleFunnyLoop().catch(() => {});
    }, 1280);
  };

  return {
    playBackground,
    stopBackground,
    playSuccess: () => Promise.all([playTone(620, 0.18, 'square'), playTone(880, 0.25, 'triangle', 0.05)]),
    playFailure: () => playTone(180, 0.35, 'sawtooth', 0.07)
  };
}

export default function App() {
  const [mode, setMode] = useState('play');
  const [username, setUsername] = useState('');
  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [currentRoom, setCurrentRoom] = useState(null);
  const [user, setUser] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardMeta, setLeaderboardMeta] = useState({ title: 'Top Players', subtitle: 'BXH tổng hợp tất cả phòng', showRoom: true });
  const [question, setQuestion] = useState(null);
  const [timer, setTimer] = useState(QUESTION_TIME);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lifelines, setLifelines] = useState({ phone: false, fifty: false, audience: false });
  const [hiddenChoices, setHiddenChoices] = useState([]);
  const [audiencePick, setAudiencePick] = useState('');
  const [phonePause, setPhonePause] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);
  const answeringRef = useRef(false);
  const sound = useSoundEngine(soundEnabled);

  const score = user?.total_score ?? 0;
  const bestScore = user?.best_score ?? 0;
  const progressCount = user?.progress_count ?? 0;
  const activeQuestionCount = user?.active_question_count ?? 0;
  const progressPercent = activeQuestionCount > 0 ? Math.min(100, (progressCount / activeQuestionCount) * 100) : 0;

  const sortedChoices = useMemo(() => (question ? Object.entries(question.choices) : []), [question]);

  const resetLifelineVisuals = () => {
    setHiddenChoices([]);
    setAudiencePick('');
    setPhonePause(0);
    setTimerPaused(false);
  };

  const loadRooms = async () => {
    try {
      const res = await fetch('/api/rooms');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load rooms.');
      setRooms(data.rooms || []);
      if (!selectedRoomId && data.rooms?.length) {
        setSelectedRoomId(String(data.rooms[0].id));
      }
    } catch (error) {
      setMessage(error.message);
    }
  };

  useEffect(() => {
    loadRooms();
    fetch('/api/leaderboard').then((res) => res.json()).then((data) => {
      setLeaderboard(data.leaderboard || []);
      setLeaderboardMeta({ title: 'Top Players', subtitle: 'BXH tổng hợp tất cả phòng', showRoom: true });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentRoom?.id) return;
    fetch(`/api/leaderboard?roomId=${currentRoom.id}`).then((res) => res.json()).then((data) => {
      setLeaderboard(data.leaderboard || []);
      setLeaderboardMeta({ title: 'Top Players', subtitle: `BXH phòng: ${currentRoom.display_name}`, showRoom: false });
    }).catch(() => {});
  }, [currentRoom?.id]);

  useEffect(() => {
    if (!user || !question) return undefined;
    setTimer(QUESTION_TIME);
    resetLifelineVisuals();
  }, [question?.id, user?.id]);

  useEffect(() => {
    if (!user || !question) return undefined;
    const interval = setInterval(() => {
      if (timerPaused) return;
      setTimer((current) => {
        if (current <= 1) {
          clearInterval(interval);
          if (!answeringRef.current) {
            submitAnswer('');
          }
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [question?.id, user?.id, timerPaused]);

  useEffect(() => {
    if (!timerPaused || phonePause <= 0) return;
    const interval = setInterval(() => {
      setPhonePause((current) => {
        if (current <= 1) {
          clearInterval(interval);
          setTimerPaused(false);
          setMessage('Phone call ended. Question timer resumed.');
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timerPaused, phonePause]);

  useEffect(() => {
    if (user && mode === 'play') {
      sound.playBackground().catch(() => {});
    } else {
      sound.stopBackground();
    }
    return () => sound.stopBackground();
  }, [user, mode, soundEnabled]);

  const loadNextQuestion = async (userId, roomId, resetHelpers = false) => {
    const res = await fetch(`/api/questions/next?userId=${userId}&roomId=${roomId}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load question.');
    if (data.user) setUser(data.user);
    if (resetHelpers) setLifelines({ phone: false, fifty: false, audience: false });
    setQuestion(data.question);
  };

  const login = async (event) => {
    event.preventDefault();
    try {
      setBusy(true);
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: normalizeUsername(username), roomId: Number(selectedRoomId) })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      setUser(data.user);
      setLeaderboard(data.leaderboard || []);
      setLeaderboardMeta({ title: 'Top Players', subtitle: `BXH phòng: ${data.room.display_name}`, showRoom: false });
      setCurrentRoom(data.room);
      setLifelines({ phone: false, fifty: false, audience: false });
      setMessage(`Welcome ${data.user.display_name}. Room ${data.room.display_name} is loading...`);
      await loadNextQuestion(data.user.id, data.room.id, true);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (choice) => {
    if (!user || !question || !currentRoom || answeringRef.current) return;
    answeringRef.current = true;
    try {
      const res = await fetch('/api/questions/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, roomId: currentRoom.id, questionId: question.id, selectedChoice: choice || 'Z' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not score answer.');

      if (data.correct) {
        setMessage(`Correct! +${data.scoreDelta} points.`);
        sound.playSuccess().catch(() => {});
        if (data.user) setUser(data.user);
        setLeaderboard(data.leaderboard || []);
        setTimeout(() => {
          loadNextQuestion(user.id, currentRoom.id, false).finally(() => {
            answeringRef.current = false;
          });
        }, 1200);
        return;
      }

      setMessage('Wrong answer. Run ended, returning to login...');
      sound.playFailure().catch(() => {});
      setLeaderboard(data.leaderboard || []);
      setLifelines({ phone: false, fifty: false, audience: false });
      resetLifelineVisuals();
      setTimeout(() => {
        setQuestion(null);
        setUser(null);
        setCurrentRoom(null);
        setUsername('');
        fetch('/api/leaderboard').then((res) => res.json()).then((lb) => {
          setLeaderboard(lb.leaderboard || []);
          setLeaderboardMeta({ title: 'Top Players', subtitle: 'BXH tổng hợp tất cả phòng', showRoom: true });
        }).catch(() => {});
        answeringRef.current = false;
      }, 900);
    } catch (error) {
      setMessage(error.message);
      answeringRef.current = false;
    }
  };

  return (
    <div className="min-h-screen px-4 py-6 text-slate-100 md:px-8">
      <Leaderboard items={leaderboard} title={leaderboardMeta.title} subtitle={leaderboardMeta.subtitle} showRoom={leaderboardMeta.showRoom} />
      <div className="mx-auto flex max-w-6xl flex-col gap-6 pt-24 md:pt-8">
        <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm uppercase tracking-[0.4em] text-cyan-300">Exam Arena MVP</p>
            <h1 className="text-4xl font-black">Room based quiz battles</h1>
          </div>
          <div className="flex gap-3">
            <button className={`rounded-2xl px-4 py-2 ${mode === 'play' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800'}`} onClick={() => setMode('play')}>Play</button>
            <button className={`rounded-2xl px-4 py-2 ${mode === 'admin' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800'}`} onClick={() => setMode('admin')}>Admin</button>
          </div>
        </header>

        {mode === 'admin' ? (
          <AdminPanel onImported={async () => {
            await loadRooms();
            if (currentRoom?.id) {
              const roomRes = await fetch('/api/rooms').then((res) => res.json()).catch(() => null);
              const matchedRoom = roomRes?.rooms?.find((room) => room.id === currentRoom.id) || null;
              if (matchedRoom) {
                setCurrentRoom(matchedRoom);
              }
              fetch(`/api/leaderboard?roomId=${currentRoom.id}`).then((res) => res.json()).then((data) => setLeaderboard(data.leaderboard || [])).catch(() => {});
            }
          }} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[360px,1fr]">
            <section className="hud-panel rounded-3xl p-6">
              {!user ? (
                <form className="flex flex-col gap-4" onSubmit={login}>
                  <div>
                    <h2 className="text-2xl font-bold text-cyan-300">Guest Login</h2>
                    <p className="mt-2 text-sm text-slate-300">Use 3 to 16 lowercase letters, numbers, or underscore. No spaces. Then choose a room.</p>
                  </div>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="player_one"
                    className="rounded-2xl border border-slate-700 bg-slate-950/70 px-4 py-3 outline-none"
                  />
                  <select
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="rounded-2xl border border-slate-700 bg-slate-950/70 px-4 py-3 outline-none"
                  >
                    {rooms.map((room) => (
                      <option key={room.id} value={room.id}>{room.display_name}</option>
                    ))}
                  </select>
                  <button disabled={busy || !selectedRoomId} className="rounded-2xl bg-cyan-500 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">
                    {busy ? 'Entering...' : 'Enter Arena'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-2xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3">
                    <div>
                      <div className="text-xs uppercase tracking-[0.3em] text-cyan-300">Player</div>
                      <div className="text-2xl font-bold">{user.display_name}</div>
                      <div className="mt-1 inline-flex rounded-full bg-cyan-950/70 px-3 py-1 text-xs font-semibold uppercase tracking-[0.25em] text-cyan-200">Room: {currentRoom?.display_name}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs uppercase tracking-[0.3em] text-cyan-300">Run Score</div>
                      <div className="text-3xl font-black">{score}</div>
                      <div className="text-xs text-slate-300">Best in room: {bestScore}</div>
                    </div>
                  </div>
                </div>
              )}
              {message ? <p className="mt-4 text-sm text-slate-300">{message}</p> : null}
            </section>

            <section className="hud-panel rounded-3xl p-6">
              {!user || !question ? (
                <div className="flex min-h-72 items-center justify-center text-center text-slate-400">
                  <p>Log in and choose a room to start answering random questions.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full border border-rose-400/30 bg-rose-400/10 px-4 py-2 text-sm font-semibold text-rose-200">
                      Question timer: {timer}s
                    </span>
                    <span className="text-sm uppercase tracking-[0.3em] text-slate-400">Run progress: {progressCount}/{activeQuestionCount || 0}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-indigo-400 transition-all duration-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      disabled={lifelines.phone}
                      onClick={() => {
                        if (lifelines.phone) return;
                        setLifelines((current) => ({ ...current, phone: true }));
                        setPhonePause(15);
                        setTimerPaused(true);
                        setMessage('Calling a loved one, question timer paused for 15 seconds.');
                      }}
                      className="rounded-2xl border border-violet-500/40 bg-violet-500/10 px-4 py-2 text-sm font-semibold text-violet-200 disabled:opacity-40"
                    >
                      {lifelines.phone ? 'Phone used' : 'Call a loved one'}
                    </button>
                    <button
                      disabled={lifelines.fifty}
                      onClick={async () => {
                        if (lifelines.fifty || !question) return;
                        try {
                          const res = await fetch(`/api/questions/fifty-fifty?questionId=${question.id}`);
                          const data = await res.json();
                          if (!res.ok) throw new Error(data.error || '50:50 failed');
                          setHiddenChoices(data.hiddenChoices || []);
                          setLifelines((current) => ({ ...current, fifty: true }));
                          setMessage('50:50 activated. Two wrong answers removed.');
                        } catch (error) {
                          setMessage(error.message);
                        }
                      }}
                      className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-200 disabled:opacity-40"
                    >
                      {lifelines.fifty ? '50:50 used' : '50:50'}
                    </button>
                    <button
                      disabled={lifelines.audience}
                      onClick={() => {
                        if (lifelines.audience || !question) return;
                        const keys = Object.keys(question.choices);
                        const picked = keys[Math.floor(Math.random() * keys.length)];
                        setAudiencePick(picked);
                        setLifelines((current) => ({ ...current, audience: true }));
                        setMessage(`Audience suggests option ${picked}.`);
                      }}
                      className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-200 disabled:opacity-40"
                    >
                      {lifelines.audience ? 'Audience used' : 'Ask the audience'}
                    </button>
                  </div>

                  {phonePause > 0 && (
                    <div className="rounded-2xl border border-violet-400/30 bg-violet-400/10 px-4 py-3 text-sm font-medium text-violet-100">
                      <div>Phone a loved one is active.</div>
                      <div>Question timer is paused at {timer}s.</div>
                      <div>Phone timer: {phonePause}s</div>
                    </div>
                  )}

                  <div>
                    <h2 className="text-3xl font-bold">{question.text}</h2>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    {sortedChoices.filter(([key]) => !hiddenChoices.includes(key)).map(([key, value]) => (
                      <button
                        key={key}
                        onClick={() => submitAnswer(key)}
                        className={`answer-btn rounded-2xl border p-4 text-left ${audiencePick === key ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-700 bg-slate-900/70 hover:border-cyan-400 hover:bg-slate-800'}`}
                      >
                        <div className="mb-2 text-xs uppercase tracking-[0.3em] text-cyan-300">Option {key}</div>
                        <div className="text-lg font-medium">{value}</div>
                        {audiencePick === key && <div className="mt-2 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Audience pick</div>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
