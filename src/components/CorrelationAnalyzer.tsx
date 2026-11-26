"use client";

import React, { useMemo, useState } from "react";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { Sparkles, TrendingUp, ArrowRightLeft } from "lucide-react";
import {
  type MealLog,
  type WorkoutLog,
  type SleepLog,
  type BodyMetricLog,
  type ActivityLog,
  addDaysToDateStr,
} from "@/lib/db/schema";

interface CorrelationAnalyzerProps {
  meals: MealLog[];
  workouts: WorkoutLog[];
  sleepLogs: SleepLog[];
  bodyMetrics: BodyMetricLog[];
  activities: ActivityLog[];
}

type MetricKey =
  | "sleepHours"
  | "nextDayCalories"
  | "sameDayCalories"
  | "workoutCalories"
  | "steps"
  | "readinessScore"
  | "weightKg";

const METRIC_OPTIONS: Record<
  MetricKey,
  { label: string; unit: string; color: string }
> = {
  sleepHours: { label: "睡眠時間", unit: "h", color: "#818cf8" },
  nextDayCalories: { label: "翌日の摂取カロリー", unit: "kcal", color: "#fbbf24" },
  sameDayCalories: { label: "当日の摂取カロリー", unit: "kcal", color: "#f59e0b" },
  workoutCalories: { label: "運動消費カロリー", unit: "kcal", color: "#fb7185" },
  steps: { label: "歩数 (Steps)", unit: "歩", color: "#34d399" },
  readinessScore: { label: "Readinessスコア", unit: "pt", color: "#2dd4bf" },
  weightKg: { label: "体重", unit: "kg", color: "#38bdf8" },
};

function computePearsonR(points: Array<{ x: number; y: number }>): number | null {
  if (points.length < 3) return null;
  const n = points.length;
  const meanX = points.reduce((s, p) => s + p.x, 0) / n;
  const meanY = points.reduce((s, p) => s + p.y, 0) / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (const p of points) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;
  return Number((num / denom).toFixed(2));
}

function formatMetricValue(key: MetricKey, value: number): string {
  if (key === "sleepHours" || key === "weightKg") {
    return value.toFixed(1);
  }
  return String(Math.round(value));
}

export function CorrelationAnalyzer({
  meals,
  workouts,
  sleepLogs,
  bodyMetrics,
  activities,
}: CorrelationAnalyzerProps) {
  const [xAxisKey, setXAxisKey] = useState<MetricKey>("sleepHours");
  const [yAxisKey, setYAxisKey] = useState<MetricKey>("nextDayCalories");

  const handleXAxisChange = (nextX: MetricKey) => {
    if (nextX === yAxisKey) {
      setYAxisKey(xAxisKey);
    }
    setXAxisKey(nextX);
  };

  const handleYAxisChange = (nextY: MetricKey) => {
    if (nextY === xAxisKey) {
      setXAxisKey(yAxisKey);
    }
    setYAxisKey(nextY);
  };

  const handleSwapAxes = () => {
    setXAxisKey(yAxisKey);
    setYAxisKey(xAxisKey);
  };

  const dailyRecords = useMemo(() => {
    const dates = Array.from(
      new Set([
        ...sleepLogs.map((s) => s.date),
        ...bodyMetrics.map((b) => b.date),
        ...activities.map((a) => a.date),
        ...meals.map((m) => m.date),
        ...workouts.map((w) => w.date),
      ])
    ).sort();

    const mealCalByDate: Record<string, number> = {};
    for (const m of meals) {
      mealCalByDate[m.date] = (mealCalByDate[m.date] ?? 0) + m.calories;
    }

    const workoutCalByDate: Record<string, number> = {};
    for (const w of workouts) {
      workoutCalByDate[w.date] = (workoutCalByDate[w.date] ?? 0) + w.caloriesBurned;
    }

    const sleepByDate = Object.fromEntries(sleepLogs.map((s) => [s.date, s]));
    const bodyByDate = Object.fromEntries(bodyMetrics.map((b) => [b.date, b]));
    const actByDate = Object.fromEntries(activities.map((a) => [a.date, a]));

    return dates.map((date) => {
      const actualNextDate = addDaysToDateStr(date, 1);
      return {
        date,
        sleepHours: sleepByDate[date]?.durationHours ?? null,
        sameDayCalories: Object.prototype.hasOwnProperty.call(mealCalByDate, date)
          ? mealCalByDate[date]
          : null,
        nextDayCalories: Object.prototype.hasOwnProperty.call(mealCalByDate, actualNextDate)
          ? mealCalByDate[actualNextDate]
          : null,
        // 記録が存在する日（休息日を含む）はワークアウト未記録でも 0 kcal として保持する
        workoutCalories: workoutCalByDate[date] ?? 0,
        steps: actByDate[date]?.steps ?? null,
        readinessScore: actByDate[date]?.readinessScore ?? null,
        weightKg: bodyByDate[date]?.weightKg ?? null,
      };
    });
  }, [meals, workouts, sleepLogs, bodyMetrics, activities]);

  const scatterPoints = useMemo(() => {
    return dailyRecords
      .filter((r) => r[xAxisKey] !== null && r[yAxisKey] !== null)
      .map((r) => ({
        date: r.date.slice(5),
        x: r[xAxisKey] as number,
        y: r[yAxisKey] as number,
      }));
  }, [dailyRecords, xAxisKey, yAxisKey]);

  const sampleSize = scatterPoints.length;
  const isSameAxis = xAxisKey === yAxisKey;
  const rValue = useMemo(
    () => (isSameAxis ? null : computePearsonR(scatterPoints)),
    [scatterPoints, isSameAxis]
  );

  const meanX =
    sampleSize > 0
      ? scatterPoints.reduce((s, p) => s + p.x, 0) / sampleSize
      : 0;
  const meanY =
    sampleSize > 0
      ? scatterPoints.reduce((s, p) => s + p.y, 0) / sampleSize
      : 0;

  // 選択されたX/Y軸とPearson rに基づく動的クロス分析インサイト
  const crossInsightText = useMemo(() => {
    const xMeta = METRIC_OPTIONS[xAxisKey];
    const yMeta = METRIC_OPTIONS[yAxisKey];

    if (isSameAxis) {
      return `X軸とY軸に同じ指標（${xMeta.label}）が選択されています。相関分析を行うには異なる2つの指標を選択してください。`;
    }

    if (sampleSize === 0) {
      return `「${xMeta.label}」と「${yMeta.label}」の両方が記録された日がまだありません（n = 0）。日々の記録が増えると散布図と相関インサイトが表示されます。`;
    }

    if (sampleSize < 3) {
      return `現在のペアデータ数は n = ${sampleSize} 日です。統計的な相関係数（r）の算出には最低3日分のデータが必要なため、もう${3 - sampleSize}日分の記録が揃うと傾向を分析できます。`;
    }

    if (rValue === null) {
      return `「${xMeta.label}」または「${yMeta.label}」の値が対象期間（n = ${sampleSize}）で全て同一のため、分散が0となり相関係数を算出できません。変動のあるデータが蓄積されると相関が抽出されます。`;
    }

    const absR = Math.abs(rValue);
    const formattedR = rValue > 0 ? `+${rValue}` : `${rValue}`;

    if (absR < 0.2) {
      return `「${xMeta.label}」と「${yMeta.label}」の間には明確な線形相関はほとんど見られません（r = ${formattedR}, n = ${sampleSize}）。他の生活習慣や日ごとのばらつきがより大きく影響している可能性があります。`;
    }

    const strengthLabel = absR >= 0.7 ? "強い" : absR >= 0.4 ? "中程度の" : "弱い";
    const directionLabel = rValue > 0 ? "正の相関" : "負の相関";
    const trendPhrase =
      rValue > 0
        ? `${xMeta.label}が高いほど${yMeta.label}も高くなる傾向`
        : `${xMeta.label}が高いほど${yMeta.label}は低くなる傾向`;

    const aboveMeanPoints = scatterPoints.filter((p) => p.x >= meanX);
    const belowMeanPoints = scatterPoints.filter((p) => p.x < meanX);

    if (aboveMeanPoints.length > 0 && belowMeanPoints.length > 0) {
      const avgYAbove =
        aboveMeanPoints.reduce((s, p) => s + p.y, 0) / aboveMeanPoints.length;
      const avgYBelow =
        belowMeanPoints.reduce((s, p) => s + p.y, 0) / belowMeanPoints.length;

      return `「${xMeta.label}」と「${yMeta.label}」には${strengthLabel}${directionLabel}（r = ${formattedR}, n = ${sampleSize}）が見られ、${trendPhrase}があります。${xMeta.label}が平均（${formatMetricValue(xAxisKey, meanX)}${xMeta.unit}）以上の日は、平均未満の日と比べて${yMeta.label}が平均 ${formatMetricValue(yAxisKey, avgYAbove)}${yMeta.unit} vs ${formatMetricValue(yAxisKey, avgYBelow)}${yMeta.unit} となっています。`;
    }

    return `「${xMeta.label}」と「${yMeta.label}」には${strengthLabel}${directionLabel}（r = ${formattedR}, n = ${sampleSize}）が見られ、${trendPhrase}があります。`;
  }, [xAxisKey, yAxisKey, isSameAxis, sampleSize, rValue, scatterPoints, meanX]);

  return (
    <div className="rounded-3xl bg-slate-900/80 border border-slate-800/80 p-6 backdrop-blur-sm flex flex-col justify-between">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              <Sparkles className="w-3 h-3" />
              Cross-Metric Correlation Analyzer
            </span>
            {isSameAxis ? (
              <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
                同一軸選択中 (n = {sampleSize})
              </span>
            ) : sampleSize < 3 ? (
              <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-slate-800 text-amber-300">
                データ不足 (n = {sampleSize} / 3日以上必要)
              </span>
            ) : rValue === null ? (
              <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                r = -- (変動なし, n = {sampleSize})
              </span>
            ) : (
              <span
                className={`text-xs font-mono px-2 py-0.5 rounded-md bg-slate-800 ${
                  Math.abs(rValue) >= 0.4
                    ? "text-emerald-400"
                    : Math.abs(rValue) >= 0.2
                    ? "text-sky-300"
                    : "text-slate-300"
                }`}
              >
                相関係数 r = {rValue > 0 ? `+${rValue}` : rValue} (n = {sampleSize})
              </span>
            )}
          </div>
          <h3 className="text-lg font-bold text-slate-100 mt-1.5">
            自分専用の「掛け合わせ相関アナライザー」
          </h3>
        </div>

        {/* Axis Selectors */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-1.5">
            <span className="text-slate-400 font-mono">X軸:</span>
            <select
              aria-label="X軸の指標"
              value={xAxisKey}
              onChange={(e) => handleXAxisChange(e.target.value as MetricKey)}
              className="bg-transparent text-base sm:text-xs text-slate-100 font-medium focus:outline-none"
            >
              {Object.entries(METRIC_OPTIONS).map(([k, v]) => (
                <option key={k} value={k} className="bg-slate-900 text-white">
                  {v.label} ({v.unit})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleSwapAxes}
            aria-label="X軸とY軸を入れ替える"
            title="X軸とY軸を入れ替える"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-1.5">
            <span className="text-slate-400 font-mono">Y軸:</span>
            <select
              aria-label="Y軸の指標"
              value={yAxisKey}
              onChange={(e) => handleYAxisChange(e.target.value as MetricKey)}
              className="bg-transparent text-base sm:text-xs text-slate-100 font-medium focus:outline-none"
            >
              {Object.entries(METRIC_OPTIONS).map(([k, v]) => (
                <option key={k} value={k} className="bg-slate-900 text-white">
                  {v.label} ({v.unit})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Scatter Plot */}
      <div className="h-56 w-full">
        {sampleSize === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs gap-2 border border-dashed border-slate-800 rounded-2xl px-4 text-center">
            <TrendingUp className="w-6 h-6 text-indigo-400/60" />
            <span>
              「{METRIC_OPTIONS[xAxisKey].label}」と「{METRIC_OPTIONS[yAxisKey].label}
              」が揃った日次データがありません（n = 0）
            </span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                type="number"
                dataKey="x"
                name={METRIC_OPTIONS[xAxisKey].label}
                unit={METRIC_OPTIONS[xAxisKey].unit}
                domain={["auto", "auto"]}
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
              />
              <YAxis
                type="number"
                dataKey="y"
                name={METRIC_OPTIONS[yAxisKey].label}
                unit={METRIC_OPTIONS[yAxisKey].unit}
                domain={["auto", "auto"]}
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
              />
              <Tooltip
                cursor={{ strokeDasharray: "3 3", stroke: "#475569" }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0].payload as { date: string; x: number; y: number };
                  return (
                    <div className="rounded-xl bg-slate-950/95 border border-slate-800 px-3 py-2 text-xs shadow-xl">
                      <p className="font-semibold text-slate-300 mb-1">日付: {pt.date}</p>
                      <p className="text-indigo-300">
                        {METRIC_OPTIONS[xAxisKey].label}: <strong>{pt.x}</strong>{" "}
                        {METRIC_OPTIONS[xAxisKey].unit}
                      </p>
                      <p className="text-amber-300">
                        {METRIC_OPTIONS[yAxisKey].label}: <strong>{pt.y}</strong>{" "}
                        {METRIC_OPTIONS[yAxisKey].unit}
                      </p>
                    </div>
                  );
                }}
              />
              <ReferenceLine x={meanX} stroke="#334155" strokeDasharray="4 4" />
              <ReferenceLine y={meanY} stroke="#334155" strokeDasharray="4 4" />
              <Scatter
                name="Daily Correlation"
                data={scatterPoints}
                fill="#818cf8"
                fillOpacity={0.85}
              />
            </ScatterChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Statistical Insight Banner */}
      <div className="mt-4 p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800/80 flex items-start gap-3">
        <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400 shrink-0 mt-0.5">
          <TrendingUp className="w-4 h-4" />
        </div>
        <div className="text-xs text-slate-300 leading-relaxed">
          <span className="font-bold text-indigo-300 mr-1.5">AI クロス分析インサイト:</span>
          {crossInsightText}
        </div>
      </div>
    </div>
  );
}

