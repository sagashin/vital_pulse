export type BiologicalSex = "male" | "female";

export interface UserGoalsAndSettings {
  // 基本プロフィール（健康年齢・基礎代謝算出用）
  birthDate: string; // YYYY-MM-DD
  gender: BiologicalSex;
  heightCm: number;

  // 目標設定
  targetWeightKg: number;
  targetBodyFatPct: number;
  targetCalories: number;
  targetProteinG: number;
  targetFatG: number;
  targetCarbsG: number;
  targetSteps: number;
  targetSleepHours: number;

  // AI設定
  geminiApiKey: string;
  geminiModel: string;
}

export const DEFAULT_USER_SETTINGS: UserGoalsAndSettings = {
  birthDate: "1990-05-15",
  gender: "male",
  heightCm: 172,
  targetWeightKg: 65.0,
  targetBodyFatPct: 15.0,
  targetCalories: 2100,
  targetProteinG: 145,
  targetFatG: 60,
  targetCarbsG: 230,
  targetSteps: 10000,
  targetSleepHours: 7.5,
  geminiApiKey: "",
  geminiModel: "auto",
};

const STORAGE_KEY = "vital_pulse_user_settings_v1";

const OBSOLETE_GEMINI_MODELS = [
  "gemini-1.5-flash",
  "gemini-1.5-flash-8b",
  "gemini-1.5-pro",
  "gemini-1.0-pro",
  "gemini-1.0-pro-vision",
  "gemini-pro",
];

function clampPositiveNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeUserSettings(
  raw: Record<string, unknown> | null | undefined
): UserGoalsAndSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_USER_SETTINGS;
  }

  const rawModel = typeof raw.geminiModel === "string" ? raw.geminiModel.trim() : "";
  const isDeprecatedModel =
    !rawModel ||
    OBSOLETE_GEMINI_MODELS.includes(rawModel) ||
    /^gemini-1\.[05](-|$)/.test(rawModel);

  const birthDate =
    typeof raw.birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.birthDate)
      ? raw.birthDate
      : DEFAULT_USER_SETTINGS.birthDate;

  const gender: BiologicalSex =
    raw.gender === "female" || raw.gender === "male"
      ? raw.gender
      : DEFAULT_USER_SETTINGS.gender;

  return {
    birthDate,
    gender,
    heightCm: clampPositiveNumber(raw.heightCm, DEFAULT_USER_SETTINGS.heightCm, 50, 260),
    targetWeightKg: clampPositiveNumber(
      raw.targetWeightKg,
      DEFAULT_USER_SETTINGS.targetWeightKg,
      20,
      350
    ),
    targetBodyFatPct: clampPositiveNumber(
      raw.targetBodyFatPct,
      DEFAULT_USER_SETTINGS.targetBodyFatPct,
      1,
      70
    ),
    targetCalories: clampPositiveNumber(
      raw.targetCalories,
      DEFAULT_USER_SETTINGS.targetCalories,
      100,
      15000
    ),
    targetProteinG: clampPositiveNumber(
      raw.targetProteinG,
      DEFAULT_USER_SETTINGS.targetProteinG,
      1,
      600
    ),
    targetFatG: clampPositiveNumber(
      raw.targetFatG,
      DEFAULT_USER_SETTINGS.targetFatG,
      1,
      400
    ),
    targetCarbsG: clampPositiveNumber(
      raw.targetCarbsG,
      DEFAULT_USER_SETTINGS.targetCarbsG,
      1,
      1500
    ),
    targetSteps: clampPositiveNumber(
      raw.targetSteps,
      DEFAULT_USER_SETTINGS.targetSteps,
      1,
      100000
    ),
    targetSleepHours: clampPositiveNumber(
      raw.targetSleepHours,
      DEFAULT_USER_SETTINGS.targetSleepHours,
      1,
      24
    ),
    geminiApiKey: typeof raw.geminiApiKey === "string" ? raw.geminiApiKey : "",
    // 廃止された Gemini 1.5 / 1.0 系モデルのみ "auto" にリセット（2.5 / 2.0 系は保持）
    geminiModel: isDeprecatedModel ? "auto" : rawModel,
  };
}

export function loadUserSettings(): UserGoalsAndSettings {
  if (typeof window === "undefined") return DEFAULT_USER_SETTINGS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_USER_SETTINGS;
    const parsed = JSON.parse(raw);
    return sanitizeUserSettings(parsed);
  } catch {
    return DEFAULT_USER_SETTINGS;
  }
}

export function saveUserSettings(settings: UserGoalsAndSettings): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeUserSettings(settings as unknown as Record<string, unknown>)));
}

/**
 * 誕生日(YYYY-MM-DD)から現在の満年齢を算出
 */
export function calculateChronologicalAge(birthDateStr: string): number {
  if (!birthDateStr) return 35;
  const parts = birthDateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 35;
  const [y, m, d] = parts;
  const birth = new Date(y, m - 1, d);
  if (
    isNaN(birth.getTime()) ||
    birth.getFullYear() !== y ||
    birth.getMonth() !== m - 1 ||
    birth.getDate() !== d
  ) {
    return 35;
  }
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return Math.max(10, Math.min(110, age));
}
