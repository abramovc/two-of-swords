"use client";

// Compatibility exports keep existing Application detail callers unchanged.
export {
  getListMenuTabTarget as getApplicationMenuTabTarget,
  useListMenu as useApplicationChoiceMenu,
  ListMenuSurface as ApplicationChoiceMenuSurface
} from "@/components/lists/list-menu";
