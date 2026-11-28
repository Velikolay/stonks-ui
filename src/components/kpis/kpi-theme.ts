"use client";

import { useEffect, useState } from "react";

/**
 * Chart colors by role, for the light and the dark surface. The eight
 * categorical hues are assigned in this fixed order, never cycled: the order
 * is what keeps neighbours apart for colorblind readers (checked with the
 * palette validator: worst adjacent pair ΔE 11.8 light, 10.1 dark). The dark
 * column is the same hues stepped for a dark surface, not a flip.
 */
export interface ChartTheme {
  surface: string;
  text: string;
  textSecondary: string;
  grid: string;
  axis: string;
  series: string[];
}

export const LIGHT: ChartTheme = {
  surface: "#ffffff",
  text: "#191919",
  textSecondary: "#666666",
  grid: "#e7e7e7",
  axis: "#c2c2c2",
  series: [
    "#257de0",
    "#f47230",
    "#00b894",
    "#f2a600",
    "#ee7fac",
    "#008a17",
    "#6a4ce2",
    "#ec4647",
  ],
};

export const DARK: ChartTheme = {
  surface: "#191919",
  text: "#efefef",
  textSecondary: "#9c9c9c",
  grid: "#303030",
  axis: "#474747",
  series: [
    "#338ced",
    "#e76624",
    "#00a888",
    "#d28e05",
    "#e24d8b",
    "#0aac23",
    "#9887ef",
    "#eb6263",
  ],
};

/** The theme for the page's mode; the app marks dark mode with a class. */
export function useChartTheme(): ChartTheme {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains("dark"));
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark ? DARK : LIGHT;
}
