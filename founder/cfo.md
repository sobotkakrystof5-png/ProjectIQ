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
- **Profit margin at your plan** (12 a day): **73%** of every sale, after every cost.

## Year 1, month by month

| month | zákazník-měsíc (1 platící firma za 1 měsíc)s a day | revenue | profit | cumulative (after $0 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | $0 | -$646 | -$646 |
| 2 | 1 | $249 | -$410 | -$1,056 |
| 3 | 2 | $498 | -$174 | -$1,230 |
| 4 | 3 | $747 | $62 | -$1,168 |
| 5 | 4 | $996 | $298 | -$870 |
| 6 | 5 | $1,245 | $534 | -$336 |
| 7 | 6 | $1,494 | $770 | $434 |
| 8 | 7 | $1,743 | $1,006 | $1,441 |
| 9 | 8 | $1,992 | $1,242 | $2,683 |
| 10 | 9 | $2,241 | $1,478 | $4,161 |
| 11 | 10 | $2,490 | $1,714 | $5,875 |
| 12 | 12 | $2,988 | $2,186 | $8,061 |

- **Year 1 operating profit: $8,061** on $16,683 of revenue.
- After the $0 startup spend: $8,061.
- Startup money earned back: month 7.
- Cash you need before it pays for itself: **$1,230**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 73% | 3 | $8,061 |
| Price -10% | 70% | 4 | $6,393 |
| Volume -20% | 68% | 3 | $4,899 |
| Unit costs +15% | 72% | 3 | $7,931 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
