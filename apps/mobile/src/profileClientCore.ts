import { ApiRequestError } from "./authenticatedRequest";

export interface NutritionProfile {
  age: number;
  gender: "male" | "female" | "other";
  height_cm: number;
  weight_kg: number;
  activity_level: "sedentary" | "lightly_active" | "moderately_active" | "very_active" | "extra_active";
  goal: "weight_loss" | "maintenance" | "muscle_gain";
}

export interface NutritionTargets {
  bmr: number;
  maintenance_calories: number;
  target_calories: number;
  target_protein_g: number;
  target_carbohydrates_g: number;
  target_fat_g: number;
  created_at?: string;
  updated_at?: string;
}

export type ProfileData = NutritionProfile & NutritionTargets & { user_id?: number };

export interface ProfileRequester {
  request<T>(path: string, init?: RequestInit): Promise<T>;
}

export function createProfileClient(requester: ProfileRequester) {
  return {
  async createProfile(profile: NutritionProfile): Promise<ProfileData> {
    const response = await requester.request<{ data: ProfileData }>("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    return response.data;
  },

  async getProfile(): Promise<ProfileData | null> {
    try {
      const response = await requester.request<{ data: ProfileData }>("/api/profile");
      return response.data;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) return null;
      throw error;
    }
  },

  async updateProfile(profile: Partial<NutritionProfile>): Promise<ProfileData> {
    const response = await requester.request<{ data: ProfileData }>("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
    return response.data;
  },
  };
}
