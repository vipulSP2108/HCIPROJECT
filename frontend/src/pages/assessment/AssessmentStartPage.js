import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createAssessment } from '../../services/assessmentService';
import AssessmentTopBar from './AssessmentTopBar';
import { ASSESSMENT_PHASES } from '../../constants';
import { ArrowRight, Activity, Clock } from 'lucide-react';

const PHASE_INFO = {
  pre:     { label: 'Pre-Therapy',  color: '#0e88eb', desc: 'Baseline snapshot before therapy begins' },
  ongoing: { label: 'Ongoing',      color: '#f59e0b', desc: 'Periodic check-in during therapy' },
  post:    { label: 'Post-Therapy', color: '#10b981', desc: 'End-of-programme evaluation' },
};

// The five clinical tests, with the standard each one is modelled on and its maximum score.
const BATTERY = [
  { name: 'Gross Arm Reach',         max: 9,    basis: 'ARAT Gross Movement proxy',  detail: '3 zones: mouth, top of head, behind head' },
  { name: 'Virtual Object Transfer', max: null, basis: 'Box-and-Block proxy (ARAT Grasp)', detail: '60 s timed transfer of virtual blocks' },
  { name: 'Finger Spread & Pinch',   max: 15,   basis: 'ARAT Pinch proxy',           detail: 'Open hand + 4 finger pinches' },
  { name: 'Timed Reaction Strike',   max: 10,   basis: 'WMFT timed-task proxy',      detail: '10 targets, reaction time and smoothness' },
  { name: 'ROM Sweep',               max: 9,    basis: 'Fugl-Meyer proximal ROM proxy', detail: 'Shoulder, elbow and vertical range' },
];

export default function AssessmentStartPage() {
  const navigate = useNavigate();

  const [phase,   setPhase]   = useState('pre');
  const [label,   setLabel]   = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  const handleStart = async () => {
    setError('');
    setLoading(true);
    try {
      const { assessment } = await createAssessment({
        phase,
        label: label.trim() || `${PHASE_INFO[phase].label} — ${new Date().toLocaleDateString()}`,
      });
      navigate(`/assessment/run/${assessment._id}`, { state: { assessment } });
    } catch (err) {
      setError(err.message || 'Failed to create assessment.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FE] dark:bg-black text-gray-900 dark:text-gray-100 flex flex-col items-center">
      <AssessmentTopBar
        title="Clinical Assessment"
        subtitle="Standardised clinical battery, 5 tests"
        backLabel="Back to Dashboard"
      />

      <div className="w-full max-w-4xl px-4 sm:px-6 mb-12">
        <div className="bg-white dark:bg-gray-900 rounded-3xl shadow-premium border border-gray-100/70 dark:border-gray-800 p-6 sm:p-10">
          <div className="flex items-center gap-4 mb-8 pb-6 border-b border-gray-100 dark:border-gray-800">
            <div className="w-14 h-14 rounded-2xl bg-primary-50 dark:bg-primary-900/30 border border-primary-200 dark:border-primary-800/50 flex items-center justify-center text-primary-500 dark:text-primary-400 flex-shrink-0 shadow-sm">
              <Activity size={28} />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white tracking-tight">
                New Clinical Assessment
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Choose the therapy phase, then run the five standardised tests (about 10 minutes).
              </p>
            </div>
          </div>

          {/* 1. Phase */}
          <section className="mb-8">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-3">
              1. Assessment phase
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {ASSESSMENT_PHASES.map((p) => {
                const isSelected = phase === p;
                const info = PHASE_INFO[p];
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPhase(p)}
                    className={`flex items-start gap-3 p-4 rounded-2xl text-left transition-all ${
                      isSelected
                        ? 'border-2 border-primary-500 bg-primary-50/80 dark:bg-primary-900/30 shadow-sm ring-2 ring-primary-500/20'
                        : 'border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/40 hover:bg-gray-100/70 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full mt-1 flex-shrink-0" style={{ background: info.color }} />
                    <div>
                      <div className="font-bold text-sm text-gray-900 dark:text-white">{info.label}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">{info.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Battery overview */}
          <section className="mb-8">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-3">
              2. Tests in this battery
            </label>
            <ol className="divide-y divide-gray-100 dark:divide-gray-800 rounded-2xl border border-gray-200 dark:border-gray-800 overflow-hidden">
              {BATTERY.map((t, i) => (
                <li key={t.name} className="flex items-center gap-4 px-4 py-3 bg-gray-50/50 dark:bg-gray-800/40">
                  <span className="w-7 h-7 rounded-lg bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 font-black text-xs flex items-center justify-center flex-shrink-0">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm text-gray-900 dark:text-white">{t.name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{t.basis} · {t.detail}</div>
                  </div>
                  <div className="text-xs font-bold text-gray-500 dark:text-gray-400 whitespace-nowrap">
                    {t.max != null ? `max ${t.max} pts` : 'blocks in 60 s'}
                  </div>
                </li>
              ))}
            </ol>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-3 flex items-center gap-1.5">
              <Clock size={12} /> You choose the arm to assess on the next screen.
            </p>
          </section>

          {/* 3. Label */}
          <section className="mb-8">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-2">
              3. Session label (optional)
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`e.g. "Week 3 Baseline Check-in"`}
              maxLength={80}
              className="w-full bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-2xl px-4 py-3 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-primary-500 transition-all"
            />
          </section>

          {error && (
            <div className="mb-6 p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 text-sm font-semibold">
              {error}
            </div>
          )}

          <button
            onClick={handleStart}
            disabled={loading}
            className="w-full py-4 bg-primary-500 hover:bg-primary-600 text-white font-black text-base rounded-2xl shadow-lg shadow-primary-500/25 transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? <span>Preparing session…</span> : (<><span>Begin clinical battery</span><ArrowRight size={18} /></>)}
          </button>
        </div>
      </div>
    </div>
  );
}
