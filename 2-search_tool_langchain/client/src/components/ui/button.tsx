import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// ============================================================================
// Composant Button (généré par shadcn/ui).
// - cva (class-variance-authority) : définit les styles de base puis
//   des variantes ("variant" et "size") avec des classes Tailwind.
// - Slot de Radix : permet de fusionner les props sur l'enfant
//   (utile avec asChild, ex. <Button asChild><Link .../></Button>).
// ============================================================================

const buttonVariants = cva(
  // Classes communes à toutes les variantes du bouton.
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      // Variantes visuelles : default, destructive, outline, secondary, ghost, link.
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      // Tailles : default, sm, lg et variantes carrées pour les icônes.
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    // Valeurs utilisées si aucune variante/taille n'est fournie.
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

// Button accepte toutes les props natives d'un <button>, plus "variant",
// "size" (typés par VariantProps) et "asChild".
function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  // Si asChild est vrai, on rend l'élément enfant (ex. <a>) en lui
  // transmettant les styles ; sinon on rend un <button> classique.
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      // cn() fusionne les classes de variantes avec les classes passées en prop.
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
