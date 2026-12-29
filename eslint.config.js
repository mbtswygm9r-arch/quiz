import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["assets/vendor/", "assets/alt/", "assets/qrcode.js"] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: "module" },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-var": "error",
      "prefer-const": ["error", { destructuring: "all" }],
      "one-var": ["error", "never"],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-unused-vars": ["error", { caughtErrors: "none", ignoreRestSiblings: true }],
      complexity: ["error", 20],
      "max-lines-per-function": ["error", { max: 70, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ["assets/**/*.js"],
    languageOptions: { globals: { ...globals.browser, qrcode: "readonly" } },
  },
  {
    // läuft auch in sehr alten Browsern, deshalb ohne moderne Syntax
    files: ["assets/start.js"],
    languageOptions: { ecmaVersion: 5, sourceType: "script", globals: { Promise: "readonly" } },
    rules: { "no-var": "off", "one-var": "off" },
  },
  {
    // wird in die Fassung für alte Fernseher eingesetzt, deshalb ebenfalls ohne moderne Syntax
    files: ["werkzeug/stuetzen.js"],
    languageOptions: {
      ecmaVersion: 5,
      sourceType: "script",
      globals: { ...globals.browser, TABELLE: "readonly", Promise: "readonly" },
    },
    rules: { "no-var": "off", "one-var": "off", complexity: "off", "max-lines-per-function": "off" },
  },
  {
    files: ["tests/**/*.{js,mjs}", "werkzeug/**/*.mjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    // Testabläufe sind lang, aber geradeaus zu lesen
    rules: { complexity: "off", "max-lines-per-function": "off" },
  },
];
