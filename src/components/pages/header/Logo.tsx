import React from "react";
import { useBranding } from "@/hooks/useBranding";
import { useOrganization } from "@/hooks/useOrganization";
import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolveHeaderLogoPath, resolveLogoIconPath } from "@/types/branding";

interface LogoProps {
  onClick: () => void;
}

const Logo: React.FC<LogoProps> = ({ onClick }) => {
  const branding = useBranding();
  const { organizationSlug } = useOrganization();
  // Header heeft een donkere merkachtergrond -> witte logovariant indien beschikbaar
  const logoSrc = resolveHeaderLogoPath(branding, { onDark: true });


  return (
    <div className="relative flex items-center">
    <button
      type="button"
      className="flex items-center gap-3 cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-600"
      onClick={onClick}
      aria-label="Ga naar de startpagina"
    >
      <div className="h-14 w-[189px] flex items-center justify-center">
        <img
          src={logoSrc}
          alt={`${branding.displayName} Logo`}

          className="h-14 w-auto object-contain px-2"
          width={189}
          height={56}
          loading="eager"
          decoding="async"
          draggable={false}
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = resolveLogoIconPath(branding, { onDark: true });

          }}
        />
      </div>
    </button>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Wissel van competitie"
          title="Wissel van competitie"
          className={`absolute -right-7 flex h-11 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${organizationSlug === "kuurne"
            ? "bg-zinc-100 !text-zinc-800 hover:bg-zinc-200 data-[state=open]:bg-zinc-200"
            : "text-white/70 hover:bg-white/10 hover:text-white data-[state=open]:bg-white/10 data-[state=open]:text-white"}`}
        >
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="z-[60] w-64 max-w-[calc(100vw-2rem)] rounded-xl p-2">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Wissel van competitie</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {[
          { slug: "harelbeke", name: "Harelbeke Minivoetbal", url: "https://harelbekeminivoetbal.be/", domain: "harelbekeminivoetbal.be" },
          { slug: "kuurne", name: "MVV Kuurne", url: "https://mvvkuurne.be/", domain: "mvvkuurne.be" },
        ].map((site) => (
          <DropdownMenuItem key={site.slug} asChild className="min-h-[52px] cursor-pointer rounded-lg px-3 py-2">
            <a href={site.url} aria-current={organizationSlug === site.slug ? "true" : undefined}>
              <span className="flex-1">
                <span className="block font-medium">{site.name}</span>
                <span className="block text-xs text-muted-foreground">{site.domain}</span>
              </span>
              {organizationSlug === site.slug && <Check className="ml-3 h-4 w-4 text-brand-600" aria-label="Huidige competitie" />}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
    </div>
  );
};

export default Logo;
