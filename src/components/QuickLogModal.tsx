"use client";

import React, { useRef, useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Utensils,
  Scale,
  Dumbbell,
  Moon,
  Mic,
  MicOff,
  Sparkles,
  Check,
  Footprints,
  Camera,
  Loader2,
  ImagePlus,
  Calendar,
  Flame,
  RefreshCw,
} from "lucide-react";
import {
  db,
  type MealType,
  upsertBodyMetric,
  upsertSleepLog,
  upsertActivityLog,
  recalculateAndSaveReadiness,
  addDaysToDateStr,
} from "@/lib/db/schema";
import {
  parseNaturalHealthInput,
  estimateNutritionFromMealText,
  estimateMealTextWithGemini,
  type ParsedVoiceCommand,
} from "@/lib/voice-parser";
import {
  analyzeFoodPhotoWithGemini,
  fileToCompressedDataUrl,
  type AnalyzedFoodPhotoResult,
} from "@/lib/gemini-vision";
import type { UserGoalsAndSettings } from "@/lib/settings";

export type QuickLogTab =
  | "ai"
  | "photo"
  | "meal"
  | "body"
  | "workout"
  | "sleep"
  | "activity";

export interface WorkoutTypePreset {
  category: string;
  name: string;
  mets: number;
  defaultIntensity: 1 | 2 | 3 | 4 | 5;
  defaultMinutes: number;
  sampleMemo: string;
}

export const WORKOUT_TYPE_PRESETS: WorkoutTypePreset[] = [
  {
    category: "有酸素運動",
    name: "ウォーキング・散歩",
    mets: 3.5,
    defaultIntensity: 2,
    defaultMinutes: 30,
    sampleMemo: "テンポよく軽快にウォーキング",
  },
  {
    category: "有酸素運動",
    name: "ジョギング・ランニング",
    mets: 7.5,
    defaultIntensity: 4,
    defaultMinutes: 30,
    sampleMemo: "心拍ゾーン2〜3で安定走行",
  },
  {
    category: "有酸素運動",
    name: "サイクリング・エアロバイク",
    mets: 6.0,
    defaultIntensity: 3,
    defaultMinutes: 40,
    sampleMemo: "ケイデンス一定で巡航",
  },
  {
    category: "有酸素運動",
    name: "水泳 (クロール・平泳ぎ)",
    mets: 7.0,
    defaultIntensity: 4,
    defaultMinutes: 40,
    sampleMemo: "フォームを意識して長距離スイム",
  },
  {
    category: "筋力トレーニング",
    name: "ウェイトトレーニング (ジム/ダンベル)",
    mets: 5.5,
    defaultIntensity: 4,
    defaultMinutes: 45,
    sampleMemo: "主要種目をしっかり追い込み",
  },
  {
    category: "筋力トレーニング",
    name: "自重筋トレ・体幹コア",
    mets: 4.0,
    defaultIntensity: 3,
    defaultMinutes: 30,
    sampleMemo: "プランク・腕立て・スクワット中心",
  },
  {
    category: "筋力トレーニング",
    name: "HIIT・タバタ・サーキット",
    mets: 9.0,
    defaultIntensity: 5,
    defaultMinutes: 20,
    sampleMemo: "全力ダッシュ＆インターバル",
  },
  {
    category: "コンディショニング",
    name: "ヨガ・ピラティス・ストレッチ",
    mets: 3.0,
    defaultIntensity: 2,
    defaultMinutes: 30,
    sampleMemo: "呼吸と柔軟性を高めるモビリティ",
  },
  {
    category: "スポーツ",
    name: "球技 (テニス・バスケ・サッカー等)",
    mets: 7.5,
    defaultIntensity: 4,
    defaultMinutes: 60,
    sampleMemo: "ゲーム練習・フットワーク",
  },
  {
    category: "その他",
    name: "その他 (手動入力)",
    mets: 4.5,
    defaultIntensity: 3,
    defaultMinutes: 30,
    sampleMemo: "",
  },
];

export const INTENSITY_PRESETS: {
  value: 1 | 2 | 3 | 4 | 5;
  label: string;
  multiplier: number;
}[] = [
  { value: 1, label: "Lv.1 - 非常に軽い（ゆったり散歩・リフレッシュ）", multiplier: 0.75 },
  { value: 2, label: "Lv.2 - 軽い（早歩き・軽いストレッチ・低負荷）", multiplier: 0.88 },
  { value: 3, label: "Lv.3 - 中程度（自重トレ・息が弾む・通常ペース）", multiplier: 1.0 },
  { value: 4, label: "Lv.4 - ややきつい（筋トレ追い込み・ジョギング）", multiplier: 1.2 },
  { value: 5, label: "Lv.5 - かなりきつい（全力HIIT・限界・息が上がる）", multiplier: 1.4 },
];

export function computeWorkoutCalories(
  mets: number,
  intensityLvl: 1 | 2 | 3 | 4 | 5,
  minutes: number,
  weightKg: number
): number {
  const intensityObj = INTENSITY_PRESETS.find((i) => i.value === intensityLvl);
  const mult = intensityObj ? intensityObj.multiplier : 1.0;
  const effectiveMets = mets * mult;
  const safeWeight = weightKg > 0 ? weightKg : 65.0;
  const safeMinutes = Math.max(1, minutes);
  return Math.round(1.05 * effectiveMets * safeWeight * (safeMinutes / 60));
}

interface QuickLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab: QuickLogTab;
  selectedDate: string;
  settings: UserGoalsAndSettings;
  onSuccess: (msg: string) => void;
  onOpenAiSettings: () => void;
}

export function QuickLogModal({
  isOpen,
  onClose,
  initialTab = "ai",
  selectedDate,
  settings,
  onSuccess,
  onOpenAiSettings,
}: QuickLogModalProps) {
  const [activeTab, setActiveTab] = useState<QuickLogTab>(initialTab);
  const [recordDate, setRecordDate] = useState<string>(selectedDate);
  const [isSaving, setIsSaving] = useState(false);

  // Sync initialTab and recordDate when opened
  useEffect(() => {
    if (isOpen) {
      if (initialTab) setActiveTab(initialTab);
      setRecordDate(selectedDate);
      setIsSaving(false);
    }
  }, [isOpen, initialTab, selectedDate]);

  // Close on Escape key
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

  // AI / Voice Smart Input state
  const [smartText, setSmartText] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [speechNotice, setSpeechNotice] = useState("");
  const [parsedPreview, setParsedPreview] = useState<ParsedVoiceCommand[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  // Multimodal Food Photo AI state
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const currentPhotoFileRef = useRef<File | null>(null);
  const [hasPhotoFile, setHasPhotoFile] = useState(false);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>("");
  const [photoThumbnailUrl, setPhotoThumbnailUrl] = useState<string>("");
  const [photoHint, setPhotoHint] = useState<string>("");
  const [photoError, setPhotoError] = useState<string>("");
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [photoAnalysis, setPhotoAnalysis] =
    useState<AnalyzedFoodPhotoResult | null>(null);

  const stopSpeechRecognition = () => {
    const active = recognitionRef.current;
    if (active) {
      try {
        active.stop();
      } catch {
        // ignore if already stopped
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopSpeechRecognition();
      setSpeechNotice("");
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      const active = recognitionRef.current;
      if (active) {
        try {
          active.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  // Meal Form State
  const [mealType, setMealType] = useState<MealType>("lunch");
  const [mealDesc, setMealDesc] = useState("");
  const [calories, setCalories] = useState("580");
  const [protein, setProtein] = useState("38");
  const [fat, setFat] = useState("16");
  const [carbs, setCarbs] = useState("65");
  const [mealEstBadge, setMealEstBadge] = useState<string>("");
  const [isEstimatingMealText, setIsEstimatingMealText] = useState(false);

  // Body Form State
  const [weightKg, setWeightKg] = useState("67.2");
  const [bodyFat, setBodyFat] = useState("17.2");

  // Load existing body metrics for recordDate (or reset defaults when unrecorded)
  useEffect(() => {
    let active = true;
    async function loadBody() {
      if (!recordDate) return;
      const existing = await db.bodyMetrics.where("date").equals(recordDate).first();
      if (!active) return;
      if (existing) {
        setWeightKg(String(existing.weightKg));
        setBodyFat(String(existing.bodyFatPercentage));
      } else {
        setWeightKg("67.2");
        setBodyFat("17.2");
      }
    }
    if (isOpen && activeTab === "body") {
      loadBody();
    }
    return () => {
      active = false;
    };
  }, [isOpen, activeTab, recordDate]);

  // Workout Form State
  const [selectedPresetName, setSelectedPresetName] = useState<string>("ウェイトトレーニング (ジム/ダンベル)");
  const [customWorkoutName, setCustomWorkoutName] = useState("");
  const [workoutType, setWorkoutType] = useState("ウェイトトレーニング (ジム/ダンベル)");
  const [durationMin, setDurationMin] = useState("45");
  const [intensity, setIntensity] = useState<1 | 2 | 3 | 4 | 5>(4);
  const [caloriesBurned, setCaloriesBurned] = useState("320");
  const [workoutMemo, setWorkoutMemo] = useState("主要種目をしっかり追い込み");

  const currentCalcWeight = useMemo(() => {
    const num = parseFloat(weightKg);
    return !isNaN(num) && num > 0 ? num : settings.targetWeightKg || 65.0;
  }, [weightKg, settings.targetWeightKg]);

  const currentPreset = useMemo(() => {
    return (
      WORKOUT_TYPE_PRESETS.find((p) => p.name === selectedPresetName) ||
      WORKOUT_TYPE_PRESETS[0]
    );
  }, [selectedPresetName]);

  const handleSelectWorkoutPreset = (presetName: string) => {
    setSelectedPresetName(presetName);
    const p = WORKOUT_TYPE_PRESETS.find((item) => item.name === presetName);
    if (!p) return;

    const isPresetOrEmptyMemo =
      !workoutMemo.trim() ||
      WORKOUT_TYPE_PRESETS.some((item) => item.sampleMemo === workoutMemo);

    const nextMinutes = p.defaultMinutes;
    setDurationMin(String(nextMinutes));
    setIntensity(p.defaultIntensity);
    const kcal = computeWorkoutCalories(
      p.mets,
      p.defaultIntensity,
      nextMinutes,
      currentCalcWeight
    );
    setCaloriesBurned(String(kcal));

    if (presetName === "その他 (手動入力)") {
      setWorkoutType(customWorkoutName || "ワークアウト");
    } else {
      setWorkoutType(p.name);
    }

    if (isPresetOrEmptyMemo) {
      setWorkoutMemo(p.sampleMemo);
    }
  };

  const handleIntensityChange = (lvl: 1 | 2 | 3 | 4 | 5) => {
    setIntensity(lvl);
    const mins = Number(durationMin) || 30;
    const kcal = computeWorkoutCalories(currentPreset.mets, lvl, mins, currentCalcWeight);
    setCaloriesBurned(String(kcal));
  };

  const handleDurationChange = (newMin: string) => {
    setDurationMin(newMin);
    const mins = Number(newMin) || 0;
    if (mins > 0) {
      const kcal = computeWorkoutCalories(currentPreset.mets, intensity, mins, currentCalcWeight);
      setCaloriesBurned(String(kcal));
    }
  };

  // Sleep Form State
  const [bedTime, setBedTime] = useState("23:15");
  const [wakeTime, setWakeTime] = useState("06:45");
  const [sleepHours, setSleepHours] = useState("7.5");
  const [sleepQuality, setSleepQuality] = useState<1 | 2 | 3 | 4 | 5>(4);

  // Load existing sleep log for recordDate (or reset defaults when unrecorded)
  useEffect(() => {
    let active = true;
    async function loadSleep() {
      if (!recordDate) return;
      const existing = await db.sleepLogs.where("date").equals(recordDate).first();
      if (!active) return;
      if (existing) {
        setBedTime(existing.bedTime || "23:15");
        setWakeTime(existing.wakeTime || "06:45");
        setSleepHours(String(existing.durationHours));
        setSleepQuality(existing.qualityScore);
      } else {
        setBedTime("23:15");
        setWakeTime("06:45");
        setSleepHours("7.5");
        setSleepQuality(4);
      }
    }
    if (isOpen && activeTab === "sleep") {
      loadSleep();
    }
    return () => {
      active = false;
    };
  }, [isOpen, activeTab, recordDate]);

  // Activity Form State
  const [stepsInput, setStepsInput] = useState("8500");
  const [activeMinutesInput, setActiveMinutesInput] = useState("45");

  // Load existing activity for recordDate (or reset defaults when unrecorded)
  useEffect(() => {
    let active = true;
    async function loadAct() {
      if (!recordDate) return;
      const existing = await db.activities.where("date").equals(recordDate).first();
      if (!active) return;
      if (existing) {
        setStepsInput(String(existing.steps));
        setActiveMinutesInput(String(existing.activeMinutes));
      } else {
        setStepsInput("8500");
        setActiveMinutesInput("45");
      }
    }
    if (isOpen && activeTab === "activity") {
      loadAct();
    }
    return () => {
      active = false;
    };
  }, [isOpen, activeTab, recordDate]);

  const computeSleepDuration = (bed: string, wake: string): string => {
    const [bH, bM] = bed.split(":").map(Number);
    const [wH, wM] = wake.split(":").map(Number);
    if (isNaN(bH) || isNaN(bM) || isNaN(wH) || isNaN(wM)) return sleepHours;

    const bedMinutes = bH * 60 + bM;
    const wakeMinutes = wH * 60 + wM;
    let diffMinutes = wakeMinutes - bedMinutes;
    if (diffMinutes <= 0) {
      diffMinutes += 24 * 60;
    }
    const hours = Number((diffMinutes / 60).toFixed(1));
    return String(hours);
  };

  const handleBedTimeChange = (newBed: string) => {
    setBedTime(newBed);
    setSleepHours(computeSleepDuration(newBed, wakeTime));
  };

  const handleWakeTimeChange = (newWake: string) => {
    setWakeTime(newWake);
    setSleepHours(computeSleepDuration(bedTime, newWake));
  };

  const handleMealDescChange = (val: string) => {
    setMealDesc(val);
    if (val.trim().length >= 2) {
      const est = estimateNutritionFromMealText(val);
      setCalories(String(est.calories));
      setProtein(String(est.protein));
      setFat(String(est.fat));
      setCarbs(String(est.carbs));
      if (est.source === "dictionary") {
        setMealEstBadge(`自動予想: ${est.matchedItems.join(" + ")}`);
      } else {
        setMealEstBadge("メニュー名から概算カロリー・PFCを自動予想しました");
      }
    } else {
      setMealEstBadge("");
    }
  };

  const handleAiEstimateMealFromText = async () => {
    if (!mealDesc.trim()) return;
    setIsEstimatingMealText(true);
    try {
      const est = await estimateMealTextWithGemini({
        mealText: mealDesc,
        apiKey: settings.geminiApiKey,
      });
      setCalories(String(est.calories));
      setProtein(String(est.protein));
      setFat(String(est.fat));
      setCarbs(String(est.carbs));
      setMealEstBadge(
        est.source === "gemini"
          ? `✨ Gemini AI精密推定 (${est.matchedItems.join("・")})`
          : `✨ スマート辞書推定 (${est.matchedItems.join("・")})`
      );
    } finally {
      setIsEstimatingMealText(false);
    }
  };

  const handleSmartTextChange = (val: string) => {
    setSmartText(val);
    setParsedPreview(parseNaturalHealthInput(val));
  };

  const toggleSpeechRecognition = () => {
    if (typeof window === "undefined") return;
    setSpeechNotice("");

    if (isListening || recognitionRef.current) {
      stopSpeechRecognition();
      return;
    }

    const SpeechRecognition =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setSpeechNotice(
        "このブラウザは音声認識（Web Speech API）に対応していません。テキスト欄に直接入力してください（Chrome / Edge / Safari 推奨）。"
      );
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const recognition = new (SpeechRecognition as any)();
      recognition.lang = "ja-JP";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      setIsListening(true);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript ?? "";
        if (transcript) {
          setSmartText((prev) => {
            const combined = prev ? `${prev} ${transcript}` : transcript;
            setParsedPreview(parseNaturalHealthInput(combined));
            return combined;
          });
        }
        recognitionRef.current = null;
        setIsListening(false);
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onerror = (event: any) => {
        const errCode = event?.error;
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          setSpeechNotice(
            "マイクへのアクセスが許可されていません。ブラウザのマイク権限設定をご確認ください。"
          );
        } else if (errCode && errCode !== "aborted" && errCode !== "no-speech") {
          setSpeechNotice(
            `音声認識エラー (${errCode}) が発生しました。テキスト欄に直接入力してください。`
          );
        }
        recognitionRef.current = null;
        setIsListening(false);
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
      };
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechNotice(
        "音声認識を開始できませんでした。テキスト欄に直接入力してください。"
      );
    }
  };

  const handlePhotoFileSelect = async (file?: File) => {
    if (photoInputRef.current) {
      photoInputRef.current.value = "";
    }
    if (!file) return;
    setPhotoError("");
    setIsAnalyzingPhoto(true);
    try {
      const [{ dataUrl, base64Data, mimeType }, thumb] = await Promise.all([
        fileToCompressedDataUrl(file, 1024, 0.8),
        fileToCompressedDataUrl(file, 256, 0.72),
      ]);
      currentPhotoFileRef.current = file;
      setHasPhotoFile(true);
      setPhotoPreviewUrl(dataUrl);
      setPhotoThumbnailUrl(thumb.dataUrl);
      const result = await analyzeFoodPhotoWithGemini({
        base64Data,
        mimeType,
        fileName: file.name,
        userHint: photoHint,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      setPhotoAnalysis(result);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "画像の読み込みまたは解析に失敗しました。別の画像でお試しください。";
      setPhotoError(msg);
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  const handleReanalyzePhoto = async () => {
    const file = currentPhotoFileRef.current;
    if (!file || isAnalyzingPhoto) return;
    setPhotoError("");
    setIsAnalyzingPhoto(true);
    try {
      const { base64Data, mimeType } = await fileToCompressedDataUrl(file, 1024, 0.8);
      const result = await analyzeFoodPhotoWithGemini({
        base64Data,
        mimeType,
        fileName: file.name,
        userHint: photoHint,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      setPhotoAnalysis(result);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "写真の再解析に失敗しました。時間をおいて再度お試しください。";
      setPhotoError(msg);
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  const handlePhotoDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingPhoto) setIsDraggingPhoto(true);
  };

  const handlePhotoDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhoto(false);
  };

  const handlePhotoDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhoto(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      void handlePhotoFileSelect(droppedFile);
    }
  };

  const handleSaveAnalyzedPhotoMeal = async () => {
    if (!photoAnalysis || isSaving) return;
    setIsSaving(true);
    try {
      await db.meals.add({
        date: recordDate,
        timestamp: new Date().toISOString(),
        mealType: photoAnalysis.mealType,
        description: photoAnalysis.description,
        calories: Math.max(0, Number(photoAnalysis.calories) || 0),
        protein: Math.max(0, Number(photoAnalysis.protein) || 0),
        fat: Math.max(0, Number(photoAnalysis.fat) || 0),
        carbs: Math.max(0, Number(photoAnalysis.carbs) || 0),
        imageUrl: photoThumbnailUrl || photoPreviewUrl || undefined,
      });
      const savedDesc = photoAnalysis.description;
      setPhotoAnalysis(null);
      setPhotoPreviewUrl("");
      setPhotoThumbnailUrl("");
      setPhotoHint("");
      setPhotoError("");
      currentPhotoFileRef.current = null;
      setHasPhotoFile(false);
      onSuccess(`写真AI解析から「${savedDesc}」(${recordDate})を記録しました！`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const saveSmartParsedCommands = async () => {
    if (isSaving) return;
    const commands =
      parsedPreview.length > 0 ? parsedPreview : parseNaturalHealthInput(smartText);
    if (commands.length === 0) return;

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      for (const cmd of commands) {
        if (
          cmd.category === "body" &&
          (cmd.weightKg !== undefined || cmd.bodyFatPercentage !== undefined)
        ) {
          const existingBody = await db.bodyMetrics.where("date").equals(recordDate).first();
          const latestBody =
            existingBody ?? (await db.bodyMetrics.orderBy("date").last());
          const resolvedWeight =
            cmd.weightKg ?? latestBody?.weightKg ?? (settings.targetWeightKg || 65.0);
          const resolvedBodyFat =
            cmd.bodyFatPercentage ?? latestBody?.bodyFatPercentage ?? 17.5;
          await upsertBodyMetric(recordDate, resolvedWeight, resolvedBodyFat);
        } else if (cmd.category === "meal") {
          await db.meals.add({
            date: recordDate,
            timestamp: nowIso,
            mealType: cmd.mealType ?? "lunch",
            description: cmd.mealDescription ?? "AIスマート食事記録",
            calories: cmd.calories ?? 500,
            protein: cmd.protein ?? 30,
            fat: cmd.fat ?? 15,
            carbs: cmd.carbs ?? 55,
          });
        } else if (cmd.category === "workout") {
          await db.workouts.add({
            date: recordDate,
            timestamp: nowIso,
            type: cmd.workoutType ?? "ワークアウト",
            durationMinutes: cmd.durationMinutes ?? 30,
            intensity: cmd.intensity ?? 4,
            caloriesBurned: cmd.caloriesBurned ?? 240,
            memo: "AI・音声スマート入力から記録",
          });
          await recalculateAndSaveReadiness(addDaysToDateStr(recordDate, 1));
        } else if (cmd.category === "sleep" && cmd.sleepHours) {
          await upsertSleepLog({
            date: recordDate,
            bedTime: "23:30",
            wakeTime: "07:00",
            durationHours: cmd.sleepHours,
            qualityScore: cmd.sleepQuality ?? 4,
          });
        }
      }

      setSmartText("");
      setParsedPreview([]);
      onSuccess(`${commands.length}件のログを${recordDate}に振り分け保存しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      await db.meals.add({
        date: recordDate,
        timestamp: new Date().toISOString(),
        mealType,
        description: mealDesc.trim() || "バランスミール",
        calories: Math.max(0, Number(calories) || 0),
        protein: Math.max(0, Number(protein) || 0),
        fat: Math.max(0, Number(fat) || 0),
        carbs: Math.max(0, Number(carbs) || 0),
      });
      setMealDesc("");
      onSuccess(`食事とPFCバランス(${recordDate})を記録しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveBody = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const parsedWeight = Number(weightKg);
    const parsedFat = Number(bodyFat);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) return;
    if (!Number.isFinite(parsedFat) || parsedFat < 0) return;
    setIsSaving(true);
    try {
      await upsertBodyMetric(recordDate, parsedWeight, parsedFat);
      onSuccess(`体重 ${parsedWeight}kg・体脂肪率 ${parsedFat}% (${recordDate})を記録しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      await db.workouts.add({
        date: recordDate,
        timestamp: new Date().toISOString(),
        type: workoutType.trim() || "ワークアウト",
        durationMinutes: Math.max(1, Number(durationMin) || 30),
        intensity,
        caloriesBurned: Math.max(0, Number(caloriesBurned) || 200),
        memo: workoutMemo,
      });
      // 翌日のReadinessを再計算
      await recalculateAndSaveReadiness(addDaysToDateStr(recordDate, 1));
      onSuccess(`ワークアウト(${recordDate})を記録しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSleep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const parsedHours = Number(sleepHours);
    const hours =
      Number.isFinite(parsedHours) && parsedHours > 0
        ? Math.min(24, parsedHours)
        : 7.5;
    setIsSaving(true);
    try {
      await upsertSleepLog({
        date: recordDate,
        bedTime,
        wakeTime,
        durationHours: hours,
        qualityScore: sleepQuality,
      });
      onSuccess(`睡眠ログ(${recordDate})を記録し、Readinessスコアを更新しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const steps = Math.max(0, Number(stepsInput) || 0);
    const activeMin = Math.max(0, Number(activeMinutesInput) || 0);
    setIsSaving(true);
    try {
      await upsertActivityLog(recordDate, steps, activeMin);
      onSuccess(`歩数 ${steps.toLocaleString()}歩・活動時間 ${activeMin}分 (${recordDate})を記録しました`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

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
            aria-label="クイック記録モーダル"
            initial={{ y: 80, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 60, opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", damping: 26, stiffness: 320 }}
            className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800/90 shadow-2xl overflow-hidden max-h-[85dvh] overscroll-contain flex flex-col"
          >
            {/* Header with Date Selector */}
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-slate-800/80">
              <div>
                <span className="text-xs font-medium uppercase tracking-wider text-emerald-400">
                  Zero-Friction Multimodal Logger
                </span>
                <div className="flex items-center gap-2 mt-1">
                  <h3 className="text-base font-bold text-slate-100">記録対象日:</h3>
                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-700/80 rounded-xl px-2.5 py-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                    <input
                      type="date"
                      value={recordDate}
                      onChange={(e) => setRecordDate(e.target.value)}
                      className="bg-transparent text-base sm:text-xs font-mono font-bold text-white focus:outline-none cursor-pointer"
                    />
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="p-2 rounded-full bg-slate-800/70 text-slate-400 hover:text-white hover:bg-slate-700/70 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Category Tabs (7 tabs) */}
            <div className="grid grid-cols-7 gap-1 px-4 sm:px-6 pt-4">
              {[
                { id: "ai", label: "AI音声", icon: Sparkles, accent: "text-emerald-400" },
                { id: "photo", label: "写真AI", icon: Camera, accent: "text-teal-400" },
                { id: "meal", label: "食事", icon: Utensils, accent: "text-amber-400" },
                { id: "body", label: "体重", icon: Scale, accent: "text-sky-400" },
                { id: "workout", label: "運動", icon: Dumbbell, accent: "text-rose-400" },
                { id: "sleep", label: "睡眠", icon: Moon, accent: "text-indigo-400" },
                { id: "activity", label: "歩数", icon: Footprints, accent: "text-emerald-300" },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id as QuickLogTab)}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border text-[11px] font-medium transition ${
                      active
                        ? "bg-slate-800 border-slate-600 text-white shadow-sm"
                        : "bg-slate-900/40 border-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 mb-1 ${active ? tab.accent : "text-slate-400"}`} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Body Content */}
            <div className="p-6 flex-1 overflow-y-auto overscroll-contain">
              {activeTab === "ai" && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-200 leading-relaxed">
                    <strong>ハンズフリー一発記録:</strong> 「朝ごはんに納豆ご飯とプロテイン飲んだ、あと体重67.1キロ、体脂肪17%」のように話しかけるか入力するだけで、複数テーブルへ自動振り分けします。
                  </div>

                  <div className="relative">
                    <textarea
                      rows={3}
                      value={smartText}
                      onChange={(e) => handleSmartTextChange(e.target.value)}
                      placeholder="例: 昼ごはんに鶏むねサラダと玄米、体重67.1kg、体脂肪17.0%、ランニング30分"
                      className="w-full rounded-2xl bg-slate-950/90 border border-slate-800 p-4 pr-14 text-base sm:text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500/60"
                    />
                    <button
                      type="button"
                      onClick={toggleSpeechRecognition}
                      aria-label={isListening ? "音声入力を停止" : "音声入力を開始"}
                      title={isListening ? "音声入力を停止" : "音声入力を開始"}
                      className={`absolute right-3 bottom-3 p-3 rounded-xl transition ${
                        isListening
                          ? "bg-rose-500 text-white animate-pulse"
                          : "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                      }`}
                    >
                      {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>
                  </div>

                  {speechNotice && (
                    <p
                      role="status"
                      className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2"
                    >
                      {speechNotice}
                    </p>
                  )}

                  {/* Real-time Structured Preview */}
                  {parsedPreview.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-semibold text-slate-400">
                        AI構造化プレビュー ({parsedPreview.length}件検出):
                      </p>
                      {parsedPreview.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs"
                        >
                          <span className="font-medium text-slate-200">{item.summary}</span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 uppercase font-mono text-[10px]">
                            {item.category}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={parsedPreview.length === 0 || isSaving}
                    onClick={saveSmartParsedCommands}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 disabled:opacity-40 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 transition"
                  >
                    <Check className="w-4 h-4" />
                    一括でIndexedDBに振り分け保存
                  </button>
                </div>
              )}

              {activeTab === "photo" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 rounded-2xl bg-teal-500/10 border border-teal-500/25 text-xs text-teal-200">
                    <div>
                      <strong>マルチモーダル料理写真AI解析:</strong>{" "}
                      {settings.geminiApiKey ? (
                        <span className="text-emerald-300 font-semibold">
                          Gemini API 接続済み
                        </span>
                      ) : (
                        <span>ローカルAI推定モード</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={onOpenAiSettings}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-teal-300 hover:text-white shrink-0 ml-2"
                    >
                      API設定
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      補足メモ（任意・写真と一緒にAIへ渡されます）
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={photoHint}
                        onChange={(e) => setPhotoHint(e.target.value)}
                        placeholder="例: 鶏むね肉180g、玄米少なめ、ドレッシング別添え"
                        className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-base sm:text-xs text-white"
                      />
                      {hasPhotoFile && (
                        <button
                          type="button"
                          disabled={isAnalyzingPhoto}
                          onClick={handleReanalyzePhoto}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-500/40 text-xs font-bold text-teal-200 disabled:opacity-40 shrink-0 transition"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isAnalyzingPhoto ? "animate-spin" : ""}`}
                          />
                          再解析
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    onClick={() => photoInputRef.current?.click()}
                    onDragOver={handlePhotoDragOver}
                    onDragLeave={handlePhotoDragLeave}
                    onDrop={handlePhotoDrop}
                    className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 text-center transition ${
                      isDraggingPhoto
                        ? "border-teal-400 bg-teal-500/10"
                        : "border-slate-700 hover:border-teal-400/70 bg-slate-950/70"
                    }`}
                  >
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const selected = e.target.files?.[0];
                        e.target.value = "";
                        void handlePhotoFileSelect(selected);
                      }}
                      className="hidden"
                    />
                    {isAnalyzingPhoto ? (
                      <div className="py-6 flex flex-col items-center justify-center gap-2 text-teal-300">
                        <Loader2 className="w-7 h-7 animate-spin" />
                        <span className="text-xs font-semibold">
                          料理写真からカロリー・PFCを解析中...
                        </span>
                      </div>
                    ) : photoPreviewUrl ? (
                      <div className="space-y-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photoPreviewUrl}
                          alt="Meal preview"
                          className="mx-auto max-h-40 rounded-xl object-cover border border-slate-800"
                        />
                        <p className="text-[11px] text-slate-400">
                          クリックまたはドロップして別の写真を再選択
                        </p>
                      </div>
                    ) : (
                      <div className="py-4 flex flex-col items-center justify-center gap-2">
                        <div className="p-3 rounded-2xl bg-teal-500/15 text-teal-400">
                          <ImagePlus className="w-6 h-6" />
                        </div>
                        <p className="text-xs font-bold text-slate-200">
                          クリックまたはドラッグ＆ドロップで料理写真を選択・撮影
                        </p>
                        <p className="text-[11px] text-slate-400">
                          自動で軽量リサイズ＆PFC解析
                        </p>
                      </div>
                    )}
                  </div>

                  {photoError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200"
                    >
                      {photoError}
                    </div>
                  )}

                  {photoAnalysis && (
                    <div className="p-4 rounded-2xl bg-slate-950/90 border border-teal-500/40 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                            photoAnalysis.source === "gemini"
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                          }`}
                        >
                          {photoAnalysis.source === "gemini" ? "✨ Gemini Vision 解析" : "⚠️ 推定モード"}
                        </span>
                        <span className="text-xs text-slate-400">直接編集可能</span>
                      </div>

                      {(photoAnalysis.confidenceNote || photoAnalysis.errorMessage) && (
                        <div
                          className={`p-2.5 rounded-xl border text-[11px] leading-relaxed space-y-1 ${
                            photoAnalysis.source === "gemini"
                              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                              : "bg-amber-500/10 border-amber-500/25 text-amber-200"
                          }`}
                        >
                          {photoAnalysis.confidenceNote && <p>{photoAnalysis.confidenceNote}</p>}
                          {photoAnalysis.errorMessage && (
                            <p className="text-rose-300 font-mono text-[10px] break-all">
                              詳細: {photoAnalysis.errorMessage}
                            </p>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">食事区分</label>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: "breakfast", label: "朝食" },
                              { id: "lunch", label: "昼食" },
                              { id: "dinner", label: "夕食" },
                              { id: "snack", label: "間食" },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() =>
                                setPhotoAnalysis({ ...photoAnalysis, mealType: t.id })
                              }
                              className={`py-1.5 rounded-lg text-[11px] font-medium border transition ${
                                photoAnalysis.mealType === t.id
                                  ? "bg-teal-500/20 border-teal-400/60 text-teal-200"
                                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">料理名</label>
                        <input
                          type="text"
                          value={photoAnalysis.description}
                          onChange={(e) =>
                            setPhotoAnalysis({ ...photoAnalysis, description: e.target.value })
                          }
                          className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-base sm:text-sm text-white font-bold"
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-2 text-xs">
                        <div>
                          <label className="block text-[10px] text-amber-300 mb-1 font-semibold">kcal</label>
                          <input
                            type="number"
                            min="0"
                            value={photoAnalysis.calories}
                            onChange={(e) =>
                              setPhotoAnalysis({
                                ...photoAnalysis,
                                calories: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-amber-300 font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-emerald-400 mb-1 font-semibold">Protein (g)</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={photoAnalysis.protein}
                            onChange={(e) =>
                              setPhotoAnalysis({
                                ...photoAnalysis,
                                protein: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-emerald-400 font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-amber-400 mb-1 font-semibold">Fat (g)</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={photoAnalysis.fat}
                            onChange={(e) =>
                              setPhotoAnalysis({
                                ...photoAnalysis,
                                fat: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-amber-400 font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-sky-400 mb-1 font-semibold">Carbs (g)</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={photoAnalysis.carbs}
                            onChange={(e) =>
                              setPhotoAnalysis({
                                ...photoAnalysis,
                                carbs: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded-xl bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-sky-400 font-bold"
                          />
                        </div>
                      </div>

                      {photoAnalysis.items && photoAnalysis.items.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-400">
                            検出品目内訳 ({photoAnalysis.items.length}品目)
                          </p>
                          <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                            {photoAnalysis.items.map((item, idx) => (
                              <div
                                key={`${item.name}-${idx}`}
                                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px]"
                              >
                                <span className="text-slate-200 font-medium truncate mr-2">
                                  {item.name}
                                </span>
                                <span className="text-slate-400 font-mono shrink-0">
                                  {item.calories}kcal (P{item.protein}/F{item.fat}/C{item.carbs})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={handleSaveAnalyzedPhotoMeal}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-400 hover:to-emerald-400 disabled:opacity-40 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <Check className="w-4 h-4" />
                        この内容でIndexedDBに保存する
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "meal" && (
                <form onSubmit={handleSaveMeal} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1.5">食事区分</label>
                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          { id: "breakfast", label: "朝食" },
                          { id: "lunch", label: "昼食" },
                          { id: "dinner", label: "夕食" },
                          { id: "snack", label: "間食" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setMealType(t.id)}
                          className={`py-2 rounded-xl text-xs font-medium border transition ${
                            mealType === t.id
                              ? "bg-amber-500/20 border-amber-500/60 text-amber-300"
                              : "bg-slate-950 border-slate-800 text-slate-400"
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-300">
                        メニュー内容（入力すると自動でカロリー＆PFCを予想）
                      </label>
                      <button
                        type="button"
                        disabled={!mealDesc.trim() || isEstimatingMealText}
                        onClick={handleAiEstimateMealFromText}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 disabled:opacity-40 transition"
                      >
                        {isEstimatingMealText ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        <span>AI精密予想</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={mealDesc}
                      onChange={(e) => handleMealDescChange(e.target.value)}
                      placeholder="例: 納豆ご飯と焼き鮭と味噌汁 / カレーライスとサラダ"
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white focus:border-amber-400/70 focus:outline-none"
                    />
                    {mealEstBadge && (
                      <p className="mt-1.5 text-[11px] text-emerald-300 font-medium">
                        💡 {mealEstBadge}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">カロリー(kcal)</label>
                      <input
                        type="number"
                        min="0"
                        value={calories}
                        onChange={(e) => setCalories(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-amber-300 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-emerald-400 mb-1">Protein (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={protein}
                        onChange={(e) => setProtein(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-emerald-300 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-amber-400 mb-1">Fat (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={fat}
                        onChange={(e) => setFat(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-amber-300 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-sky-400 mb-1">Carbs (g)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={carbs}
                        onChange={(e) => setCarbs(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-base sm:text-sm text-sky-300 font-bold"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-bold text-sm transition"
                  >
                    食事ログを保存
                  </button>
                </form>
              )}

              {activeTab === "body" && (
                <form onSubmit={handleSaveBody} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1.5">体重 (kg)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="1"
                        max="300"
                        required
                        value={weightKg}
                        onChange={(e) => setWeightKg(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-lg font-bold text-sky-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-400 mb-1.5">体脂肪率 (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        required
                        value={bodyFat}
                        onChange={(e) => setBodyFat(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-lg font-bold text-indigo-400"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full py-3 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-sm transition"
                  >
                    体重・体組成を保存
                  </button>
                </form>
              )}

              {activeTab === "workout" && (
                <form onSubmit={handleSaveWorkout} className="space-y-4">
                  {/* 種目プルダウン選択 */}
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                      <span>トレーニング種目（プルダウン選択）</span>
                      <span className="text-[11px] text-rose-400 font-semibold">METs連動</span>
                    </label>
                    <select
                      value={selectedPresetName}
                      onChange={(e) => handleSelectWorkoutPreset(e.target.value)}
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none focus:border-rose-500/70 cursor-pointer"
                    >
                      {Array.from(new Set(WORKOUT_TYPE_PRESETS.map((p) => p.category))).map((cat) => (
                        <optgroup key={cat} label={`── ${cat} ──`} className="bg-slate-900 text-slate-300">
                          {WORKOUT_TYPE_PRESETS.filter((p) => p.category === cat).map((p) => (
                            <option key={p.name} value={p.name} className="bg-slate-950 text-white">
                              {p.name} ({p.mets} METs)
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>

                    {/* 詳細名・自由入力 */}
                    <div className="mt-2">
                      <input
                        type="text"
                        required
                        value={workoutType}
                        onChange={(e) => {
                          setWorkoutType(e.target.value);
                          if (selectedPresetName === "その他 (手動入力)") {
                            setCustomWorkoutName(e.target.value);
                          }
                        }}
                        placeholder="種目の詳細（例: ベンチプレス＆ダンベルロウ、5kmランニング）"
                        className="w-full rounded-xl bg-slate-950/70 border border-slate-800/80 px-3 py-1.5 text-base sm:text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500/50"
                      />
                    </div>
                  </div>

                  {/* 強度プルダウン選択 */}
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      運動強度（プルダウン選択）
                    </label>
                    <select
                      value={intensity}
                      onChange={(e) =>
                        handleIntensityChange(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
                      }
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-xs text-white focus:outline-none focus:border-rose-500/70 cursor-pointer"
                    >
                      {INTENSITY_PRESETS.map((opt) => (
                        <option key={opt.value} value={opt.value} className="bg-slate-950 text-white">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 時間 & 消費カロリー */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-slate-400">時間 (分)</label>
                        <div className="flex gap-1">
                          {[15, 30, 45, 60].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => handleDurationChange(String(m))}
                              className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 hover:text-white hover:bg-slate-700 transition"
                            >
                              {m}分
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        min="1"
                        value={durationMin}
                        onChange={(e) => handleDurationChange(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-rose-400 font-medium">消費kcal</label>
                        <button
                          type="button"
                          onClick={() => {
                            const kcal = computeWorkoutCalories(
                              currentPreset.mets,
                              intensity,
                              Number(durationMin) || 30,
                              currentCalcWeight
                            );
                            setCaloriesBurned(String(kcal));
                          }}
                          className="text-[10px] text-teal-400 hover:text-teal-300 flex items-center gap-0.5"
                          title="METs × 体重から再計算"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          自動再計算
                        </button>
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={caloriesBurned}
                        onChange={(e) => setCaloriesBurned(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-rose-400 font-bold"
                      />
                    </div>
                  </div>

                  {/* 自動計算ガイダンスバッジ */}
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 text-[11px] text-slate-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span>
                        METs推定: 約<strong>{caloriesBurned}</strong> kcal (体重{currentCalcWeight}kg基準)
                      </span>
                    </span>
                    <span className="text-emerald-400 font-medium">不明時はこの値でOK</span>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">メモ（重量・セット数・体感など）</label>
                    <input
                      type="text"
                      value={workoutMemo}
                      onChange={(e) => setWorkoutMemo(e.target.value)}
                      placeholder="例: ダンベル24kg 3セット、呼吸安定"
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 disabled:opacity-40 text-slate-950 font-bold text-sm shadow-lg shadow-rose-950/50 transition flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    運動ログを保存する
                  </button>
                </form>
              )}

              {activeTab === "sleep" && (
                <form onSubmit={handleSaveSleep} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        就寝時刻（変更で自動計算）
                      </label>
                      <input
                        type="time"
                        value={bedTime}
                        onChange={(e) => handleBedTimeChange(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white font-mono font-bold focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        起床時刻（変更で自動計算）
                      </label>
                      <input
                        type="time"
                        value={wakeTime}
                        onChange={(e) => handleWakeTimeChange(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white font-mono font-bold focus:border-indigo-400 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-slate-400">睡眠時間 (h)</label>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-semibold">
                          自動算出
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="24"
                        required
                        value={sleepHours}
                        onChange={(e) => setSleepHours(e.target.value)}
                        className="w-full rounded-xl bg-slate-950 border border-indigo-500/40 px-3.5 py-2.5 text-base sm:text-sm text-indigo-300 font-extrabold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">睡眠の質 (1-5)</label>
                      <select
                        value={sleepQuality}
                        onChange={(e) => setSleepQuality(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                        className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-white"
                      >
                        <option value={5}>5 - 最高に深い睡眠</option>
                        <option value={4}>4 - 良好な回復</option>
                        <option value={3}>3 - 標準</option>
                        <option value={2}>2 - やや浅い</option>
                        <option value={1}>1 - 睡眠不足</option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white font-bold text-sm transition"
                  >
                    睡眠ログを保存してReadinessを更新
                  </button>
                </form>
              )}

              {activeTab === "activity" && (
                <form onSubmit={handleSaveActivity} className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-200">
                    歩数と中〜高強度の活動時間を記録します。保存すると本日の総消費カロリー（TDEE）と健康年齢に即時反映されます。
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-xs text-slate-300 mb-1.5 font-semibold">
                      <Footprints className="w-4 h-4 text-emerald-400" />
                      本日の歩数 (Steps)
                    </label>
                    <input
                      type="number"
                      step="100"
                      min="0"
                      required
                      value={stepsInput}
                      onChange={(e) => setStepsInput(e.target.value)}
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-lg font-bold text-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-xs text-slate-300 mb-1.5 font-semibold">
                      <Flame className="w-4 h-4 text-rose-400" />
                      活動時間 (分)
                    </label>
                    <input
                      type="number"
                      step="5"
                      min="0"
                      required
                      value={activeMinutesInput}
                      onChange={(e) => setActiveMinutesInput(e.target.value)}
                      className="w-full rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-lg font-bold text-rose-400"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-sm transition"
                  >
                    歩数・活動時間を保存
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
