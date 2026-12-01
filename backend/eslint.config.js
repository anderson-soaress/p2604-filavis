const globals = require("globals");
module.exports = [{
  files: ["src/**/*.js", "tests/**/*.js", "scripts/**/*.js"],
  languageOptions: { ecmaVersion: "latest", sourceType: "commonjs", globals: {...globals.node, ...globals.jest} },
  rules: {
    "no-unused-vars": ["error", {"argsIgnorePattern": "^_", "varsIgnorePattern": "^_"}],
    "no-undef": "error",
    "eqeqeq": ["error", "always"],
    "semi": ["error", "always"]
  }
}];
