import type { Course } from "./course";
import type { SpotKind } from "../components/map/SpotMarker";

export type CourseProfileSample = {
  distanceKm: number;
  elevationMeters: number | null;
  slopePercent: number | null;
  coordinate: [longitude: number, latitude: number];
};
export type ProfileVisibility = { elevation: boolean; slope: boolean };
export type CourseSpot = {
  id: string;
  courseId: string;
  kind: SpotKind | "restaurant" | "cafe";
  name: string;
  coordinate: [longitude: number, latitude: number];
  facilityId?: number;
  distanceMeters?: number;
  sourceDate?: string | null;
  communityTarget?: { mountainId: string; targetType: 'FACILITY' | 'USER_SPOT'; targetId: string };
  photoCount?: number;
  reviewCount?: number;
  example?: boolean;
};
export type CourseFacilitiesState =
  | { status: "unavailable" | "loading" }
  | { status: "success"; spots: readonly CourseSpot[] }
  | { status: "error"; message: string };
export type SpotCategory = SpotKind | "all" | "food" | "control";
export type CourseDetailTab = "analysis" | "spots";
export type CourseFoodPlace = {
  id: string;
  name: string;
  kind: "restaurant" | "cafe";
  coordinate: [longitude: number, latitude: number];
};
export type FoodPlaceRoute = {
  durationSeconds: number;
  distanceMeters: number;
  kakaoMapUrl: string | null;
};
export type FoodPlaceDetail = {
  available: boolean;
  matched: boolean;
  roadAddress: string | null;
  address: string | null;
  category: string | null;
  phone: string | null;
  kakaoMapUrl: string;
  walking: FoodPlaceRoute | null;
  publicTransit: {
    durationSeconds: number;
    distanceMeters: number;
    transfers: number;
    fareWon: number | null;
  } | null;
};
export type FoodPlaceDetailState =
  | { status: "unavailable" | "loading" }
  | { status: "success"; detail: FoodPlaceDetail }
  | { status: "error"; message: string };
export type CourseDetailView = {
  tab: CourseDetailTab;
  category: SpotCategory;
  spotId?: string;
  foodPlace?: CourseFoodPlace;
};
export type CourseSpotRequest = {
  mountainId: string;
  courseId: string;
  spotId: string;
  category: SpotCategory;
  returnPath: string;
  targetType?: 'FACILITY' | 'USER_SPOT';
};
export type CourseDetailData = {
  course: Course;
  spots: readonly CourseSpot[];
};
export type CourseDetailState =
  | { status: "loading" }
  | { status: "success"; data: CourseDetailData }
  | { status: "missing" | "error" };
