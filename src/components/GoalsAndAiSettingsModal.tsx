"use client";

import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Sliders,
  KeyRound,
  Target,
  Check,
  Sparkles,
  RotateCcw,
  UserCheck,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  DEFAULT_USER_SETTINGS,
  calculateChronologicalAge,
  type UserGoalsAndSettings,
  type BiologicalSex,
} from "@/lib/settings";

interface GoalsAndAiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserGoalsAndSettings;
  onSaveSettings: (next: UserGoalsAndSettings) => void;
}

function clampNumericSetting(
  value: number,
  min: number,
  max: number,
  fallback: number
): number {
  if (!Number.isFinite(value) || value < min) {
    return value === 0 ? fallback : Math.max(min, fallback);
  }
  return Math.min(max, value);
}

export function GoalsAndAiSettingsModal({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
}: GoalsAndAiSettingsModalProps) {
  const [form, setForm] = useState<UserGoalsAndSettings>(settings);
  const [showApiKey, setShowApiKey] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm(settings);
      setShowApiKey(false);
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sanitized: UserGoalsAndSettings = {
      ...form,
      heightCm: clampNumericSetting(form.heightCm, 100, 250, DEFAULT_USER_SETTINGS.heightCm),
      targetWeightKg: clampNumericSetting(
        form.targetWeightKg,
        25,
        250,
        DEFAULT_USER_SETTINGS.targetWeightKg
      ),
      targetBodyFatPct: clampNumericSetting(
        form.targetBodyFatPct,
        3,
        60,
        DEFAULT_USER_SETTINGS.targetBodyFatPct
      ),
      targetSteps: Math.round(
        clampNumericSetting(form.targetSteps, 500, 100000, DEFAULT_USER_SETTINGS.targetSteps)
      ),
      targetSleepHours: clampNumericSetting(
        form.targetSleepHours,
        3,
        16,
        DEFAULT_USER_SETTINGS.targetSleepHours
      ),
      targetCalories: Math.round(
        clampNumericSetting(
          form.targetCalories,
          500,
          10000,
          DEFAULT_USER_SETTINGS.targetCalories
        )
      ),
      targetProteinG: Math.round(
        clampNumericSetting(
          form.targetProteinG,
          10,
          500,
          DEFAULT_USER_SETTINGS.targetProteinG
        )
      ),
      targetFatG: Math.round(
        clampNumericSetting(form.targetFatG, 10, 300, DEFAULT_USER_SETTINGS.targetFatG)
      ),
      targetCarbsG: Math.round(
        clampNumericSetting(form.targetCarbsG, 10, 1000, DEFAULT_USER_SETTINGS.targetCarbsG)
      ),
    };
    onSaveSettings(sanitized);
    onClose();
  };

  const handleResetDefaults = () => {
    setForm((prev) => ({
      ...DEFAULT_USER_SETTINGS,
      birthDate: prev.birthDate,
      gender: prev.gender,
      heightCm: prev.heightCm,
      geminiApiKey: prev.geminiApiKey,
      geminiModel: prev.geminiModel,
    }));
  };

  const currentAge = calculateChronologicalAge(form.birthDate);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="プロフィール・目標 & Gemini AI設定"
            initial={{ y: 60, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 60, opacity: 0, scale: 0.97 }}
            className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 p-5 sm:p-6 shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-500/15 text-sky-400">
                  <Sliders className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    プロフィール・目標 &amp; Gemini AI設定
                  </h3>
                  <p className="text-xs text-slate-400">
                    生年月日・性別・身長（基礎代謝＆健康年齢算出）・目標PFC設定
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* 0. Personal Profile (BirthDate, Age, Gender, Height) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-400">
                    <UserCheck className="w-3.5 h-3.5" />
                    1. 基本プロフィール（基礎代謝・健康年齢の算出基準）
                  </span>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-500/30">
                    現在 {currentAge} 歳
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      生年月日 (誕生日)
                    </label>
                    <input
                      type="date"
                      value={form.birthDate}
                      onChange={(e) =>
                        setForm({ ...form, birthDate: e.target.value })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-xs text-white font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      性別 (基礎代謝基準)
                    </label>
                    <select
                      value={form.gender}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          gender: e.target.value as BiologicalSex,
                        })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-xs text-white font-bold"
                    >
                      <option value="male">男性 (Male)</option>
                      <option value="female">女性 (Female)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      身長 (cm)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={100}
                      max={250}
                      required
                      value={form.heightCm}
                      onChange={(e) =>
                        setForm({ ...form, heightCm: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-xs text-white font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Target Body & Activity */}
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
                    <Target className="w-3.5 h-3.5" />
                    2. 身体・アクティビティ目標
                  </span>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    <RotateCcw className="w-3 h-3" />
                    標準値に戻す
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      目標体重 (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={25}
                      max={250}
                      required
                      value={form.targetWeightKg}
                      onChange={(e) =>
                        setForm({ ...form, targetWeightKg: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      目標体脂肪 (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={3}
                      max={60}
                      required
                      value={form.targetBodyFatPct}
                      onChange={(e) =>
                        setForm({ ...form, targetBodyFatPct: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      目標歩数 (歩)
                    </label>
                    <input
                      type="number"
                      step="500"
                      min={500}
                      max={100000}
                      required
                      value={form.targetSteps}
                      onChange={(e) =>
                        setForm({ ...form, targetSteps: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      理想睡眠 (h)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={3}
                      max={16}
                      required
                      value={form.targetSleepHours}
                      onChange={(e) =>
                        setForm({ ...form, targetSleepHours: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-white font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Target Calories & PFC */}
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  3. 1日の目標摂取カロリー &amp; PFCバランス
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      目標カロリー
                    </label>
                    <input
                      type="number"
                      step="50"
                      min={500}
                      max={10000}
                      required
                      value={form.targetCalories}
                      onChange={(e) =>
                        setForm({ ...form, targetCalories: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-emerald-400 mb-1">
                      Protein (g)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={500}
                      required
                      value={form.targetProteinG}
                      onChange={(e) =>
                        setForm({ ...form, targetProteinG: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-emerald-300 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-amber-400 mb-1">
                      Fat (g)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      required
                      value={form.targetFatG}
                      onChange={(e) =>
                        setForm({ ...form, targetFatG: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-amber-300 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-sky-400 mb-1">
                      Carbs (g)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={1000}
                      required
                      value={form.targetCarbsG}
                      onChange={(e) =>
                        setForm({ ...form, targetCarbsG: Number(e.target.value) })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-sky-300 font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Gemini Multimodal API Key */}
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <KeyRound className="w-3.5 h-3.5" />
                  4. Gemini API キー（写真＆テキストのAI栄養解析用）
                </span>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Google AI StudioのAPIキーを入力すると、料理写真のドロップ時や食事テキスト入力時に最新Flashモデルで自動PFC解析します。
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Gemini API Key (AIza...)
                    </label>
                    <div className="relative">
                      <input
                        type={showApiKey ? "text" : "password"}
                        value={form.geminiApiKey}
                        onChange={(e) =>
                          setForm({ ...form, geminiApiKey: e.target.value })
                        }
                        placeholder="未設定時はローカルAI辞書推定に自動フォールバック"
                        autoComplete="off"
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 pl-3.5 pr-10 py-2 text-base sm:text-xs text-white font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        aria-label={showApiKey ? "APIキーを隠す" : "APIキーを表示"}
                        title={showApiKey ? "APIキーを隠す" : "APIキーを表示"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition"
                      >
                        {showApiKey ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      使用モデル
                    </label>
                    <select
                      value={form.geminiModel}
                      onChange={(e) =>
                        setForm({ ...form, geminiModel: e.target.value })
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-xs text-white"
                    >
                      <option value="auto">自動選択 (推奨・最新Flash)</option>
                      <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                      <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite</option>
                      <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                    </select>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-950/50"
              >
                <Check className="w-4 h-4" />
                プロフィール・目標・AI設定を保存する
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}