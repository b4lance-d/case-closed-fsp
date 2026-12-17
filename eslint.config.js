import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import security from "eslint-plugin-security";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist", "data", "node_modules"] },
  // Security rules: unsafe regexes, eval, dynamic file paths, weak randomness, etc.
  security.configs.recommended,
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx,js}"],
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // Flags every `array[i]` with a number index; in this code those are byte arrays, not
      // user-controlled object keys, so the rule only produces false alarms.
      "security/detect-object-injection": "off",
    },
  },
  {
    // Server and test file paths are built from the config folder plus an id that must match
    // ID_PATTERN (22 base64url characters, see server/src/storage.ts blobPath), so a visitor
    // cannot steer them outside data/blobs. Reviewed; the rule stays on everywhere else.
    files: ["server/**/*.ts"],
    rules: { "security/detect-non-literal-fs-filename": "off" },
  },
);
