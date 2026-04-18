Use this setup for a **production-grade Next.js + TypeScript app**:

* **ESLint** for correctness, React/Next rules, and typed TS rules
* **Biome** for formatting
* **`tsc --noEmit`** for typechecking
* **ESLint CLI**, not `next lint`
* **Next core-web-vitals** as the base config
* **typed linting** via `typescript-eslint` with `projectService: true` ([Next.js][1])

That split is clean because Next recommends `eslint-config-next/core-web-vitals`, ESLint flat config is now the default, and Biome explicitly separates formatting from linting instead of mixing the two. ([Next.js][1])

## 1) Packages

For **pnpm**:

```bash
pnpm add -D eslint @eslint/js eslint-config-next typescript typescript-eslint @biomejs/biome
```

You do not need Prettier if you use Biome as the formatter. Biome covers formatting and also has its own linter, but in this setup I would keep **ESLint as the primary linter** for Next + typed TypeScript because that ecosystem fit is still stronger for a Next app. Biome’s formatter is the thing I’d adopt first. ([Biome][2])

## 2) `eslint.config.mjs`

```js
import { defineConfig } from "eslint/config";
import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import tseslint from "typescript-eslint";

export default defineConfig([
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "dist/**",
      "coverage/**",
      "node_modules/**",
      "next-env.d.ts"
    ]
  },

  js.configs.recommended,
  ...nextVitals,
  ...tseslint.configs.recommendedTypeChecked,

  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      parserOptions: {
        projectService: true
      }
    },
    rules: {
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "no-debugger": "error",
      "eqeqeq": ["error", "always"],
      "curly": ["error", "all"],

      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" }
      ],
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } }
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_"
        }
      ]
    }
  },

  {
    files: [
      "**/*.test.{ts,tsx,js,jsx}",
      "**/*.spec.{ts,tsx,js,jsx}",
      "**/__tests__/**",
      "scripts/**",
      "*.config.{js,mjs,cjs,ts}",
      "**/*.config.{js,mjs,cjs,ts}"
    ],
    rules: {
      "no-console": "off"
    }
  }
]);
```

Why this is the right default:

* `core-web-vitals` is the recommended Next base for most projects. ([Next.js][1])
* `recommendedTypeChecked` is the pragmatic TS production preset when you want linting with type information. ([TypeScript ESLint][3])
* `projectService: true` is the current recommended parser option for typed linting. ([TypeScript ESLint][4])

## 3) `biome.json`

Keep Biome focused on formatting. Do not try to make Biome and ESLint fight each other.

```json
{
  "$schema": "https://biomejs.dev/schemas/2.0.5/schema.json",
  "files": {
    "ignoreUnknown": false,
    "includes": [
      "**",
      "!**/.next",
      "!**/dist",
      "!**/build",
      "!**/coverage",
      "!**/node_modules"
    ]
  },
  "formatter": {
    "enabled": true,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineWidth": 100
  },
  "javascript": {
    "formatter": {
      "quoteStyle": "double",
      "jsxQuoteStyle": "double",
      "semicolons": "always",
      "trailingCommas": "all",
      "arrowParentheses": "always"
    }
  },
  "json": {
    "formatter": {
      "enabled": true
    }
  },
  "css": {
    "formatter": {
      "enabled": true
    }
  },
  "linter": {
    "enabled": false
  }
}
```

Bluntly: disabling Biome’s linter here is deliberate. Two linters on the same JS/TS codebase is usually noise unless you have a very specific reason. Biome itself documents formatting and linting as separate concerns, and its formatter is the clean win. ([Biome][2])

## 4) `tsconfig.json`

Use a strict TS baseline. Next’s default starter already includes TypeScript support, but for production I would make sure these are present:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "preserve",
    "allowJs": false,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

The important part is not that every flag is maximalist. It is that the config stays strict enough to make `tsc --noEmit` meaningful.

## 5) `package.json` scripts

Use the ESLint CLI directly. Next 16’s upgrade guidance explicitly says to migrate from `next lint` to the ESLint CLI. ([Next.js][5])

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",

    "lint": "eslint .",
    "lint:fix": "eslint . --fix",

    "format": "biome format . --write",
    "format:check": "biome format .",

    "typecheck": "tsc --noEmit",

    "check": "pnpm typecheck && pnpm lint && pnpm format:check"
  }
}
```

I would keep `check` as the main local and CI gate.

## 6) GitHub Actions CI

`.github/workflows/ci.yml`

```yaml
name: ci

on:
  pull_request:
  push:
    branches: [main]

jobs:
  quality:
    runs-on: ubuntu-latest
    timeout-minutes: 15

    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup pnpm
        uses: pnpm/action-setup@v4
        with:
          version: 10

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm

      - name: Install
        run: pnpm install --frozen-lockfile

      - name: Typecheck
        run: pnpm typecheck

      - name: Lint
        run: pnpm lint

      - name: Format check
        run: pnpm format:check

      - name: Build
        run: pnpm build
```

The build step matters. A lot of teams pretend lint + typecheck is enough, then ship route or server-component breakage that only shows up at build time.

## 7) VS Code settings

`.vscode/settings.json`

```json
{
  "editor.formatOnSave": true,
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": "always"
  },
  "[javascript]": {
    "editor.defaultFormatter": "biomejs.biome"
  },
  "[javascriptreact]": {
    "editor.defaultFormatter": "biomejs.biome"
  },
  "[typescript]": {
    "editor.defaultFormatter": "biomejs.biome"
  },
  "[typescriptreact]": {
    "editor.defaultFormatter": "biomejs.biome"
  },
  "[json]": {
    "editor.defaultFormatter": "biomejs.biome"
  }
}
```

That gives you:

* Biome formats on save
* ESLint applies safe code fixes
* no formatter conflict

## 8) `.gitignore`

Make sure these exist:

```gitignore
.next
out
dist
build
coverage
node_modules
```

## 9) What I would enforce in code review

These matter more than adding 40 extra rules:

* no `any` unless there is an explicit reason
* no ignored promises in client or server code
* server/client boundaries are explicit
* no dead imports or dead variables
* no console spam in app code
* build must pass on every PR
* do not disable lint rules casually; require a reason in the diff

## 10) Final recommendation

For a serious Next app, this is the setup I’d actually use:

* **ESLint**: `core-web-vitals` + `recommendedTypeChecked`
* **Biome**: formatting only
* **TypeScript**: strict `tsc --noEmit`
* **CI gate**: typecheck + lint + format check + build

That is strong without becoming self-defeating. It follows current Next, ESLint, and typescript-eslint guidance, while avoiding the common mistake of turning code quality tooling into a bureaucratic mess. ([Next.js][1])

If you want, I can next give you the matching **production-grade `package.json` devDependencies block and tsconfig tuned specifically for App Router + src/ layout**.

[1]: https://nextjs.org/docs/app/api-reference/config/eslint?utm_source=chatgpt.com "Configuration: ESLint"
[2]: https://biomejs.dev/linter/?utm_source=chatgpt.com "Linter - Biome.js"
[3]: https://typescript-eslint.io/getting-started/typed-linting?utm_source=chatgpt.com "Linting with Type Information"
[4]: https://typescript-eslint.io/troubleshooting/typed-linting/?utm_source=chatgpt.com "Typed Linting"
[5]: https://nextjs.org/docs/app/guides/upgrading/version-16?utm_source=chatgpt.com "Upgrading: Version 16"
