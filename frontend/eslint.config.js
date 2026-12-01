module.exports = [{
  files: ["app/**/*.js"],
  languageOptions: {
    ecmaVersion: "latest",
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
    globals: {
      process: "readonly", fetch: "readonly", console: "readonly", FormData: "readonly",
      URLSearchParams: "readonly", encodeURIComponent: "readonly", window: "readonly", document: "readonly"
    }
  },
  rules: {
    // JSX: sem o plugin do React o ESLint não vê o uso de componentes; o build do Next.js valida.
    "no-unused-vars": ["error", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^[A-Z_]" }],
    "no-undef": "error"
  }
}];
