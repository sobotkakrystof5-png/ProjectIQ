import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      // `server-only` v testu vyhodí chybu (není to serverová komponenta);
      // prázdný modul ho zastoupí, aby šly testovat soubory, které ho mají.
      'server-only': path.resolve(__dirname, 'lib/__tests__/helpers/server-only.ts'),
    },
  },
  // tsconfig má `jsx: preserve` kvůli Nextu — vitest si JSX musí přeložit sám,
  // jinak nejde z testu importovat ani čistou funkci ležící v .tsx komponentě.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    // PGlite (Postgres ve WASM) startuje v `beforeAll` a při plném běhu se
    // takových databází zakládá víc najednou — výchozích 30 s na hook pak
    // nestačí, i když samostatně je test hotový za sedm sekund (AD09).
    hookTimeout: 60_000,
    // Deset testů zakládá vlastní PGlite přímo v testu (databáze bez migrace).
    // Samostatně jsou hotové za vteřinu, pod zátěží celé sady ale přetáhly
    // výchozích 5 s a padaly náhodně (sql-guard, cold-metrics, pripominky-faktur…).
    testTimeout: 30_000,
    // Staré worktree v .claude/worktrees/ nejsou v gitu, ale vitest by v nich
    // posbíral stovky testů ze starších verzí repa (a desítky padajících).
    exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/.claude/worktrees/**'],
  },
})
