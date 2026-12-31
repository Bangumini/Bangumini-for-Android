import { signal } from "nsh";
import { createNavStack } from "nsh/base";

export type TabId = "collections" | "calendar" | "search" | "next-season" | "settings";

export type Route =
  | { name: "home" }
  | { name: "subject"; id: number; title?: string };

export const nav = createNavStack<Route>([{ name: "home" }]);

const activeTabSignal = signal<TabId>("calendar");

export const activeTab = () => activeTabSignal();

export function setActiveTab(tab: TabId) {
  activeTabSignal.set(tab);
}

export function openSubject(id: number, title?: string) {
  nav.push({ name: "subject", id, title });
}
