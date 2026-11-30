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
- **Profit margin at your plan** (40 a day): **88%** of every sale, after every cost.

## Year 1, month by month

| month | zákazník-měsíc (1 platící firma za 1 měsíc)s a day | revenue | profit | cumulative (after $0 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | $0 | -$646 | -$646 |
| 2 | 1 | $249 | -$410 | -$1,056 |
| 3 | 3 | $747 | $62 | -$994 |
| 4 | 5 | $1,245 | $534 | -$460 |
| 5 | 8 | $1,992 | $1,242 | $782 |
| 6 | 12 | $2,988 | $2,186 | $2,969 |
| 7 | 16 | $3,984 | $3,130 | $6,099 |
| 8 | 20 | $4,980 | $4,074 | $10,173 |
| 9 | 25 | $6,225 | $5,254 | $15,428 |
| 10 | 30 | $7,470 | $6,435 | $21,862 |
| 11 | 35 | $8,715 | $7,615 | $29,477 |
| 12 | 40 | $9,960 | $8,795 | $38,272 |

- **Year 1 operating profit: $38,272** on $48,555 of revenue.
- After the $0 startup spend: $38,272.
- Startup money earned back: month 5.
- Cash you need before it pays for itself: **$1,056**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 88% | 3 | $38,272 |
| Price -10% | 87% | 4 | $33,416 |
| Volume -20% | 87% | 3 | $29,067 |
| Unit costs +15% | 88% | 3 | $37,892 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
