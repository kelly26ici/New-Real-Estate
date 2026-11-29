"use client";

import Link from "next/link";
import { ArrowUpRight, Bath, BedDouble, Ruler } from "lucide-react";
import type { ConciergeCard } from "@/lib/api/concierge";
import { useApp } from "@/components/providers/AppProvider";
import { useFormat } from "@/lib/hooks";
import { CompareButton } from "@/components/property/PropertyBits";

interface ConciergeCardsProps {
  cards: readonly ConciergeCard[];
}

export function ConciergeCards({ cards }: ConciergeCardsProps) {
  const { href, t } = useApp();
  const f = useFormat();

  if (!cards || cards.length === 0) return null;

  return (
    <div className="my-3 grid gap-2.5">
      {cards.map((card) => {
        const url = href(`/properties/${card.slug}`);
        // `labels.purpose`, not `nav`: the nav entries are link labels ("Buy",
        // "Rent") while these say what the listing itself is — the same pair
        // `PropertyCard`'s badge reads.
        const purposeLabel =
          card.purpose === "rent" ? t.labels.purpose.rent : t.labels.purpose.sale;

        return (
          <article
            key={card.ref}
            className="group/card relative flex flex-col justify-between border border-line bg-paper p-3 transition-colors hover:border-copper/40"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="annot tracking-wider !text-copper uppercase">
                  {purposeLabel}
                </span>
                <div className="relative z-10 flex items-center gap-1.5">
                  <span className="annot num text-mute">
                    {t.common.ref} {card.ref}
                  </span>
                  {/* `pin_to_compare`: the same control every listing card uses,
                      over the same store with the same cap of 3. It sits above
                      the title link's full-card overlay at `relative z-10`, the
                      way `PropertyCard`'s controls do. */}
                  <CompareButton id={card.id} />
                </div>
              </div>

              <h4 className="display mt-1 text-[0.95rem] font-semibold text-ink transition-colors group-hover/card:text-copper">
                <Link
                  href={url}
                  className="after:absolute after:inset-0 after:content-['']"
                >
                  {card.title}
                </Link>
              </h4>

              <p className="mt-0.5 text-xs text-soft line-clamp-1">{card.location}</p>
            </div>

            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <span className="num text-sm font-semibold !text-copper">
                {f.money(card.price, card.currency, { compact: true })}
                {card.purpose === "rent" && (
                  <span className="ms-1 text-[0.75em] text-mute">
                    {t.common.perMonth}
                  </span>
                )}
              </span>

              <ul className="flex items-center gap-2.5 text-xs text-soft">
                {card.bedrooms > 0 && (
                  <li className="flex items-center gap-1" title={t.common.beds}>
                    <BedDouble size={13} className="text-mute" aria-hidden="true" />
                    <span className="num">{f.num(card.bedrooms)}</span>
                  </li>
                )}
                {card.bathrooms > 0 && (
                  <li className="flex items-center gap-1" title={t.common.baths}>
                    <Bath size={13} className="text-mute" aria-hidden="true" />
                    <span className="num">{f.num(card.bathrooms)}</span>
                  </li>
                )}
                {card.area > 0 && (
                  <li className="flex items-center gap-1" title={t.common.area}>
                    <Ruler size={13} className="text-mute" aria-hidden="true" />
                    <span className="num">{f.area(card.area)}</span>
                  </li>
                )}
              </ul>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2 text-xs">
              <span className="text-soft transition-colors group-hover/card:text-ink">
                {t.common.details}
              </span>
              <ArrowUpRight
                size={14}
                className="text-mute transition-transform group-hover/card:translate-x-0.5 group-hover/card:-translate-y-0.5 group-hover/card:text-copper"
                aria-hidden="true"
              />
            </div>
          </article>
        );
      })}
    </div>
  );
}
