# Unit economics: ZakazIQ Workspace (SaaS, jeden tarif)

Every number below comes from the input file. Nothing is looked up or guessed.

## One zákazník-měsíc (1 platící firma za 1 měsíc)

| line | per zákazník-měsíc (1 platící firma za 1 měsíc) |
| --- | ---: |
| Price | $249.00 |
| Stripe kartový poplatek 1,5 % + 6,50 Kč (standardní karta EHP) | -$10.24 |
| Stripe Billing 0,7 % z opakované platby (odhad) | -$1.74 |
| E-maily zákazníkům firmy, ~100/měsíc (odhad) | -$1.00 |
| **Contribution** (what each zákazník-měsíc (1 platící firma za 1 měsíc) leaves to pay the fixed costs) | **$236.02** (95%) |

## The margin that matters

Fixed costs: $646 a month (Resend Pro (free tarif má strop 100 e-mailů denně), ~20 USD (odhad) $460, Cloudflare Workers Paid po přesunu z Vercel Hobby, 5 USD $115, AI volání (přepis PDF faktur), rezerva (odhad) $50, Doména zakaziq.cz, ~250 Kč ročně (odhad) $21).

- **Break-even: 3 zákazník-měsíc (1 platící firma za 1 měsíc)s a day.** Below that you lose money every month.
- **Profit margin at your plan** (5 a day): **43%** of every sale, after every cost.

## Year 1, month by month

| month | zákazník-měsíc (1 platící firma za 1 měsíc)s a day | revenue | profit | cumulative (after $0 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | $0 | -$646 | -$646 |
| 2 | 0 | $0 | -$646 | -$1,292 |
| 3 | 1 | $249 | -$410 | -$1,702 |
| 4 | 1 | $249 | -$410 | -$2,112 |
| 5 | 2 | $498 | -$174 | -$2,286 |
| 6 | 2 | $498 | -$174 | -$2,460 |
| 7 | 3 | $747 | $62 | -$2,398 |
| 8 | 3 | $747 | $62 | -$2,336 |
| 9 | 4 | $996 | $298 | -$2,038 |
| 10 | 4 | $996 | $298 | -$1,740 |
| 11 | 5 | $1,245 | $534 | -$1,206 |
| 12 | 5 | $1,245 | $534 | -$671 |

- **Year 1 operating profit: -$671** on $7,470 of revenue.
- After the $0 startup spend: -$671.
- Startup money earned back: not within year 1.
- Cash you need before it pays for itself: **$2,460**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 43% | 3 | -$671 |
| Price -10% | 37% | 4 | -$1,418 |
| Volume -20% | 30% | 3 | -$2,088 |
| Unit costs +15% | 42% | 3 | -$730 |

## Red flags

- Year 1 loses money on operations (-$671).
- The startup spend is not earned back within year 1.
