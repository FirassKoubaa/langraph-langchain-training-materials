import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

// Utilitaire standard de shadcn/ui pour composer des classes CSS.
// - clsx : fusionne des classes conditionnelles (objets, tableaux, etc.)
// - twMerge : déduplique les classes Tailwind conflictuelles
//   (ex. "p-2 p-4" devient "p-4", la dernière gagne).
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
