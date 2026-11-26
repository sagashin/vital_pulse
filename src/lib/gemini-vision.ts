import { type MealType } from "@/lib/db/schema";

export interface AnalyzedFoodPhotoResult {
  description: string;
  mealType: MealType;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  confidenceNote: string;
  items: Array<{
    name: string;
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
  }>;
  source: "gemini" | "local-estimate";
  errorMessage?: string;
}

/**
 * 画像ファイルをリサイズ＆JPEG Base64に変換（IndexedDB保存やAPI送信の高速化）
 */
export async function fileToCompressedDataUrl(
  file: File,
  maxDimension = 1024,
  quality = 0.8
): Promise<{ dataUrl: string; base64Data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    if (file.type && !file.type.startsWith("image/")) {
      reject(new Error("画像ファイル（JPEG / PNG / WebP など）を選択してください。"));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (width <= 0 || height <= 0) {
          cleanup();
          reject(new Error("画像のサイズを取得できませんでした。"));
          return;
        }
        const scale = Math.min(1, maxDimension / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          cleanup();
          reject(new Error("Canvas context unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const mimeType = "image/jpeg";
        const clampedQuality = Math.min(1, Math.max(0.1, quality));
        const dataUrl = canvas.toDataURL(mimeType, clampedQuality);
        const base64Data = dataUrl.split(",")[1] ?? "";
        cleanup();
        resolve({ dataUrl, base64Data, mimeType });
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error("画像の変換に失敗しました。"));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(
        new Error(
          "この画像形式はブラウザで読み込めないか、ファイルが破損しています（JPEG / PNG / WebP 等をお試しください）。"
        )
      );
    };

    img.src = objectUrl;
  });
}

const FETCH_TIMEOUT_MS = 25_000;
const MODEL_DISCOVERY_TTL_MS = 10 * 60 * 1000;
const modelDiscoveryCache = new Map<
  string,
  {
    expiresAt: number;
    models: string[];
  }
>();
const ALLOWED_MEAL_TYPES: readonly MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];
const CURRENT_GEMINI_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
] as const;

function getDefaultMealTypeByHour(): MealType {
  const hour = new Date().getHours();
  return hour < 10 ? "breakfast" : hour < 15 ? "lunch" : hour < 21 ? "dinner" : "snack";
}

function normalizeMealType(value: unknown): MealType {
  if (
    typeof value === "string" &&
    (ALLOWED_MEAL_TYPES as readonly string[]).includes(value)
  ) {
    return value as MealType;
  }
  return getDefaultMealTypeByHour();
}

function toNonNegativeNumber(value: unknown, fallback: number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const num = Number(value);
    return Number.isFinite(num) && num >= 0 ? num : fallback;
  }
  return fallback;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * APIキーで利用可能なモデル一覧をGoogle APIから動的に取得し、最適なマルチモーダルFlashモデルを返す
 */
async function discoverAvailableGeminiModels(
  apiKey: string
): Promise<{ models: string[]; authError?: string }> {
  const cached = modelDiscoveryCache.get(apiKey);
  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return { models: cached.models };
    }
    modelDiscoveryCache.delete(apiKey);
  }

  try {
    const res = await fetchWithTimeout(
      "https://generativelanguage.googleapis.com/v1beta/models",
      {
        method: "GET",
        headers: {
          "x-goog-api-key": apiKey,
        },
      }
    );
    if (res.status === 401 || res.status === 403) {
      const errJson = await res.json().catch(() => null);
      const apiMsg = errJson?.error?.message;
      return {
        models: [],
        authError: `認証エラー (HTTP ${res.status}): Gemini APIキーが無効またはアクセス権限がありません${
          apiMsg ? ` (${apiMsg})` : ""
        }`,
      };
    }
    if (!res.ok) return { models: [] };
    const data = await res.json();
    if (!Array.isArray(data?.models)) return { models: [] };

    const generateModels: string[] = data.models
      .filter(
        (m: {
          name?: string;
          supportedGenerationMethods?: string[];
        }) =>
          typeof m.name === "string" &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes("generateContent") &&
          !m.name.includes("tts") &&
          !m.name.includes("embedding") &&
          !m.name.includes("imagen") &&
          !m.name.includes("aqa")
      )
      .map((m: { name: string }) => m.name.replace(/^models\//, ""));

    // 優先度順にソート（2.5-flash -> 2.5-flash-lite -> 2.0-flash）
    const getPriorityRank = (name: string): number => {
      if (name === "gemini-2.5-flash") return 0;
      if (name === "gemini-2.5-flash-lite") return 2;
      if (name === "gemini-2.0-flash") return 4;
      if (name.startsWith("gemini-2.5-flash-lite")) return 3;
      if (name.startsWith("gemini-2.5-flash")) return 1;
      if (name.startsWith("gemini-2.0-flash")) return 5;
      return name.includes("flash") ? 10 : 20;
    };

    generateModels.sort((a, b) => getPriorityRank(a) - getPriorityRank(b));

    modelDiscoveryCache.set(apiKey, {
      expiresAt: Date.now() + MODEL_DISCOVERY_TTL_MS,
      models: generateModels,
    });

    return { models: generateModels };
  } catch {
    return { models: [] };
  }
}

/**
 * Gemini Multimodal APIを使って料理画像（＋補足テキスト）からカロリー・PFCを構造化JSONで推定する
 */
export async function analyzeFoodPhotoWithGemini(params: {
  base64Data: string;
  mimeType: string;
  fileName?: string;
  userHint?: string;
  apiKey?: string;
  model?: string;
}): Promise<AnalyzedFoodPhotoResult> {
  const {
    base64Data,
    mimeType,
    fileName = "",
    userHint = "",
    apiKey = "",
    model = "auto",
  } = params;

  const trimmedKey = apiKey.trim();
  const errors: string[] = [];
  let isAuthFailure = false;

  if (trimmedKey && base64Data) {
    // 1. まずそのAPIキーで許可されている最新モデル一覧を自動検出
    const discovery = await discoverAvailableGeminiModels(trimmedKey);
    if (discovery.authError) {
      errors.push(discovery.authError);
      isAuthFailure = true;
    } else {
      const preferredFirst =
        model && model !== "auto" ? [model.trim()] : [];

      const candidateModels = Array.from(
        new Set([
          ...preferredFirst,
          ...discovery.models.slice(0, 4),
          ...CURRENT_GEMINI_MODELS,
        ])
      );

      const prompt = `あなたはプロの管理栄養士AIです。添付された料理・食事の写真${
        userHint ? `（ユーザー補足メモ: ${userHint}）` : ""
      }を正確に観察して解析し、必ず以下のJSONスキーマ形式のみで回答してください。マークダウンの\`\`\`jsonブロックなどは一切含めず、純粋なJSON文字列のみを出力してください。
{
  "description": "写真に写っている料理全体の具体的な日本語タイトル（例: 醤油ラーメン・半チャーハンセット、鶏むね肉の照り焼きと白米 など）",
  "mealType": "breakfast" | "lunch" | "dinner" | "snack",
  "calories": 数値(kcal),
  "protein": 数値(g),
  "fat": 数値(g),
  "carbs": 数値(g),
  "confidenceNote": "写真から判定した食材と栄養バランスの講評（1文）",
  "items": [
    { "name": "写真に見える個別の品目名", "calories": 数値, "protein": 数値, "fat": 数値, "carbs": 数値 }
  ]
}`;

      for (const targetModel of candidateModels) {
        try {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            targetModel
          )}:generateContent`;

          const res = await fetchWithTimeout(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": trimmedKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    {
                      inlineData: {
                        mimeType: mimeType || "image/jpeg",
                        data: base64Data,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.1,
              },
            }),
          });

          if (res.status === 401 || res.status === 403) {
            const errJson = await res.json().catch(() => null);
            const shortErr = errJson?.error?.message || `HTTP ${res.status}`;
            errors.push(
              `認証エラー (HTTP ${res.status}): Gemini APIキーが無効またはアクセス権限がありません (${shortErr})`
            );
            isAuthFailure = true;
            break;
          }

          if (!res.ok) {
            const errJson = await res.json().catch(() => null);
            const shortErr =
              errJson?.error?.message || `HTTP ${res.status}`;
            throw new Error(`${targetModel}: ${shortErr}`);
          }

          const json = await res.json();
          const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
          const cleaned = rawText
            .replace(/^```json\s*/i, "")
            .replace(/^```\s*/i, "")
            .replace(/```$/i, "")
            .trim();
          const parsed = JSON.parse(cleaned);

          const calories = Math.round(toNonNegativeNumber(parsed.calories, 520));
          const defaultMacroFallback = calories === 0 ? 0 : null;
          const protein = Number(
            toNonNegativeNumber(parsed.protein, defaultMacroFallback ?? 28).toFixed(1)
          );
          const fat = Number(
            toNonNegativeNumber(parsed.fat, defaultMacroFallback ?? 15).toFixed(1)
          );
          const carbs = Number(
            toNonNegativeNumber(parsed.carbs, defaultMacroFallback ?? 60).toFixed(1)
          );
          const items = Array.isArray(parsed.items)
            ? parsed.items
                .filter(
                  (item: unknown): item is Record<string, unknown> =>
                    Boolean(item && typeof item === "object")
                )
                .map((item: Record<string, unknown>) => ({
                  name:
                    typeof item.name === "string" && item.name.trim()
                      ? item.name.trim()
                      : "品目",
                  calories: Math.round(toNonNegativeNumber(item.calories, 0)),
                  protein: Number(toNonNegativeNumber(item.protein, 0).toFixed(1)),
                  fat: Number(toNonNegativeNumber(item.fat, 0).toFixed(1)),
                  carbs: Number(toNonNegativeNumber(item.carbs, 0).toFixed(1)),
                }))
            : [];

          return {
            description:
              typeof parsed.description === "string" && parsed.description.trim()
                ? parsed.description.trim()
                : "AI画像解析ミール",
            mealType: normalizeMealType(parsed.mealType),
            calories,
            protein,
            fat,
            carbs,
            confidenceNote:
              typeof parsed.confidenceNote === "string" && parsed.confidenceNote.trim()
                ? parsed.confidenceNote.trim()
                : `Gemini (${targetModel}) のマルチモーダル画像解析により、写真の料理を検出しました。`,
            items,
            source: "gemini",
          };
        } catch (err: unknown) {
          const msg =
            err instanceof Error && err.name === "AbortError"
              ? `${targetModel}: リクエストがタイムアウトしました (${Math.round(
                  FETCH_TIMEOUT_MS / 1000
                )}秒)`
              : err instanceof Error
              ? err.message
              : String(err);
          console.warn(`Gemini API attempt failed:`, msg);
          errors.push(msg);
        }
      }
    }
  }

  // APIキー未入力、または全モデル失敗時のフォールバック処理
  const defaultMealType = getDefaultMealTypeByHour();

  const hintText = (userHint || fileName).trim();
  const cleanDesc = hintText ? hintText : "スマート推定プレート";

  let estCal = 550;
  let estP = 32;
  let estF = 16;
  let estC = 62;

  const lower = hintText.toLowerCase();
  if (lower.includes("ラーメン") || lower.includes("そば") || lower.includes("うどん") || lower.includes("麺")) {
    estCal = 650;
    estP = 22;
    estF = 20;
    estC = 88;
  } else if (lower.includes("肉") || lower.includes("ステーキ") || lower.includes("牛") || lower.includes("チキン")) {
    estCal = 620;
    estP = 46;
    estF = 24;
    estC = 48;
  } else if (lower.includes("サラダ") || lower.includes("野菜")) {
    estCal = 380;
    estP = 24;
    estF = 12;
    estC = 38;
  }

  const firstError = errors[0] || "接続エラー";
  const reason = !trimmedKey
    ? "Gemini APIキーが設定されていないため、写真解析が行えませんでした。「目標・AI設定」からAPIキーを入力してください。"
    : isAuthFailure
    ? `Gemini API認証エラー (${firstError})。「目標・AI設定」から正しいAPIキーをご確認ください。`
    : `Gemini API通信エラー (${firstError})。APIキーが有効かご確認ください。`;

  return {
    description: cleanDesc,
    mealType: defaultMealType,
    calories: estCal,
    protein: estP,
    fat: estF,
    carbs: estC,
    confidenceNote: reason,
    items: [{ name: cleanDesc, calories: estCal, protein: estP, fat: estF, carbs: estC }],
    source: "local-estimate",
    errorMessage: !trimmedKey ? undefined : firstError,
  };
}
