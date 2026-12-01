// PrecheckScreen.js - ROM test framing check. The test measures the live shoulder, so nothing is
// calibrated or forced. Start is enabled only when the selected arm is in frame and held steady.

import React from "react";
import { CheckCircle2, ChevronRight, AlertTriangle } from "lucide-react";

export default function PrecheckScreen({ activeArm, view, onStart }) {
  const ok = Boolean(view?.ok);
  const progress = Math.max(0, Math.min(1, view?.progress || 0));
  const message = view?.message || "Waiting for camera…";

  return (
    <div className="absolute inset-x-0 bottom-0 top-[48px] z-30 flex flex-col justify-between p-4 sm:p-5 pointer-events-none">
      <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-2 p-2.5 bg-black/85 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl pointer-events-auto text-white">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-gray-300">
          ROM Sweep · Pre-check · {String(activeArm)} arm
        </div>
      </div>

      <div className="flex items-start justify-center mt-2 mb-auto pointer-events-none">
        <div
          className={`bg-black/90 backdrop-blur-md border-2 rounded-2xl px-6 py-3.5 text-white text-center shadow-2xl pointer-events-auto max-w-lg ${
            ok ? "border-emerald-500/80" : "border-amber-500/80"
          }`}
        >
          <div className={`font-black text-sm flex items-center justify-center gap-2 ${ok ? "text-emerald-400" : "text-amber-300"}`}>
            {ok ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{message}</span>
          </div>
          <div className="text-xs text-gray-200 mt-1">
            Sweep your {String(activeArm).toLowerCase()} arm in a large circle: overhead, out to the side and back down,
            keeping the elbow straight. Each arm position is measured from your own shoulder.
          </div>
          {ok && (
            <div className="mt-2 h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
        </div>
      </div>

      <div className="w-full max-w-3xl mx-auto bg-black/90 backdrop-blur-2xl border border-white/20 rounded-3xl p-4 sm:p-5 shadow-2xl pointer-events-auto text-white">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-gray-300 leading-snug">
            <span className="font-bold text-sky-400">Before you start:</span> both shoulders visible, you centred,
            and your {String(activeArm).toLowerCase()} arm in frame. The start button unlocks when these hold for one second.
          </div>
          <button
            type="button"
            onClick={onStart}
            disabled={!ok}
            className="px-5 py-2 bg-primary-500 hover:bg-primary-600 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs transition-all shadow-lg shadow-primary-500/30 flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>Start ROM Sweep</span>
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
