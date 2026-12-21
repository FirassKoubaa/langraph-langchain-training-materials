"use client"

import * as React from "react"
import * as SeparatorPrimitive from "@radix-ui/react-separator"

import { cn } from "@/lib/utils"

// ============================================================================
// Séparateur horizontal ou vertical (shadcn/ui, basé sur Radix UI).
// Radix gère l'accessibilité : si "decorative" est vrai, le séparateur
// est ignoré par les lecteurs d'écran (purement visuel).
// ============================================================================

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={cn(
        // 1px d'épaisseur, horizontal (pleine largeur) ou vertical (pleine hauteur).
        "bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
