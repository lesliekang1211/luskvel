import { createContext, useContext } from "react";
export type Page =
  "search" | "library" | "graph" | "timeline" | "backup" | "datasets" | "tree";
export const Pages = createContext<{
  page: Page;
  host: HTMLElement | null;
  visit: (next: Page) => void;
}>({ page: "tree", host: null, visit: () => {} });
export function usePage(name: Page) {
  const { page, host, visit } = useContext(Pages);
  return {
    open: page === name && host,
    show: () => visit(name),
    close: () => visit("tree"),
  };
}
